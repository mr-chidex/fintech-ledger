import { Router } from "express";
import { requireAdmin } from "../../middleware/auth";
import { validateBody, validateQuery } from "../../middleware/validate";
import { loginSchema } from "../auth/auth.validator";
import { adminAuthController } from "./admin-auth.controller";
import { adminController } from "./admin.controller";
import { adminListQuerySchema } from "./admin.validator";

export const adminRouter = Router();

adminRouter.post("/auth/login", validateBody(loginSchema), adminAuthController.login);

adminRouter.use(requireAdmin);
adminRouter.get("/auth/me", adminAuthController.me);
adminRouter.get("/overview", adminController.overview);
adminRouter.get("/users", validateQuery(adminListQuerySchema), adminController.listUsers);
adminRouter.get("/users/:id/accounts", adminController.listUserAccounts);
adminRouter.get("/users/:id/kyc", adminController.getUserKyc);
adminRouter.get(
  "/users/:id/transactions",
  validateQuery(adminListQuerySchema),
  adminController.listUserTransactions
);
adminRouter.get("/users/:id", adminController.getUser);
adminRouter.get("/accounts", validateQuery(adminListQuerySchema), adminController.listAccounts);
adminRouter.get(
  "/accounts/:id/ledger",
  validateQuery(adminListQuerySchema),
  adminController.listAccountLedger
);
adminRouter.get("/accounts/:id", adminController.getAccount);
