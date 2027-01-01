import { AppError } from "../../errors/app-error";
import { flutterwaveRequest } from "../../lib/flutterwave";
import { redisGet, redisSet } from "../../lib/redis";

const BANK_CACHE_KEY = "cache:banks:NG";
const BANK_CACHE_TTL_SECONDS = 60 * 60;

type Bank = {
  id: number;
  code: string;
  name: string;
};

type ResolvedAccount = {
  account_number: string;
  account_name: string;
};

export const bankService = {
  async listNigerianBanks() {
    const cached = await redisGet(BANK_CACHE_KEY);
    if (cached) {
      return JSON.parse(cached) as Array<{ code: string; name: string }>;
    }

    const response = await flutterwaveRequest<Bank[]>("/banks/NG");
    const banks = response.data.map((bank) => ({
      code: bank.code,
      name: bank.name,
    }));
    await redisSet(BANK_CACHE_KEY, JSON.stringify(banks), BANK_CACHE_TTL_SECONDS);
    return banks;
  },

  async resolveAccount(bankCode: string, accountNumber: string) {
    try {
      const response = await flutterwaveRequest<ResolvedAccount>("/accounts/resolve", {
        method: "POST",
        body: JSON.stringify({
          account_bank: bankCode,
          account_number: accountNumber,
        }),
      });

      return {
        bankCode,
        accountNumber: response.data.account_number,
        accountName: response.data.account_name,
      };
    } catch (error) {
      if (error instanceof AppError && error.code === "FLUTTERWAVE_ERROR") {
        throw new AppError(400, "ACCOUNT_RESOLVE_FAILED", "Could not resolve this bank account");
      }
      throw error;
    }
  },
};
