import { z } from "zod";

export const createWithdrawalSchema = z.object({
  withdrawalAccountId: z.string().uuid(),
  amount: z.string(),
});
