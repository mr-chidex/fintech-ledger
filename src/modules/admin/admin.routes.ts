import { Router } from "express";
import { requireAdmin } from "../../middleware/auth";
import { validateBody, validateQuery } from "../../middleware/validate";
import { loginSchema } from "../auth/auth.validator";
import { adminAuthController } from "./admin-auth.controller";
import { adminController } from "./admin.controller";
import { adminListQuerySchema, adminReasonSchema } from "./admin.validator";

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
adminRouter.get(
  "/users/:id/audit-logs",
  validateQuery(adminListQuerySchema),
  adminController.listUserAuditLogs
);
adminRouter.get("/users/:id", adminController.getUser);
adminRouter.get("/accounts", validateQuery(adminListQuerySchema), adminController.listAccounts);
adminRouter.get(
  "/accounts/:id/ledger",
  validateQuery(adminListQuerySchema),
  adminController.listAccountLedger
);
adminRouter.get("/accounts/:id", adminController.getAccount);
adminRouter.post(
  "/accounts/:id/freeze",
  validateBody(adminReasonSchema),
  adminController.freezeAccount
);
adminRouter.post(
  "/accounts/:id/unfreeze",
  validateBody(adminReasonSchema),
  adminController.unfreezeAccount
);
adminRouter.get("/transfers", validateQuery(adminListQuerySchema), adminController.listTransfers);
adminRouter.get("/transfers/:id", adminController.getTransfer);
adminRouter.get("/deposits", validateQuery(adminListQuerySchema), adminController.listDeposits);
adminRouter.get("/deposits/:id", adminController.getDeposit);
adminRouter.get("/withdrawals", validateQuery(adminListQuerySchema), adminController.listWithdrawals);
adminRouter.get("/withdrawals/:id", adminController.getWithdrawal);
adminRouter.post("/withdrawals/:id/refresh", adminController.refreshWithdrawal);
adminRouter.get("/kyc", validateQuery(adminListQuerySchema), adminController.listKyc);
adminRouter.get("/kyc/:id", adminController.getKyc);
adminRouter.get(
  "/virtual-accounts",
  validateQuery(adminListQuerySchema),
  adminController.listVirtualAccounts
);
adminRouter.get("/virtual-accounts/:id", adminController.getVirtualAccount);
adminRouter.get(
  "/withdrawal-accounts",
  validateQuery(adminListQuerySchema),
  adminController.listWithdrawalAccounts
);
adminRouter.get("/withdrawal-accounts/:id", adminController.getWithdrawalAccount);
adminRouter.get("/webhooks", validateQuery(adminListQuerySchema), adminController.listWebhooks);
adminRouter.get("/webhooks/:id", adminController.getWebhook);
adminRouter.post("/webhooks/:id/retry", adminController.retryWebhook);
adminRouter.get("/audit-logs", validateQuery(adminListQuerySchema), adminController.listAuditLogs);
adminRouter.get("/audit-logs/:id", adminController.getAuditLog);
