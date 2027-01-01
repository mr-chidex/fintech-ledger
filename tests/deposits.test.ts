import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
  await prisma.auditLog.deleteMany();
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

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it("credits a verified Flutterwave payment once through POST /deposits/verify", async () => {
    const { token, userId, accountId } = await fundedVirtualAccount();
    const transactionId = 9001002;

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes(`/transactions/${transactionId}/verify`)) {
          return new Response(
            JSON.stringify({
              status: "success",
              message: "ok",
              data: {
                id: transactionId,
                tx_ref: `va_${userId}`,
                flw_ref: "FLW_PAY_TEST_2",
                amount: 50,
                currency: "NGN",
                status: "successful",
                customer: { email: "deposit@example.com" },
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const first = await request(app)
      .post("/deposits/verify")
      .set("Authorization", `Bearer ${token}`)
      .send({ transactionId });
    const second = await request(app)
      .post("/deposits/verify")
      .set("Authorization", `Bearer ${token}`)
      .send({ transactionId });
    const listed = await request(app)
      .get("/deposits")
      .set("Authorization", `Bearer ${token}`);

    expect(first.status).toBe(201);
    expect(first.body.deposit.amount).toBe("50.00");
    expect(second.status).toBe(201);
    expect(second.body.deposit.id).toBe(first.body.deposit.id);
    expect(listed.body.deposits).toHaveLength(1);

    const account = await prisma.account.findUniqueOrThrow({ where: { id: accountId } });
    expect(account.balanceMinor).toBe(5000n);
    expect(await prisma.ledgerEntry.count()).toBe(1);
  });
});
