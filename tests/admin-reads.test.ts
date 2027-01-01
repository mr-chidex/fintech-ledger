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

async function createAdmin() {
  const passwordHash = await bcrypt.hash("Password123!", 12);
  return prisma.user.create({
    data: {
      email: "admin@example.com",
      name: "Admin",
      passwordHash,
      role: "ADMIN",
    },
  });
}

async function adminToken() {
  await createAdmin();
  const login = await request(app).post("/admin/auth/login").send({
    email: "admin@example.com",
    password: "Password123!",
  });
  expect(login.status).toBe(200);
  return login.body.token as string;
}

describe("admin read endpoints", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects a normal user token on overview", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .get("/admin/overview")
      .set("Authorization", `Bearer ${register.body.token}`);

    expect(response.status).toBe(403);
  });

  it("returns overview, users, accounts, and ledger history", async () => {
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
    await prisma.account.update({
      where: { id: aliceAccount.id },
      data: { balanceMinor: 10000n },
    });
    await prisma.kycProfile.create({
      data: {
        userId: alice.body.user.id,
        idType: "BVN",
        identifierHash: "hash",
        identifierLast4: "3883",
        status: "VERIFIED",
        verifiedAt: new Date(),
      },
    });
    const transfer = await prisma.transfer.create({
      data: {
        fromAccountId: aliceAccount.id,
        toAccountId: bobAccount.id,
        amountMinor: 1500n,
        currency: "NGN",
        status: "COMPLETED",
        idempotencyKey: "admin-read-transfer",
        completedAt: new Date(),
      },
    });
    await prisma.ledgerEntry.create({
      data: {
        transferId: transfer.id,
        accountId: aliceAccount.id,
        direction: "DEBIT",
        amountMinor: 1500n,
        balanceAfter: 8500n,
      },
    });

    const overview = await request(app)
      .get("/admin/overview")
      .set("Authorization", `Bearer ${token}`);
    const users = await request(app)
      .get("/admin/users?search=alice")
      .set("Authorization", `Bearer ${token}`);
    const user = await request(app)
      .get(`/admin/users/${alice.body.user.id}`)
      .set("Authorization", `Bearer ${token}`);
    const kyc = await request(app)
      .get(`/admin/users/${alice.body.user.id}/kyc`)
      .set("Authorization", `Bearer ${token}`);
    const transactions = await request(app)
      .get(`/admin/users/${alice.body.user.id}/transactions`)
      .set("Authorization", `Bearer ${token}`);
    const userAccounts = await request(app)
      .get(`/admin/users/${alice.body.user.id}/accounts`)
      .set("Authorization", `Bearer ${token}`);
    const accounts = await request(app)
      .get("/admin/accounts?search=alice@example.com")
      .set("Authorization", `Bearer ${token}`);
    const account = await request(app)
      .get(`/admin/accounts/${aliceAccount.id}`)
      .set("Authorization", `Bearer ${token}`);
    const ledger = await request(app)
      .get(`/admin/accounts/${aliceAccount.id}/ledger`)
      .set("Authorization", `Bearer ${token}`);
    const pagedUsers = await request(app)
      .get("/admin/users?page=1&limit=1")
      .set("Authorization", `Bearer ${token}`);

    expect(overview.status).toBe(200);
    expect(overview.body.overview.users).toBe(3);
    expect(overview.body.overview.currency).toBe("NGN");
    expect(users.status).toBe(200);
    expect(users.body.users).toHaveLength(1);
    expect(users.body.users[0].email).toBe("alice@example.com");
    expect(user.body.user.kyc.identifierLast4).toBe("3883");
    expect(user.body.user.kyc.identifierHash).toBeUndefined();
    expect(kyc.body.kyc.identifierLast4).toBe("3883");
    expect(transactions.body.transactions[0].id).toBe(transfer.id);
    expect(userAccounts.body.accounts[0].id).toBe(aliceAccount.id);
    expect(accounts.body.accounts[0].id).toBe(aliceAccount.id);
    expect(account.body.account.id).toBe(aliceAccount.id);
    expect(account.body.account.user.email).toBe("alice@example.com");
    expect(ledger.body.entries).toHaveLength(1);
    expect(ledger.body.entries[0].direction).toBe("DEBIT");
    expect(pagedUsers.body.users).toHaveLength(1);
    expect(pagedUsers.body.pagination.limit).toBe(1);
    expect(pagedUsers.body.pagination.total).toBe(3);
  });
});
