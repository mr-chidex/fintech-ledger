import { z } from "zod";

export const submitKycSchema = z.object({
  idType: z.enum(["BVN", "NIN"]),
  identifier: z
    .string()
    .trim()
    .regex(/^\d{11}$/, "BVN and NIN must be 11 digits"),
  phoneNumber: z
    .string()
    .trim()
    .regex(/^0\d{10}$/, "Phone number must be 11 digits starting with 0")
    .optional(),
});
