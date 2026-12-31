import { Router } from "express";
import { accountRouter } from "../modules/accounts/account.routes";
import { authRouter } from "../modules/auth/auth.routes";
import { depositRouter } from "../modules/deposits/deposit.routes";
import { healthRouter } from "../modules/health/health.routes";
import { kycRouter } from "../modules/kyc/kyc.routes";
import { transferController } from "../modules/transfers/transfer.controller";
import { transferRouter } from "../modules/transfers/transfer.routes";
import { requireAuth } from "../middleware/auth";
import { validateBody } from "../middleware/validate";
import { createTransferSchema } from "../modules/transfers/transfer.validator";

export const apiRouter = Router();

apiRouter.use("/health", healthRouter);
apiRouter.use("/auth", authRouter);
apiRouter.use("/accounts", accountRouter);
apiRouter.use("/kyc", kycRouter);
apiRouter.use("/deposits", depositRouter);
apiRouter.use("/transfers", transferRouter);

// Original demo path, kept for compatibility.
apiRouter.post(
  "/transfer",
  requireAuth,
  validateBody(createTransferSchema),
  transferController.create
);
