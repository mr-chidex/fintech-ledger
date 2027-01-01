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
});
