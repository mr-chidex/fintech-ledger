import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { withdrawalAccountService } from "./withdrawal-account.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const withdrawalAccountController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const accounts = await withdrawalAccountService.listForUser(requireUserId(req));
      res.json({ accounts });
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await withdrawalAccountService.saveForUser(
        requireUserId(req),
        req.body.bankCode,
        req.body.accountNumber
      );
      res.status(201).json({ account });
    } catch (error) {
      next(error);
    }
  },
};
