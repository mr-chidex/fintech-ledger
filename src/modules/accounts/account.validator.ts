import { z } from "zod";

export const createAccountSchema = z.object({
  currency: z
    .string()
    .trim()
    .length(3)
    .transform((value) => value.toUpperCase())
    .default("NGN"),
});
