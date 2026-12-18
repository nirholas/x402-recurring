/**
 * Full x402 v2 flow: create a mandate (free), then pay for one execution and
 * print the signed run report plus the PAYMENT-RESPONSE settlement header
 * (x402 v2, official `@x402/fetch` client).
 *
 * Usage:
 *   PRIVATE_KEY=0x... BASE_URL=http://localhost:4021 npx tsx examples/agent-client.ts
 */
import { decodePaymentResponseHeader } from "@x402/core/http";
import { ExactEvmScheme } from "@x402/evm/exact/client";
import { wrapFetchWithPayment, x402Client } from "@x402/fetch";
import { privateKeyToAccount } from "viem/accounts";

const BASE_URL = process.env.BASE_URL || "http://localhost:4021";
const PRIVATE_KEY = process.env.PRIVATE_KEY;

async function main() {
  if (!PRIVATE_KEY) {
    console.error("Set PRIVATE_KEY to a funded Base Sepolia key (USDC; the facilitator pays the gas).");
    process.exit(1);
  }
  const account = privateKeyToAccount(PRIVATE_KEY as `0x${string}`);
  const client = new x402Client().register("eip155:*", new ExactEvmScheme(account));
  const payFetch = wrapFetchWithPayment(fetch, client);

  // 1. Create a mandate — free, no payment involved.
  const mandateRes = await fetch(`${BASE_URL}/mandates`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      task: { type: "heartbeat", params: { label: "demo standing order" } },
      cadence: { everySeconds: 60 },
      pricePerRun: "$0.005",
      maxRuns: 5,
      payer: account.address,
    }),
  });
  const mandate = await mandateRes.json();
  console.log("Mandate created:\n", JSON.stringify(mandate, null, 2));

  // 2. Execute one run — @x402/fetch handles the 402 → pay → retry dance.
  const runRes = await payFetch(`${BASE_URL}/execute/${mandate.mandateId}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({}),
  });
  if (!runRes.ok) {
    console.error("Execution failed:", runRes.status, await runRes.text());
    process.exit(1);
  }
  const report = await runRes.json();
  console.log("\nSigned run report (the purchased artifact):\n", JSON.stringify(report, null, 2));

  const paymentHeader = runRes.headers.get("PAYMENT-RESPONSE");
  if (paymentHeader) {
    console.log("\nPAYMENT-RESPONSE (settlement):\n", decodePaymentResponseHeader(paymentHeader));
  }

  // 3. Verify the artifact signature server-side (free).
  const verifyRes = await fetch(`${BASE_URL}/verify`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(report),
  });
  console.log("\nSignature valid:", (await verifyRes.json()).valid);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/* ---------------------------------------------------------------------------
 * Paying on the Solana rail instead
 * ---------------------------------------------------------------------------
 * Every paid route here answers with a DUAL-RAIL 402: `accepts` holds one
 * Base entry and one Solana entry (CAIP-2 networks). The client above only has
 * an EVM signer, so it picks the Base one. Register the official SVM scheme
 * next to (or instead of) it to pay from a Solana wallet; the facilitator's fee
 * payer (`extra.feePayer`) covers the SOL network fee, so you need only USDC:
 *
 *   import { ExactSvmScheme } from "@x402/svm/exact/client";
 *   import { createKeyPairSignerFromBytes } from "@solana/kit";
 *   import { base58 } from "@scure/base";
 *
 *   const signer = await createKeyPairSignerFromBytes(base58.decode(process.env.SOLANA_PRIVATE_KEY!));
 *   const client = new x402Client().register("solana:*", new ExactSvmScheme(signer));
 *   const payFetch = wrapFetchWithPayment(fetch, client);
 *
 * The raw dual-rail 402, for reference (the `PAYMENT-REQUIRED` header carries
 * the same object, base64-encoded):
 *
 *   $ curl -s -i -X POST http://localhost:4021/execute/mnd_YOUR_ID
 *   HTTP/1.1 402 Payment Required
 *   PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6Mi…
 *   {
 *     "x402Version": 2,
 *     "error": "PAYMENT-SIGNATURE header is required",
 *     "resource": { "url": "http://localhost:4021/execute/mnd_YOUR_ID", … },
 *     "accepts": [
 *       { "scheme": "exact", "network": "eip155:84532", "amount": "5000", "asset": "0x036CbD…dCF7e",
 *         "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402", "maxTimeoutSeconds": 120,
 *         "extra": { "name": "USDC", "version": "2" } },
 *       { "scheme": "exact", "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", "amount": "5000",
 *         "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
 *         "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW", "maxTimeoutSeconds": 120,
 *         "extra": { "feePayer": "<the facilitator's fee payer>" } }
 *     ],
 *     "extensions": { "bazaar": { … } }
 *   }
 * ------------------------------------------------------------------------- */
