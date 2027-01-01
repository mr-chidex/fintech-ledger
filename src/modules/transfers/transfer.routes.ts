import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { transferController } from "./transfer.controller";
import { createTransferSchema } from "./transfer.validator";

export const transferRouter = Router();

transferRouter.use(requireAuth);
transferRouter.get("/", transferController.list);
transferRouter.post("/", validateBody(createTransferSchema), transferController.create);
transferRouter.get("/:id", transferController.get);
