import { createApp } from "./app";
import { env } from "./config/env";
import { startPayoutRetryWorker, stopPayoutRetryWorker } from "./jobs/payout-retry";
import { logger } from "./lib/logger";
import { prisma } from "./lib/prisma";
import { connectRedis, disconnectRedis } from "./lib/redis";

async function main() {
  await prisma.$connect();
  await connectRedis();
  startPayoutRetryWorker();

  const app = createApp();
  const server = app.listen(env.port, () => {
    logger.info({ port: env.port }, "Fintech API listening");
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down");
    stopPayoutRetryWorker();
    server.close(async () => {
      await disconnectRedis();
      await prisma.$disconnect();
      process.exit(0);
    });
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch(async (error) => {
  logger.error({ err: error }, "Failed to start server");
  await disconnectRedis();
  await prisma.$disconnect();
  process.exit(1);
});
