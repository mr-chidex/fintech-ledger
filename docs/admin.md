# Admin API

Admin routes are for operations. They inspect records and run recovery actions. Balances change only through ledger entries.

Local seeded admin:

- Email: `admin@example.com`
- Password: `Password123!`

Change this password before shared or production use.

## Auth

```http
POST http://localhost:3000/admin/auth/login
Content-Type: application/json
```

```json
{
  "email": "admin@example.com",
  "password": "Password123!"
}
```

Copy `token` from the response. Then call:

```http
GET http://localhost:3000/admin/auth/me
Authorization: Bearer ADMIN_TOKEN
```

Rules:

- `POST /admin/auth/login` is the only public admin route. It writes an `ADMIN_LOGIN` audit row.
- Every other `/admin` route requires `Authorization: Bearer ADMIN_TOKEN`.
- A normal user token, or an admin who signed in through `POST /auth/login`, receives `403 FORBIDDEN`.
- KYC reads return `identifierLast4` only.

## List filters

List endpoints accept the same query parameters:

| Parameter | Default | Notes |
| --- | --- | --- |
| `page` | `1` | 1-based |
| `limit` | `20` | Maximum `100` |
| `search` | | Free-text or UUID, depending on the resource |
| `status` | | Resource status, except audit logs where it filters `targetType` |
| `type` | | Resource-specific, see the table below |
| `from` | | Inclusive ISO date |
| `to` | | Inclusive ISO date |

List responses include:

```json
{
  "pagination": {
    "page": 1,
    "limit": 20,
    "total": 3,
    "totalPages": 1
  }
}
```

### Filter meanings

| Endpoint | `search` | `status` | `type` |
| --- | --- | --- | --- |
| `GET /admin/users` | Email, name, or user id | KYC status or account status | `USER` or `ADMIN` |
| `GET /admin/users/:id/transactions` | — | Transfer, deposit, or withdrawal status | `TRANSFER`, `DEPOSIT`, or `WITHDRAWAL` |
| `GET /admin/users/:id/audit-logs` | Actor email, ids, or target type | Target type | Audit action |
| `GET /admin/accounts` | User email, name, account id, or user id | `ACTIVE`, `FROZEN`, `CLOSED` | Currency, usually `NGN` |
| `GET /admin/accounts/:id/ledger` | | | `DEBIT` or `CREDIT` |
| `GET /admin/transfers` | User email, transfer id, or account id | `COMPLETED` or `FAILED` | |
| `GET /admin/deposits` | User email, deposit id, user id, or provider reference | `PENDING`, `COMPLETED`, `FAILED` | |
| `GET /admin/withdrawals` | User email, withdrawal id, user id, or provider reference | `PENDING`, `COMPLETED`, `FAILED` | |
| `GET /admin/kyc` | Email, last four digits, KYC id, or user id | `PENDING`, `VERIFIED`, `FAILED` | `BVN` or `NIN` |
| `GET /admin/virtual-accounts` | Email, account number, id, or user id | `ACTIVE` or `INACTIVE` | |
| `GET /admin/withdrawal-accounts` | Email, account number, account name, id, or user id | | |
| `GET /admin/webhooks` | Event id, event type, or webhook id | `RECEIVED`, `PROCESSED`, `IGNORED`, `FAILED` | Event type, such as `charge.completed` |
| `GET /admin/audit-logs` | Actor email, ids, or target type | Target type | `ADMIN_LOGIN`, `ACCOUNT_FREEZE`, `ACCOUNT_UNFREEZE`, `WITHDRAWAL_REFRESH`, `WEBHOOK_RETRY` |

## Endpoints

### Overview and users

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/overview` | User and account counts, total NGN balance, today's activity, pending withdrawals, failed KYC, failed webhooks, health |
| `GET` | `/admin/users` | Paginated users |
| `GET` | `/admin/users/:id` | User detail with KYC last-four and NGN account |
| `GET` | `/admin/users/:id/accounts` | That user's accounts |
| `GET` | `/admin/users/:id/kyc` | KYC profile and virtual account |
| `GET` | `/admin/users/:id/transactions` | Combined transfer, deposit, and withdrawal history |
| `GET` | `/admin/users/:id/audit-logs` | Admin actions performed by or targeting that user and related records |

### Accounts and ledger

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/accounts` | Paginated accounts |
| `GET` | `/admin/accounts/:id` | Account detail |
| `GET` | `/admin/accounts/:id/ledger` | Ledger entries |
| `POST` | `/admin/accounts/:id/freeze` | Set status to `FROZEN` |
| `POST` | `/admin/accounts/:id/unfreeze` | Set status to `ACTIVE` |

Freeze and unfreeze accept an optional JSON body:

```json
{
  "reason": "manual review"
}
```

Closed accounts return `409 ACCOUNT_NOT_ACTIVE`. Each successful call writes `ACCOUNT_FREEZE` or `ACCOUNT_UNFREEZE`.

Example:

```http
POST http://localhost:3000/admin/accounts/ACCOUNT_ID/freeze
Authorization: Bearer ADMIN_TOKEN
Content-Type: application/json
```

```json
{
  "reason": "manual review"
}
```

While frozen, customer transfers, deposits, and withdrawals return `409 ACCOUNT_FROZEN`. Unfreeze restores money movement.

### Money movement and related records

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/transfers` | Paginated transfers |
| `GET` | `/admin/transfers/:id` | Transfer detail with sender and recipient |
| `GET` | `/admin/deposits` | Paginated deposits |
| `GET` | `/admin/deposits/:id` | Deposit detail |
| `GET` | `/admin/withdrawals` | Paginated withdrawals |
| `GET` | `/admin/withdrawals/:id` | Withdrawal detail |
| `POST` | `/admin/withdrawals/:id/refresh` | Ask Flutterwave for the latest payout status |
| `GET` | `/admin/kyc` | Paginated KYC profiles |
| `GET` | `/admin/kyc/:id` | KYC detail |
| `GET` | `/admin/virtual-accounts` | Paginated funding accounts |
| `GET` | `/admin/virtual-accounts/:id` | Virtual account detail |
| `GET` | `/admin/withdrawal-accounts` | Paginated payout destinations |
| `GET` | `/admin/withdrawal-accounts/:id` | Payout destination detail |

Admin payout refresh looks up the withdrawal by id. It does not require the original customer's token. The call writes `WITHDRAWAL_REFRESH`.

### Webhooks and audit log

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/admin/webhooks` | Paginated webhook events, payload omitted |
| `GET` | `/admin/webhooks/:id` | Webhook detail, including stored payload |
| `POST` | `/admin/webhooks/:id/retry` | Reprocess a `FAILED` webhook |
| `GET` | `/admin/audit-logs` | Paginated admin action history |
| `GET` | `/admin/audit-logs/:id` | One audit row |

Webhook retry accepts only `FAILED` events. Any other status returns `409 WEBHOOK_NOT_RETRYABLE`. A successful retry writes `WEBHOOK_RETRY`.

## Audit actions

| Action | When it is written |
| --- | --- |
| `ADMIN_LOGIN` | Admin signs in |
| `ACCOUNT_FREEZE` | Admin freezes an account |
| `ACCOUNT_UNFREEZE` | Admin unfreezes an account |
| `WITHDRAWAL_REFRESH` | Admin refreshes a withdrawal |
| `WEBHOOK_RETRY` | Admin retries a failed webhook |

Customer activity stays on the user, account, transfer, deposit, and withdrawal records. Admin actions are recorded in the audit log.
