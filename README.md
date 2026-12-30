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

```bash
TOKEN=$(curl -s http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"alice@example.com","password":"Password123!"}' | jq -r .token)

FROM=$(curl -s http://localhost:3000/accounts -H "Authorization: Bearer $TOKEN" | jq -r '.accounts[0].id')
BOB=$(curl -s http://localhost:3000/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"bob@example.com","password":"Password123!"}' | jq -r .token)
TO=$(curl -s http://localhost:3000/accounts -H "Authorization: Bearer $BOB" | jq -r '.accounts[0].id')

curl -s http://localhost:3000/transfers \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "X-Idempotency: $(uuidgen)" \
  -d "{\"fromAccountId\":\"$FROM\",\"toAccountId\":\"$TO\",\"amount\":\"10.50\"}"
```

`POST /transfer` is also available as an alias of `POST /transfers`.

## Tests

```bash
npm test
```
