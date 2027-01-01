import { AppError } from "../errors/app-error";

export function assertAccountCanMoveMoney(
  account: { status: string },
  message = "Account must be active"
) {
  if (account.status === "FROZEN") {
    throw new AppError(409, "ACCOUNT_FROZEN", "This account is frozen");
  }
  if (account.status !== "ACTIVE") {
    throw new AppError(409, "ACCOUNT_NOT_ACTIVE", message);
  }
}
