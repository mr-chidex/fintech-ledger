import { randomUUID } from "crypto";
import { AppError } from "../errors/app-error";
import { getRedis } from "./redis";

const RELEASE_LOCK_SCRIPT = `
  if redis.call("GET", KEYS[1]) == ARGV[1] then
    return redis.call("DEL", KEYS[1])
  end
  return 0
`;

export async function withLock<T>(
  key: string,
  ttlMs: number,
  fn: () => Promise<T>
): Promise<T> {
  const redis = getRedis();
  if (!redis) {
    return fn();
  }

  const token = randomUUID();
  const acquired = await redis.set(key, token, "PX", ttlMs, "NX");
  if (acquired !== "OK") {
    throw new AppError(409, "RESOURCE_LOCKED", "This action is already in progress");
  }

  try {
    return await fn();
  } finally {
    await redis.eval(RELEASE_LOCK_SCRIPT, 1, key, token).catch(() => undefined);
  }
}
