import { KycIdType } from "../../generated/prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { flutterwaveRequest } from "../../lib/flutterwave";
import { sha256 } from "../../lib/hash";
import { prisma } from "../../lib/prisma";

const TEST_BVN = "22222223883";
const DEFAULT_PHONE = "08012345678";
const VIRTUAL_ACCOUNT_BANK_CODE = "090567";

type VirtualAccountResponse = {
  order_ref: string;
  flw_ref: string;
  account_number: string;
  bank_name: string;
};

function identifierHash(idType: KycIdType, identifier: string): string {
  return sha256(`${idType}:${identifier}`);
}

function splitName(name: string): { firstname: string; lastname: string } {
  const parts = name.trim().split(/\s+/);
  return {
    firstname: parts[0] ?? "Customer",
    lastname: parts.slice(1).join(" ") || parts[0] || "Customer",
  };
}

function serializeProfile(input: {
  kyc: {
    idType: KycIdType;
    identifierLast4: string;
    status: string;
    verifiedAt: Date | null;
    failureReason: string | null;
  } | null;
  virtualAccount: {
    accountNumber: string;
    bankName: string;
    bankCode: string | null;
    currency: string;
    status: string;
  } | null;
  accountId: string | null;
}) {
  return {
    kyc: input.kyc
      ? {
          idType: input.kyc.idType,
          identifierLast4: input.kyc.identifierLast4,
          status: input.kyc.status,
          verifiedAt: input.kyc.verifiedAt,
          failureReason: input.kyc.failureReason,
        }
      : null,
    virtualAccount: input.virtualAccount
      ? {
          accountNumber: input.virtualAccount.accountNumber,
          bankName: input.virtualAccount.bankName,
          bankCode: input.virtualAccount.bankCode,
          currency: input.virtualAccount.currency,
          status: input.virtualAccount.status,
          ledgerAccountId: input.accountId,
        }
      : null,
  };
}

async function loadProfile(userId: string) {
  const [kyc, virtualAccount] = await Promise.all([
    prisma.kycProfile.findUnique({ where: { userId } }),
    prisma.virtualAccount.findUnique({ where: { userId } }),
  ]);

  return serializeProfile({
    kyc,
    virtualAccount,
    accountId: virtualAccount?.accountId ?? null,
  });
}

async function ensureNgnAccount(userId: string) {
  const existing = await prisma.account.findUnique({
    where: { userId_currency: { userId, currency: "NGN" } },
  });
  if (existing) {
    return existing;
  }

  return prisma.account.create({
    data: {
      userId,
      currency: "NGN",
      balanceMinor: 0n,
    },
  });
}

export const kycService = {
  getForUser(userId: string) {
    return loadProfile(userId);
  },

  async submit(input: {
    userId: string;
    idType: KycIdType;
    identifier: string;
    phoneNumber?: string;
  }) {
    const user = await prisma.user.findUnique({ where: { id: input.userId } });
    if (!user) {
      throw new AppError(404, "USER_NOT_FOUND", "User not found");
    }

    const existing = await loadProfile(input.userId);
    if (existing.kyc?.status === "VERIFIED" && existing.virtualAccount) {
      return existing;
    }

    const hash = identifierHash(input.idType, input.identifier);
    const reused = await prisma.kycProfile.findUnique({
      where: {
        idType_identifierHash: {
          idType: input.idType,
          identifierHash: hash,
        },
      },
    });
    if (reused && reused.userId !== input.userId) {
      throw new AppError(409, "KYC_IDENTIFIER_IN_USE", "This BVN or NIN is already linked to another account");
    }

    if (envUsesTestKeys() && input.idType === "BVN" && input.identifier !== TEST_BVN) {
      throw new AppError(
        400,
        "INVALID_TEST_BVN",
        `Sandbox KYC requires the Flutterwave test BVN ${TEST_BVN}`
      );
    }

    const account = await ensureNgnAccount(input.userId);
    const { firstname, lastname } = splitName(user.name);

    await prisma.kycProfile.upsert({
      where: { userId: input.userId },
      update: {
        idType: input.idType,
        identifierHash: hash,
        identifierLast4: input.identifier.slice(-4),
        status: "PENDING",
        failureReason: null,
        verifiedAt: null,
      },
      create: {
        userId: input.userId,
        idType: input.idType,
        identifierHash: hash,
        identifierLast4: input.identifier.slice(-4),
        status: "PENDING",
      },
    });

    try {
      const created = await flutterwaveRequest<VirtualAccountResponse>("/virtual-account-numbers", {
        method: "POST",
        body: JSON.stringify({
          email: user.email,
          currency: "NGN",
          tx_ref: `va_${user.id}`,
          phonenumber: input.phoneNumber ?? DEFAULT_PHONE,
          is_permanent: true,
          firstname,
          lastname,
          narration: user.name.slice(0, 35),
          bank_code: VIRTUAL_ACCOUNT_BANK_CODE,
          ...(input.idType === "BVN" ? { bvn: input.identifier } : { nin: input.identifier }),
        }),
      });

      if (!created.data.account_number || !created.data.order_ref || !created.data.flw_ref) {
        throw new AppError(502, "FLUTTERWAVE_ERROR", "Flutterwave did not return a virtual account");
      }

      await prisma.$transaction([
        prisma.virtualAccount.upsert({
          where: { userId: input.userId },
          update: {
            accountId: account.id,
            accountNumber: created.data.account_number,
            bankName: created.data.bank_name,
            bankCode: VIRTUAL_ACCOUNT_BANK_CODE,
            providerRef: created.data.order_ref,
            flwRef: created.data.flw_ref,
            currency: "NGN",
            status: "ACTIVE",
          },
          create: {
            userId: input.userId,
            accountId: account.id,
            accountNumber: created.data.account_number,
            bankName: created.data.bank_name,
            bankCode: VIRTUAL_ACCOUNT_BANK_CODE,
            providerRef: created.data.order_ref,
            flwRef: created.data.flw_ref,
            currency: "NGN",
            status: "ACTIVE",
          },
        }),
        prisma.kycProfile.update({
          where: { userId: input.userId },
          data: {
            status: "VERIFIED",
            providerRef: created.data.flw_ref,
            verifiedAt: new Date(),
            failureReason: null,
          },
        }),
      ]);
    } catch (error) {
      const message = error instanceof AppError ? error.message : "Virtual account creation failed";
      await prisma.kycProfile.update({
        where: { userId: input.userId },
        data: {
          status: "FAILED",
          failureReason: message,
        },
      });
      throw error;
    }

    return loadProfile(input.userId);
  },
};

function envUsesTestKeys(): boolean {
  return env.flutterwave.secretKey.startsWith("FLWSECK_TEST-");
}
