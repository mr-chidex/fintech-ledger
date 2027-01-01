import { NextFunction, Request, Response } from "express";
import { requireParam } from "../../lib/params";
import { adminReadService } from "./admin.service";
import { AdminListQuery } from "./admin.validator";

function listQuery(req: Request): AdminListQuery {
  return req.validatedQuery as AdminListQuery;
}

export const adminController = {
  async overview(_req: Request, res: Response, next: NextFunction) {
    try {
      const overview = await adminReadService.overview();
      res.json({ overview });
    } catch (error) {
      next(error);
    }
  },

  async listUsers(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listUsers(listQuery(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async getUser(req: Request, res: Response, next: NextFunction) {
    try {
      const user = await adminReadService.getUser(requireParam(req.params.id, "id"));
      res.json({ user });
    } catch (error) {
      next(error);
    }
  },

  async listUserAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      const accounts = await adminReadService.listUserAccounts(requireParam(req.params.id, "id"));
      res.json({ accounts });
    } catch (error) {
      next(error);
    }
  },

  async getUserKyc(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await adminReadService.getUserKyc(requireParam(req.params.id, "id"));
      res.json(profile);
    } catch (error) {
      next(error);
    }
  },

  async listUserTransactions(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listUserTransactions(
        requireParam(req.params.id, "id"),
        listQuery(req)
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async listAccounts(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listAccounts(listQuery(req));
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async getAccount(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await adminReadService.getAccount(requireParam(req.params.id, "id"));
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },

  async listAccountLedger(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminReadService.listAccountLedger(
        requireParam(req.params.id, "id"),
        listQuery(req)
      );
      res.json(result);
    } catch (error) {
      next(error);
    }
  },
};
