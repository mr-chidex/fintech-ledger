import dotenv from "dotenv";

dotenv.config();

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

function optional(name: string, fallback = ""): string {
  return process.env[name]?.trim() || fallback;
}

export const env = {
  nodeEnv: process.env.NODE_ENV ?? "development",
  port: Number(process.env.PORT ?? 3000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET"),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN ?? "1h",
  logLevel: process.env.LOG_LEVEL ?? "info",
  flutterwave: {
    publicKey: required("FLUTTERWAVE_PUBLIC_KEY"),
    secretKey: required("FLUTTERWAVE_SECRET_KEY"),
    webhookHash: optional("FLUTTERWAVE_WEBHOOK_HASH"),
    baseUrl: optional("FLUTTERWAVE_BASE_URL", "https://api.flutterwave.com/v3"),
  },
  redisUrl: optional("REDIS_URL"),
};
