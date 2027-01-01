import { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../errors/app-error";
import { formatMinor, serializeMinor } from "../../lib/money";
import { prisma } from "../../lib/prisma";
import { isRedisConfigured, isRedisReady } from "../../lib/redis";
import { serializeAccount } from "../accounts/account.serializer";
import {
  AdminListQuery,
  dateRange,
  paginationMeta,
  skipTake,
} from "./admin.validator";

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function startOfUtcDay(date = new Date()) {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}

function serializeUser(user: {
  id: string;
  email: string;
  name: string;
  role: string;
  createdAt: Date;
  updatedAt: Date;
}) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    createdAt: user.createdAt,
    updatedAt: user.updatedAt,
  };
}

function serializeKyc(profile: {
  id: string;
  userId: string;
  idType: string;
  identifierLast4: string;
  status: string;
  verifiedAt: Date | null;
  failureReason: string | null;
  createdAt: Date;
  updatedAt: Date;
} | null) {
  if (!profile) {
    return null;
  }
  return {
    id: profile.id,
    userId: profile.userId,
    idType: profile.idType,
    identifierLast4: profile.identifierLast4,
    status: profile.status,
    verifiedAt: profile.verifiedAt,
    failureReason: profile.failureReason,
    createdAt: profile.createdAt,
    updatedAt: profile.updatedAt,
  };
}

function serializeLedgerEntry(entry: {
  id: string;
  transferId: string | null;
  externalTransactionId: string | null;
  accountId: string;
  direction: string;
  amountMinor: bigint;
  balanceAfter: bigint;
  createdAt: Date;
}) {
  return {
    id: entry.id,
    transferId: entry.transferId,
    externalTransactionId: entry.externalTransactionId,
    accountId: entry.accountId,
    direction: entry.direction,
    amount: formatMinor(entry.amountMinor),
    amountMinor: serializeMinor(entry.amountMinor),
    balanceAfter: formatMinor(entry.balanceAfter),
    balanceAfterMinor: serializeMinor(entry.balanceAfter),
    createdAt: entry.createdAt,
  };
}

async function requireUser(userId: string) {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) {
    throw new AppError(404, "USER_NOT_FOUND", "User not found");
  }
  return user;
}

