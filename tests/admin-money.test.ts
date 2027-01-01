import bcrypt from "bcryptjs";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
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

async function adminToken() {
  const passwordHash = await bcrypt.hash("Password123!", 12);
  await prisma.user.create({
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
  return login.body.token as string;
}

describe("admin money movement reads", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lists and fetches transfers, deposits, withdrawals, KYC, funding accounts, and webhooks", async () => {
    const token = await adminToken();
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
    const aliceAccount = await prisma.account.findFirstOrThrow({
      where: { userId: alice.body.user.id, currency: "NGN" },
    });
    const bobAccount = await prisma.account.findFirstOrThrow({
      where: { userId: bob.body.user.id, currency: "NGN" },
    });

    const transfer = await prisma.transfer.create({
      data: {
        fromAccountId: aliceAccount.id,
        toAccountId: bobAccount.id,
        amountMinor: 1500n,
        currency: "NGN",
        status: "COMPLETED",
        idempotencyKey: "admin-money-transfer",
        completedAt: new Date(),
      },
    });
    const deposit = await prisma.externalTransaction.create({
      data: {
        userId: alice.body.user.id,
        accountId: aliceAccount.id,
        type: "DEPOSIT",
        amountMinor: 5000n,
        currency: "NGN",
        status: "COMPLETED",
        providerReference: "9004001",
        completedAt: new Date(),
      },
    });
    const withdrawalAccount = await prisma.withdrawalBankAccount.create({
      data: {
        userId: alice.body.user.id,
        bankCode: "044",
        bankName: "Access Bank",
        accountNumber: "0690000032",
        accountName: "Alice User",
      },
    });
    const withdrawal = await prisma.externalTransaction.create({
      data: {
        userId: alice.body.user.id,
        accountId: aliceAccount.id,
        type: "WITHDRAWAL",
        amountMinor: 10000n,
        currency: "NGN",
        status: "PENDING",
        providerReference: "2270401",
        withdrawalBankAccountId: withdrawalAccount.id,
      },
    });
    const kyc = await prisma.kycProfile.create({
      data: {
        userId: alice.body.user.id,
        idType: "BVN",
        identifierHash: "secret-hash",
        identifierLast4: "3883",
        status: "VERIFIED",
        verifiedAt: new Date(),
      },
    });
    const virtualAccount = await prisma.virtualAccount.create({
      data: {
        userId: alice.body.user.id,
        accountId: aliceAccount.id,
        accountNumber: "9587478607",
        bankName: "Mock Bank",
        bankCode: "090567",
        providerRef: "URF_ADMIN_1",
        flwRef: "FLW_VA_ADMIN_1",
        currency: "NGN",
      },
    });
    const webhook = await prisma.webhookEvent.create({
      data: {
        providerEventId: "charge.completed:9004001:successful",
        eventType: "charge.completed",
        payload: { event: "charge.completed", data: { id: 9004001 } },
        status: "PROCESSED",
        processedAt: new Date(),
      },
    });

    const auth = { Authorization: `Bearer ${token}` };
    const transfers = await request(app).get("/admin/transfers?search=alice").set(auth);
    const transferDetail = await request(app).get(`/admin/transfers/${transfer.id}`).set(auth);
    const deposits = await request(app).get("/admin/deposits?status=COMPLETED").set(auth);
    const depositDetail = await request(app).get(`/admin/deposits/${deposit.id}`).set(auth);
    const withdrawals = await request(app).get("/admin/withdrawals?status=PENDING").set(auth);
    const withdrawalDetail = await request(app).get(`/admin/withdrawals/${withdrawal.id}`).set(auth);
    const kycList = await request(app).get("/admin/kyc?search=3883").set(auth);
    const kycDetail = await request(app).get(`/admin/kyc/${kyc.id}`).set(auth);
    const virtualAccounts = await request(app)
      .get("/admin/virtual-accounts?search=9587478607")
      .set(auth);
    const virtualAccountDetail = await request(app)
      .get(`/admin/virtual-accounts/${virtualAccount.id}`)
      .set(auth);
    const withdrawalAccounts = await request(app)
      .get("/admin/withdrawal-accounts?search=0690000032")
      .set(auth);
    const withdrawalAccountDetail = await request(app)
      .get(`/admin/withdrawal-accounts/${withdrawalAccount.id}`)
      .set(auth);
    const webhooks = await request(app).get("/admin/webhooks?status=PROCESSED").set(auth);
    const webhookDetail = await request(app).get(`/admin/webhooks/${webhook.id}`).set(auth);

    expect(transfers.body.transfers[0].id).toBe(transfer.id);
    expect(transferDetail.body.transfer.fromUser.email).toBe("alice@example.com");
    expect(deposits.body.deposits[0].id).toBe(deposit.id);
    expect(depositDetail.body.deposit.amount).toBe("50.00");
    expect(withdrawals.body.withdrawals[0].id).toBe(withdrawal.id);
    expect(withdrawalDetail.body.withdrawal.withdrawalAccount.accountNumber).toBe("0690000032");
    expect(kycList.body.kyc[0].identifierLast4).toBe("3883");
    expect(kycDetail.body.kyc.identifierHash).toBeUndefined();
    expect(virtualAccounts.body.virtualAccounts[0].id).toBe(virtualAccount.id);
    expect(virtualAccountDetail.body.virtualAccount.accountNumber).toBe("9587478607");
    expect(withdrawalAccounts.body.withdrawalAccounts[0].id).toBe(withdrawalAccount.id);
    expect(withdrawalAccountDetail.body.withdrawalAccount.accountName).toBe("Alice User");
    expect(webhooks.body.webhooks[0].id).toBe(webhook.id);
    expect(webhooks.body.webhooks[0].payload).toBeUndefined();
    expect(webhookDetail.body.webhook.payload.event).toBe("charge.completed");
  });

  it("rejects a normal user token on money-movement admin reads", async () => {
    const alice = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const auth = { Authorization: `Bearer ${alice.body.token}` };
    const id = "00000000-0000-4000-8000-000000000001";

    const transfers = await request(app).get("/admin/transfers").set(auth);
    const deposits = await request(app).get(`/admin/deposits/${id}`).set(auth);
    const withdrawals = await request(app).get("/admin/withdrawals").set(auth);
    const webhooks = await request(app).get("/admin/webhooks").set(auth);

    expect(transfers.status).toBe(403);
    expect(deposits.status).toBe(403);
    expect(withdrawals.status).toBe(403);
    expect(webhooks.status).toBe(403);
  });
});
