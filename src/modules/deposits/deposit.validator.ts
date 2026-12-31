import { z } from "zod";

export const simulateDepositSchema = z.object({
  amount: z.string(),
});

export const verifyDepositSchema = z.object({
  transactionId: z.coerce.number().int().positive(),
});
