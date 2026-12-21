import "dotenv/config";
import { createApp } from "./app.js";

const port = Number(process.env.API_PORT || process.env.PORT || 4000);
const app = createApp();

const server = app.listen(port, () => {
  console.log(`[fincore-api] Listening on http://localhost:${port}`);
});

function shutdown(signal: string) {
  console.log(`[fincore-api] Received ${signal}, shutting down gracefully...`);
  server.close((err) => {
    if (err) {
      console.error("[fincore-api] Error during shutdown:", err.message);
      process.exit(1);
    }
    process.exit(0);
  });
}

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

