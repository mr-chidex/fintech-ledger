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
  await prisma.transfer.deleteMany();
  await prisma.idempotencyKey.deleteMany();
  await prisma.account.deleteMany();
  await prisma.user.deleteMany();
}

describe("POST /kyc", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("rejects a BVN that is not 11 digits", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Kyc User",
      email: "kyc@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .post("/kyc")
      .set("Authorization", `Bearer ${register.body.token}`)
      .send({ idType: "BVN", identifier: "12345" });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("VALIDATION_ERROR");
  });

  it("returns an empty KYC profile before verification", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Kyc User",
      email: "kyc@example.com",
      password: "Password123!",
    });

    const response = await request(app)
      .get("/kyc")
      .set("Authorization", `Bearer ${register.body.token}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ kyc: null, virtualAccount: null });
  });
});
