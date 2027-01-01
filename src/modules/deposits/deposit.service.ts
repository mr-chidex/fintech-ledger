import { Prisma } from "../../generated/prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { assertAccountCanMoveMoney } from "../../lib/account-status";
import { flutterwaveRequest } from "../../lib/flutterwave";
import { withLock } from "../../lib/lock";
import { formatMinor, parseAmountToMinor, serializeMinor } from "../../lib/money";
import { prisma } from "../../lib/prisma";

type VerifiedTransaction = {
  id: number;
  tx_ref: string;
  flw_ref: string;
  amount: number;
  currency: string;
  status: string;
  payment_type?: string;
  customer?: { email?: string };
};

type MockPayment = {
  id?: number;
  tx_ref?: string;
  flw_ref?: string;
};

function virtualAccountTxRef(userId: string): string {
  return `va_${userId}`;
}

function amountToMinor(amount: number): bigint {
  return parseAmountToMinor(amount.toFixed(2));
}

function serializeDeposit(deposit: {
  id: string;
  amountMinor: bigint;
  currency: string;
  status: string;
  providerReference: string | null;
  createdAt: Date;
  completedAt: Date | null;
}) {
  return {
    id: deposit.id,
    amount: formatMinor(deposit.amountMinor),
    amountMinor: serializeMinor(deposit.amountMinor),
    currency: deposit.currency,
    status: deposit.status,
    providerReference: deposit.providerReference,
    createdAt: deposit.createdAt,
    completedAt: deposit.completedAt,
  };
}

async function requireVirtualAccount(userId: string) {
  const virtualAccount = await prisma.virtualAccount.findUnique({
    where: { userId },
    include: { account: true },
  });

  if (!virtualAccount || virtualAccount.status !== "ACTIVE") {
    throw new AppError(409, "VIRTUAL_ACCOUNT_REQUIRED", "Complete KYC to get a funding account number");
  }
  if (virtualAccount.account.currency !== "NGN") {
    throw new AppError(409, "ACCOUNT_NOT_ACTIVE", "NGN ledger account must be active");
  }
  assertAccountCanMoveMoney(virtualAccount.account, "NGN ledger account must be active");

  return virtualAccount;
}

export async function creditVerifiedDeposit(transaction: VerifiedTransaction) {
  return withLock(`lock:deposit:${transaction.id}`, 15_000, () =>
    creditVerifiedDepositUnlocked(transaction)
  );
}

