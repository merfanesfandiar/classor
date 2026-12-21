import Redis from "ioredis";

let instance: Redis | null = null;

export function getRedis(): Redis {
  instance ??= new Redis(process.env.REDIS_URL ?? "redis://localhost:6379", {
    maxRetriesPerRequest: 2,
    lazyConnect: false,
  });
  return instance;
}

export interface RateLimitResult {
  allowed: boolean;
  retryAfterSeconds: number;
}

/** Fixed-window counter. Cheap, predictable, and good enough for auth abuse. */
export async function consumeRateLimit(
  key: string,
  limit: number,
  windowSeconds: number,
): Promise<RateLimitResult> {
  const redis = getRedis();
  const fullKey = `rl:${key}`;
  const count = await redis.incr(fullKey);
  if (count === 1) {
    await redis.expire(fullKey, windowSeconds);
  }
  if (count > limit) {
    const ttl = await redis.ttl(fullKey);
    return { allowed: false, retryAfterSeconds: Math.max(ttl, 1) };
  }
  return { allowed: true, retryAfterSeconds: 0 };
}

const LOCKOUT_THRESHOLD = 10;
const LOCKOUT_SECONDS = 15 * 60;
const FAILURE_WINDOW_SECONDS = 15 * 60;

export async function isLockedOut(identityHash: string): Promise<boolean> {
  const locked = await getRedis().get(`lock:${identityHash}`);
  return locked !== null;
}

export async function recordAuthFailure(identityHash: string): Promise<void> {
  const redis = getRedis();
  const key = `fail:${identityHash}`;
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.expire(key, FAILURE_WINDOW_SECONDS);
  }
  if (count >= LOCKOUT_THRESHOLD) {
    await redis.set(`lock:${identityHash}`, "1", "EX", LOCKOUT_SECONDS);
    await redis.del(key);
  }
}

export async function clearAuthFailures(identityHash: string): Promise<void> {
  await getRedis().del(`fail:${identityHash}`, `lock:${identityHash}`);
}

/**
 * Short-lived exclusive lock for expensive per-note operations. Prevents two
 * concurrent generation requests for the same note from both starting.
 */
export async function acquireExclusiveLock(
  key: string,
  ttlSeconds: number,
): Promise<boolean> {
  const result = await getRedis().set(
    `exclusive:${key}`,
    "1",
    "EX",
    ttlSeconds,
    "NX",
  );
  return result === "OK";
}

export async function releaseExclusiveLock(key: string): Promise<void> {
  await getRedis().del(`exclusive:${key}`);
}
