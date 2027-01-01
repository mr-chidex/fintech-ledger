import { Prisma, TransferStatus } from "../../generated/prisma/client";
import { AppError } from "../../errors/app-error";
import { assertAccountCanMoveMoney } from "../../lib/account-status";
import { sha256 } from "../../lib/hash";
import { formatMinor, parseAmountToMinor } from "../../lib/money";
import { prisma } from "../../lib/prisma";

export type CreateTransferInput = {
  userId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: string;
  idempotencyKey: string;
};

type TransferResponse = {
  transfer: {
    id: string;
    fromAccountId: string;
    toAccountId: string;
    amount: string;
    amountMinor: string;
    currency: string;
    status: TransferStatus;
    createdAt: Date;
    completedAt: Date | null;
  };
  message: string;
};

type StoredResult = {
  statusCode: number;
  body: Prisma.InputJsonValue;
};

function requestHash(input: CreateTransferInput): string {
  return sha256(
    JSON.stringify({
      fromAccountId: input.fromAccountId,
      toAccountId: input.toAccountId,
      amount: input.amount,
    })
  );
}

function serializeTransfer(transfer: {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountMinor: bigint;
  currency: string;
  status: TransferStatus;
  createdAt: Date;
  completedAt: Date | null;
}): TransferResponse["transfer"] {
  return {
    id: transfer.id,
    fromAccountId: transfer.fromAccountId,
    toAccountId: transfer.toAccountId,
    amount: formatMinor(transfer.amountMinor),
    amountMinor: transfer.amountMinor.toString(),
    currency: transfer.currency,
    status: transfer.status,
    createdAt: transfer.createdAt,
    completedAt: transfer.completedAt,
  };
}

async function replayExisting(
  userId: string,
  idempotencyKey: string,
  hash: string
): Promise<StoredResult | null> {
  const existing = await prisma.idempotencyKey.findUnique({
    where: { key: idempotencyKey },
  });

  if (!existing) {
    return null;
  }

  if (existing.userId !== userId || existing.requestHash !== hash) {
    throw new AppError(
      422,
      "IDEMPOTENCY_KEY_REUSED",
      "This X-Idempotency key was already used with a different request"
    );
  }

  return {
    statusCode: existing.responseStatus,
    body: existing.responseBody as StoredResult["body"],
  };
}

export const transferService = {
  async create(input: CreateTransferInput): Promise<StoredResult> {
    const amountMinor = parseAmountToMinor(input.amount);
    const hash = requestHash(input);

    const replay = await replayExisting(input.userId, input.idempotencyKey, hash);
    if (replay) {
      return replay;
    }

    try {
      return await prisma.$transaction(
        async (tx) => {
          const [firstAccountId, secondAccountId] = [input.fromAccountId, input.toAccountId].sort();
          await tx.$queryRaw`
            SELECT id
            FROM accounts
            WHERE id IN (${firstAccountId}::uuid, ${secondAccountId}::uuid)
            ORDER BY id
            FOR UPDATE
          `;

          const [fromAccount, toAccount] = await Promise.all([
            tx.account.findUnique({ where: { id: input.fromAccountId } }),
            tx.account.findUnique({ where: { id: input.toAccountId } }),
          ]);

          if (!fromAccount || fromAccount.userId !== input.userId) {
            throw new AppError(404, "ACCOUNT_NOT_FOUND", "Source account not found");
          }
          if (!toAccount) {
            throw new AppError(404, "ACCOUNT_NOT_FOUND", "Destination account not found");
          }
          assertAccountCanMoveMoney(fromAccount, "Both accounts must be active");
          assertAccountCanMoveMoney(toAccount, "Both accounts must be active");
          if (fromAccount.currency !== toAccount.currency) {
            throw new AppError(400, "CURRENCY_MISMATCH", "Accounts must use the same currency");
          }

          if (fromAccount.balanceMinor < amountMinor) {
            const failed = await tx.transfer.create({
              data: {
                fromAccountId: fromAccount.id,
                toAccountId: toAccount.id,
                amountMinor,
                currency: fromAccount.currency,
                status: "FAILED",
                idempotencyKey: input.idempotencyKey,
                failureReason: "INSUFFICIENT_BALANCE",
              },
            });

            const body = {
              error: {
                code: "INSUFFICIENT_BALANCE",
                message: "Insufficient balance",
              },
              transfer: serializeTransfer(failed),
            };

            await tx.idempotencyKey.create({
              data: {
                key: input.idempotencyKey,
                userId: input.userId,
                requestHash: hash,
                responseStatus: 400,
                responseBody: body,
              },
            });

            return { statusCode: 400, body };
          }

          const fromBalanceAfter = fromAccount.balanceMinor - amountMinor;
          const toBalanceAfter = toAccount.balanceMinor + amountMinor;

          await tx.account.update({
            where: { id: fromAccount.id },
            data: { balanceMinor: fromBalanceAfter },
          });
          await tx.account.update({
            where: { id: toAccount.id },
            data: { balanceMinor: toBalanceAfter },
          });

          const transfer = await tx.transfer.create({
            data: {
              fromAccountId: fromAccount.id,
              toAccountId: toAccount.id,
              amountMinor,
              currency: fromAccount.currency,
              status: "COMPLETED",
              idempotencyKey: input.idempotencyKey,
              completedAt: new Date(),
            },
          });

          await tx.ledgerEntry.createMany({
            data: [
              {
                transferId: transfer.id,
                accountId: fromAccount.id,
                direction: "DEBIT",
                amountMinor,
                balanceAfter: fromBalanceAfter,
              },
              {
                transferId: transfer.id,
                accountId: toAccount.id,
                direction: "CREDIT",
                amountMinor,
                balanceAfter: toBalanceAfter,
              },
            ],
          });

          const body: TransferResponse = {
            message: "Transfer successful",
            transfer: serializeTransfer(transfer),
          };

          await tx.idempotencyKey.create({
            data: {
              key: input.idempotencyKey,
              userId: input.userId,
              requestHash: hash,
              responseStatus: 201,
              responseBody: body,
            },
          });

          return { statusCode: 201, body };
        },
        {
          isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
          maxWait: 5000,
          timeout: 10000,
        }
      );
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const replayed = await replayExisting(input.userId, input.idempotencyKey, hash);
        if (replayed) {
          return replayed;
        }
        throw new AppError(409, "TRANSFER_IN_PROGRESS", "A transfer with this idempotency key is already in progress");
      }
      throw error;
    }
  },

  async listForUser(userId: string) {
    const transfers = await prisma.transfer.findMany({
      where: {
        OR: [{ fromAccount: { userId } }, { toAccount: { userId } }],
      },
      orderBy: { createdAt: "desc" },
      take: 100,
    });
    return transfers.map(serializeTransfer);
  },

  async getForUser(userId: string, transferId: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id: transferId },
      include: { fromAccount: true, toAccount: true },
    });

    if (
      !transfer ||
      (transfer.fromAccount.userId !== userId && transfer.toAccount.userId !== userId)
    ) {
      throw new AppError(404, "TRANSFER_NOT_FOUND", "Transfer not found");
    }

    return serializeTransfer(transfer);
  },
};
