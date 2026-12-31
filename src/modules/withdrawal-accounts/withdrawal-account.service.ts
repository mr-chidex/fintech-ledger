import { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";
import { bankService } from "../banks/bank.service";

function serialize(account: {
  id: string;
  bankCode: string;
  bankName: string | null;
  accountNumber: string;
  accountName: string;
  createdAt: Date;
}) {
  return {
    id: account.id,
    bankCode: account.bankCode,
    bankName: account.bankName,
    accountNumber: account.accountNumber,
    accountName: account.accountName,
    createdAt: account.createdAt,
  };
}

export const withdrawalAccountService = {
  async listForUser(userId: string) {
    const accounts = await prisma.withdrawalBankAccount.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
    });
    return accounts.map(serialize);
  },

  async saveForUser(userId: string, bankCode: string, accountNumber: string) {
    const resolved = await bankService.resolveAccount(bankCode, accountNumber);
    const banks = await bankService.listNigerianBanks();
    const bank = banks.find((item) => item.code === bankCode);

    try {
      const saved = await prisma.withdrawalBankAccount.create({
        data: {
          userId,
          bankCode,
          bankName: bank?.name ?? null,
          accountNumber: resolved.accountNumber,
          accountName: resolved.accountName,
        },
      });
      return serialize(saved);
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await prisma.withdrawalBankAccount.findUnique({
          where: {
            userId_bankCode_accountNumber: {
              userId,
              bankCode,
              accountNumber: resolved.accountNumber,
            },
          },
        });
        if (existing) {
          return serialize(existing);
        }
        throw new AppError(409, "WITHDRAWAL_ACCOUNT_EXISTS", "This bank account is already saved");
      }
      throw error;
    }
  },
};
