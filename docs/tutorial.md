# Tutorial — x402-recurring

A complete walkthrough: install, run the server, trigger a real 402, pay it on
either rail, and read the artifact you bought.

## 1. Install

```bash
git clone https://github.com/nirholas/x402-recurring
cd x402-recurring
npm install
```

Node 18 or newer.

## 2. Configure

```bash
cp .env.example .env
```

Everything already has a working default, so you can skip straight to step 3.
The variables that matter:

| Variable | Default | What it does |
|---|---|---|
| `PAY_TO_ADDRESS` | `0x40252CFDF8B20Ed757D61ff157719F33Ec332402` | EVM address paid on the Base rail |
| `SOLANA_PAY_TO_ADDRESS` | `WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW` | Solana pubkey paid on the Solana rail |
| `NETWORK` | `base-sepolia` | `base` for EVM mainnet (or a CAIP-2 id such as `eip155:8453`) |
| `SOLANA_NETWORK` | follows `NETWORK` | Devnet with `base-sepolia`, mainnet with `base`; set `devnet` / `mainnet-beta` to override |
| `FACILITATOR_URL` | `https://x402.org/facilitator` on testnets, `https://facilitator.payai.network` on mainnet | Verifies + settles **both** rails |
| `SIGNING_SECRET` | `dev-secret-change-me` | HMAC key for signed artifacts — change it |
| `PORT` | `4021` | HTTP port |

> The two `payTo` values above are the suite's own public receive addresses.
> **Set your own** if you want to be paid.

## 3. Run the server

```bash
npm run dev
```

The banner prints both rails:

```
x402-recurring listening on http://localhost:4021
  Pay in USDC on Base or Solana — your client picks the rail.
  rail 1  EVM     eip155:84532                             payTo=0x40252CFDF8B20Ed757D61ff157719F33Ec332402
  rail 2  Solana  solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1  payTo=WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW
  facilitator: https://x402.org/facilitator (settles both rails)
```

## 4. Your first 402

Create a mandate first — that part is free:

```bash
curl -s -X POST http://localhost:4021/mandates \
  -H 'content-type: application/json' \
  -d '{"task":{"type":"counter"},"cadence":{"everySeconds":60},"pricePerRun":"$0.005","maxRuns":5}'
```

Take the `mandateId` from the signed document and call the paid route with no payment:

```bash
curl -s -i -X POST http://localhost:4021/execute/mnd_YOUR_ID \
  -H 'content-type: application/json' -d '{}'
```

You get `HTTP/1.1 402 Payment Required` with the x402 v2 challenge in the
`PAYMENT-REQUIRED` header (base64) and the same object as the body. Its
`accepts` array holds **two** entries, one per rail, with CAIP-2 networks
(`eip155:84532` is Base Sepolia, `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` is
Solana Devnet). `amount` is in USDC atomic units (6 decimals), so `1000` = $0.001.

## 5. Pay it

### EVM rail (`@x402/fetch`)

```bash
PRIVATE_KEY=0xYourFundedBaseSepoliaKey npm run client
```

`@x402/fetch` reads the `PAYMENT-REQUIRED` header, picks the `eip155:84532`
entry, signs an EIP-3009 `transferWithAuthorization` for exactly `amount`, and
retries with the `PAYMENT-SIGNATURE` header. The payment settles before the run executes; a mandate that cannot run is refused before anything settles. Get testnet USDC from the
[Circle faucet](https://faucet.circle.com/).

### Solana rail

Point any x402 v2 client with a Solana signer (`@x402/fetch` with
`ExactSvmScheme` from `@x402/svm`) at the same URL — it picks the
`solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` entry instead. Browser wallets (Phantom) go through the drop-in
[`@three-ws/x402-payment-modal`](https://www.npmjs.com/package/@three-ws/x402-payment-modal),
which reads the same 402 and handles the prepare/sign/encode round trip.

One facilitator settles **both** rails: `https://x402.org/facilitator` on the
test networks, `https://facilitator.payai.network` on mainnet (or whatever
`FACILITATOR_URL` names). At startup the server reads the facilitator's
`/supported` list, leaves out any rail it cannot settle, and takes the Solana
`feePayer` from it. To check what a facilitator handles, ask it:

```bash
curl -s https://x402.org/facilitator/supported | jq '.kinds[] | {x402Version, network}'
```

## 6. Read the artifact

The `200` body **is** the thing you bought — signed run report: run number, budget state, and the task artifact.
No callbacks, no polling for a later delivery.

The response also carries `PAYMENT-RESPONSE`, the facilitator's settlement
result as base64 JSON:

```json
{ "success": true, "transaction": "0x…", "network": "eip155:84532", "payer": "0x…" }
```

Every artifact is signed with HMAC-SHA256 over its canonical JSON. Check one:

```bash
curl -s -X POST http://localhost:4021/verify \
  -H 'content-type: application/json' -d @artifact.json
# {"valid":true}
```

## 7. Going to mainnet

```bash
NETWORK=base \
PAY_TO_ADDRESS=0xYourRealAddress \
SOLANA_PAY_TO_ADDRESS=YourRealSolanaPubkey \
SIGNING_SECRET=$(openssl rand -hex 32) \
npm run build && npm start
```

With `NETWORK=base` the Solana rail moves to mainnet too and the facilitator
defaults to PayAI (`https://facilitator.payai.network`), which settles Base and
Solana mainnet; `x402.org/facilitator` settles only Base Sepolia and Solana
Devnet. Mainnet USDC is real money: set a real `SIGNING_SECRET`, put the service behind TLS so the
`resource` URL in the 402 challenge matches what clients actually call. The
Solana fee payer comes from the facilitator's `/supported` list, so there is
nothing to pin.

## 8. Running the scheduler

`examples/scheduler.ts` is the client-side half of a standing order: it reads a
mandate's cadence and pays for one run per tick until the budget is exhausted.

```bash
PRIVATE_KEY=0x... RUNS=3 INTERVAL_SECONDS=10 npm run scheduler
```

That loop is deliberately on the client. Anything that pulls money on a
schedule from the server side is exactly what x402 removes.


## Next

- [API reference](api.md) — every route, schema and error
- [For AI agents](agents.md) — discovery, MCP, listing
- [skill.md](https://github.com/nirholas/x402-recurring/blob/main/skill.md) — the agent-facing contract
