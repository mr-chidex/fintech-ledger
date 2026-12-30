import { AppError } from "../errors/app-error";

const AMOUNT_PATTERN = /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/;

export function parseAmountToMinor(value: unknown): bigint {
  if (typeof value !== "string" || !AMOUNT_PATTERN.test(value)) {
    throw new AppError(
      400,
      "INVALID_AMOUNT",
      "Amount must be a positive decimal string with up to 2 places, for example \"10.50\""
    );
  }

  const [whole, fraction = ""] = value.split(".");
  const minor = BigInt(whole) * 100n + BigInt((fraction + "00").slice(0, 2));

  if (minor <= 0n) {
    throw new AppError(400, "INVALID_AMOUNT", "Amount must be greater than zero");
  }

  return minor;
}

export function formatMinor(minor: bigint): string {
  const negative = minor < 0n;
  const absolute = negative ? -minor : minor;
  const whole = absolute / 100n;
  const fraction = (absolute % 100n).toString().padStart(2, "0");
  return `${negative ? "-" : ""}${whole.toString()}.${fraction}`;
}

export function serializeMinor(minor: bigint): string {
  return minor.toString();
}
