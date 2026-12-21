import "dotenv/config";
import { createApp } from "./app.js";
import { createRedisClient } from "./cache/redis.js";
import { loadConfig } from "./config/env.js";
import { createPool } from "./db/pool.js";
import { log } from "./lib/logger.js";
import { PostgresFinCoreRepository } from "./repositories/postgres.repository.js";

const config = loadConfig();
const pool = createPool(config.databaseUrl);
const redis = createRedisClient(config.redisUrl);
const repository = new PostgresFinCoreRepository(pool);
const app = createApp({ config, pool, redis, repository });

const server = app.listen(config.port, () => {
  log("info", `FinCore API listening on http://localhost:${config.port}`, {
    env: config.appEnv,
    aiEnabled: config.ai.enabled,
    aiProvider: config.ai.provider,
    redisEnabled: Boolean(redis),
  });
});

let isShuttingDown = false;

function shutdown(signal: string) {
  if (isShuttingDown) return;
  isShuttingDown = true;

  log("info", `Received ${signal}, shutting down gracefully...`);

  const forceTimer = setTimeout(() => {
    log("error", "Graceful shutdown timed out, forcing exit.");
    process.exit(1);
  }, 10_000);
  forceTimer.unref();

  server.close(async (err) => {
    try {
      await pool.end();
    } catch (poolErr) {
      log("error", "Error closing database pool during shutdown", {
        errorMessage: poolErr instanceof Error ? poolErr.message : String(poolErr),
      });
    }

    if (redis) {
      try {
        await redis.quit();
      } catch {
        redis.disconnect();
      }
    }

    clearTimeout(forceTimer);
    if (err) {
      log("error", "Error during graceful shutdown", {
        errorMessage: err.message,
      });
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));
