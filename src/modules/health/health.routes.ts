import { Router } from "express";
import { prisma } from "../../lib/prisma";
import { isRedisConfigured, isRedisReady } from "../../lib/redis";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res, next) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    const redis = !isRedisConfigured()
      ? "disabled"
      : isRedisReady()
        ? "ok"
        : "unavailable";
    res.json({ status: "ok", redis });
  } catch (error) {
    next(error);
  }
});
