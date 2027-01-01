import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { withdrawalController } from "./withdrawal.controller";
import { createWithdrawalSchema } from "./withdrawal.validator";

export const withdrawalRouter = Router();

withdrawalRouter.use(requireAuth);
withdrawalRouter.get("/", withdrawalController.list);
withdrawalRouter.post("/", validateBody(createWithdrawalSchema), withdrawalController.create);
withdrawalRouter.get("/:id", withdrawalController.get);
withdrawalRouter.post("/:id/refresh", withdrawalController.refresh);
