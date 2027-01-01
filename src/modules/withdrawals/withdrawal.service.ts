import { Prisma } from "../../generated/prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { assertAccountCanMoveMoney } from "../../lib/account-status";
import { flutterwaveRequest } from "../../lib/flutterwave";
import { withLock } from "../../lib/lock";
import { formatMinor, parseAmountToMinor, serializeMinor } from "../../lib/money";
import { prisma } from "../../lib/prisma";

const MIN_WITHDRAWAL_MINOR = 100_00n;

type FlutterwaveTransfer = {
  id: number;
  status: string;
  complete_message?: string;
  reference?: string;
};

function serializeWithdrawal(withdrawal: {
  id: string;
  amountMinor: bigint;
  currency: string;
  status: string;
  providerReference: string | null;
  failureReason: string | null;
  withdrawalBankAccountId: string | null;
  createdAt: Date;
  completedAt: Date | null;
}) {
  return {
    id: withdrawal.id,
    amount: formatMinor(withdrawal.amountMinor),
    amountMinor: serializeMinor(withdrawal.amountMinor),
    currency: withdrawal.currency,
    status: withdrawal.status,
    providerReference: withdrawal.providerReference,
    failureReason: withdrawal.failureReason,
    withdrawalAccountId: withdrawal.withdrawalBankAccountId,
    createdAt: withdrawal.createdAt,
    completedAt: withdrawal.completedAt,
  };
}

function payoutReference(withdrawalId: string): string {
  const base = `wd_${withdrawalId}`;
  return env.flutterwave.secretKey.startsWith("FLWSECK_TEST-")
    ? `${base}_PMCKDU_1`
    : base;
}

async function reverseFailedWithdrawal(
  withdrawalId: string,
  reason: string
) {
  return prisma.$transaction(async (tx) => {
    const withdrawal = await tx.externalTransaction.findUniqueOrThrow({
      where: { id: withdrawalId },
    });
    if (withdrawal.status !== "PENDING") {
      return withdrawal;
    }

    await tx.$queryRaw`
      SELECT id
      FROM accounts
      WHERE id = ${withdrawal.accountId}::uuid
      FOR UPDATE
    `;

    const account = await tx.account.findUniqueOrThrow({
      where: { id: withdrawal.accountId },
    });
    const balanceAfter = account.balanceMinor + withdrawal.amountMinor;

    await tx.account.update({
      where: { id: account.id },
      data: { balanceMinor: balanceAfter },
    });

    await tx.ledgerEntry.create({
      data: {
        externalTransactionId: withdrawal.id,
        accountId: account.id,
        direction: "CREDIT",
        amountMinor: withdrawal.amountMinor,
        balanceAfter,
      },
    });

    return tx.externalTransaction.update({
      where: { id: withdrawal.id },
      data: {
        status: "FAILED",
        failureReason: reason,
        completedAt: new Date(),
      },
    });
  });
}

async function markCompleted(withdrawalId: string) {
  return prisma.externalTransaction.update({
    where: { id: withdrawalId },
    data: {
      status: "COMPLETED",
      completedAt: new Date(),
      failureReason: null,
    },
  });
}

async function findWithdrawalForProvider(transferId: number, reference?: string) {
  const byProviderId = await prisma.externalTransaction.findFirst({
    where: { type: "WITHDRAWAL", providerReference: String(transferId) },
  });
  if (byProviderId) {
    return byProviderId;
  }

  const withdrawalId = withdrawalIdFromReference(reference);
  if (!withdrawalId) {
    return null;
  }

  return prisma.externalTransaction.findFirst({
    where: { id: withdrawalId, type: "WITHDRAWAL" },
  });
}

function withdrawalIdFromReference(reference?: string): string | null {
  if (!reference) {
    return null;
  }
  const match = /^wd_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})(?:_PMCKDU_\d+)?$/i.exec(
    reference
  );
  return match?.[1] ?? null;
}

