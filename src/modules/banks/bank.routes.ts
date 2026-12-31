import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { bankController } from "./bank.controller";
import { resolveAccountSchema } from "./bank.validator";

export const bankRouter = Router();

bankRouter.use(requireAuth);
bankRouter.get("/", bankController.list);
bankRouter.post("/resolve", validateBody(resolveAccountSchema), bankController.resolve);
