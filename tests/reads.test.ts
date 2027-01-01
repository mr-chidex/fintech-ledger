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

async function register(email: string, name: string) {
  const response = await request(app).post("/auth/register").send({
    email,
    name,
    password: "Password123!",
  });
  expect(response.status).toBe(201);
  return response.body as { token: string; user: { id: string } };
}

describe("read endpoints", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("requires authentication to list deposits", async () => {
    const response = await request(app).get("/deposits");
    expect(response.status).toBe(401);
  });

  it("lists only the signed-in user's deposits, withdrawals, and transfers", async () => {
    const alice = await register("alice-read@example.com", "Alice");
    const bob = await register("bob-read@example.com", "Bob");
    const aliceAccount = await prisma.account.findFirstOrThrow({
      where: { userId: alice.user.id, currency: "NGN" },
    });
    const bobAccount = await prisma.account.findFirstOrThrow({
      where: { userId: bob.user.id, currency: "NGN" },
    });

    const deposit = await prisma.externalTransaction.create({
      data: {
        userId: alice.user.id,
        accountId: aliceAccount.id,
        type: "DEPOSIT",
        amountMinor: 5000n,
        currency: "NGN",
        status: "COMPLETED",
        providerReference: "9003001",
        completedAt: new Date(),
      },
    });
    await prisma.externalTransaction.create({
      data: {
        userId: bob.user.id,
        accountId: bobAccount.id,
        type: "DEPOSIT",
        amountMinor: 2500n,
        currency: "NGN",
        status: "COMPLETED",
        providerReference: "9003002",
        completedAt: new Date(),
      },
    });
    const withdrawal = await prisma.externalTransaction.create({
      data: {
        userId: alice.user.id,
        accountId: aliceAccount.id,
        type: "WITHDRAWAL",
        amountMinor: 10000n,
        currency: "NGN",
        status: "PENDING",
        providerReference: "2270099",
      },
    });
    const transfer = await prisma.transfer.create({
      data: {
        fromAccountId: aliceAccount.id,
        toAccountId: bobAccount.id,
        amountMinor: 1500n,
        currency: "NGN",
        status: "COMPLETED",
        idempotencyKey: "read-transfer-001",
        completedAt: new Date(),
      },
    });

    const deposits = await request(app)
      .get("/deposits")
      .set("Authorization", `Bearer ${alice.token}`);
    const depositDetail = await request(app)
      .get(`/deposits/${deposit.id}`)
      .set("Authorization", `Bearer ${alice.token}`);
    const hiddenDeposit = await request(app)
      .get(`/deposits/${deposit.id}`)
      .set("Authorization", `Bearer ${bob.token}`);
    const withdrawals = await request(app)
      .get("/withdrawals")
      .set("Authorization", `Bearer ${alice.token}`);
    const transfers = await request(app)
      .get("/transfers")
      .set("Authorization", `Bearer ${alice.token}`);
    const bobTransfers = await request(app)
      .get("/transfers")
      .set("Authorization", `Bearer ${bob.token}`);

    expect(deposits.status).toBe(200);
    expect(deposits.body.deposits).toHaveLength(1);
    expect(deposits.body.deposits[0].id).toBe(deposit.id);
    expect(depositDetail.status).toBe(200);
    expect(depositDetail.body.deposit.amount).toBe("50.00");
    expect(hiddenDeposit.status).toBe(404);
    expect(withdrawals.body.withdrawals).toHaveLength(1);
    expect(withdrawals.body.withdrawals[0].id).toBe(withdrawal.id);
    expect(transfers.body.transfers).toHaveLength(1);
    expect(transfers.body.transfers[0].id).toBe(transfer.id);
    expect(bobTransfers.body.transfers).toHaveLength(1);
    expect(bobTransfers.body.transfers[0].id).toBe(transfer.id);
  });
});
