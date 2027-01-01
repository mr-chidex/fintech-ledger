import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { requireParam } from "../../lib/params";
import { transferService } from "./transfer.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const transferController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const transfers = await transferService.listForUser(requireUserId(req));
      res.json({ transfers });
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const idempotencyKey = req.header("X-Idempotency")?.trim();
      if (!idempotencyKey) {
        throw new AppError(400, "MISSING_IDEMPOTENCY_KEY", "Missing X-Idempotency header");
      }
      if (idempotencyKey.length < 8 || idempotencyKey.length > 255) {
        throw new AppError(400, "INVALID_IDEMPOTENCY_KEY", "X-Idempotency must be 8 to 255 characters");
      }

      const result = await transferService.create({
        userId: requireUserId(req),
        fromAccountId: req.body.fromAccountId,
        toAccountId: req.body.toAccountId,
        amount: req.body.amount,
        idempotencyKey,
      });

      res.status(result.statusCode).json(result.body);
    } catch (error) {
      next(error);
    }
  },

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const transfer = await transferService.getForUser(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ transfer });
    } catch (error) {
      next(error);
    }
  },
};
