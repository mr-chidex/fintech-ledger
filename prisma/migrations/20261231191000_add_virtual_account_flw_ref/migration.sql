ALTER TABLE "virtual_accounts" ADD COLUMN "flw_ref" TEXT;

UPDATE "virtual_accounts"
SET "flw_ref" = "provider_ref"
WHERE "flw_ref" IS NULL;

ALTER TABLE "virtual_accounts" ALTER COLUMN "flw_ref" SET NOT NULL;

CREATE UNIQUE INDEX "virtual_accounts_flw_ref_key" ON "virtual_accounts"("flw_ref");
