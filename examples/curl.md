# Raw 402 → pay → 200 walkthrough (curl)

Start the server:

```bash
npm run dev
```

## 1. Create a mandate (free)

```bash
curl -s -X POST http://localhost:4021/mandates \
  -H 'content-type: application/json' \
  -d '{"task":{"type":"heartbeat"},"cadence":{"everySeconds":60},"pricePerRun":"$0.005","maxRuns":5,"payer":"0xAgent"}' | jq
```

Note the `mandateId` (e.g. `mnd_…`) in the signed mandate document.

## 2. Hit the paid route without payment → dual-rail 402

```bash
curl -s -i -X POST http://localhost:4021/execute/mnd_YOUR_ID \
  -H 'content-type: application/json' -d '{}'
```

```http
HTTP/1.1 402 Payment Required
Content-Type: application/json
PAYMENT-REQUIRED: eyJ4NDAyVmVyc2lvbiI6Miwi…
```

The `PAYMENT-REQUIRED` header is the base64 of the same object the body carries
(x402 v2), with **two** entries in `accepts` — one per rail:

```json
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": {
    "url": "http://localhost:4021/execute/mnd_…",
    "description": "Execute one run of mandate mnd_… (heartbeat)",
    "mimeType": "application/json",
    "serviceName": "x402-recurring"
  },
  "accepts": [
    {
      "scheme": "exact",
      "network": "eip155:84532",
      "amount": "5000",
      "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402",
      "maxTimeoutSeconds": 120,
      "extra": { "name": "USDC", "version": "2" }
    },
    {
      "scheme": "exact",
      "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1",
      "amount": "5000",
      "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW",
      "maxTimeoutSeconds": 120,
      "extra": { "feePayer": "<the facilitator's fee payer>" }
    }
  ],
  "extensions": { "bazaar": { "info": { "input": { … }, "output": { … } }, "schema": { … } } }
}
```

Networks are CAIP-2 ids: `eip155:84532` is Base Sepolia and
`solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` is Solana Devnet (the defaults). With
`NETWORK=base` they are `eip155:8453` and `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp`.

`amount` is in USDC atomic units (6 decimals): `5000` = $0.005.
Pick either entry — the server accepts both.

## 3. Pay and retry

Building the `PAYMENT-SIGNATURE` header by hand means signing an EIP-3009
`transferWithAuthorization` (EVM) or a serialized SPL transfer (Solana). Use a
client instead:

```bash
PRIVATE_KEY=0x... npm run client      # one paid run, EVM rail
PRIVATE_KEY=0x... npm run scheduler   # recurring paid runs on the cadence
```

The payment settles before the run executes (a mandate that cannot run is
refused with `404`/`410` before anything settles). The retried request returns
`200` with the signed run report in the body and a `PAYMENT-RESPONSE` header
carrying the facilitator's settlement result:

```bash
# decode it
node -e 'console.log(JSON.parse(Buffer.from(process.argv[1],"base64").toString()))' "$HEADER"
# { success: true, transaction: '0x…', network: 'eip155:84532', payer: '0x…' }
```

## 4. Check mandate state and verify the artifact (free)

```bash
curl -s http://localhost:4021/mandates/mnd_YOUR_ID | jq '.status, .runsCompleted'
curl -s -X POST http://localhost:4021/verify \
  -H 'content-type: application/json' -d @report.json | jq
```
