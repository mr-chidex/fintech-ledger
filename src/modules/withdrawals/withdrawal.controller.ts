import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { requireParam } from "../../lib/params";
import { withdrawalService } from "./withdrawal.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

function requireIdempotencyKey(req: Request): string {
  const idempotencyKey = req.header("X-Idempotency")?.trim();
  if (!idempotencyKey) {
    throw new AppError(400, "MISSING_IDEMPOTENCY_KEY", "Missing X-Idempotency header");
  }
  if (idempotencyKey.length < 8 || idempotencyKey.length > 255) {
    throw new AppError(400, "INVALID_IDEMPOTENCY_KEY", "X-Idempotency must be 8 to 255 characters");
  }
  return idempotencyKey;
}

export const withdrawalController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawals = await withdrawalService.listForUser(requireUserId(req));
      res.json({ withdrawals });
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawal = await withdrawalService.create({
        userId: requireUserId(req),
        withdrawalAccountId: req.body.withdrawalAccountId,
        amount: req.body.amount,
        idempotencyKey: requireIdempotencyKey(req),
      });
      const statusCode = withdrawal.status === "PENDING" ? 202 : 201;
      res.status(statusCode).json({ withdrawal });
    } catch (error) {
      next(error);
    }
  },

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawal = await withdrawalService.getForUser(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ withdrawal });
    } catch (error) {
      next(error);
    }
  },

  async refresh(req: Request, res: Response, next: NextFunction) {
    try {
      const withdrawal = await withdrawalService.refresh(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ withdrawal });
    } catch (error) {
      next(error);
    }
  },
};
