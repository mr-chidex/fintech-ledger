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

describe("withdrawal bank accounts", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("requires authentication to list banks", async () => {
    const response = await request(app).get("/banks");
    expect(response.status).toBe(401);
  });

  it("rejects an account number that is not 10 digits", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Bank User",
      email: "bank@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .post("/withdrawal-accounts")
      .set("Authorization", `Bearer ${register.body.token}`)
      .send({ bankCode: "044", accountNumber: "12345" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });
});
