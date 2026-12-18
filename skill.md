# x402-recurring — agent skill

Standing orders for agents. This service issues signed **mandate documents** (what task to run, how often, at what price per run, within what budget) and executes paid runs against them. Creating a mandate is free; every execution is paid per run via x402, and the run report — the purchased artifact — comes back in the same 200 response. There are no server-side pulls and no subscriptions: your client-side scheduler decides when to pay for the next run, and cancelling means simply not paying again.

**Base URL**: `{BASE_URL}` (self-hosted; e.g. `http://localhost:4021`)

## Endpoints

### POST /mandates — free
Create a signed mandate document (task, cadence, price per run, budget, expiry).

Request body:
```json
{
  "task": {
    "type": "heartbeat",
    "params": {
      "label": "nightly liveness"
    }
  },
  "cadence": {
    "everySeconds": 3600
  },
  "pricePerRun": "$0.005",
  "maxRuns": 10,
  "validDays": 30,
  "payer": "0xYourAgentWallet"
}
```

`pricePerRun` is clamped to `[$0.001, MAX_RUN_PRICE]` (default max `$0.10`). `payer` is free-form — an EVM address or a Solana pubkey both work.

Response `201`:
```json
{
  "mandateId": "mnd_9f0c2b41-3f2a-4d1e-9a77-0b5a1c3e77aa",
  "document": "x402-recurring/mandate",
  "task": {
    "type": "heartbeat",
    "params": {
      "label": "nightly liveness"
    }
  },
  "cadence": {
    "everySeconds": 3600
  },
  "pricePerRun": "$0.005",
  "maxRuns": 10,
  "payer": "0xAgentWalletOrSolanaPubkey",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "expiresAt": "2026-01-31T00:00:00.000Z",
  "status": "active",
  "runsCompleted": 0,
  "signature": "3f8a…hex hmac…",
  "algorithm": "HMAC-SHA256"
}
```

### POST /execute/:mandateId — $0.005 (per mandate — its own `pricePerRun`)
Execute one run of a mandate and return the signed run report.

Request body:
```json
{
  "payload": {
    "any": "json",
    "used_by": "the digest task"
  }
}
```

Response `200`:
```json
{
  "runId": "run_1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d",
  "document": "x402-recurring/run-report",
  "mandateId": "mnd_9f0c2b41-3f2a-4d1e-9a77-0b5a1c3e77aa",
  "runNumber": 3,
  "executedAt": "2026-01-03T00:00:00.000Z",
  "charged": "$0.005",
  "budget": {
    "maxRuns": 10,
    "runsCompleted": 3,
    "remainingRuns": 7
  },
  "artifact": {
    "taskType": "heartbeat",
    "alive": true,
    "serverTime": "2026-01-03T00:00:00.000Z",
    "serverUptimeSeconds": 8421,
    "label": "nightly liveness"
  },
  "signature": "9c1d…hex hmac…",
  "algorithm": "HMAC-SHA256",
  "settlement": {
    "rail": "evm",
    "network": "eip155:84532",
    "transaction": "0xabc…",
    "payer": "0xPayer…",
    "amount": "5000"
  }
}
```

Task artifacts: `heartbeat` → liveness snapshot; `counter` → run-count progress; `digest` → sha256 + stats of the posted `payload`. The 402 quotes the mandate's exact `pricePerRun`, so the price you see is the price of this specific run.

### GET /mandates/:id — free
Current mandate document including status and runs completed.

Response `200`:
```json
{
  "mandateId": "mnd_9f0c2b41-3f2a-4d1e-9a77-0b5a1c3e77aa",
  "document": "x402-recurring/mandate",
  "task": {
    "type": "heartbeat",
    "params": {
      "label": "nightly liveness"
    }
  },
  "cadence": {
    "everySeconds": 3600
  },
  "pricePerRun": "$0.005",
  "maxRuns": 10,
  "payer": "0xAgentWalletOrSolanaPubkey",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "expiresAt": "2026-01-31T00:00:00.000Z",
  "status": "active",
  "runsCompleted": 3,
  "signature": "3f8a…hex hmac…",
  "algorithm": "HMAC-SHA256"
}
```

### GET /mandates — free
Summaries of every mandate this instance has issued.

Response `200`:
```json
{
  "mandates": [
    {
      "mandateId": "mnd_9f0c2b41-3f2a-4d1e-9a77-0b5a1c3e77aa",
      "status": "active",
      "pricePerRun": "$0.005",
      "runsCompleted": 3,
      "maxRuns": 10
    }
  ]
}
```

### POST /verify — free
Verify the HMAC-SHA256 signature of any artifact issued by this service.

