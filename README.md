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

Money is stored as integer minor units (`BigInt` kobo for NGN). Transfers run in a database transaction, lock both accounts in ID order, write double-entry ledger rows, and persist `X-Idempotency` results so retries cannot debit twice.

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

- `alice@example.com` / `Password123!` with `100.00` NGN
- `bob@example.com` / `Password123!` with `25.00` NGN

## Example transfer

Use these requests in Postman, Insomnia, or any HTTP client. Start the API, then send `10.50` NGN from Alice to Bob.

### 1. Log in as Alice

`POST http://localhost:3000/auth/login`

Headers:

```http
Content-Type: application/json
```

Body:

```json
{
  "email": "alice@example.com",
  "password": "Password123!"
}
```

Copy `token` from the response. That is Alice's Bearer token.

### 2. Get Alice's account id

`GET http://localhost:3000/accounts`

Headers:

```http
Authorization: Bearer ALICE_TOKEN
```

Copy `accounts[0].id`. That is `fromAccountId`.

### 3. Log in as Bob and get his account id

Repeat steps 1 and 2 with:

```json
{
  "email": "bob@example.com",
  "password": "Password123!"
}
```

Copy Bob's `accounts[0].id`. That is `toAccountId`.

### 4. Create the transfer

`POST http://localhost:3000/transfers`

Headers:

```http
Authorization: Bearer ALICE_TOKEN
Content-Type: application/json
X-Idempotency: 7c9e6679-7425-40de-944b-e07fc1f90ae7
```

Body:

```json
{
  "fromAccountId": "FROM_ACCOUNT_ID",
  "toAccountId": "TO_ACCOUNT_ID",
  "amount": "10.50"
}
```

`amount` must be a decimal string. `X-Idempotency` must be a unique value for each new transfer. In Postman you can paste any unique string, or use `{{$guid}}`.

Successful response: `201 Created`

```json
{
  "message": "Transfer successful",
  "transfer": {
    "id": "3f0c2d1a-8b7e-4c91-9a12-6d5e4f3a2b10",
    "fromAccountId": "FROM_ACCOUNT_ID",
    "toAccountId": "TO_ACCOUNT_ID",
    "amount": "10.50",
    "amountMinor": "1050",
    "currency": "NGN",
    "status": "COMPLETED",
    "createdAt": "2026-12-30T15:00:00.000Z",
    "completedAt": "2026-12-30T15:00:00.000Z"
  }
}
```

Send the same transfer again with the same `X-Idempotency` value. The API returns the original result and does not debit Alice a second time. `POST /transfer` is an alias of `POST /transfers`.

## Tests

```bash
npm test
```
