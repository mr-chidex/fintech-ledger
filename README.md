# Fintech ledger API

Express + Prisma + PostgreSQL service for authenticated account transfers.

## Architecture

```
src/
  server.ts                 Process bootstrap and shutdown
  app.ts                    Express app, security middleware, routes
  config/                   Environment loading
  routes/                   HTTP route composition
  modules/
    auth/                   Register, login, JWT issuance
    accounts/               Balances and ledger history
    transfers/              Idempotent money movement
    health/                 Liveness/readiness
  middleware/               Auth, validation, request IDs, errors
  lib/                      Prisma, money, hashing, logging
  errors/                   Typed application errors
prisma/
  schema.prisma             Users, accounts, transfers, ledger, idempotency
```

Request flow: `route -> validator -> controller -> service -> Prisma/PostgreSQL`.

Money is stored as integer minor units (`BigInt` cents). Transfers run in a database transaction, lock both accounts in ID order, write double-entry ledger rows, and persist `X-Idempotency` results so retries cannot debit twice.

## Setup

```bash
cp .env.example .env
npm install
npm run db:up
npx prisma migrate dev --name init
npm run db:seed
npm run dev
```

Postgres is published on `localhost:5433`.

Seeded users:

- `alice@example.com` / `Password123!` with `100.00` USD
- `bob@example.com` / `Password123!` with `25.00` USD

## Example transfer

These commands need `jq` and `uuidgen`. Start the API first, then send `10.50` USD from Alice to Bob.

**1. Log in as Alice and copy her account id**

```bash
ALICE_TOKEN=$(curl -s http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"alice@example.com","password":"Password123!"}' | jq -r .token)

FROM_ACCOUNT_ID=$(curl -s http://localhost:3000/accounts \
  -H "Authorization: Bearer $ALICE_TOKEN" | jq -r '.accounts[0].id')
```

**2. Log in as Bob and copy his account id**

```bash
BOB_TOKEN=$(curl -s http://localhost:3000/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"bob@example.com","password":"Password123!"}' | jq -r .token)

TO_ACCOUNT_ID=$(curl -s http://localhost:3000/accounts \
  -H "Authorization: Bearer $BOB_TOKEN" | jq -r '.accounts[0].id')
```

**3. Create the transfer**

`POST /transfers` requires a Bearer token and a unique `X-Idempotency` header. `amount` must be a decimal string.

```bash
IDEMPOTENCY_KEY=$(uuidgen)

curl -s http://localhost:3000/transfers \
  -H "Authorization: Bearer $ALICE_TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency: $IDEMPOTENCY_KEY" \
  -d "{
    \"fromAccountId\": \"$FROM_ACCOUNT_ID\",
    \"toAccountId\": \"$TO_ACCOUNT_ID\",
    \"amount\": \"10.50\"
  }"
```

A successful response looks like this:

```json
{
  "message": "Transfer successful",
  "transfer": {
    "id": "3f0c2d1a-8b7e-4c91-9a12-6d5e4f3a2b10",
    "fromAccountId": "FROM_ACCOUNT_ID",
    "toAccountId": "TO_ACCOUNT_ID",
    "amount": "10.50",
    "amountMinor": "1050",
    "currency": "USD",
    "status": "COMPLETED",
    "createdAt": "2026-12-30T15:00:00.000Z",
    "completedAt": "2026-12-30T15:00:00.000Z"
  }
}
```

Retrying the same request with the same `X-Idempotency` value returns that original result and does not debit Alice again. `POST /transfer` is an alias of `POST /transfers`.

## Tests

```bash
npm test
```
