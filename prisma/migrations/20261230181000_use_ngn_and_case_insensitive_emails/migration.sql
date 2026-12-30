-- Store emails in lowercase and treat them as unique regardless of case.
UPDATE "users"
SET "email" = LOWER("email")
WHERE "email" <> LOWER("email");

CREATE UNIQUE INDEX "users_email_lower_key" ON "users" (LOWER("email"));

-- Switch existing ledger data from USD to NGN.
UPDATE "accounts"
SET "currency" = 'NGN'
WHERE "currency" = 'USD';

UPDATE "transfers"
SET "currency" = 'NGN'
WHERE "currency" = 'USD';
