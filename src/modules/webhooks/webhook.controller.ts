import { NextFunction, Request, Response } from "express";
import { webhookService, assertWebhookSignature } from "./webhook.service";
import { flutterwaveWebhookSchema } from "./webhook.validator";
import { AppError } from "../../errors/app-error";

export const webhookController = {
  async flutterwave(req: Request, res: Response, next: NextFunction) {
    try {
      assertWebhookSignature(req.header("verif-hash") ?? undefined);

      const parsed = flutterwaveWebhookSchema.safeParse(req.body);
      if (!parsed.success) {
        throw new AppError(
          400,
          "INVALID_WEBHOOK_PAYLOAD",
          "Webhook payload is invalid",
          parsed.error.flatten()
        );
      }

      const result = await webhookService.handleFlutterwave(parsed.data);
      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
};
