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

describe("POST /kyc", () => {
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

  it("creates a virtual account after sandbox BVN verification", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Kyc User",
      email: "kyc@example.com",
      password: "Password123!",
    });

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("/virtual-account-numbers")) {
          return new Response(
            JSON.stringify({
              status: "success",
              message: "ok",
              data: {
                order_ref: "URF_KYC_TEST_1",
                flw_ref: "FLW_VA_KYC_TEST_1",
                account_number: "9587478607",
                bank_name: "Mock Bank",
              },
            }),
            { status: 200, headers: { "Content-Type": "application/json" } }
          );
        }
        throw new Error(`Unexpected fetch ${url}`);
      })
    );

    const created = await request(app)
      .post("/kyc")
      .set("Authorization", `Bearer ${register.body.token}`)
      .send({ idType: "BVN", identifier: "22222223883" });
    const profile = await request(app)
      .get("/kyc")
      .set("Authorization", `Bearer ${register.body.token}`);

    expect(created.status).toBe(201);
    expect(created.body.kyc.status).toBe("VERIFIED");
    expect(created.body.kyc.identifierLast4).toBe("3883");
    expect(created.body.virtualAccount.accountNumber).toBe("9587478607");
    expect(created.body.virtualAccount.bankName).toBe("Mock Bank");
    expect(profile.status).toBe(200);
    expect(profile.body.virtualAccount.accountNumber).toBe("9587478607");
  });
});
