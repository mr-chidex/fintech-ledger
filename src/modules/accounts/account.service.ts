import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";
import { serializeAccount } from "./account.serializer";

export const accountService = {
  async listForUser(userId: string) {
    const accounts = await prisma.account.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
    return accounts.map(serializeAccount);
  },

  async getForUser(userId: string, accountId: string) {
    const account = await prisma.account.findFirst({
      where: { id: accountId, userId },
    });
    if (!account) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
    }
    return serializeAccount(account);
  },

  async createForUser(userId: string, currency: string) {
    const account = await prisma.account.create({
      data: {
        userId,
        currency,
        balanceMinor: 0n,
      },
    });
    return serializeAccount(account);
  },

  async listLedger(userId: string, accountId: string) {
    await this.getForUser(userId, accountId);
    const entries = await prisma.ledgerEntry.findMany({
      where: { accountId },
      orderBy: { createdAt: "desc" },
      take: 100,
    });

    return entries.map((entry) => ({
      id: entry.id,
      transferId: entry.transferId,
      direction: entry.direction,
      amountMinor: entry.amountMinor.toString(),
      balanceAfterMinor: entry.balanceAfter.toString(),
      createdAt: entry.createdAt,
    }));
  },
};
