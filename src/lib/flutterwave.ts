import { env } from "../config/env";
import { AppError } from "../errors/app-error";

type FlutterwaveResponse<T> = {
  status: string;
  message: string;
  data: T;
};

export async function flutterwaveRequest<T>(
  path: string,
  init: RequestInit = {}
): Promise<FlutterwaveResponse<T>> {
  const response = await fetch(`${env.flutterwave.baseUrl}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.flutterwave.secretKey}`,
      "Content-Type": "application/json",
      Accept: "application/json",
      ...(init.headers ?? {}),
    },
  });

  let body: FlutterwaveResponse<T> | { status?: string; message?: string };
  try {
    body = (await response.json()) as FlutterwaveResponse<T>;
  } catch {
    throw new AppError(502, "FLUTTERWAVE_ERROR", "Flutterwave returned an invalid response");
  }

  if (!response.ok || body.status !== "success") {
    throw new AppError(
      502,
      "FLUTTERWAVE_ERROR",
      body.message ?? "Flutterwave request failed"
    );
  }

  return body as FlutterwaveResponse<T>;
}
