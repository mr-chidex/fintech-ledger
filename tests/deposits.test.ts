import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { creditVerifiedDeposit } from "../src/modules/deposits/deposit.service";
import { prisma } from "../src/lib/prisma";

const app = createApp();

async function resetDatabase() {
  await prisma.ledgerEntry.deleteMany();
  await prisma.externalTransaction.deleteMany();
  await prisma.virtualAccount.deleteMany();
  await prisma.withdrawalBankAccount.deleteMany();
  await prisma.kycProfile.deleteMany();
  await prisma.webhookEvent.deleteMany();
  await prisma.transfer.deleteMany();
  await prisma.idempotencyKey.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
}

async function fundedVirtualAccount() {
  const register = await request(app).post("/auth/register").send({
    name: "Deposit User",
    email: "deposit@example.com",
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
      providerRef: "URF_TEST_1",
      flwRef: "FLW_VA_TEST_1",
      currency: "NGN",
    },
  });

  return { token: register.body.token as string, userId, accountId: account.id };
}

describe("deposits", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects simulation before KYC creates a virtual account", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Deposit User",
      email: "deposit@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .post("/deposits/simulate")
      .set("Authorization", `Bearer ${register.body.token}`)
      .send({ amount: "25.00" });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("VIRTUAL_ACCOUNT_REQUIRED");
  });

  it("credits a verified deposit once", async () => {
    const { userId, accountId } = await fundedVirtualAccount();
    const payment = {
      id: 9001001,
      tx_ref: `va_${userId}`,
      flw_ref: "FLW_PAY_TEST_1",
      amount: 25,
      currency: "NGN",
      status: "successful",
      customer: { email: "deposit@example.com" },
    };

    const first = await creditVerifiedDeposit(payment);
    const second = await creditVerifiedDeposit(payment);

    expect(first.id).toBe(second.id);
    expect(first.amount).toBe("25.00");

    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(2500n);

    const deposits = await prisma.externalTransaction.count();
    const credits = await prisma.ledgerEntry.count();
    expect(deposits).toBe(1);
    expect(credits).toBe(1);
  });
});