export const adminReadService = {
  async overview() {
    const today = startOfUtcDay();
    await prisma.$queryRaw`SELECT 1`;

    const [
      users,
      accounts,
      balance,
      depositsToday,
      withdrawalsToday,
      transfersToday,
      pendingWithdrawals,
      failedKyc,
      failedWebhooks,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.account.count(),
      prisma.account.aggregate({ _sum: { balanceMinor: true } }),
      prisma.externalTransaction.count({
        where: { type: "DEPOSIT", createdAt: { gte: today } },
      }),
      prisma.externalTransaction.count({
        where: { type: "WITHDRAWAL", createdAt: { gte: today } },
      }),
      prisma.transfer.count({ where: { createdAt: { gte: today } } }),
      prisma.externalTransaction.count({
        where: { type: "WITHDRAWAL", status: "PENDING" },
      }),
      prisma.kycProfile.count({ where: { status: "FAILED" } }),
      prisma.webhookEvent.count({ where: { status: "FAILED" } }),
    ]);

    const totalBalanceMinor = balance._sum.balanceMinor ?? 0n;
    const redis = !isRedisConfigured()
      ? "disabled"
      : isRedisReady()
        ? "ok"
        : "unavailable";

    return {
      users,
      accounts,
      totalBalance: formatMinor(totalBalanceMinor),
      totalBalanceMinor: serializeMinor(totalBalanceMinor),
      currency: "NGN",
      today: {
        deposits: depositsToday,
        withdrawals: withdrawalsToday,
        transfers: transfersToday,
      },
      pendingWithdrawals,
      failedKyc,
      failedWebhooks,
      health: { status: "ok", redis },
    };
  },

  async listUsers(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const filters: Prisma.UserWhereInput[] = [];
    if (query.type === "USER" || query.type === "ADMIN") {
      filters.push({ role: query.type });
    }
    if (query.status) {
      filters.push({
        OR: [
          { kycProfile: { status: query.status as Prisma.EnumKycStatusFilter["equals"] } },
          { accounts: { some: { status: query.status as Prisma.EnumAccountStatusFilter["equals"] } } },
        ],
      });
    }
    if (createdAt) {
      filters.push({ createdAt });
    }
    if (query.search) {
      filters.push({
        OR: [
          { email: { contains: query.search, mode: "insensitive" } },
          { name: { contains: query.search, mode: "insensitive" } },
          ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }] : []),
        ],
      });
    }
    const where: Prisma.UserWhereInput = filters.length > 0 ? { AND: filters } : {};

    const [total, users] = await Promise.all([
      prisma.user.count({ where }),
      prisma.user.findMany({
        where,
        include: {
          kycProfile: true,
          accounts: { where: { currency: "NGN" }, take: 1 },
        },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      users: users.map((user) => ({
        ...serializeUser(user),
        kycStatus: user.kycProfile?.status ?? null,
        accountStatus: user.accounts[0]?.status ?? null,
        balance: user.accounts[0] ? formatMinor(user.accounts[0].balanceMinor) : "0.00",
      })),
      pagination: paginationMeta(query, total),
    };
  },

  async getUser(userId: string) {
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        kycProfile: true,
        virtualAccount: true,
        accounts: { where: { currency: "NGN" }, take: 1 },
      },
    });
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    return {
      ...serializeUser(user),
      kyc: serializeKyc(user.kycProfile),
      virtualAccount: user.virtualAccount
        ? {
            id: user.virtualAccount.id,
            accountNumber: user.virtualAccount.accountNumber,
            bankName: user.virtualAccount.bankName,
            bankCode: user.virtualAccount.bankCode,
            currency: user.virtualAccount.currency,
            status: user.virtualAccount.status,
            ledgerAccountId: user.virtualAccount.accountId,
          }
        : null,
      account: user.accounts[0] ? serializeAccount(user.accounts[0]) : null,
    };
  },

  async listUserAccounts(userId: string) {
    await requireUser(userId);
    const accounts = await prisma.account.findMany({
      where: { userId },
      orderBy: { createdAt: "asc" },
    });
    return accounts.map(serializeAccount);
  },

  async getUserKyc(userId: string) {
    await requireUser(userId);
    const [kyc, virtualAccount] = await Promise.all([
      prisma.kycProfile.findUnique({ where: { userId } }),
      prisma.virtualAccount.findUnique({ where: { userId } }),
    ]);
    return {
      kyc: serializeKyc(kyc),
      virtualAccount: virtualAccount
        ? {
            id: virtualAccount.id,
            accountNumber: virtualAccount.accountNumber,
            bankName: virtualAccount.bankName,
            bankCode: virtualAccount.bankCode,
            currency: virtualAccount.currency,
            status: virtualAccount.status,
            ledgerAccountId: virtualAccount.accountId,
          }
        : null,
    };
  },

  async listUserTransactions(userId: string, query: AdminListQuery) {
    await requireUser(userId);
    const createdAt = dateRange(query);
    const includeTransfers = !query.type || query.type === "TRANSFER";
    const includeDeposits = !query.type || query.type === "DEPOSIT";
    const includeWithdrawals = !query.type || query.type === "WITHDRAWAL";

    const [transfers, externals] = await Promise.all([
      includeTransfers
        ? prisma.transfer.findMany({
            where: {
              OR: [{ fromAccount: { userId } }, { toAccount: { userId } }],
              ...(query.status ? { status: query.status as Prisma.EnumTransferStatusFilter["equals"] } : {}),
              ...(createdAt ? { createdAt } : {}),
            },
          })
        : Promise.resolve([]),
      includeDeposits || includeWithdrawals
        ? prisma.externalTransaction.findMany({
            where: {
              userId,
              ...(query.type === "DEPOSIT" || query.type === "WITHDRAWAL"
                ? { type: query.type }
                : { type: { in: ["DEPOSIT", "WITHDRAWAL"] } }),
              ...(query.status
                ? { status: query.status as Prisma.EnumExternalTransactionStatusFilter["equals"] }
                : {}),
              ...(createdAt ? { createdAt } : {}),
            },
          })
        : Promise.resolve([]),
    ]);

    const transactions = [
      ...transfers.map((transfer) => ({
        id: transfer.id,
        type: "TRANSFER" as const,
        amount: formatMinor(transfer.amountMinor),
        amountMinor: serializeMinor(transfer.amountMinor),
        currency: transfer.currency,
        status: transfer.status,
        createdAt: transfer.createdAt,
        completedAt: transfer.completedAt,
      })),
      ...externals.map((item) => ({
        id: item.id,
        type: item.type,
        amount: formatMinor(item.amountMinor),
        amountMinor: serializeMinor(item.amountMinor),
        currency: item.currency,
        status: item.status,
        createdAt: item.createdAt,
        completedAt: item.completedAt,
      })),
    ].sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());

    const total = transactions.length;
    const paged = transactions.slice(
      (query.page - 1) * query.limit,
      query.page * query.limit
    );

    return {
      transactions: paged,
      pagination: paginationMeta(query, total),
    };
  },

  async listAccounts(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.AccountWhereInput = {
      ...(query.status
        ? { status: query.status as Prisma.EnumAccountStatusFilter["equals"] }
        : {}),
      ...(query.type ? { currency: query.type } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search)
                ? [{ id: query.search }, { userId: query.search }]
                : []),
              { user: { email: { contains: query.search, mode: "insensitive" } } },
              { user: { name: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, accounts] = await Promise.all([
      prisma.account.count({ where }),
      prisma.account.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      accounts: accounts.map((account) => ({
        ...serializeAccount(account),
        user: serializeUser(account.user),
      })),
      pagination: paginationMeta(query, total),
    };
  },

  async getAccount(accountId: string) {
    const account = await prisma.account.findUnique({
      where: { id: accountId },
      include: { user: true },
    });
    if (!account) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
    }
    return {
      ...serializeAccount(account),
      user: serializeUser(account.user),
    };
  },

  async listAccountLedger(accountId: string, query: AdminListQuery) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
    }

    const createdAt = dateRange(query);
    const where: Prisma.LedgerEntryWhereInput = {
      accountId,
      ...(query.type === "DEBIT" || query.type === "CREDIT" ? { direction: query.type } : {}),
      ...(createdAt ? { createdAt } : {}),
    };

    const [total, entries] = await Promise.all([
      prisma.ledgerEntry.count({ where }),
      prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      entries: entries.map(serializeLedgerEntry),
      pagination: paginationMeta(query, total),
    };
  },
};
