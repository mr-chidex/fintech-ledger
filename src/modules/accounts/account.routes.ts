import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { accountController } from "./account.controller";
import { createAccountSchema } from "./account.validator";

export const accountRouter = Router();

accountRouter.use(requireAuth);
accountRouter.get("/", accountController.list);
accountRouter.post("/", validateBody(createAccountSchema), accountController.create);
accountRouter.get("/:id", accountController.get);
accountRouter.get("/:id/ledger", accountController.ledger);
