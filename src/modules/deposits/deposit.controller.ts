import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { depositService } from "./deposit.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const depositController = {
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
