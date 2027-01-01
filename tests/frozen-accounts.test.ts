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

describe("frozen accounts", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("blocks transfers when either account is frozen", async () => {
    const alice = await register("alice-frozen@example.com", "Alice");
    const bob = await register("bob-frozen@example.com", "Bob");
    const fromAccount = await prisma.account.findFirstOrThrow({
      where: { userId: alice.user.id, currency: "NGN" },
    });
    const toAccount = await prisma.account.findFirstOrThrow({
      where: { userId: bob.user.id, currency: "NGN" },
    });
    await prisma.account.update({
      where: { id: fromAccount.id },
      data: { balanceMinor: 10000n, status: "FROZEN" },
    });

    const frozenSender = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "frozen-sender-001")
      .send({
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        amount: "10.00",
      });

    await prisma.account.update({
      where: { id: fromAccount.id },
      data: { status: "ACTIVE" },
    });
    await prisma.account.update({
      where: { id: toAccount.id },
      data: { status: "FROZEN" },
    });

    const frozenRecipient = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "frozen-recipient-001")
      .send({
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        amount: "10.00",
      });

    expect(frozenSender.status).toBe(409);
    expect(frozenSender.body.error.code).toBe("ACCOUNT_FROZEN");
    expect(frozenRecipient.status).toBe(409);
    expect(frozenRecipient.body.error.code).toBe("ACCOUNT_FROZEN");
  });

  it("blocks deposits and withdrawals on a frozen account", async () => {
    const user = await register("frozen-money@example.com", "Frozen");
    const account = await prisma.account.findFirstOrThrow({
      where: { userId: user.user.id, currency: "NGN" },
    });
    await prisma.virtualAccount.create({
      data: {
        userId: user.user.id,
        accountId: account.id,
        accountNumber: "9587478607",
        bankName: "Mock Bank",
        bankCode: "090567",
        providerRef: "URF_FROZEN_1",
        flwRef: "FLW_VA_FROZEN_1",
        currency: "NGN",
      },
    });
    await prisma.kycProfile.create({
      data: {
        userId: user.user.id,
        idType: "BVN",
        identifierHash: "hash",
        identifierLast4: "3883",
        status: "VERIFIED",
        verifiedAt: new Date(),
      },
    });
    const destination = await prisma.withdrawalBankAccount.create({
      data: {
        userId: user.user.id,
        bankCode: "044",
        bankName: "Access Bank",
        accountNumber: "0690000032",
        accountName: "Frozen User",
      },
    });
    await prisma.account.update({
      where: { id: account.id },
      data: { balanceMinor: 20000n, status: "FROZEN" },
    });

    await expect(
      creditVerifiedDeposit({
        id: 9005001,
        tx_ref: `va_${user.user.id}`,
        flw_ref: "FLW_PAY_FROZEN_1",
        amount: 25,
        currency: "NGN",
        status: "successful",
        customer: { email: "frozen-money@example.com" },
      })
    ).rejects.toMatchObject({ code: "ACCOUNT_FROZEN" });

    const withdrawal = await request(app)
      .post("/withdrawals")
      .set("Authorization", `Bearer ${user.token}`)
      .set("X-Idempotency", "frozen-withdraw-001")
      .send({
        withdrawalAccountId: destination.id,
        amount: "100.00",
      });

    expect(withdrawal.status).toBe(409);
    expect(withdrawal.body.error.code).toBe("ACCOUNT_FROZEN");

    const unchanged = await prisma.account.findUniqueOrThrow({ where: { id: account.id } });
    expect(unchanged.balanceMinor).toBe(20000n);
    expect(await prisma.externalTransaction.count()).toBe(0);
  });

  it("allows money movement again after the account is active", async () => {
    const alice = await register("alice-unfrozen@example.com", "Alice");
    const bob = await register("bob-unfrozen@example.com", "Bob");
    const fromAccount = await prisma.account.findFirstOrThrow({
      where: { userId: alice.user.id, currency: "NGN" },
    });
    const toAccount = await prisma.account.findFirstOrThrow({
      where: { userId: bob.user.id, currency: "NGN" },
    });
    await prisma.account.update({
      where: { id: fromAccount.id },
      data: { balanceMinor: 10000n, status: "ACTIVE" },
    });

    const transfer = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "unfrozen-sender-001")
      .send({
        fromAccountId: fromAccount.id,
        toAccountId: toAccount.id,
        amount: "10.00",
      });

    expect(transfer.status).toBe(201);
    const updated = await prisma.account.findUniqueOrThrow({ where: { id: fromAccount.id } });
    expect(updated.balanceMinor).toBe(9000n);
  });
});
