import { Redis } from "ioredis";

export function createRedisClient(redisUrl: string): Redis | null {
  const url = redisUrl.trim();
  if (!url) return null;

  return new Redis(url, {
    lazyConnect: true,
    maxRetriesPerRequest: 2,
    connectTimeout: 5_000,
    enableReadyCheck: true,
  });
}

export async function isRedisReachable(redis: Redis | null | undefined): Promise<boolean> {
  if (!redis) return true;
  try {
    const reply = await redis.ping();
    return reply === "PONG";
  } catch {
    return false;
  }
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSec: number;
}

/**
 * Atomic fixed-window rate limit counter backed by Redis.
 * Shared across all ECS Fargate tasks.
 */
export async function checkRedisRateLimit(
  redis: Redis,
  key: string,
  windowMs: number,
  maxRequests: number
): Promise<RateLimitResult> {
  const count = await redis.incr(key);
  if (count === 1) {
    await redis.pexpire(key, windowMs);
  }
  const ttlMs = await redis.pttl(key);
  const retryAfterSec = Math.max(1, Math.ceil((ttlMs > 0 ? ttlMs : windowMs) / 1000));
  return {
    allowed: count <= maxRequests,
    count,
    retryAfterSec,
  };
}
