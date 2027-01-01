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

  async listTransfers(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.TransferWhereInput = {
      ...(query.status
        ? { status: query.status as Prisma.EnumTransferStatusFilter["equals"] }
        : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search)
                ? [
                    { id: query.search },
                    { fromAccountId: query.search },
                    { toAccountId: query.search },
                  ]
                : []),
              { fromAccount: { user: { email: { contains: query.search, mode: "insensitive" } } } },
              { toAccount: { user: { email: { contains: query.search, mode: "insensitive" } } } },
            ],
          }
        : {}),
    };

    const [total, transfers] = await Promise.all([
      prisma.transfer.count({ where }),
      prisma.transfer.findMany({
        where,
        include: {
          fromAccount: { include: { user: true } },
          toAccount: { include: { user: true } },
        },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      transfers: transfers.map(serializeAdminTransfer),
      pagination: paginationMeta(query, total),
    };
  },

  async getTransfer(transferId: string) {
    const transfer = await prisma.transfer.findUnique({
      where: { id: transferId },
      include: {
        fromAccount: { include: { user: true } },
        toAccount: { include: { user: true } },
      },
    });
    if (!transfer) {
      throw new AppError(404, "TRANSFER_NOT_FOUND", "Transfer not found");
    }
    return serializeAdminTransfer(transfer);
  },

  async listExternalTransactions(
    type: "DEPOSIT" | "WITHDRAWAL",
    query: AdminListQuery
  ) {
    const createdAt = dateRange(query);
    const where: Prisma.ExternalTransactionWhereInput = {
      type,
      ...(query.status
        ? { status: query.status as Prisma.EnumExternalTransactionStatusFilter["equals"] }
        : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }, { userId: query.search }] : []),
              { providerReference: { contains: query.search, mode: "insensitive" } },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, items] = await Promise.all([
      prisma.externalTransaction.count({ where }),
      prisma.externalTransaction.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      items: items.map((item) => serializeAdminExternal(item)),
      pagination: paginationMeta(query, total),
    };
  },

  async getExternalTransaction(type: "DEPOSIT" | "WITHDRAWAL", id: string) {
    const item = await prisma.externalTransaction.findFirst({
      where: { id, type },
      include: { user: true, withdrawalBankAccount: true },
    });
    if (!item) {
      throw new AppError(
        404,
        type === "DEPOSIT" ? "DEPOSIT_NOT_FOUND" : "WITHDRAWAL_NOT_FOUND",
        type === "DEPOSIT" ? "Deposit not found" : "Withdrawal not found"
      );
    }
    return serializeAdminExternal(item);
  },

  async listKyc(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.KycProfileWhereInput = {
      ...(query.status ? { status: query.status as Prisma.EnumKycStatusFilter["equals"] } : {}),
      ...(query.type === "BVN" || query.type === "NIN" ? { idType: query.type } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }, { userId: query.search }] : []),
              { identifierLast4: query.search },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, profiles] = await Promise.all([
      prisma.kycProfile.count({ where }),
      prisma.kycProfile.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      kyc: profiles.map((profile) => ({
        ...serializeKyc(profile)!,
        user: serializeUser(profile.user),
      })),
      pagination: paginationMeta(query, total),
    };
  },

  async getKyc(kycId: string) {
    const profile = await prisma.kycProfile.findUnique({
      where: { id: kycId },
      include: { user: true },
    });
    if (!profile) {
      throw new AppError(404, "KYC_NOT_FOUND", "KYC profile not found");
    }
    return {
      ...serializeKyc(profile)!,
      user: serializeUser(profile.user),
    };
  },

  async listVirtualAccounts(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.VirtualAccountWhereInput = {
      ...(query.status
        ? { status: query.status as Prisma.EnumVirtualAccountStatusFilter["equals"] }
        : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }, { userId: query.search }] : []),
              { accountNumber: { contains: query.search } },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, accounts] = await Promise.all([
      prisma.virtualAccount.count({ where }),
      prisma.virtualAccount.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      virtualAccounts: accounts.map(serializeVirtualAccount),
      pagination: paginationMeta(query, total),
    };
  },

  async getVirtualAccount(id: string) {
    const account = await prisma.virtualAccount.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!account) {
      throw new AppError(404, "VIRTUAL_ACCOUNT_NOT_FOUND", "Virtual account not found");
    }
    return serializeVirtualAccount(account);
  },

  async listWithdrawalAccounts(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.WithdrawalBankAccountWhereInput = {
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }, { userId: query.search }] : []),
              { accountNumber: { contains: query.search } },
              { accountName: { contains: query.search, mode: "insensitive" } },
              { user: { email: { contains: query.search, mode: "insensitive" } } },
            ],
          }
        : {}),
    };

    const [total, accounts] = await Promise.all([
      prisma.withdrawalBankAccount.count({ where }),
      prisma.withdrawalBankAccount.findMany({
        where,
        include: { user: true },
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      withdrawalAccounts: accounts.map(serializeWithdrawalAccount),
      pagination: paginationMeta(query, total),
    };
  },

  async getWithdrawalAccount(id: string) {
    const account = await prisma.withdrawalBankAccount.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!account) {
      throw new AppError(404, "WITHDRAWAL_ACCOUNT_NOT_FOUND", "Withdrawal bank account not found");
    }
    return serializeWithdrawalAccount(account);
  },

  async listWebhooks(query: AdminListQuery) {
    const createdAt = dateRange(query);
    const where: Prisma.WebhookEventWhereInput = {
      ...(query.status
        ? { status: query.status as Prisma.EnumWebhookEventStatusFilter["equals"] }
        : {}),
      ...(query.type ? { eventType: query.type } : {}),
      ...(createdAt ? { createdAt } : {}),
      ...(query.search
        ? {
            OR: [
              ...(UUID_PATTERN.test(query.search) ? [{ id: query.search }] : []),
              { providerEventId: { contains: query.search, mode: "insensitive" } },
              { eventType: { contains: query.search, mode: "insensitive" } },
            ],
          }
        : {}),
    };

    const [total, events] = await Promise.all([
      prisma.webhookEvent.count({ where }),
      prisma.webhookEvent.findMany({
        where,
        orderBy: { createdAt: "desc" },
        ...skipTake(query),
      }),
    ]);

    return {
      webhooks: events.map((event) => serializeWebhook(event, false)),
      pagination: paginationMeta(query, total),
    };
  },

  async getWebhook(id: string) {
    const event = await prisma.webhookEvent.findUnique({ where: { id } });
    if (!event) {
      throw new AppError(404, "WEBHOOK_NOT_FOUND", "Webhook event not found");
    }
    return serializeWebhook(event, true);
  },

  async listAuditLogs(query: AdminListQuery) {
    return listAuditLogsWhere(auditLogWhere(query), query);
  },

  async getAuditLog(id: string) {
    const log = await prisma.auditLog.findUnique({
      where: { id },
      include: { actor: true },
    });
    if (!log) {
      throw new AppError(404, "AUDIT_LOG_NOT_FOUND", "Audit log not found");
    }
    return serializeAuditLog(log);
  },

  async listUserAuditLogs(userId: string, query: AdminListQuery) {
    await requireUser(userId);
    const relatedIds = await relatedAuditTargetIds(userId);
    const where = auditLogWhere(query, {
      OR: [{ actorUserId: userId }, { targetId: { in: relatedIds } }],
    });
    return listAuditLogsWhere(where, query);
  },
};

