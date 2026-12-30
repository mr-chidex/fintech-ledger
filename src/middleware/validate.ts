import { NextFunction, Request, Response } from "express";
import { ZodSchema } from "zod";
import { AppError } from "../errors/app-error";

export function validateBody(schema: ZodSchema) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const parsed = schema.safeParse(req.body);
    if (!parsed.success) {
      next(
        new AppError(400, "VALIDATION_ERROR", "Request body is invalid", parsed.error.flatten())
      );
      return;
    }
    req.body = parsed.data;
    next();
  };
}
