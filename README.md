# Fintech ledger API

Express + Prisma + PostgreSQL service for authenticated NGN wallets, internal transfers, and Flutterwave deposits and withdrawals.

Balances live in PostgreSQL. Redis is optional and is never used to store account balances.

## Architecture

```
src/
  server.ts                 Process bootstrap, Redis, payout retry worker
  app.ts                    Express app, security middleware, routes
  config/                   Environment loading
  routes/                   HTTP route composition
  modules/
    auth/                   Register, login, JWT issuance
    accounts/               Balances and ledger history
    transfers/              Idempotent internal money movement
    kyc/                    BVN/NIN verification and virtual accounts
    deposits/               Sandbox funding and payment verification
    banks/                  Nigerian bank list and account resolve
    withdrawal-accounts/    Saved payout destinations
    withdrawals/            Bank payouts
    webhooks/               Flutterwave payment and payout events
    health/                 Liveness/readiness
  jobs/                     Pending payout retries
  middleware/               Auth, validation, request IDs, errors
  lib/                      Prisma, Redis, Flutterwave, money, locks, logging
  errors/                   Typed application errors
prisma/
  schema.prisma             Users, accounts, ledger, KYC, deposits, withdrawals
```

Request flow: `route -> validator -> controller -> service -> Prisma/PostgreSQL`.

Money is stored as integer minor units (`BigInt` kobo for NGN). Transfers and external money movements run in a database transaction, lock the affected account rows, and write double-entry ledger rows. `X-Idempotency` keeps retries from debiting twice.

## Setup

```bash
cp .env.example .env
npm install
npm run db:up
npx prisma migrate deploy
npm run db:seed
npm run dev
```

`npm run db:up` starts Postgres on `localhost:5433` and Redis on `localhost:6379`. The API itself runs with `npm run dev` on port `3000`.

Fill `.env` from `.env.example`. Keep real keys out of git.

| Variable                   | Required     | Purpose                                                     |
| -------------------------- | ------------ | ----------------------------------------------------------- |
| `DATABASE_URL`             | Yes          | PostgreSQL connection string                                |
| `JWT_SECRET`               | Yes          | Signs access tokens                                         |
| `FLUTTERWAVE_PUBLIC_KEY`   | Yes          | Flutterwave public key                                      |
| `FLUTTERWAVE_SECRET_KEY`   | Yes          | Flutterwave secret key                                      |
| `FLUTTERWAVE_WEBHOOK_HASH` | For webhooks | Must match the hash in the Flutterwave dashboard            |
| `FLUTTERWAVE_BASE_URL`     | No           | Defaults to `https://api.flutterwave.com/v3`                |
| `REDIS_URL`                | No           | Enables Redis rate limits, locks, cache, and webhook dedupe |
| `JWT_EXPIRES_IN`           | No           | Defaults to `1h`                                            |

Use Flutterwave **test** keys (`FLWPUBK_TEST-...` / `FLWSECK_TEST-...`) for local and sandbox work. Sandbox KYC accepts the Flutterwave test BVN `22222223883`.

Seeded users:

- `alice@example.com` / `Password123!` with `100.00` NGN
- `bob@example.com` / `Password123!` with `25.00` NGN

New registrations open an NGN account with `0.00`. Emails are stored and compared in lowercase, so `TeST@Email.com` and `test@email.com` are the same account.

Check the API:

```http
GET http://localhost:3000/health
```

A healthy local response looks like `{ "status": "ok", "redis": "ok" }`. If Redis is unset, `redis` is `"disabled"`. If Redis is configured but down, `redis` is `"unavailable"` and money flows still work.

## Auth

Protected routes need:

```http
Authorization: Bearer YOUR_TOKEN
```

Register with `POST /auth/register` (`name`, `email`, `password`). Log in with `POST /auth/login` (`email`, `password`) and copy `token` from the response.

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

Send the same transfer again with the same `X-Idempotency` value. The API returns the original result and leaves the balances unchanged. `POST /transfer` is an alias of `POST /transfers`.

List history with `GET /transfers` and `GET /transfers/:id`. Both the sender and the recipient can read a transfer they took part in.

## KYC and virtual account

A user needs a verified KYC profile and a virtual account before deposits or withdrawals.

`POST http://localhost:3000/kyc`

Headers:

```http
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
```

Body:

```json
{
  "idType": "BVN",
  "identifier": "22222223883"
}
```

