import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";

type Credentials = {
  email: string;
  password: string;
  name?: string;
};

function signToken(user: { id: string; email: string }): string {
  return jwt.sign({ email: user.email, role: "USER" }, env.jwtSecret, {
    subject: user.id,
    expiresIn: env.jwtExpiresIn as jwt.SignOptions["expiresIn"],
  });
}

export const authService = {
  async register(input: Required<Credentials>) {
    const existing = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (existing) {
      throw new AppError(409, "EMAIL_IN_USE", "An account with this email already exists");
    }

    const passwordHash = await bcrypt.hash(input.password, 12);
    const user = await prisma.user.create({
      data: {
        email: input.email.toLowerCase(),
        name: input.name,
        passwordHash,
        accounts: {
          create: {
            currency: "NGN",
            balanceMinor: 0n,
          },
        },
      },
    });

    return {
      token: signToken(user),
      user: { id: user.id, email: user.email, name: user.name },
    };
  },

  async login(input: Credentials) {
    const user = await prisma.user.findUnique({ where: { email: input.email.toLowerCase() } });
    if (!user) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    const matches = await bcrypt.compare(input.password, user.passwordHash);
    if (!matches) {
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid email or password");
    }

    return {
      token: signToken(user),
      user: { id: user.id, email: user.email, name: user.name },
    };
  },
};
