import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { prisma } from "../src/lib/prisma";

const app = createApp();
const WEBHOOK_HASH = "test-webhook-hash";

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

async function fundedVirtualAccount() {
  const register = await request(app).post("/auth/register").send({
    name: "Webhook User",
    email: "webhook@example.com",
    password: "Password123!",
  });
  const userId = register.body.user.id as string;
  const account = await prisma.account.findFirstOrThrow({
    where: { userId, currency: "NGN" },
  });

  await prisma.virtualAccount.create({
    data: {
      userId,
      accountId: account.id,
      accountNumber: "9587478607",
      bankName: "Mock Bank",
      bankCode: "090567",
      providerRef: "URF_WEBHOOK_1",
      flwRef: "FLW_VA_WEBHOOK_1",
      currency: "NGN",
    },
  });

  return { userId, accountId: account.id };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("POST /webhooks/flutterwave", () => {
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

  it("rejects a webhook without a valid verif-hash", async () => {
    const response = await request(app)
      .post("/webhooks/flutterwave")
      .send({
        event: "charge.completed",
        data: { id: 9002001, status: "successful" },
      });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_WEBHOOK_SIGNATURE");
  });

  it("credits a verified deposit once from charge.completed", async () => {
    const { userId, accountId } = await fundedVirtualAccount();
    const transactionId = 9002002;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(`/transactions/${transactionId}/verify`)) {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: transactionId,
              tx_ref: `va_${userId}`,
              flw_ref: "FLW_PAY_WEBHOOK_1",
              amount: 40,
              currency: "NGN",
              status: "successful",
              customer: { email: "webhook@example.com" },
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const payload = {
      event: "charge.completed",
      data: {
        id: transactionId,
        tx_ref: `va_${userId}`,
        amount: 40,
        currency: "NGN",
        status: "successful",
      },
    };

    const first = await request(app)
      .post("/webhooks/flutterwave")
      .set("verif-hash", WEBHOOK_HASH)
      .send(payload);
    const second = await request(app)
      .post("/webhooks/flutterwave")
      .set("verif-hash", WEBHOOK_HASH)
      .send(payload);

    expect(first.status).toBe(200);
    expect(first.body.status).toBe("PROCESSED");
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(4000n);
    expect(await prisma.externalTransaction.count()).toBe(1);
    expect(await prisma.ledgerEntry.count()).toBe(1);
  });

  it("completes a pending withdrawal from transfer.completed", async () => {
    const { userId, accountId } = await fundedVirtualAccount();
    await prisma.account.update({
      where: { id: accountId },
      data: { balanceMinor: 10000n },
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
    const withdrawal = await prisma.externalTransaction.create({
      data: {
        userId,
        accountId,
        type: "WITHDRAWAL",
        amountMinor: 10000n,
        currency: "NGN",
        status: "PENDING",
        providerReference: "2270029",
        withdrawalBankAccountId: destination.id,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        externalTransactionId: withdrawal.id,
        accountId,
        direction: "DEBIT",
        amountMinor: 10000n,
        balanceAfter: 0n,
      },
    });
    await prisma.account.update({
      where: { id: accountId },
      data: { balanceMinor: 0n },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/transfers/2270029")) {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 2270029,
              status: "SUCCESSFUL",
              complete_message: "Successful",
              reference: `wd_${withdrawal.id}_PMCKDU_1`,
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const response = await request(app)
      .post("/webhooks/flutterwave")
      .set("verif-hash", WEBHOOK_HASH)
      .send({
        event: "transfer.completed",
        data: {
          id: 2270029,
          status: "SUCCESSFUL",
          reference: `wd_${withdrawal.id}_PMCKDU_1`,
        },
      });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("PROCESSED");

    const updated = await prisma.externalTransaction.findUniqueOrThrow({
      where: { id: withdrawal.id },
    });
    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(updated.status).toBe("COMPLETED");
    expect(account.balanceMinor).toBe(0n);
  });

  it("restores funds once when a transfer.completed webhook reports failure", async () => {
    const { userId, accountId } = await fundedVirtualAccount();
    await prisma.account.update({
      where: { id: accountId },
      data: { balanceMinor: 0n },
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
    const withdrawal = await prisma.externalTransaction.create({
      data: {
        userId,
        accountId,
        type: "WITHDRAWAL",
        amountMinor: 10000n,
        currency: "NGN",
        status: "PENDING",
        providerReference: "2270030",
        withdrawalBankAccountId: destination.id,
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        externalTransactionId: withdrawal.id,
        accountId,
        direction: "DEBIT",
        amountMinor: 10000n,
        balanceAfter: 0n,
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/transfers/2270030")) {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 2270030,
              status: "FAILED",
              complete_message: "Payout failed",
              reference: `wd_${withdrawal.id}_PMCKDU_1`,
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const payload = {
      event: "transfer.completed",
      data: {
        id: 2270030,
        status: "FAILED",
        reference: `wd_${withdrawal.id}_PMCKDU_1`,
      },
    };
    const first = await request(app)
      .post("/webhooks/flutterwave")
      .set("verif-hash", WEBHOOK_HASH)
      .send(payload);
    const second = await request(app)
      .post("/webhooks/flutterwave")
      .set("verif-hash", WEBHOOK_HASH)
      .send(payload);

    expect(first.status).toBe(200);
    expect(first.body.status).toBe("PROCESSED");
    expect(second.status).toBe(200);
    expect(second.body.duplicate).toBe(true);

    const updated = await prisma.externalTransaction.findUniqueOrThrow({
      where: { id: withdrawal.id },
    });
    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(updated.status).toBe("FAILED");
    expect(account.balanceMinor).toBe(10000n);
    expect(await prisma.ledgerEntry.count()).toBe(2);
  });
});
