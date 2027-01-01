import { z } from "zod";

const optionalDate = z
  .string()
  .trim()
  .optional()
  .refine((value) => value === undefined || !Number.isNaN(Date.parse(value)), {
    message: "Date must be a valid ISO date",
  })
  .transform((value) => (value ? new Date(value) : undefined));

export const adminReasonSchema = z.object({
  reason: z.string().trim().min(1).max(255).optional(),
});

export const adminListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(255).optional(),
  status: z.string().trim().max(50).optional(),
  type: z.string().trim().max(50).optional(),
  from: optionalDate,
  to: optionalDate,
});

export type AdminListQuery = z.infer<typeof adminListQuerySchema>;

export function paginationMeta(query: AdminListQuery, total: number) {
  return {
    page: query.page,
    limit: query.limit,
    total,
    totalPages: Math.max(1, Math.ceil(total / query.limit)),
  };
}

export function skipTake(query: AdminListQuery) {
  return {
    skip: (query.page - 1) * query.limit,
    take: query.limit,
  };
}

export function dateRange(query: AdminListQuery) {
  if (!query.from && !query.to) {
    return undefined;
  }
  return {
    ...(query.from ? { gte: query.from } : {}),
    ...(query.to ? { lte: query.to } : {}),
  };
}
