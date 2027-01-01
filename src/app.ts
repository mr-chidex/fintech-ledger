import cors from "cors";
import express from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import pinoHttp from "pino-http";
import { RedisStore } from "rate-limit-redis";
import { env } from "./config/env";
import { logger } from "./lib/logger";
import { getRedis } from "./lib/redis";
import { errorHandler } from "./middleware/error-handler";
import { requestId } from "./middleware/request-id";
import { apiRouter } from "./routes";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors());
  app.use(express.json({ limit: "32kb" }));
  app.use(requestId);

  if (env.nodeEnv !== "test") {
    app.use(
      pinoHttp({
        logger,
        genReqId: (req) => (req as express.Request).requestId ?? "",
      })
    );
    const redis = getRedis();
    app.use(
      rateLimit({
        windowMs: 60_000,
        limit: 120,
        standardHeaders: true,
        legacyHeaders: false,
        ...(redis
          ? {
              store: new RedisStore({
                sendCommand: (...args: string[]) =>
                  redis.call(args[0], ...args.slice(1)) as Promise<boolean | number | string>,
              }),
            }
          : {}),
      })
    );
  }

  app.use(apiRouter);
  app.use(errorHandler);

  return app;
}
