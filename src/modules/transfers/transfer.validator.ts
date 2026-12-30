import { z } from "zod";

export const createTransferSchema = z
  .object({
    fromAccountId: z.string().uuid(),
    toAccountId: z.string().uuid(),
    amount: z.string(),
  })
  .refine((value) => value.fromAccountId !== value.toAccountId, {
    message: "fromAccountId and toAccountId must be different",
    path: ["toAccountId"],
  });
