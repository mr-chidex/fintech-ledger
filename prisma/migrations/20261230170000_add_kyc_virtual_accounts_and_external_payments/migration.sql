-- CreateEnum
CREATE TYPE "KycIdType" AS ENUM ('BVN', 'NIN');

-- CreateEnum
CREATE TYPE "KycStatus" AS ENUM ('PENDING', 'VERIFIED', 'FAILED');

-- CreateEnum
CREATE TYPE "VirtualAccountStatus" AS ENUM ('ACTIVE', 'INACTIVE');

-- CreateEnum
CREATE TYPE "ExternalTransactionType" AS ENUM ('DEPOSIT', 'WITHDRAWAL');

-- CreateEnum
CREATE TYPE "ExternalTransactionStatus" AS ENUM ('PENDING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "WebhookEventStatus" AS ENUM ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED');

-- AlterTable
ALTER TABLE "ledger_entries" ADD COLUMN     "external_transaction_id" UUID,
ALTER COLUMN "transfer_id" DROP NOT NULL;

-- CreateTable
CREATE TABLE "kyc_profiles" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "id_type" "KycIdType" NOT NULL,
    "identifier_hash" TEXT NOT NULL,
    "identifier_last4" CHAR(4) NOT NULL,
    "status" "KycStatus" NOT NULL DEFAULT 'PENDING',
    "provider_ref" TEXT,
    "failure_reason" TEXT,
    "verified_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "kyc_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "virtual_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "account_number" TEXT NOT NULL,
    "bank_name" TEXT NOT NULL,
    "bank_code" TEXT,
    "provider_ref" TEXT NOT NULL,
    "currency" CHAR(3) NOT NULL DEFAULT 'NGN',
    "status" "VirtualAccountStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "virtual_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "withdrawal_bank_accounts" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "bank_code" TEXT NOT NULL,
    "bank_name" TEXT,
    "account_number" TEXT NOT NULL,
    "account_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "withdrawal_bank_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_transactions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "account_id" UUID NOT NULL,
    "type" "ExternalTransactionType" NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "status" "ExternalTransactionStatus" NOT NULL DEFAULT 'PENDING',
    "provider_reference" TEXT,
    "idempotency_key" TEXT,
    "virtual_account_id" UUID,
    "withdrawal_bank_account_id" UUID,
    "failure_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completed_at" TIMESTAMP(3),

    CONSTRAINT "external_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "webhook_events" (
    "id" UUID NOT NULL,
    "provider" TEXT NOT NULL DEFAULT 'flutterwave',
    "provider_event_id" TEXT NOT NULL,
    "event_type" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "status" "WebhookEventStatus" NOT NULL DEFAULT 'RECEIVED',
    "error_message" TEXT,
    "processed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "kyc_profiles_user_id_key" ON "kyc_profiles"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "kyc_profiles_id_type_identifier_hash_key" ON "kyc_profiles"("id_type", "identifier_hash");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_accounts_user_id_key" ON "virtual_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_accounts_account_id_key" ON "virtual_accounts"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_accounts_account_number_key" ON "virtual_accounts"("account_number");

-- CreateIndex
CREATE UNIQUE INDEX "virtual_accounts_provider_ref_key" ON "virtual_accounts"("provider_ref");

-- CreateIndex
CREATE INDEX "withdrawal_bank_accounts_user_id_idx" ON "withdrawal_bank_accounts"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "withdrawal_bank_accounts_user_id_bank_code_account_number_key" ON "withdrawal_bank_accounts"("user_id", "bank_code", "account_number");

-- CreateIndex
CREATE UNIQUE INDEX "external_transactions_provider_reference_key" ON "external_transactions"("provider_reference");

-- CreateIndex
CREATE UNIQUE INDEX "external_transactions_idempotency_key_key" ON "external_transactions"("idempotency_key");

-- CreateIndex
CREATE INDEX "external_transactions_user_id_created_at_idx" ON "external_transactions"("user_id", "created_at");

-- CreateIndex
CREATE INDEX "external_transactions_account_id_idx" ON "external_transactions"("account_id");

-- CreateIndex
CREATE INDEX "webhook_events_status_created_at_idx" ON "webhook_events"("status", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "webhook_events_provider_provider_event_id_key" ON "webhook_events"("provider", "provider_event_id");

-- CreateIndex
CREATE UNIQUE INDEX "accounts_user_id_currency_key" ON "accounts"("user_id", "currency");

-- CreateIndex
CREATE INDEX "ledger_entries_transfer_id_idx" ON "ledger_entries"("transfer_id");

-- CreateIndex
CREATE INDEX "ledger_entries_external_transaction_id_idx" ON "ledger_entries"("external_transaction_id");

-- AddForeignKey
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_external_transaction_id_fkey" FOREIGN KEY ("external_transaction_id") REFERENCES "external_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "kyc_profiles" ADD CONSTRAINT "kyc_profiles_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_accounts" ADD CONSTRAINT "virtual_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "virtual_accounts" ADD CONSTRAINT "virtual_accounts_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "withdrawal_bank_accounts" ADD CONSTRAINT "withdrawal_bank_accounts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_transactions" ADD CONSTRAINT "external_transactions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_transactions" ADD CONSTRAINT "external_transactions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_transactions" ADD CONSTRAINT "external_transactions_virtual_account_id_fkey" FOREIGN KEY ("virtual_account_id") REFERENCES "virtual_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_transactions" ADD CONSTRAINT "external_transactions_withdrawal_bank_account_id_fkey" FOREIGN KEY ("withdrawal_bank_account_id") REFERENCES "withdrawal_bank_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Ledger rows belong to either an internal transfer or an external bank movement.
ALTER TABLE "ledger_entries"
  ADD CONSTRAINT "ledger_entries_source_xor"
  CHECK (
    ("transfer_id" IS NOT NULL AND "external_transaction_id" IS NULL)
    OR
    ("transfer_id" IS NULL AND "external_transaction_id" IS NOT NULL)
  );

ALTER TABLE "external_transactions"
  ADD CONSTRAINT "external_transactions_amount_minor_positive"
  CHECK ("amount_minor" > 0);
