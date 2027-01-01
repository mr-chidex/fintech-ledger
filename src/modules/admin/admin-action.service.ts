import { Prisma } from "../../generated/prisma/client";
import { AppError } from "../../errors/app-error";
import { prisma } from "../../lib/prisma";
import { serializeAccount } from "../accounts/account.serializer";
import { webhookService } from "../webhooks/webhook.service";
import { flutterwaveWebhookSchema } from "../webhooks/webhook.validator";
import { withdrawalService } from "../withdrawals/withdrawal.service";

async function writeAudit(input: {
  actorUserId: string;
  action: "ACCOUNT_FREEZE" | "ACCOUNT_UNFREEZE" | "WITHDRAWAL_REFRESH" | "WEBHOOK_RETRY";
  targetType: string;
  targetId: string;
  metadata?: Prisma.InputJsonValue;
}) {
  await prisma.auditLog.create({
    data: {
      actorUserId: input.actorUserId,
      action: input.action,
      targetType: input.targetType,
      targetId: input.targetId,
      metadata: input.metadata,
    },
  });
}

export const adminActionService = {
  async freezeAccount(actorUserId: string, accountId: string, reason?: string) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
    }
    if (account.status === "CLOSED") {
      throw new AppError(409, "ACCOUNT_NOT_ACTIVE", "Closed accounts cannot be frozen");
    }

    const updated =
      account.status === "FROZEN"
        ? account
        : await prisma.account.update({
            where: { id: accountId },
            data: { status: "FROZEN" },
          });

    await writeAudit({
      actorUserId,
      action: "ACCOUNT_FREEZE",
      targetType: "account",
      targetId: accountId,
      metadata: { reason: reason ?? null, previousStatus: account.status },
    });

    return serializeAccount(updated);
  },

  async unfreezeAccount(actorUserId: string, accountId: string, reason?: string) {
    const account = await prisma.account.findUnique({ where: { id: accountId } });
    if (!account) {
      throw new AppError(404, "ACCOUNT_NOT_FOUND", "Account not found");
    }
    if (account.status === "CLOSED") {
      throw new AppError(409, "ACCOUNT_NOT_ACTIVE", "Closed accounts cannot be unfrozen");
    }

    const updated =
      account.status === "ACTIVE"
        ? account
        : await prisma.account.update({
            where: { id: accountId },
            data: { status: "ACTIVE" },
          });

    await writeAudit({
      actorUserId,
      action: "ACCOUNT_UNFREEZE",
      targetType: "account",
      targetId: accountId,
      metadata: { reason: reason ?? null, previousStatus: account.status },
    });

    return serializeAccount(updated);
  },

  async refreshWithdrawal(actorUserId: string, withdrawalId: string) {
    const withdrawal = await withdrawalService.refreshById(withdrawalId);
    await writeAudit({
      actorUserId,
      action: "WITHDRAWAL_REFRESH",
      targetType: "withdrawal",
      targetId: withdrawalId,
      metadata: { status: withdrawal.status },
    });
    return withdrawal;
  },

  async retryWebhook(actorUserId: string, webhookId: string) {
    const event = await prisma.webhookEvent.findUnique({ where: { id: webhookId } });
    if (!event) {
      throw new AppError(404, "WEBHOOK_NOT_FOUND", "Webhook event not found");
    }
    if (event.status !== "FAILED") {
      throw new AppError(409, "WEBHOOK_NOT_RETRYABLE", "Only failed webhook events can be retried");
    }

    const parsed = flutterwaveWebhookSchema.safeParse(event.payload);
    if (!parsed.success) {
      throw new AppError(400, "INVALID_WEBHOOK_PAYLOAD", "Stored webhook payload is invalid");
    }

    const result = await webhookService.handleFlutterwave(parsed.data);
    await writeAudit({
      actorUserId,
      action: "WEBHOOK_RETRY",
      targetType: "webhook",
      targetId: webhookId,
      metadata: { status: result.status, duplicate: result.duplicate },
    });

    const updated = await prisma.webhookEvent.findUniqueOrThrow({ where: { id: webhookId } });
    return {
      webhook: {
        id: updated.id,
        provider: updated.provider,
        providerEventId: updated.providerEventId,
        eventType: updated.eventType,
        status: updated.status,
        errorMessage: updated.errorMessage,
        processedAt: updated.processedAt,
        createdAt: updated.createdAt,
      },
      result,
    };
  },
};
