import "dotenv/config";
import { createApp } from "./app.js";
import { loadConfig } from "./config/env.js";
import { log } from "./lib/logger.js";

const config = loadConfig();
const app = createApp({ config });

const server = app.listen(config.port, () => {
  log("info", `FinCore API listening on http://localhost:${config.port}`, {
    env: config.appEnv,
    aiEnabled: config.ai.enabled,
    aiProvider: config.ai.provider,
  });
});

function shutdown(signal: string) {
  log("info", `Received ${signal}, shutting down gracefully...`);
  server.close((err) => {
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
