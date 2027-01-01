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
  return response.body as {
    token: string;
    user: { id: string };
  };
}

async function fundedAccount(token: string, balanceMinor: bigint) {
  const list = await request(app).get("/accounts").set("Authorization", `Bearer ${token}`);
  const accountId = list.body.accounts[0].id as string;
  await prisma.account.update({
    where: { id: accountId },
    data: { balanceMinor },
  });
  return accountId;
}

describe("POST /transfers", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("treats emails as unique regardless of case and opens an NGN account", async () => {
    const first = await request(app).post("/auth/register").send({
      name: "Test User",
      email: "TeST@Email.com",
      password: "Password123!",
    });

    expect(first.status).toBe(201);
    expect(first.body.user.email).toBe("test@email.com");

    const duplicate = await request(app).post("/auth/register").send({
      name: "Test User",
      email: "test@email.com",
      password: "Password123!",
    });

    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error.code).toBe("EMAIL_IN_USE");

    const login = await request(app).post("/auth/login").send({
      email: "TEST@EMAIL.COM",
      password: "Password123!",
    });

    expect(login.status).toBe(200);

    const accounts = await request(app)
      .get("/accounts")
      .set("Authorization", `Bearer ${login.body.token}`);

    expect(accounts.body.accounts[0].currency).toBe("NGN");
  });

  it("rejects an invalid amount", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const fromAccountId = await fundedAccount(alice.token, 10000n);
    const toAccountId = await fundedAccount(bob.token, 0n);

    const response = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "invalid-amount-1")
      .send({ fromAccountId, toAccountId, amount: "-10.00" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("INVALID_AMOUNT");
  });

  it("moves money once and replays the same idempotency key", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const fromAccountId = await fundedAccount(alice.token, 10000n);
    const toAccountId = await fundedAccount(bob.token, 2500n);

    const payload = { fromAccountId, toAccountId, amount: "15.50" };
    const first = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "transfer-key-001")
      .send(payload);

    expect(first.status).toBe(201);
    expect(first.body.message).toBe("Transfer successful");

    const second = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "transfer-key-001")
      .send(payload);

    expect(second.status).toBe(201);
    expect(second.body.transfer.id).toBe(first.body.transfer.id);

    const aliceAccount = await prisma.account.findUniqueOrThrow({ where: { id: fromAccountId } });
    const bobAccount = await prisma.account.findUniqueOrThrow({ where: { id: toAccountId } });
    expect(aliceAccount.balanceMinor).toBe(8450n);
    expect(bobAccount.balanceMinor).toBe(4050n);

    const ledgerCount = await prisma.ledgerEntry.count();
    expect(ledgerCount).toBe(2);
  });

  it("rejects a reused idempotency key with a different payload", async () => {
    const alice = await register("alice@example.com", "Alice");
    const bob = await register("bob@example.com", "Bob");
    const fromAccountId = await fundedAccount(alice.token, 10000n);
    const toAccountId = await fundedAccount(bob.token, 0n);

    await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "transfer-key-002")
      .send({ fromAccountId, toAccountId, amount: "10.00" });

    const conflict = await request(app)
      .post("/transfers")
      .set("Authorization", `Bearer ${alice.token}`)
      .set("X-Idempotency", "transfer-key-002")
      .send({ fromAccountId, toAccountId, amount: "11.00" });

    expect(conflict.status).toBe(422);
    expect(conflict.body.error.code).toBe("IDEMPOTENCY_KEY_REUSED");
  });
});