function serializeAdminTransfer(transfer: {
  id: string;
  fromAccountId: string;
  toAccountId: string;
  amountMinor: bigint;
  currency: string;
  status: string;
  failureReason: string | null;
  createdAt: Date;
  completedAt: Date | null;
  fromAccount: { user: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date } };
  toAccount: { user: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date } };
}) {
  return {
    id: transfer.id,
    fromAccountId: transfer.fromAccountId,
    toAccountId: transfer.toAccountId,
    amount: formatMinor(transfer.amountMinor),
    amountMinor: serializeMinor(transfer.amountMinor),
    currency: transfer.currency,
    status: transfer.status,
    failureReason: transfer.failureReason,
    createdAt: transfer.createdAt,
    completedAt: transfer.completedAt,
    fromUser: serializeUser(transfer.fromAccount.user),
    toUser: serializeUser(transfer.toAccount.user),
  };
}

function serializeAdminExternal(item: {
  id: string;
  userId: string;
  accountId: string;
  type: string;
  amountMinor: bigint;
  currency: string;
  status: string;
  providerReference: string | null;
  failureReason: string | null;
  withdrawalBankAccountId: string | null;
  createdAt: Date;
  completedAt: Date | null;
  user: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date };
  withdrawalBankAccount?: {
    id: string;
    bankCode: string;
    bankName: string | null;
    accountNumber: string;
    accountName: string;
  } | null;
}) {
  return {
    id: item.id,
    userId: item.userId,
    accountId: item.accountId,
    type: item.type,
    amount: formatMinor(item.amountMinor),
    amountMinor: serializeMinor(item.amountMinor),
    currency: item.currency,
    status: item.status,
    providerReference: item.providerReference,
    failureReason: item.failureReason,
    withdrawalAccountId: item.withdrawalBankAccountId,
    createdAt: item.createdAt,
    completedAt: item.completedAt,
    user: serializeUser(item.user),
    withdrawalAccount: item.withdrawalBankAccount
      ? {
          id: item.withdrawalBankAccount.id,
          bankCode: item.withdrawalBankAccount.bankCode,
          bankName: item.withdrawalBankAccount.bankName,
          accountNumber: item.withdrawalBankAccount.accountNumber,
          accountName: item.withdrawalBankAccount.accountName,
        }
      : undefined,
  };
}