async function applyProviderStatus(withdrawalId: string, transfer: FlutterwaveTransfer) {
  const status = transfer.status.toUpperCase();
  if (status === "SUCCESSFUL") {
    return markCompleted(withdrawalId);
  }
  if (status === "FAILED") {
    return reverseFailedWithdrawal(
      withdrawalId,
      transfer.complete_message || "Flutterwave payout failed"
    );
  }
  return prisma.externalTransaction.update({
    where: { id: withdrawalId },
    data: { providerReference: String(transfer.id) },
  });
}

async function createWithdrawalUnlocked(input: {
  userId: string;
  withdrawalAccountId: string;
  amount: string;
  idempotencyKey: string;
}) {
    const amountMinor = parseAmountToMinor(input.amount);
    if (amountMinor < MIN_WITHDRAWAL_MINOR) {
      throw new AppError(400, "AMOUNT_BELOW_MINIMUM", "Minimum withdrawal is 100.00 NGN");
    }

    const existing = await prisma.externalTransaction.findUnique({
      where: { idempotencyKey: input.idempotencyKey },
    });
    if (existing) {
      if (
        existing.userId !== input.userId ||
        existing.withdrawalBankAccountId !== input.withdrawalAccountId ||
        existing.amountMinor !== amountMinor
      ) {
        throw new AppError(
          422,
          "IDEMPOTENCY_KEY_REUSED",
          "This X-Idempotency key was already used with a different request"
        );
      }
      return serializeWithdrawal(existing);
    }

    const kyc = await prisma.kycProfile.findUnique({ where: { userId: input.userId } });
    if (!kyc || kyc.status !== "VERIFIED") {
      throw new AppError(409, "KYC_REQUIRED", "Complete KYC before withdrawing");
    }

    const destination = await prisma.withdrawalBankAccount.findFirst({
      where: { id: input.withdrawalAccountId, userId: input.userId },
    });
    if (!destination) {
      throw new AppError(404, "WITHDRAWAL_ACCOUNT_NOT_FOUND", "Withdrawal bank account not found");
    }

    const account = await prisma.account.findUnique({
      where: { userId_currency: { userId: input.userId, currency: "NGN" } },
    });
    if (!account) {
      throw new AppError(409, "ACCOUNT_NOT_ACTIVE", "NGN ledger account must be active");
    }
    assertAccountCanMoveMoney(account, "NGN ledger account must be active");

    let withdrawal;
    try {
      withdrawal = await prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id
          FROM accounts
          WHERE id = ${account.id}::uuid
          FOR UPDATE
        `;

        const locked = await tx.account.findUniqueOrThrow({ where: { id: account.id } });
        assertAccountCanMoveMoney(locked, "NGN ledger account must be active");
        if (locked.balanceMinor < amountMinor) {
          throw new AppError(400, "INSUFFICIENT_BALANCE", "Insufficient balance");
        }

        const balanceAfter = locked.balanceMinor - amountMinor;
        await tx.account.update({
          where: { id: locked.id },
          data: { balanceMinor: balanceAfter },
        });

        const created = await tx.externalTransaction.create({
          data: {
            userId: input.userId,
            accountId: locked.id,
            type: "WITHDRAWAL",
            amountMinor,
            currency: "NGN",
            status: "PENDING",
            idempotencyKey: input.idempotencyKey,
            withdrawalBankAccountId: destination.id,
          },
        });

        await tx.ledgerEntry.create({
          data: {
            externalTransactionId: created.id,
            accountId: locked.id,
            direction: "DEBIT",
            amountMinor,
            balanceAfter,
          },
        });

        return created;
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replayed = await prisma.externalTransaction.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
        });
        if (replayed) {
          return serializeWithdrawal(replayed);
        }
      }
      throw error;
    }

    let initiated: FlutterwaveTransfer;
    try {
      const response = await flutterwaveRequest<FlutterwaveTransfer>("/transfers", {
        method: "POST",
        body: JSON.stringify({
          account_bank: destination.bankCode,
          account_number: destination.accountNumber,
          amount: Number(formatMinor(amountMinor)),
          currency: "NGN",
          reference: payoutReference(withdrawal.id),
          narration: "Wallet withdrawal",
          beneficiary_name: destination.accountName,
        }),
      });
      initiated = response.data;
    } catch (error) {
      const reason = error instanceof AppError ? error.message : "Flutterwave payout failed";
      await reverseFailedWithdrawal(withdrawal.id, reason);
      throw error;
    }

    await prisma.externalTransaction.update({
      where: { id: withdrawal.id },
      data: { providerReference: String(initiated.id) },
    });

    const updated = await applyProviderStatus(withdrawal.id, initiated);
    return serializeWithdrawal(updated);
}

async function refreshWithdrawal(withdrawal: {
  id: string;
  status: string;
  providerReference: string | null;
  amountMinor: bigint;
  currency: string;
  failureReason: string | null;
  withdrawalBankAccountId: string | null;
  createdAt: Date;
  completedAt: Date | null;
}) {
  if (withdrawal.status !== "PENDING" || !withdrawal.providerReference) {
    return serializeWithdrawal(withdrawal);
  }

  const transfer = await flutterwaveRequest<FlutterwaveTransfer>(
    `/transfers/${withdrawal.providerReference}`
  );
  const updated = await applyProviderStatus(withdrawal.id, transfer.data);
  return serializeWithdrawal(updated);
}

export const withdrawalService = {
  async create(input: {
    userId: string;
    withdrawalAccountId: string;
    amount: string;
    idempotencyKey: string;
  }) {
    return withLock(`lock:withdrawal:${input.userId}`, 20_000, () =>
      createWithdrawalUnlocked(input)
    );
  },

  async refresh(userId: string, withdrawalId: string) {
    const withdrawal = await prisma.externalTransaction.findFirst({
      where: { id: withdrawalId, userId, type: "WITHDRAWAL" },
    });
    if (!withdrawal) {
      throw new AppError(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal not found");
    }
    return refreshWithdrawal(withdrawal);
  },

  async refreshById(withdrawalId: string) {
    const withdrawal = await prisma.externalTransaction.findFirst({
      where: { id: withdrawalId, type: "WITHDRAWAL" },
    });
    if (!withdrawal) {
      throw new AppError(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal not found");
    }
    return refreshWithdrawal(withdrawal);
  },

  async finalizeFromProvider(transferId: number, reference?: string) {
    const withdrawal = await findWithdrawalForProvider(transferId, reference);
    if (!withdrawal) {
      return null;
    }

    if (!withdrawal.providerReference) {
      await prisma.externalTransaction.update({
        where: { id: withdrawal.id },
        data: { providerReference: String(transferId) },
      });
    }

    if (withdrawal.status !== "PENDING") {
      return serializeWithdrawal(withdrawal);
    }

    const transfer = await flutterwaveRequest<FlutterwaveTransfer>(
      `/transfers/${transferId}`
    );
    const updated = await applyProviderStatus(withdrawal.id, transfer.data);
    return serializeWithdrawal(updated);
  },

  async listForUser(userId: string) {
    const withdrawals = await prisma.externalTransaction.findMany({
      where: { userId, type: "WITHDRAWAL" },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return withdrawals.map(serializeWithdrawal);
  },

  async getForUser(userId: string, withdrawalId: string) {
    const withdrawal = await prisma.externalTransaction.findFirst({
      where: { id: withdrawalId, userId, type: "WITHDRAWAL" },
    });
    if (!withdrawal) {
      throw new AppError(404, "WITHDRAWAL_NOT_FOUND", "Withdrawal not found");
    }
    return serializeWithdrawal(withdrawal);
  },
};
