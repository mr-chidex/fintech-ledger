import { AppError } from "../../errors/app-error";
import { flutterwaveRequest } from "../../lib/flutterwave";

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
    const response = await flutterwaveRequest<Bank[]>("/banks/NG");
    return response.data.map((bank) => ({
      code: bank.code,
      name: bank.name,
    }));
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
