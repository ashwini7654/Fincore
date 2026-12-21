/**
 * Server-side environment configuration loader.
 * Provider API keys and secrets remain strictly on the server and are never
 * serialized into HTTP responses or logs.
 */

export interface AppConfig {
  nodeEnv: string;
  appEnv: string;
  port: number;
  corsOrigins: string[];
  simulatedMode: boolean;
  ai: {
    enabled: boolean;
    provider: "mock" | "openai-compatible";
    apiBaseUrl: string;
    apiKey: string;
    model: string;
    timeoutMs: number;
    maxTokens: number;
    maxRetries: number;
    retryBaseDelayMs: number;
    fallbackToMock: boolean;
  };
}

function parseIntClamped(
  raw: string | undefined,
  fallback: number,
  min: number,
  max: number
): number {
  const parsed = Number.parseInt(raw ?? "", 10);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const providerRaw = (env.AI_PROVIDER ?? "mock").toLowerCase();
  const provider =
    providerRaw === "openai-compatible" ? "openai-compatible" : "mock";

  return {
    nodeEnv: env.NODE_ENV ?? "development",
    appEnv: env.APP_ENV ?? env.NODE_ENV ?? "development",
    port: parseIntClamped(env.API_PORT ?? env.PORT, 4000, 1, 65535),
    corsOrigins: (env.API_CORS_ORIGIN ?? "http://localhost:3000")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    simulatedMode: env.SIMULATED_MODE !== "false",
    ai: {
      enabled: env.AI_ENABLED !== "false",
      provider,
      apiBaseUrl: (env.AI_API_BASE_URL ?? "https://api.example.invalid/v1").replace(
        /\/+$/,
        ""
      ),
      apiKey: env.AI_API_KEY ?? "",
      model: env.AI_MODEL ?? "deterministic-mock-v1",
      timeoutMs: parseIntClamped(env.AI_REQUEST_TIMEOUT_MS, 10_000, 100, 60_000),
      maxTokens: parseIntClamped(env.AI_MAX_TOKENS, 512, 64, 4096),
      maxRetries: parseIntClamped(env.AI_MAX_RETRIES, 2, 0, 5),
      retryBaseDelayMs: parseIntClamped(
        env.AI_RETRY_BASE_DELAY_MS,
        150,
        0,
        5000
      ),
      fallbackToMock: env.AI_FALLBACK_TO_MOCK !== "false",
    },
  };
}

