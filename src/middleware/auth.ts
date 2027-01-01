import { NextFunction, Request, Response } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { AppError } from "../errors/app-error";
import { prisma } from "../lib/prisma";
import { AuthUser, UserRole } from "../types/auth";

type JwtPayload = {
  sub: string;
  email: string;
  role?: UserRole;
};

function readBearerToken(req: Request): string {
  const header = req.header("Authorization");
  if (!header?.startsWith("Bearer ")) {
    throw new AppError(401, "UNAUTHORIZED", "Missing or invalid Authorization header");
  }
  return header.slice(7);
}

function verifyToken(token: string): JwtPayload {
  try {
    return jwt.verify(token, env.jwtSecret) as JwtPayload;
  } catch {
    throw new AppError(401, "UNAUTHORIZED", "Invalid or expired access token");
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  try {
    const payload = verifyToken(readBearerToken(req));
    const user: AuthUser = {
      id: payload.sub,
      email: payload.email,
      role: payload.role === "ADMIN" ? "ADMIN" : "USER",
    };
    req.user = user;
    next();
  } catch (error) {
    next(error);
  }
}

export async function requireAdmin(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const payload = verifyToken(readBearerToken(req));
    if (payload.role !== "ADMIN") {
      throw new AppError(403, "FORBIDDEN", "Admin access required");
    }

    const account = await prisma.user.findUnique({ where: { id: payload.sub } });
    if (!account || account.role !== "ADMIN") {
      throw new AppError(403, "FORBIDDEN", "Admin access required");
    }

    req.user = {
      id: account.id,
      email: account.email,
      role: "ADMIN",
    };
    next();
  } catch (error) {
    next(error);
  }
}