async function creditVerifiedDepositUnlocked(transaction: VerifiedTransaction) {
  if (transaction.status !== "successful") {
    throw new AppError(409, "PAYMENT_NOT_SUCCESSFUL", "Flutterwave has not confirmed this payment");
  }
  if (transaction.currency !== "NGN") {
    throw new AppError(400, "CURRENCY_MISMATCH", "Only NGN deposits can be credited");
  }

  const amountMinor = amountToMinor(transaction.amount);
  const providerReference = String(transaction.id);

  const existing = await prisma.externalTransaction.findUnique({
    where: { providerReference },
  });
  if (existing) {
    return serializeDeposit(existing);
  }

  const userIdFromRef = transaction.tx_ref.startsWith("va_")
    ? transaction.tx_ref.slice(3)
    : null;
  const customerEmail = transaction.customer?.email?.toLowerCase();

  const matchedAccount = await prisma.virtualAccount.findFirst({
    where: {
      OR: [
        ...(userIdFromRef ? [{ userId: userIdFromRef }] : []),
        ...(customerEmail ? [{ user: { email: customerEmail } }] : []),
      ],
    },
    include: { account: true },
  });

  if (!matchedAccount) {
    throw new AppError(404, "VIRTUAL_ACCOUNT_NOT_FOUND", "No virtual account matches this payment");
  }

  try {
    const deposit = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT id
        FROM accounts
        WHERE id = ${matchedAccount.accountId}::uuid
        FOR UPDATE
      `;

      const alreadyCredited = await tx.externalTransaction.findUnique({
        where: { providerReference },
      });
      if (alreadyCredited) {
        return alreadyCredited;
      }

      const account = await tx.account.findUniqueOrThrow({
        where: { id: matchedAccount.accountId },
      });
      assertAccountCanMoveMoney(account, "NGN ledger account must be active");
      const balanceAfter = account.balanceMinor + amountMinor;

      await tx.account.update({
        where: { id: account.id },
        data: { balanceMinor: balanceAfter },
      });

      const created = await tx.externalTransaction.create({
        data: {
          userId: matchedAccount.userId,
          accountId: account.id,
          type: "DEPOSIT",
          amountMinor,
          currency: "NGN",
          status: "COMPLETED",
          providerReference,
          virtualAccountId: matchedAccount.id,
          completedAt: new Date(),
        },
      });

      await tx.ledgerEntry.create({
        data: {
          externalTransactionId: created.id,
          accountId: account.id,
          direction: "CREDIT",
          amountMinor,
          balanceAfter,
        },
      });

      return created;
    });

    return serializeDeposit(deposit);
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      const replayed = await prisma.externalTransaction.findUnique({
        where: { providerReference },
      });
      if (replayed) {
        return serializeDeposit(replayed);
      }
    }
    throw error;
  }
}

export async function verifyFlutterwaveTransaction(transactionId: number) {
  const verified = await flutterwaveRequest<VerifiedTransaction>(
    `/transactions/${transactionId}/verify`
  );
  return verified.data;
}

export async function creditFromProviderTransactionId(transactionId: number) {
  const transaction = await verifyFlutterwaveTransaction(transactionId);
  return creditVerifiedDeposit(transaction);
}

export const depositService = {
  async listForUser(userId: string) {
    const deposits = await prisma.externalTransaction.findMany({
      where: { userId, type: "DEPOSIT" },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return deposits.map(serializeDeposit);
  },

  async getForUser(userId: string, depositId: string) {
    const deposit = await prisma.externalTransaction.findFirst({
      where: { id: depositId, userId, type: "DEPOSIT" },
    });
    if (!deposit) {
      throw new AppError(404, "DEPOSIT_NOT_FOUND", "Deposit not found");
    }
    return serializeDeposit(deposit);
  },

  async verifyAndCredit(userId: string, transactionId: number) {
    const virtualAccount = await requireVirtualAccount(userId);
    const transaction = await verifyFlutterwaveTransaction(transactionId);

    const belongsToUser =
      transaction.tx_ref === virtualAccountTxRef(userId) ||
      transaction.customer?.email?.toLowerCase() ===
        (await prisma.user.findUniqueOrThrow({ where: { id: userId } })).email;

    if (!belongsToUser) {
      throw new AppError(404, "DEPOSIT_NOT_FOUND", "This payment does not belong to your account");
    }

    return creditVerifiedDeposit(transaction);
  },

  async simulate(userId: string, amount: string) {
    if (!env.flutterwave.secretKey.startsWith("FLWSECK_TEST-")) {
      throw new AppError(403, "SANDBOX_ONLY", "Deposit simulation is available only with Flutterwave test keys");
    }

    const amountMinor = parseAmountToMinor(amount);
    const virtualAccount = await requireVirtualAccount(userId);

    const mock = await flutterwaveRequest<MockPayment>("/mock/pwbt", {
      method: "POST",
      body: JSON.stringify({
        flw_ref: virtualAccount.flwRef,
        amount: Number(formatMinor(amountMinor)),
        sender_name: "Test Sender",
        sender_account_number: "0690000031",
        sender_bank_code: "044",
      }),
    });

    if (!mock.data.id) {
      throw new AppError(502, "FLUTTERWAVE_ERROR", "Flutterwave mock funding did not return a transaction id");
    }

    return this.verifyAndCredit(userId, mock.data.id);
  },
};
