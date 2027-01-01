import { Router } from "express";
import { requireAdmin } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { loginSchema } from "../auth/auth.validator";
import { adminAuthController } from "./admin-auth.controller";

export const adminRouter = Router();

adminRouter.post("/auth/login", validateBody(loginSchema), adminAuthController.login);
adminRouter.get("/auth/me", requireAdmin, adminAuthController.me);
