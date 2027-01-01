import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";

function signAdminToken(user: { id: string; email: string }): string {
  return jwt.sign({ email: user.email, role: "ADMIN" }, env.jwtSecret, {
    subject: user.id,
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

function serializeAdmin(user: { id: string; email: string; name: string; role: string }) {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
  };
}

export const adminAuthService = {
  async login(input: { email: string; password: string }) {
    const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (!user) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const matches = await bcrypt.compare(input.password, user.passwordHash);
    if (!matches) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    if (user.role !== "ADMIN") {
      throw new AppError(403, "FORBIDDEN", "Admin access required");
    }

    await prisma.auditLog.create({
      data: {
        actorUserId: user.id,
        action: "ADMIN_LOGIN",
        targetType: "user",
        targetId: user.id,
      },
    });

    return {
      token: signAdminToken(user),
      user: serializeAdmin(user),
    };
  },

  async me(userId: string) {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user || user.role !== "ADMIN") {
      throw new AppError(403, "FORBIDDEN", "Admin access required");
    }
    return serializeAdmin(user);
  },
};
