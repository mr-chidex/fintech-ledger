import { createHash, timingSafeEqual } from "crypto";
import { Prisma } from "../../generated/prisma/client";
import { env } from "../../config/env";
import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";
import { withLock } from "../../lib/lock";
import { redisGet, redisSet } from "../../lib/redis";
import { creditFromProviderTransactionId } from "../deposits/deposit.service";
import { withdrawalService } from "../withdrawals/withdrawal.service";
import { FlutterwaveWebhookPayload } from "./webhook.validator";

const WEBHOOK_DEDUPE_TTL_SECONDS = 24 * 60 * 60;

function hashesMatch(received: string, expected: string): boolean {
  const left = createHash("sha256").update(received).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export function assertWebhookSignature(headerValue: string | undefined): void {
  if (!env.flutterwave.webhookHash) {
    throw new AppError(
      503,
      "WEBHOOK_NOT_CONFIGURED",
      "Flutterwave webhook hash is not configured"
    );
  }
  if (!headerValue || !hashesMatch(headerValue, env.flutterwave.webhookHash)) {
    throw new AppError(401, "INVALID_WEBHOOK_SIGNATURE", "Invalid Flutterwave webhook signature");
  }
}

function providerEventId(payload: FlutterwaveWebhookPayload): string {
  const status = payload.data.status ?? "unknown";
  return `${payload.event}:${payload.data.id}:${status}`;
}

function asPositiveInt(value: number | string): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    throw new AppError(400, "INVALID_WEBHOOK_PAYLOAD", "Webhook transaction id is invalid");
  }
  return parsed;
}

async function markEvent(
  id: string,
  status: "PROCESSED" | "IGNORED" | "FAILED",
  errorMessage?: string
) {
  return prisma.webhookEvent.update({
    where: { id },
    data: {
      status,
      errorMessage: errorMessage ?? null,
      processedAt: new Date(),
    },
  });
}

async function processPayload(payload: FlutterwaveWebhookPayload) {
  if (payload.event === "charge.completed") {
    if ((payload.data.status ?? "").toLowerCase() !== "successful") {
      return { status: "IGNORED" as const, reason: "Charge was not successful" };
    }
    await creditFromProviderTransactionId(asPositiveInt(payload.data.id));
    return { status: "PROCESSED" as const };
  }

  if (payload.event === "transfer.completed") {
    const withdrawal = await withdrawalService.finalizeFromProvider(
      asPositiveInt(payload.data.id),
      payload.data.reference
    );
    if (!withdrawal) {
      return { status: "IGNORED" as const, reason: "No matching withdrawal" };
    }
    return { status: "PROCESSED" as const };
  }

  return { status: "IGNORED" as const, reason: `Unhandled event ${payload.event}` };
}

async function rememberWebhookResult(eventId: string, status: string) {
  if (status === "PROCESSED" || status === "IGNORED") {
    await redisSet(`webhook:dedupe:${eventId}`, status, WEBHOOK_DEDUPE_TTL_SECONDS);
  }
}

export const webhookService = {
  async handleFlutterwave(payload: FlutterwaveWebhookPayload) {
    const eventId = providerEventId(payload);
    return withLock(`lock:webhook:${eventId}`, 20_000, () =>
      handleFlutterwaveUnlocked(payload, eventId)
    );
  },
};

async function handleFlutterwaveUnlocked(
  payload: FlutterwaveWebhookPayload,
  eventId: string
) {
    const cached = await redisGet(`webhook:dedupe:${eventId}`);
    if (cached === "PROCESSED" || cached === "IGNORED") {
      const existing = await prisma.webhookEvent.findUnique({
        where: {
          provider_providerEventId: {
            provider: "flutterwave",
            providerEventId: eventId,
          },
        },
      });
      if (existing && (existing.status === "PROCESSED" || existing.status === "IGNORED")) {
        return { received: true, duplicate: true, status: existing.status };
      }
    }

    let event = await prisma.webhookEvent.findUnique({
      where: {
        provider_providerEventId: {
          provider: "flutterwave",
          providerEventId: eventId,
        },
      },
    });

    if (event && (event.status === "PROCESSED" || event.status === "IGNORED")) {
      await rememberWebhookResult(eventId, event.status);
      return { received: true, duplicate: true, status: event.status };
    }

    if (!event) {
      try {
        event = await prisma.webhookEvent.create({
          data: {
            provider: "flutterwave",
            providerEventId: eventId,
            eventType: payload.event,
            payload: payload as Prisma.InputJsonValue,
            status: "RECEIVED",
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
          event = await prisma.webhookEvent.findUniqueOrThrow({
            where: {
              provider_providerEventId: {
                provider: "flutterwave",
                providerEventId: eventId,
              },
            },
          });
          if (event.status === "PROCESSED" || event.status === "IGNORED") {
            await rememberWebhookResult(eventId, event.status);
            return { received: true, duplicate: true, status: event.status };
          }
        } else {
          throw error;
        }
      }
    }

    try {
      const result = await processPayload(payload);
      await markEvent(event.id, result.status, "reason" in result ? result.reason : undefined);
      await rememberWebhookResult(eventId, result.status);
      return { received: true, duplicate: false, status: result.status };
    } catch (error) {
      const message = error instanceof Error ? error.message : "Webhook processing failed";
      if (error instanceof AppError && error.statusCode < 500) {
        await markEvent(event.id, "IGNORED", message);
        await rememberWebhookResult(eventId, "IGNORED");
        return { received: true, duplicate: false, status: "IGNORED" as const };
      }
      await markEvent(event.id, "FAILED", message);
      throw error;
    }
}
