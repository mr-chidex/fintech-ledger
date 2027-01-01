import { NextFunction, Request, Response } from "express";
import { AppError } from "../../errors/app-error";
import { adminAuthService } from "./admin-auth.service";

export const adminAuthController = {
  async login(req: Request, res: Response, next: NextFunction) {
    try {
      const result = await adminAuthService.login(req.body);
      res.json(result);
    } catch (error) {
      next(error);
    }
  },

  async me(req: Request, res: Response, next: NextFunction) {
    try {
      if (!req.user) {
        throw new AppError(401, "UNAUTHORIZED", "Authentication required");
      }
      const user = await adminAuthService.me(req.user.id);
      res.json({ user });
    } catch (error) {
      next(error);
    }
  },
};
