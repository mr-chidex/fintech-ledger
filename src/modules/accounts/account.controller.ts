import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { requireParam } from "../../lib/params";
import { accountService } from "./account.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const accountController = {
  async list(req: Request, res: Response, next: NextFunction) {
    try {
      const accounts = await accountService.listForUser(requireUserId(req));
      res.json({ accounts });
    } catch (error) {
      next(error);
    }
  },

  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await accountService.getForUser(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },

  async create(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await accountService.createForUser(requireUserId(req), req.body.currency);
      res.status(201).json({ account });
    } catch (error) {
      next(error);
    }
  },

  async ledger(req: Request, res: Response, next: NextFunction) {
    try {
      const entries = await accountService.listLedger(
        requireUserId(req),
        requireParam(req.params.id, "id")
      );
      res.json({ entries });
    } catch (error) {
      next(error);
    }
  },
};
