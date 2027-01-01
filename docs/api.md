# Customer API

Protected routes need:

```http
Authorization: Bearer YOUR_TOKEN
```

Errors use this shape:

```json
{
  "error": {
    "code": "ACCOUNT_FROZEN",
    "message": "This account is frozen",
    "requestId": "..."
  }
}
```

## Auth

| Method | Path | Body |
| --- | --- | --- |
| `POST` | `/auth/register` | `name`, `email`, `password` |
| `POST` | `/auth/login` | `email`, `password` |

Register returns `201`. Login returns a Bearer `token`. Customer tokens always have role `USER`.

## Accounts

| Method | Path | Notes |
| --- | --- | --- |
| `GET` | `/accounts` | Signed-in user's accounts |
| `POST` | `/accounts` | Optional `currency`, default `NGN` |
| `GET` | `/accounts/:id` | One owned account |
| `GET` | `/accounts/:id/ledger` | Ledger history for that account |

## Transfers

`POST /transfers` and the alias `POST /transfer` require `X-Idempotency`.

```http
POST http://localhost:3000/transfers
Authorization: Bearer ALICE_TOKEN
Content-Type: application/json
X-Idempotency: 7c9e6679-7425-40de-944b-e07fc1f90ae7
```

```json
{
  "fromAccountId": "FROM_ACCOUNT_ID",
  "toAccountId": "TO_ACCOUNT_ID",
  "amount": "10.50"
}
```

`amount` is a decimal string. `fromAccountId` and `toAccountId` must be different. A successful transfer returns `201`. Replaying the same `X-Idempotency` value returns the original result and leaves balances unchanged.

List history with `GET /transfers` and `GET /transfers/:id`. Both the sender and the recipient can read a transfer they took part in.

Example with seeded users:

1. `POST /auth/login` as `alice@example.com` / `Password123!` and copy `token`.
2. `GET /accounts` and copy Alice's `accounts[0].id`.
3. Repeat for Bob and copy his account id.
4. Send the transfer above.

## KYC and virtual account

A user needs verified KYC and a virtual account before deposits or withdrawals.

```http
POST http://localhost:3000/kyc
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
```

```json
{
  "idType": "BVN",
  "identifier": "22222223883"
}
```

`idType` is `BVN` or `NIN`. `identifier` must be 11 digits. Optional `phoneNumber` must be 11 digits starting with `0`. With Flutterwave test keys, BVN KYC must use `22222223883`.

The response includes `kyc.identifierLast4` and the virtual account number. The raw BVN or NIN is not stored or returned. `GET /kyc` returns the same profile. Fund the wallet by sending NGN to `virtualAccount.accountNumber`.

## Deposits

Sandbox funding, test keys only:

```http
POST http://localhost:3000/deposits/simulate
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
```

```json
{
  "amount": "50.00"
}
```

If you already have a Flutterwave transaction id:

```http
POST http://localhost:3000/deposits/verify
```

```json
{
  "transactionId": 9001001
}
```

The API verifies the payment with Flutterwave before crediting. Replaying the same payment returns the original deposit. Read history with `GET /deposits` and `GET /deposits/:id`.

## Withdrawals

1. `GET /banks`
2. `POST /banks/resolve` with `{ "bankCode": "044", "accountNumber": "0690000032" }`
3. `POST /withdrawal-accounts` with the same body
4. `GET /withdrawal-accounts`

Then create the payout:

```http
POST http://localhost:3000/withdrawals
Authorization: Bearer YOUR_TOKEN
Content-Type: application/json
X-Idempotency: withdraw-7c9e6679-7425-40de-944b-e07fc1f90ae7
```

```json
{
  "withdrawalAccountId": "WITHDRAWAL_ACCOUNT_ID",
  "amount": "100.00"
}
```

The minimum withdrawal is `100.00` NGN. The ledger is debited when the payout is created. A successful Flutterwave payout returns `201` and `COMPLETED`. A still-pending payout returns `202` and `PENDING`. If Flutterwave fails the payout, the API restores the balance and marks the withdrawal `FAILED`.

Check status with `GET /withdrawals/:id`. If it is still pending, `POST /withdrawals/:id/refresh` asks Flutterwave for the latest transfer status. List history with `GET /withdrawals`.

## Webhooks

```text
POST https://YOUR_PUBLIC_HOST/webhooks/flutterwave
```

Each request must send `FLUTTERWAVE_WEBHOOK_HASH` in the `verif-hash` header. The API verifies the payment or payout with Flutterwave before changing the ledger. A repeated event returns `duplicate: true`. A missing or wrong `verif-hash` returns `401`.

Locally, Flutterwave cannot reach `localhost`. Use `POST /deposits/verify` or `POST /withdrawals/:id/refresh`, or expose the API with a public HTTPS tunnel.

## Frozen accounts

Transfers, deposits, and withdrawals on a `FROZEN` account return `409` with code `ACCOUNT_FROZEN`.

## Read endpoints

All of these require a customer Bearer token and return only the signed-in user's records:

- `GET /accounts`, `GET /accounts/:id`, `GET /accounts/:id/ledger`
- `GET /kyc`
- `GET /deposits`, `GET /deposits/:id`
- `GET /withdrawal-accounts`
- `GET /withdrawals`, `GET /withdrawals/:id`
- `GET /transfers`, `GET /transfers/:id`
