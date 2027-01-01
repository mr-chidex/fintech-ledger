import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

const app = createApp();

async function resetDatabase() {
  await prisma.ledgerEntry.deleteMany();
  await prisma.externalTransaction.deleteMany();
  await prisma.virtualAccount.deleteMany();
  await prisma.withdrawalBankAccount.deleteMany();
  await prisma.kycProfile.deleteMany();
  await prisma.webhookEvent.deleteMany();
  await prisma.auditLog.deleteMany();
  await prisma.transfer.deleteMany();
  await prisma.idempotencyKey.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
}

describe("POST /withdrawals", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects a withdrawal before KYC", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Withdraw User",
      email: "withdraw@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .post("/withdrawals")
      .set("Authorization", `Bearer ${register.body.token}`)
      .set("X-Idempotency", "withdraw-key-001")
      .send({
        withdrawalAccountId: "3f0c2d1a-8b7e-4c91-9a12-6d5e4f3a2b10",
        amount: "100.00",
      });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("KYC_REQUIRED");
  });

  it("rejects a withdrawal that exceeds the ledger balance", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Withdraw User",
      email: "withdraw@example.com",
      password: "Password123!",
    });
    const userId = register.body.user.id as string;
    const account = await prisma.account.findFirstOrThrow({
      where: { userId, currency: "NGN" },
    });

    await prisma.kycProfile.create({
      data: {
        userId,
        idType: "BVN",
        identifierHash: "hash",
        identifierLast4: "3883",
        status: "VERIFIED",
        verifiedAt: new Date(),
      },
    });
    const destination = await prisma.withdrawalBankAccount.create({
      data: {
        userId,
        bankCode: "044",
        bankName: "Access Bank",
        accountNumber: "0690000032",
        accountName: "Pastor Bright",
      },
    });
    await prisma.account.update({
      where: { id: account.id },
      data: { balanceMinor: 5000n },
    });

    const response = await request(app)
      .post("/withdrawals")
      .set("Authorization", `Bearer ${register.body.token}`)
      .set("X-Idempotency", "withdraw-key-002")
      .send({
        withdrawalAccountId: destination.id,
        amount: "100.00",
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INSUFFICIENT_BALANCE");

    const unchanged = await prisma.account.findUniqueOrThrow({ where: { id: account.id } });
    expect(unchanged.balanceMinor).toBe(5000n);
  });

  it("debits the ledger when Flutterwave accepts a payout", async () => {
    const { token, accountId, destinationId } = await verifiedWithdrawalUser(20000n);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/transfers") && init?.method === "POST") {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 2270101,
              status: "SUCCESSFUL",
              complete_message: "Successful",
              reference: "wd_success_PMCKDU_1",
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const response = await request(app)
      .post("/withdrawals")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Idempotency", "withdraw-success-001")
      .send({ withdrawalAccountId: destinationId, amount: "100.00" });

    expect(response.status).toBe(201);
    expect(response.body.withdrawal.status).toBe("COMPLETED");
    expect(response.body.withdrawal.amount).toBe("100.00");

    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(10000n);
    expect(await prisma.ledgerEntry.count()).toBe(1);
  });

  it("restores the ledger when Flutterwave fails a payout", async () => {
    const { token, accountId, destinationId } = await verifiedWithdrawalUser(20000n);

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/transfers") && init?.method === "POST") {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 2270102,
              status: "FAILED",
              complete_message: "Insufficient funds in sandbox wallet",
              reference: "wd_failed_PMCKDU_1",
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const response = await request(app)
      .post("/withdrawals")
      .set("Authorization", `Bearer ${token}`)
      .set("X-Idempotency", "withdraw-failed-001")
      .send({ withdrawalAccountId: destinationId, amount: "100.00" });

    expect(response.status).toBe(201);
    expect(response.body.withdrawal.status).toBe("FAILED");
    expect(response.body.withdrawal.failureReason).toBe("Insufficient funds in sandbox wallet");

    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(20000n);

    const entries = await prisma.ledgerEntry.findMany({ orderBy: { createdAt: "asc" } });
    expect(entries).toHaveLength(2);
    expect(entries[0].direction).toBe("DEBIT");
    expect(entries[1].direction).toBe("CREDIT");
  });
});

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

async function verifiedWithdrawalUser(balanceMinor: bigint) {
  const register = await request(app).post("/auth/register").send({
    name: "Withdraw User",
    email: "withdraw@example.com",
    password: "Password123!",
  });
  const userId = register.body.user.id as string;
  const account = await prisma.account.findFirstOrThrow({
    where: { userId, currency: "NGN" },
  });

  await prisma.kycProfile.create({
    data: {
      userId,
      idType: "BVN",
      identifierHash: "hash",
      identifierLast4: "3883",
      status: "VERIFIED",
      verifiedAt: new Date(),
    },
  });
  const destination = await prisma.withdrawalBankAccount.create({
    data: {
      userId,
      bankCode: "044",
      bankName: "Access Bank",
      accountNumber: "0690000032",
      accountName: "Pastor Bright",
    },
  });
  await prisma.account.update({
    where: { id: account.id },
    data: { balanceMinor },
  });

  return {
    token: register.body.token as string,
    accountId: account.id,
    destinationId: destination.id,
  };
}
