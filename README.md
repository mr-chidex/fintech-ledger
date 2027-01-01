# Fintech ledger API

Express, Prisma, and PostgreSQL service for authenticated NGN wallets, internal transfers, Flutterwave deposits and withdrawals, and admin operations.

Balances live in PostgreSQL. Redis is optional and is never used to store account balances.

## Documentation

| Doc | Contents |
| --- | --- |
| [docs/api.md](docs/api.md) | Customer auth, transfers, KYC, deposits, withdrawals, webhooks |
| [docs/admin.md](docs/admin.md) | Admin login, reads, filters, freeze, payout refresh, webhook retry |
| [docs/architecture.md](docs/architecture.md) | Request flow, ledger rules, Redis, production notes |

## Setup

```bash
cp .env.example .env
npm install
npm run db:up
npx prisma migrate deploy
npm run db:seed
npm run dev
```

`npm run db:up` starts Postgres on `localhost:5433` and Redis on `localhost:6379`. The API runs with `npm run dev` on port `3000`.

Fill `.env` from `.env.example`. Keep real keys out of git.

| Variable | Required | Purpose |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string |
| `JWT_SECRET` | Yes | Signs access tokens |
| `FLUTTERWAVE_PUBLIC_KEY` | Yes | Flutterwave public key |
| `FLUTTERWAVE_SECRET_KEY` | Yes | Flutterwave secret key |
| `FLUTTERWAVE_WEBHOOK_HASH` | For webhooks | Must match the hash in the Flutterwave dashboard |
| `FLUTTERWAVE_BASE_URL` | No | Defaults to `https://api.flutterwave.com/v3` |
| `REDIS_URL` | No | Enables Redis rate limits, locks, cache, and webhook dedupe |
| `JWT_EXPIRES_IN` | No | Defaults to `1h` |

Use Flutterwave **test** keys (`FLWPUBK_TEST-...` / `FLWSECK_TEST-...`) for local and sandbox work. Sandbox KYC accepts the Flutterwave test BVN `22222223883`.

## Seeded accounts

Local seed data is for development only. Change the admin password before any shared or production use.

| Email | Password | Role | Starting balance |
| --- | --- | --- | --- |
| `alice@example.com` | `Password123!` | USER | `100.00` NGN |
| `bob@example.com` | `Password123!` | USER | `25.00` NGN |
| `admin@example.com` | `Password123!` | ADMIN | `0.00` NGN |

New registrations open an NGN account with `0.00`. Emails are stored and compared in lowercase, so `TeST@Email.com` and `test@email.com` are the same account.

Customer routes use `POST /auth/login`. Admin routes use `POST /admin/auth/login`. A customer token cannot call `/admin`.

## Health

```http
GET http://localhost:3000/health
```

A healthy local response looks like `{ "status": "ok", "redis": "ok" }`. If Redis is unset, `redis` is `"disabled"`. If Redis is configured but down, `redis` is `"unavailable"` and money flows still work.

## Tests

```bash
npm test
```

Tests reset the local database. After they finish, restore the seeded users:

```bash
npm run db:seed
```
