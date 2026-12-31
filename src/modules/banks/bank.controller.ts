import { NextFunction, Request, Response } from "express";
import { bankService } from "./bank.service";

export const bankController = {
  async list(_req: Request, res: Response, next: NextFunction) {
    try {
      const banks = await bankService.listNigerianBanks();
      res.json({ banks });
    } catch (error) {
      next(error);
    }
  },

  async resolve(req: Request, res: Response, next: NextFunction) {
    try {
      const account = await bankService.resolveAccount(req.body.bankCode, req.body.accountNumber);
      res.json({ account });
    } catch (error) {
      next(error);
    }
  },
};
