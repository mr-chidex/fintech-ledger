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

describe("admin audit log reads", () => {
  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    await resetDatabase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("lists global and user-scoped admin audit history", async () => {
    const passwordHash = await bcrypt.hash("Password123!", 12);
    const admin = await prisma.user.create({
      data: {
        email: "admin@example.com",
        name: "Admin",
        passwordHash,
        role: "ADMIN",
      },
    });
    const alice = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const aliceAccount = await prisma.account.findFirstOrThrow({
      where: { userId: alice.body.user.id, currency: "NGN" },
    });

    const login = await request(app).post("/admin/auth/login").send({
      email: "admin@example.com",
      password: "Password123!",
    });
    const token = login.body.token as string;

    const freezeLog = await prisma.auditLog.create({
      data: {
        actorUserId: admin.id,
        action: "ACCOUNT_FREEZE",
        targetType: "account",
        targetId: aliceAccount.id,
        metadata: { reason: "review" },
      },
    });

    const auth = { Authorization: `Bearer ${token}` };
    const allLogs = await request(app).get("/admin/audit-logs").set(auth);
    const loginLogs = await request(app).get("/admin/audit-logs?type=ADMIN_LOGIN").set(auth);
    const detail = await request(app).get(`/admin/audit-logs/${freezeLog.id}`).set(auth);
    const aliceLogs = await request(app)
      .get(`/admin/users/${alice.body.user.id}/audit-logs`)
      .set(auth);
    const adminLogs = await request(app)
      .get(`/admin/users/${admin.id}/audit-logs`)
      .set(auth);

    expect(allLogs.status).toBe(200);
    expect(allLogs.body.auditLogs.length).toBeGreaterThanOrEqual(2);
    expect(loginLogs.body.auditLogs).toHaveLength(1);
    expect(loginLogs.body.auditLogs[0].action).toBe("ADMIN_LOGIN");
    expect(detail.body.auditLog.id).toBe(freezeLog.id);
    expect(detail.body.auditLog.actor.email).toBe("admin@example.com");
    expect(aliceLogs.body.auditLogs).toHaveLength(1);
    expect(aliceLogs.body.auditLogs[0].id).toBe(freezeLog.id);
    expect(adminLogs.body.auditLogs.some((item: { action: string }) => item.action === "ADMIN_LOGIN")).toBe(
      true
    );
  });

  it("rejects a normal user token on audit log reads", async () => {
    const alice = await request(app).post("/auth/register").send({
      name: "Alice",
      email: "alice@example.com",
      password: "Password123!",
    });
    const auth = { Authorization: `Bearer ${alice.body.token}` };

    const allLogs = await request(app).get("/admin/audit-logs").set(auth);
    const userLogs = await request(app)
      .get(`/admin/users/${alice.body.user.id}/audit-logs`)
      .set(auth);

    expect(allLogs.status).toBe(403);
    expect(userLogs.status).toBe(403);
  });
});
