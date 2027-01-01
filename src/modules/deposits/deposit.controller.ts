import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { requireParam } from "../../lib/params";
import { depositService } from "./deposit.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const depositController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const deposits = await depositService.listForUser(requireUserId(req));
      res.json({ deposits });
    } catch (error) {
      next(error);
    }
  },

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const deposit = await depositService.getForUser(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ deposit });
    } catch (error) {
      next(error);
    }
  },

  async simulate(req: Request, res: Response, next: NextFunction) {
    try {
      const deposit = await depositService.simulate(requireUserId(req), req.body.amount);
      res.status(201).json({ message: "Deposit credited", deposit });
    } catch (error) {
      next(error);
    }
  },

  async verify(req: Request, res: Response, next: NextFunction) {
    try {
      const deposit = await depositService.verifyAndCredit(
        requireUserId(req),
        req.body.transactionId
      );
      res.status(201).json({ message: "Deposit credited", deposit });
    } catch (error) {
      next(error);
    }
  },
};