Request body:
```json
{
  "mandateId": "mnd_9f0c2b41-3f2a-4d1e-9a77-0b5a1c3e77aa",
  "document": "x402-recurring/mandate",
  "task": {
    "type": "heartbeat",
    "params": {
      "label": "nightly liveness"
    }
  },
  "cadence": {
    "everySeconds": 3600
  },
  "pricePerRun": "$0.005",
  "maxRuns": 10,
  "payer": "0xAgentWalletOrSolanaPubkey",
  "createdAt": "2026-01-01T00:00:00.000Z",
  "expiresAt": "2026-01-31T00:00:00.000Z",
  "status": "active",
  "runsCompleted": 0,
  "signature": "3f8a…hex hmac…",
  "algorithm": "HMAC-SHA256"
}
```

Response `200`:
```json
{
  "valid": true
}
```

### GET /health — free
Liveness probe.

Response `200`:
```json
{
  "ok": true,
  "service": "x402-recurring"
}
```

## Payment — dual rail

**Pay in USDC on Base or Solana — your client picks the rail.**

Every paid route answers an unpaid request with `402`: the x402 v2
`PaymentRequired` object in the `PAYMENT-REQUIRED` header (base64) and as the
JSON body, with an `accepts` array holding both rails (CAIP-2 networks):

```json
{
  "x402Version": 2,
  "error": "PAYMENT-SIGNATURE header is required",
  "resource": { "url": "{BASE_URL}/execute/mnd_…", "description": "Execute one run of mandate mnd_… (heartbeat)", "mimeType": "application/json" },
  "accepts": [
    { "scheme": "exact", "network": "eip155:84532", "amount": "5000", "asset": "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
      "payTo": "0x40252CFDF8B20Ed757D61ff157719F33Ec332402", "maxTimeoutSeconds": 120, "extra": { "name": "USDC", "version": "2" } },
    { "scheme": "exact", "network": "solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1", "amount": "5000", "asset": "4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU",
      "payTo": "WwwuGbqHrwF5RG89KhUbmRWEvjnRH9k5kVM5p7T3WwW", "maxTimeoutSeconds": 120, "extra": { "feePayer": "<the facilitator's fee payer>" } }
  ],
  "extensions": { "bazaar": { "…": "how to call the route and what it returns" } }
}
```

`amount` is in USDC atomic units (6 decimals).

- Protocol: **x402 v2** (HTTP 402). Asset **USDC** on both rails.
- EVM networks: `eip155:84532` Base Sepolia (default) or `eip155:8453` Base (`NETWORK=base`).
- Solana networks: `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1` Devnet (default) or `solana:5eykt4UsFv8P8NJdTREpY1vzqKqZKvdp` mainnet. The Solana network follows the EVM one unless `SOLANA_NETWORK` is set.
- Facilitator — **one settles both rails** (`FACILITATOR_URL`): `https://x402.org/facilitator` on test networks (default), `https://facilitator.payai.network` on mainnet. The Solana `feePayer` comes from the facilitator's `/supported` list, so you need USDC but no SOL.
- Pay with `@x402/fetch` (register `ExactEvmScheme` from `@x402/evm` and/or `ExactSvmScheme` from `@x402/svm`) or any x402 v2 client: call the route, read the `402`, pick an entry from `accepts`, sign, retry with the `PAYMENT-SIGNATURE` header. The artifact comes back in the response body plus a `PAYMENT-RESPONSE` header carrying the facilitator's settlement result (`{ success, transaction, network, payer }`). `POST /execute/:mandateId` settles before the run executes: a run slot is reserved once the payment verifies, an unknown (`404`), expired or exhausted (`410`) mandate is refused before anything settles, and a failed settlement releases the slot without running. A v1 `X-PAYMENT` header is refused with a 402.

## Error codes

| Status | Code | Meaning |
|---|---|---|
| 402 | — | Payment required — dual-rail x402 challenge with `accepts[]` |
| 404 | `MANDATE_NOT_FOUND` | Unknown mandateId |
| 410 | `MANDATE_EXPIRED` | Mandate past `expiresAt` |
| 410 | `MANDATE_EXHAUSTED` | All runs used |

`POST /execute/:mandateId` answers 402 with the payment terms before it looks the
mandate up, so the route is quotable without owning a mandate. Once a payment
verifies, the mandate is checked and a run reserved before settlement, so a payment
for a missing, expired or exhausted mandate is refused (404/410) and never settles.
Confirming the mandate is `active` with the free `GET /mandates/:id` is still cheaper.
| 400 | `BAD_REQUEST` | Malformed body |

## Discovery

Machine-readable manifest: `{BASE_URL}/.well-known/x402` (lists both networks per resource).

## Contact

nichxbt@gmail.com
