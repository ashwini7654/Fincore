import cors from "cors";
import express, { type NextFunction, type Request, type Response } from "express";

export function createApp() {
  const app = express();

  const corsOrigin = process.env.API_CORS_ORIGIN || "http://localhost:3000";
  app.use(cors({ origin: corsOrigin.split(",").map((o) => o.trim()) }));
  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (_req: Request, res: Response) => {
    res.status(200).json({
      status: "ok",
      service: "fincore-api",
      version: "0.1.0",
      environment: process.env.APP_ENV || process.env.NODE_ENV || "development",
      simulatedMode: process.env.SIMULATED_MODE !== "false",
      timestamp: new Date().toISOString(),
    });
  });

  app.use((_req: Request, res: Response) => {
    res.status(404).json({
      error: {
        code: "NOT_FOUND",
        message: "Requested route does not exist.",
      },
    });
  });

  app.use(
    (err: Error, _req: Request, res: Response, _next: NextFunction) => {
      console.error("[fincore-api] Unhandled error:", err.message);
      res.status(500).json({
        error: {
          code: "INTERNAL_SERVER_ERROR",
          message: "An unexpected error occurred.",
        },
      });
    }
  );

  return app;
}

