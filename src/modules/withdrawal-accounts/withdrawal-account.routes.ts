import { Router } from "express";
import { requireAuth } from "../../middleware/auth";
import { validateBody } from "../../middleware/validate";
import { resolveAccountSchema } from "../banks/bank.validator";
import { withdrawalAccountController } from "./withdrawal-account.controller";

export const withdrawalAccountRouter = Router();

withdrawalAccountRouter.use(requireAuth);
withdrawalAccountRouter.get("/", withdrawalAccountController.list);
withdrawalAccountRouter.post(
  "/",
  validateBody(resolveAccountSchema),
  withdrawalAccountController.create
);
