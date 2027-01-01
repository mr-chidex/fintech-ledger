import Redis from "ioredis";
import { env } from "../config/env";
import { logger } from "./logger";

let client: Redis | null = null;
let ready = false;

export function isRedisConfigured(): boolean {
  return Boolean(env.redisUrl);
}

export function isRedisReady(): boolean {
  return ready;
}

export function getRedis(): Redis | null {
  return ready ? client : null;
}

export async function connectRedis(): Promise<void> {
  if (!env.redisUrl) {
    return;
  }

  client = new Redis(env.redisUrl, {
    maxRetriesPerRequest: 1,
    enableReadyCheck: true,
    lazyConnect: true,
  });

  client.on("error", (error) => {
    ready = false;
    logger.warn({ err: error }, "Redis connection error");
  });

  try {
    await client.connect();
    await client.ping();
    ready = true;
    logger.info("Redis connected");
  } catch (error) {
    ready = false;
    logger.warn({ err: error }, "Redis unavailable; continuing without Redis features");
    client.disconnect();
    client = null;
  }
}

export async function disconnectRedis(): Promise<void> {
  ready = false;
  if (!client) {
    return;
  }
  await client.quit().catch(() => undefined);
  client = null;
}

export async function redisGet(key: string): Promise<string | null> {
  const redis = getRedis();
  if (!redis) {
    return null;
  }
  try {
    return await redis.get(key);
  } catch (error) {
    logger.warn({ err: error, key }, "Redis GET failed");
    return null;
  }
}

export async function redisSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  const redis = getRedis();
  if (!redis) {
    return;
  }
  try {
    await redis.set(key, value, "EX", ttlSeconds);
  } catch (error) {
    logger.warn({ err: error, key }, "Redis SET failed");
  }
}

export async function redisSetNx(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  const redis = getRedis();
  if (!redis) {
    return false;
  }
  try {
    const result = await redis.set(key, value, "EX", ttlSeconds, "NX");
    return result === "OK";
  } catch (error) {
    logger.warn({ err: error, key }, "Redis SET NX failed");
    return false;
  }
}
