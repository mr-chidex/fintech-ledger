import bcrypt from "bcryptjs";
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

async function adminAuth() {
  const passwordHash = await bcrypt.hash("Password123!", 12);
  const admin = await prisma.user.create({
    data: {
      email: "admin@example.com",
      name: "Admin",
      passwordHash,
      role: "ADMIN",
    },
  });
  const login = await request(app).post("/admin/auth/login").send({
    email: "admin@example.com",
    password: "Password123!",
  });
  expect(login.status).toBe(200);
  return { admin, token: login.body.token as string };
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("admin action endpoints", () => {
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

  it("freezes and unfreezes an account and writes audit rows", async () => {
    const { token } = await adminAuth();
    const alice = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const bob = await request(app).post("/auth/register").send({
      name: "Bob",
      email: "bob@example.com",
      password: "Password123!",
    });
    const account = await prisma.account.findFirstOrThrow({
      where: { userId: alice.body.user.id, currency: "NGN" },
    });
    const bobAccount = await prisma.account.findFirstOrThrow({
      where: { userId: bob.body.user.id, currency: "NGN" },
    });
    await prisma.account.update({
      where: { id: account.id },
      data: { balanceMinor: 10000n },
    });
    const auth = { Authorization: `Bearer ${token}` };

    const frozen = await request(app)
      .post(`/admin/accounts/${account.id}/freeze`)
      .set(auth)
      .send({ reason: "manual review" });
    const blocked = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.body.token}`)
      .set("X-Idempotency", "frozen-admin-001")
      .send({
        fromAccountId: account.id,
        toAccountId: bobAccount.id,
        amount: "10.00",
      });
    const unfrozen = await request(app)
      .post(`/admin/accounts/${account.id}/unfreeze`)
      .set(auth)
      .send({ reason: "review complete" });

    expect(frozen.status).toBe(200);
    expect(frozen.body.account.status).toBe("FROZEN");
    expect(blocked.status).toBe(409);
    expect(blocked.body.error.code).toBe("ACCOUNT_FROZEN");
    const restored = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.body.token}`)
      .set("X-Idempotency", "unfrozen-admin-001")
      .send({
        fromAccountId: account.id,
        toAccountId: bobAccount.id,
        amount: "10.00",
      });

    expect(unfrozen.body.account.status).toBe("ACTIVE");
    expect(restored.status).toBe(201);
    expect(await prisma.auditLog.count({ where: { action: "ACCOUNT_FREEZE" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "ACCOUNT_UNFREEZE" } })).toBe(1);
  });

  it("rejects closed-account freeze and retrying a processed webhook", async () => {
    const { token } = await adminAuth();
    const alice = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const account = await prisma.account.findFirstOrThrow({
      where: { userId: alice.body.user.id, currency: "NGN" },
    });
    await prisma.account.update({
      where: { id: account.id },
      data: { status: "CLOSED" },
    });
    const processedWebhook = await prisma.webhookEvent.create({
      data: {
        providerEventId: "charge.completed:9008002:successful",
        eventType: "charge.completed",
        payload: {
          event: "charge.completed",
          data: { id: 9008002, status: "successful" },
        },
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });
    const auth = { Authorization: `Bearer ${token}` };

    const freezeClosed = await request(app)
      .post(`/admin/accounts/${account.id}/freeze`)
      .set(auth)
      .send({ reason: "closed" });
    const retryProcessed = await request(app)
      .post(`/admin/webhooks/${processedWebhook.id}/retry`)
      .set(auth);

    expect(freezeClosed.status).toBe(409);
    expect(freezeClosed.body.error.code).toBe("ACCOUNT_NOT_ACTIVE");
    expect(retryProcessed.status).toBe(409);
    expect(retryProcessed.body.error.code).toBe("WEBHOOK_NOT_RETRYABLE");
  });

  it("refreshes a pending withdrawal and retries a failed webhook", async () => {
    const { token } = await adminAuth();
    const user = await request(app).post("/auth/register").send({
      name: "Payout User",
      email: "payout@example.com",
      password: "Password123!",
    });
    const account = await prisma.account.findFirstOrThrow({
      where: { userId: user.body.user.id, currency: "NGN" },
    });
    await prisma.virtualAccount.create({
      data: {
        userId: user.body.user.id,
        accountId: account.id,
        accountNumber: "9587478607",
        bankName: "Mock Bank",
        bankCode: "090567",
        providerRef: "URF_ADMIN_ACTION_1",
        flwRef: "FLW_VA_ADMIN_ACTION_1",
        currency: "NGN",
      },
    });
    await prisma.account.update({
      where: { id: account.id },
      data: { balanceMinor: 0n },
    });
    const destination = await prisma.withdrawalBankAccount.create({
      data: {
        userId: user.body.user.id,
        bankCode: "044",
        bankName: "Access Bank",
        accountNumber: "0690000032",
        accountName: "Payout User",
      },
    });
    const withdrawal = await prisma.externalTransaction.create({
      data: {
        userId: user.body.user.id,
        accountId: account.id,
        type: "WITHDRAWAL",
        amountMinor: 10000n,
        currency: "NGN",
        status: "PENDING",
        providerReference: "2270801",
        withdrawalBankAccountId: destination.id,
      },
    });
    const failedWebhook = await prisma.webhookEvent.create({
      data: {
        providerEventId: "charge.completed:9008001:successful",
        eventType: "charge.completed",
        payload: {
          event: "charge.completed",
          data: { id: 9008001, status: "successful" },
        },
        status: "FAILED",
        errorMessage: "Temporary provider error",
      },
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/transfers/2270801")) {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 2270801,
              status: "SUCCESSFUL",
              complete_message: "Successful",
              reference: `wd_${withdrawal.id}_PMCKDU_1`,
            },
          });
        }
        if (url.includes("/transactions/9008001/verify")) {
          return jsonResponse({
            status: "success",
            message: "ok",
            data: {
              id: 9008001,
              tx_ref: `va_${user.body.user.id}`,
              flw_ref: "FLW_PAY_ADMIN_ACTION_1",
              amount: 40,
              currency: "NGN",
              status: "successful",
              customer: { email: "payout@example.com" },
            },
          });
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const auth = { Authorization: `Bearer ${token}` };
    const refreshed = await request(app)
      .post(`/admin/withdrawals/${withdrawal.id}/refresh`)
      .set(auth);
    const retried = await request(app)
      .post(`/admin/webhooks/${failedWebhook.id}/retry`)
      .set(auth);

    expect(refreshed.status).toBe(200);
    expect(refreshed.body.withdrawal.status).toBe("COMPLETED");
    expect(retried.status).toBe(200);
    expect(retried.body.webhook.status).toBe("PROCESSED");

    const credited = await prisma.account.findUniqueOrThrow({ where: { id: account.id } });
    expect(credited.balanceMinor).toBe(4000n);
    expect(await prisma.auditLog.count({ where: { action: "WITHDRAWAL_REFRESH" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "WEBHOOK_RETRY" } })).toBe(1);
  });
});
