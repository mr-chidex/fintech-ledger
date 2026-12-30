import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { kycService } from "./kyc.service";

function requireUserId(req: Request): string {
  if (!req.user) {
    throw new AppError(401, "UNAUTHORIZED", "Authentication required");
  }
  return req.user.id;
}

export const kycController = {
  async get(req: Request, res: Response, next: NextFunction) {
    try {
      const profile = await kycService.getForUser(requireUserId(req));
      res.json(profile);
    } catch (error) {
      next(error);
    }
  },

  async submit(req: Request, res: Response, next: NextFunction) {
    try {
      const userId = requireUserId(req);
      const existing = await kycService.getForUser(userId);
      const profile = await kycService.submit({
        userId,
        idType: req.body.idType,
        identifier: req.body.identifier,
        phoneNumber: req.body.phoneNumber,
      });
      res.status(existing.virtualAccount ? 200 : 201).json(profile);
    } catch (error) {
      next(error);
    }
  },
};
