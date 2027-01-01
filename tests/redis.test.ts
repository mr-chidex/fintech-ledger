import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  connectRedis,
  disconnectRedis,
  getRedis,
  redisGet,
  redisSet,
} from "../src/lib/redis";
import { withLock } from "../src/lib/lock";

describe("redis safe uses", () => {
  beforeAll(async () => {
    await connectRedis();
  });

  afterAll(async () => {
    await disconnectRedis();
  });

  it("stores cache and lock keys without storing balances", async () => {
    const redis = getRedis();
    if (!redis) {
      return;
    }

    await redisSet("cache:banks:NG", JSON.stringify([{ code: "044", name: "Access Bank" }]), 60);
    const cached = await redisGet("cache:banks:NG");
    expect(cached).toContain("Access Bank");

    const locked = await withLock("lock:test:step11", 5_000, async () => "ok");
    expect(locked).toBe("ok");

    const keys = await redis.keys("*");
    expect(keys.some((key) => /balance/i.test(key))).toBe(false);
    expect(keys.some((key) => key.startsWith("account:"))).toBe(false);

    await redis.del("cache:banks:NG", "lock:test:step11");
  });
});
