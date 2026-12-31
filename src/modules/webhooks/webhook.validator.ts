import { z } from "zod";

export const flutterwaveWebhookSchema = z
  .object({
    event: z.string().min(1),
    data: z
      .object({
        id: z.union([z.number(), z.string()]),
        status: z.string().optional(),
        reference: z.string().optional(),
        tx_ref: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

export type FlutterwaveWebhookPayload = z.infer<typeof flutterwaveWebhookSchema>;
