# Architecture

## Layout

```
src/
  server.ts                 Process bootstrap, Redis, payout retry worker
  app.ts                    Express app, security middleware, routes
  config/                   Environment loading
  routes/                   HTTP route composition
  modules/
    auth/                   Register, login, JWT issuance
    admin/                  Admin auth, reads, freeze, refresh, retry, audit log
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
  schema.prisma             Users, accounts, ledger, KYC, deposits, withdrawals, audit log
```

Request flow: `route -> validator -> controller -> service -> Prisma/PostgreSQL`.

## Money rules

- Currency is NGN. Amounts are stored as integer kobo (`BigInt`).
- Transfers and external money movements run in a database transaction, lock the affected account rows, and write double-entry ledger rows.
- `X-Idempotency` keeps retries from debiting twice.
- Admins can inspect balances. They cannot type a new balance onto an account.
- Freeze is account-level. A `FROZEN` account cannot send, receive, deposit, or withdraw until an admin unfreezes it.
- KYC responses return only the last four digits of the identifier.

## Auth

Customer login at `POST /auth/login` always issues a token with role `USER`. Admin login at `POST /admin/auth/login` issues a token with role `ADMIN`. `/admin` routes require an admin token and a current `ADMIN` role in the database.

## Redis

Redis is optional. When `REDIS_URL` is set and reachable, the API uses it for:

- shared rate-limit counters
- short locks around deposits, withdrawals, webhooks, and payout retries
- webhook replay cache
- Nigerian bank-list cache
- pending payout retries

Account balances stay in PostgreSQL. `/health` reports Redis as `ok`, `unavailable`, or `disabled`.

## Production

Apply migrations with:

```bash
npx prisma migrate deploy
```

On Render, create a Key Value instance in the same region as the web service and set `REDIS_URL` to its **internal** URL. Hosting platforms do not add Redis automatically.

Flutterwave webhooks need a public HTTPS URL:

```text
POST https://YOUR_PUBLIC_HOST/webhooks/flutterwave
```

Set the same secret hash in the Flutterwave dashboard and in `FLUTTERWAVE_WEBHOOK_HASH`.
