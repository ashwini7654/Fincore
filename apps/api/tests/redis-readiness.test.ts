import type { Redis } from "ioredis";
import type pg from "pg";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { checkRedisRateLimit, isRedisReachable } from "../src/cache/redis.js";

describe("Phase 4 — Redis Readiness & Shared Rate Limiter", () => {
  it("checks Redis reachability via PING", async () => {
    const okRedis = { ping: vi.fn().mockResolvedValue("PONG") } as unknown as Redis;
    const badRedis = { ping: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")) } as unknown as Redis;

    expect(await isRedisReachable(null)).toBe(true);
    expect(await isRedisReachable(okRedis)).toBe(true);
    expect(await isRedisReachable(badRedis)).toBe(false);
  });

  it("increments Redis rate limit counter and sets expiry on first hit", async () => {
    const incr = vi.fn().mockResolvedValueOnce(1).mockResolvedValueOnce(4);
    const pexpire = vi.fn().mockResolvedValue(1);
    const pttl = vi.fn().mockResolvedValue(45_000);
    const redis = { incr, pexpire, pttl } as unknown as Redis;

    const first = await checkRedisRateLimit(redis, "rl:auth:u1", 60_000, 3);
    expect(first.allowed).toBe(true);
    expect(pexpire).toHaveBeenCalledWith("rl:auth:u1", 60_000);

    const fourth = await checkRedisRateLimit(redis, "rl:auth:u1", 60_000, 3);
    expect(fourth.allowed).toBe(false);
    expect(fourth.retryAfterSec).toBe(45);
  });

  it("reports Redis status in GET /ready and returns 503 if unreachable", async () => {
    const okPool = { query: vi.fn().mockResolvedValue({ rows: [{ "?column?": 1 }] }) } as unknown as pg.Pool;
    const okRedis = { ping: vi.fn().mockResolvedValue("PONG") } as unknown as Redis;

    const okApp = createApp({ pool: okPool, redis: okRedis });
    const okRes = await request(okApp).get("/ready");
    expect(okRes.status).toBe(200);
    expect(okRes.body.checks).toEqual({ database: "ok", redis: "ok" });

    const badRedis = { ping: vi.fn().mockRejectedValue(new Error("down")) } as unknown as Redis;
    const badApp = createApp({ pool: okPool, redis: badRedis });
    const badRes = await request(badApp).get("/ready");
    expect(badRes.status).toBe(503);
    expect(badRes.body.checks).toEqual({ database: "ok", redis: "unreachable" });
  });
});