`identifier` must be 11 digits. Optional `phoneNumber` must be 11 digits starting with `0`. With Flutterwave test keys, BVN KYC must use `22222223883`.

Successful response includes the virtual account:

```json
{
  "kyc": {
    "idType": "BVN",
    "identifierLast4": "3883",
    "status": "VERIFIED",
    "verifiedAt": "2026-12-31T15:00:00.000Z",
    "failureReason": null
  },
  "virtualAccount": {
    "accountNumber": "9587478607",
    "bankName": "Mock Bank",
    "bankCode": "090567",
    "currency": "NGN",
    "status": "ACTIVE",
    "ledgerAccountId": "LEDGER_ACCOUNT_ID"
  }
}
```

`GET /kyc` returns the same profile. Fund the wallet by sending NGN to `virtualAccount.accountNumber`.

## Deposits

Sandbox funding:

`POST http://localhost:3000/deposits/simulate`

Headers:

```http
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
```

Body:

```json
{
  "amount": "50.00"
}
```

This calls Flutterwave mock funding, verifies the payment, and credits the ledger once. It works only with Flutterwave test keys.

If you already have a Flutterwave transaction id:

`POST http://localhost:3000/deposits/verify`

```json
{
  "transactionId": 9001001
}
```

The API verifies the payment with Flutterwave before crediting. Replaying the same payment returns the original deposit and does not credit twice.

Read history with `GET /deposits` and `GET /deposits/:id`.

## Withdrawals

1. List banks: `GET /banks`
2. Resolve a destination: `POST /banks/resolve` with `{ "bankCode": "044", "accountNumber": "0690000032" }`
3. Save it: `POST /withdrawal-accounts` with the same body
4. List saved destinations: `GET /withdrawal-accounts`

Then create the payout:

`POST http://localhost:3000/withdrawals`

Headers:

```http
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
X-Idempotency: withdraw-7c9e6679-7425-40de-944b-e07fc1f90ae7
```

Body:

```json
{
  "withdrawalAccountId": "WITHDRAWAL_ACCOUNT_ID",
  "amount": "100.00"
}
```

The minimum withdrawal is `100.00` NGN. The ledger is debited when the payout is created. A successful Flutterwave payout returns `201` and `COMPLETED`. A still-pending payout returns `202` and `PENDING`. If Flutterwave fails the payout, the API restores the balance and marks the withdrawal `FAILED`.

Check status with `GET /withdrawals/:id`. If it is still pending, `POST /withdrawals/:id/refresh` asks Flutterwave for the latest transfer status. List history with `GET /withdrawals`.

## Webhooks

Flutterwave should call:

```text
POST https://YOUR_PUBLIC_HOST/webhooks/flutterwave
```

Set the same secret hash in the Flutterwave dashboard and in `FLUTTERWAVE_WEBHOOK_HASH`. Each request must send that value in the `verif-hash` header.

The API verifies the payment or payout with Flutterwave before changing the ledger. A repeated event returns `duplicate: true` and does not credit or reverse twice. A request with a missing or wrong `verif-hash` returns `401`.

Locally, Flutterwave cannot reach `localhost`. Use `POST /deposits/verify` or `POST /withdrawals/:id/refresh`, or expose the API with a public HTTPS tunnel and put that URL in the dashboard.

## Read endpoints

All of these require a Bearer token and return only the signed-in user's records:

- `GET /accounts`, `GET /accounts/:id`, `GET /accounts/:id/ledger`
- `GET /kyc`
- `GET /deposits`, `GET /deposits/:id`
- `GET /withdrawal-accounts`
- `GET /withdrawals`, `GET /withdrawals/:id`
- `GET /transfers`, `GET /transfers/:id`

## Redis

Redis is optional. When `REDIS_URL` is set and reachable, the API uses it for:

- shared rate-limit counters
- short locks around deposits, withdrawals, webhooks, and payout retries
- webhook replay cache
- Nigerian bank-list cache
- pending payout retries

Account balances stay in PostgreSQL. `/health` reports Redis as `ok`, `unavailable`, or `disabled`.

On Render, create a Key Value instance in the same region as the web service and set `REDIS_URL` to its **internal** URL. The hosting platform does not add Redis automatically.

## Tests

```bash
npm test
```

Tests reset the local database. After they finish, restore the seeded users:

```bash
npm run db:seed
```
