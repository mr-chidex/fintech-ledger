import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { depositController } from "./deposit.controller";
import { simulateDepositSchema, verifyDepositSchema } from "./deposit.validator";

export const depositRouter = Router();

depositRouter.use(requireAuth);
depositRouter.get("/", depositController.list);
depositRouter.post("/simulate", validateBody(simulateDepositSchema), depositController.simulate);
depositRouter.post("/verify", validateBody(verifyDepositSchema), depositController.verify);
depositRouter.get("/:id", depositController.get);
