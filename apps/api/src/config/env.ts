/**
 * Server-side environment configuration loader.
 * Provider API keys and secrets remain strictly on the server and are never
 * serialized into HTTP responses or logs.
 */

const PLACEHOLDER_PATTERNS = [
  /change_me/i,
  /dev_only/i,
  /replace_with/i,
  /replace_from/i,
  /placeholder/i,
];

const DEV_JWT_ACCESS_SECRET =
  "dev_only_local_jwt_secret_change_me_min_32_chars";
const DEV_JWT_REFRESH_SECRET =
  "dev_only_local_refresh_secret_change_me_min_32_chars";
const DEV_WEBHOOK_SECRET = "change_me_webhook_secret_placeholder";
const DEV_DATABASE_URL =
  "postgresql://fincore:change_me_local_only@localhost:5432/fincore_db";

export interface AppConfig {
  nodeEnv: string;
  appEnv: string;
  port: number;
  corsOrigins: string[];
  simulatedMode: boolean;
  databaseUrl: string;
  redisUrl: string;
  jwtAccessSecret: string;
  jwtRefreshSecret: string;
  paymentWebhookSecret: string;
  metricsToken: string;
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

function isPlaceholder(value: string): boolean {
  return PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(value));
}

function validateProductionConfig(env: NodeJS.ProcessEnv, config: AppConfig): void {
  const errors: string[] = [];

  if (!env.DATABASE_URL?.trim()) {
    errors.push("DATABASE_URL is required in production.");
  } else if (isPlaceholder(config.databaseUrl)) {
    errors.push("DATABASE_URL contains a placeholder password in production.");
  }

  for (const [name, raw, value] of [
    ["JWT_ACCESS_SECRET", env.JWT_ACCESS_SECRET, config.jwtAccessSecret],
    ["JWT_REFRESH_SECRET", env.JWT_REFRESH_SECRET, config.jwtRefreshSecret],
    ["PAYMENT_WEBHOOK_SECRET", env.PAYMENT_WEBHOOK_SECRET, config.paymentWebhookSecret],
  ] as const) {
    if (!raw?.trim()) {
      errors.push(`${name} is required in production.`);
    } else if (value.length < 32) {
      errors.push(`${name} must be at least 32 characters in production.`);
    } else if (isPlaceholder(value)) {
      errors.push(`${name} cannot use a placeholder value in production.`);
    }
  }

  if (errors.length > 0) {
    throw new Error(
      `Invalid production configuration:\n- ${errors.join("\n- ")}`
    );
  }
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const nodeEnv = env.NODE_ENV ?? "development";
  const providerRaw = (env.AI_PROVIDER ?? "mock").toLowerCase();
  const provider =
    providerRaw === "openai-compatible" ? "openai-compatible" : "mock";

  const config: AppConfig = {
    nodeEnv,
    appEnv: env.APP_ENV ?? nodeEnv,
    port: parseIntClamped(env.API_PORT ?? env.PORT, 4000, 1, 65535),
    corsOrigins: (env.API_CORS_ORIGIN ?? "http://localhost:3000")
      .split(",")
      .map((origin) => origin.trim())
      .filter(Boolean),
    simulatedMode: env.SIMULATED_MODE !== "false",
    databaseUrl: env.DATABASE_URL?.trim() || DEV_DATABASE_URL,
    redisUrl: env.REDIS_URL?.trim() || "",
    jwtAccessSecret: env.JWT_ACCESS_SECRET?.trim() || DEV_JWT_ACCESS_SECRET,
    jwtRefreshSecret: env.JWT_REFRESH_SECRET?.trim() || DEV_JWT_REFRESH_SECRET,
    paymentWebhookSecret:
      env.PAYMENT_WEBHOOK_SECRET?.trim() || DEV_WEBHOOK_SECRET,
    metricsToken: env.METRICS_TOKEN?.trim() || "",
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

  if (nodeEnv === "production") {
    validateProductionConfig(env, config);
  }

  return config;
}