function serializeVirtualAccount(account: {
  id: string;
  userId: string;
  accountId: string;
  accountNumber: string;
  bankName: string;
  bankCode: string | null;
  currency: string;
  status: string;
  createdAt: Date;
  user: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date };
}) {
  return {
    id: account.id,
    userId: account.userId,
    ledgerAccountId: account.accountId,
    accountNumber: account.accountNumber,
    bankName: account.bankName,
    bankCode: account.bankCode,
    currency: account.currency,
    status: account.status,
    createdAt: account.createdAt,
    user: serializeUser(account.user),
  };
}

function serializeWithdrawalAccount(account: {
  id: string;
  userId: string;
  bankCode: string;
  bankName: string | null;
  accountNumber: string;
  accountName: string;
  createdAt: Date;
  user: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date };
}) {
  return {
    id: account.id,
    userId: account.userId,
    bankCode: account.bankCode,
    bankName: account.bankName,
    accountNumber: account.accountNumber,
    accountName: account.accountName,
    createdAt: account.createdAt,
    user: serializeUser(account.user),
  };
}

const AUDIT_ACTIONS = [
  "ADMIN_LOGIN",
  "ACCOUNT_FREEZE",
  "ACCOUNT_UNFREEZE",
  "WITHDRAWAL_REFRESH",
  "WEBHOOK_RETRY",
] as const;

function auditLogWhere(
  query: AdminListQuery,
  extra?: Prisma.AuditLogWhereInput
): Prisma.AuditLogWhereInput {
  const createdAt = dateRange(query);
  const filters: Prisma.AuditLogWhereInput[] = [];
  if (extra) {
    filters.push(extra);
  }
  if (query.type && AUDIT_ACTIONS.includes(query.type as (typeof AUDIT_ACTIONS)[number])) {
    filters.push({ action: query.type as (typeof AUDIT_ACTIONS)[number] });
  }
  if (query.status) {
    filters.push({ targetType: query.status });
  }
  if (createdAt) {
    filters.push({ createdAt });
  }
  if (query.search) {
    filters.push({
      OR: [
        ...(UUID_PATTERN.test(query.search)
          ? [{ id: query.search }, { actorUserId: query.search }, { targetId: query.search }]
          : []),
        { actor: { email: { contains: query.search, mode: "insensitive" } } },
        { targetType: { contains: query.search, mode: "insensitive" } },
      ],
    });
  }
  return filters.length > 0 ? { AND: filters } : {};
}

async function relatedAuditTargetIds(userId: string) {
  const [accounts, kyc, virtualAccount, withdrawalAccounts, externals] = await Promise.all([
    prisma.account.findMany({ where: { userId }, select: { id: true } }),
    prisma.kycProfile.findUnique({ where: { userId }, select: { id: true } }),
    prisma.virtualAccount.findUnique({ where: { userId }, select: { id: true } }),
    prisma.withdrawalBankAccount.findMany({ where: { userId }, select: { id: true } }),
    prisma.externalTransaction.findMany({ where: { userId }, select: { id: true } }),
  ]);

  return [
    userId,
    ...accounts.map((item) => item.id),
    ...(kyc ? [kyc.id] : []),
    ...(virtualAccount ? [virtualAccount.id] : []),
    ...withdrawalAccounts.map((item) => item.id),
    ...externals.map((item) => item.id),
  ];
}

async function listAuditLogsWhere(where: Prisma.AuditLogWhereInput, query: AdminListQuery) {
  const [total, logs] = await Promise.all([
    prisma.auditLog.count({ where }),
    prisma.auditLog.findMany({
      where,
      include: { actor: true },
      orderBy: { createdAt: "desc" },
      ...skipTake(query),
    }),
  ]);

  return {
    auditLogs: logs.map(serializeAuditLog),
    pagination: paginationMeta(query, total),
  };
}

function serializeAuditLog(log: {
  id: string;
  actorUserId: string;
  action: string;
  targetType: string;
  targetId: string | null;
  metadata: Prisma.JsonValue;
  createdAt: Date;
  actor: { id: string; email: string; name: string; role: string; createdAt: Date; updatedAt: Date };
}) {
  return {
    id: log.id,
    actorUserId: log.actorUserId,
    action: log.action,
    targetType: log.targetType,
    targetId: log.targetId,
    metadata: log.metadata,
    createdAt: log.createdAt,
    actor: serializeUser(log.actor),
  };
}

function serializeWebhook(
  event: {
    id: string;
    provider: string;
    providerEventId: string;
    eventType: string;
    payload: Prisma.JsonValue;
    status: string;
    errorMessage: string | null;
    processedAt: Date | null;
    createdAt: Date;
  },
  includePayload: boolean
) {
  return {
    id: event.id,
    provider: event.provider,
    providerEventId: event.providerEventId,
    eventType: event.eventType,
    status: event.status,
    errorMessage: event.errorMessage,
    processedAt: event.processedAt,
    createdAt: event.createdAt,
    ...(includePayload ? { payload: event.payload } : {}),
  };
}
