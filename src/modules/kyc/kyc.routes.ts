import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { kycController } from "./kyc.controller";
import { submitKycSchema } from "./kyc.validator";

export const kycRouter = Router();

kycRouter.use(requireAuth);
kycRouter.get("/", kycController.get);
kycRouter.post("/", validateBody(submitKycSchema), kycController.submit);
