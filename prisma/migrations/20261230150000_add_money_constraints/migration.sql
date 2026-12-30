ALTER TABLE "accounts"
  ADD CONSTRAINT "accounts_balance_minor_non_negative"
  CHECK ("balance_minor" >= 0);

ALTER TABLE "transfers"
  ADD CONSTRAINT "transfers_amount_minor_positive"
  CHECK ("amount_minor" > 0);

ALTER TABLE "transfers"
  ADD CONSTRAINT "transfers_distinct_accounts"
  CHECK ("from_account_id" <> "to_account_id");

ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_amount_minor_positive"
  CHECK ("amount_minor" > 0);
