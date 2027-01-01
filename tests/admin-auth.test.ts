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

describe("admin authentication", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lets an admin sign in and read the current admin profile", async () => {
    const admin = await createAdmin();

    const login = await request(app).post("/admin/auth/login").send({
      email: "admin@example.com",
      password: "Password123!",
    });
    const me = await request(app)
      .get("/admin/auth/me")
      .set("Authorization", `Bearer ${login.body.token}`);

    expect(login.status).toBe(200);
    expect(login.body.user.role).toBe("ADMIN");
    expect(me.status).toBe(200);
    expect(me.body.user.id).toBe(admin.id);
    expect(await prisma.auditLog.count({ where: { action: "ADMIN_LOGIN" } })).toBe(1);
  });

  it("rejects a normal user on admin login and admin routes", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });

    const adminLogin = await request(app).post("/admin/auth/login").send({
      email: "alice@example.com",
      password: "Password123!",
    });
    const me = await request(app)
      .get("/admin/auth/me")
      .set("Authorization", `Bearer ${register.body.token}`);

    expect(adminLogin.status).toBe(403);
    expect(adminLogin.body.error.code).toBe("FORBIDDEN");
    expect(me.status).toBe(403);
    expect(me.body.error.code).toBe("FORBIDDEN");
  });

  it("rejects missing tokens and admin tokens issued by customer login", async () => {
    await createAdmin();
    const customerLogin = await request(app).post("/auth/login").send({
      email: "admin@example.com",
      password: "Password123!",
    });
    const missing = await request(app).get("/admin/overview");
    const customerToken = await request(app)
      .get("/admin/overview")
      .set("Authorization", `Bearer ${customerLogin.body.token}`);

    expect(customerLogin.status).toBe(200);
    expect(missing.status).toBe(401);
    expect(missing.body.error.code).toBe("UNAUTHORIZED");
    expect(customerToken.status).toBe(403);
    expect(customerToken.body.error.code).toBe("FORBIDDEN");
  });

  it("blocks a normal user token on every admin route", async () => {
    const register = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const token = register.body.token as string;
    const id = "00000000-0000-4000-8000-000000000001";
    const routes: Array<["get" | "post", string]> = [
      ["get", "/admin/auth/me"],
      ["get", "/admin/overview"],
      ["get", "/admin/users"],
      ["get", `/admin/users/${id}`],
      ["get", `/admin/users/${id}/accounts`],
      ["get", `/admin/users/${id}/kyc`],
      ["get", `/admin/users/${id}/transactions`],
      ["get", `/admin/users/${id}/audit-logs`],
      ["get", "/admin/accounts"],
      ["get", `/admin/accounts/${id}`],
      ["get", `/admin/accounts/${id}/ledger`],
      ["post", `/admin/accounts/${id}/freeze`],
      ["post", `/admin/accounts/${id}/unfreeze`],
      ["get", "/admin/transfers"],
      ["get", `/admin/transfers/${id}`],
      ["get", "/admin/deposits"],
      ["get", `/admin/deposits/${id}`],
      ["get", "/admin/withdrawals"],
      ["get", `/admin/withdrawals/${id}`],
      ["post", `/admin/withdrawals/${id}/refresh`],
      ["get", "/admin/kyc"],
      ["get", `/admin/kyc/${id}`],
      ["get", "/admin/virtual-accounts"],
      ["get", `/admin/virtual-accounts/${id}`],
      ["get", "/admin/withdrawal-accounts"],
      ["get", `/admin/withdrawal-accounts/${id}`],
      ["get", "/admin/webhooks"],
      ["get", `/admin/webhooks/${id}`],
      ["post", `/admin/webhooks/${id}/retry`],
      ["get", "/admin/audit-logs"],
      ["get", `/admin/audit-logs/${id}`],
    ];

    for (const [method, path] of routes) {
      const response = await request(app)
        [method](path)
        .set("Authorization", `Bearer ${token}`)
        .send({});
      expect(response.status, path).toBe(403);
      expect(response.body.error.code, path).toBe("FORBIDDEN");
    }
  });
});
