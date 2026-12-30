import pino from "pino";
import { env } from "../config/env";

export const logger = pino({
  level: env.logLevel,
  redact: [
    "req.headers.authorization",
    "req.headers.verif-hash",
    "password",
    "passwordHash",
    "flutterwave.secretKey",
    "flutterwave.webhookHash",
    "req.body.identifier",
    "req.body.bvn",
    "req.body.nin",
    "bvn",
    "nin",
  ],
});
