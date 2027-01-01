import { AppError } from "../errors/app-error";
import { logger } from "../lib/logger";
import { prisma } from "../lib/prisma";
import { withLock } from "../lib/lock";
import { withdrawalService } from "../modules/withdrawals/withdrawal.service";

const RETRY_INTERVAL_MS = 60_000;
const MIN_PENDING_AGE_MS = 30_000;

let timer: NodeJS.Timeout | null = null;

async function retryPendingPayouts() {
  await withLock("lock:payout-retry", 50_000, async () => {
    const pending = await prisma.externalTransaction.findMany({
      where: {
        type: "WITHDRAWAL",
        status: "PENDING",
        providerReference: { not: null },
        createdAt: { lte: new Date(Date.now() - MIN_PENDING_AGE_MS) },
      },
      take: 25,
      orderBy: { createdAt: "asc" },
    });

    for (const withdrawal of pending) {
      try {
        await withdrawalService.finalizeFromProvider(Number(withdrawal.providerReference));
      } catch (error) {
        logger.warn(
          { err: error, withdrawalId: withdrawal.id },
          "Pending payout retry failed"
        );
      }
    }
  }).catch((error) => {
    if (error instanceof AppError && error.code === "RESOURCE_LOCKED") {
      return;
    }
    logger.warn({ err: error }, "Payout retry job failed");
  });
}

export function startPayoutRetryWorker() {
  if (timer) {
    return;
  }
  timer = setInterval(() => {
    void retryPendingPayouts();
  }, RETRY_INTERVAL_MS);
  timer.unref();
}

export function stopPayoutRetryWorker() {
  if (!timer) {
    return;
  }
  clearInterval(timer);
  timer = null;
}
