import { AppError } from "../errors/app-error";

export function requireParam(value: string | string[] | undefined, name: string): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new AppError(400, "INVALID_PARAMETER", `Missing or invalid path parameter: ${name}`);
  }
  return value;
}
