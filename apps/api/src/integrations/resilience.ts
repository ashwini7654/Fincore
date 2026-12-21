/**
 * Resilience utilities for external sandbox integrations:
 * - Per-call timeout (`withTimeout`)
 * - Bounded exponential backoff retry (`retryWithBackoff`)
 * - Lightweight circuit breaker (`CircuitBreaker`)
 */

export class IntegrationError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly retryable = true,
    public readonly statusCode = 502
  ) {
    super(message);
    this.name = "IntegrationError";
  }
}

export async function withTimeout<T>(
  fn: () => Promise<T>,
  timeoutMs: number,
  label = "integration"
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      fn(),
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => {
          reject(
            new IntegrationError(
              "PROVIDER_TIMEOUT",
              `${label} timed out after ${timeoutMs}ms.`,
              true,
              504
            )
          );
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options: {
    maxRetries: number;
    baseDelayMs: number;
    timeoutMs: number;
    label?: string;
    circuitBreaker?: CircuitBreaker;
  }
): Promise<{ result: T; attempts: number }> {
  if (options.circuitBreaker && !options.circuitBreaker.canExecute()) {
    throw new IntegrationError(
      "CIRCUIT_OPEN",
      `${options.label ?? "Provider"} circuit breaker is open; failing fast.`,
      false,
      503
    );
  }

  let attempts = 0;
  let lastError: unknown;

  for (let i = 0; i <= options.maxRetries; i += 1) {
    attempts += 1;
    try {
      const result = await withTimeout(fn, options.timeoutMs, options.label);
      options.circuitBreaker?.recordSuccess();
      return { result, attempts };
    } catch (err) {
      lastError = err;
      const retryable = err instanceof IntegrationError ? err.retryable : false;
      options.circuitBreaker?.recordFailure();
      if (!retryable || i === options.maxRetries) break;
      const delay = Math.min(1000, options.baseDelayMs * 2 ** i);
      if (delay > 0) {
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  if (lastError instanceof IntegrationError) throw lastError;
  throw new IntegrationError(
    "PROVIDER_ERROR",
    `${options.label ?? "Provider"} request failed safely.`,
    false,
    502
  );
}

export class CircuitBreaker {
  private failureCount = 0;
  private openedAtMs: number | null = null;

  constructor(
    private readonly failureThreshold = 3,
    private readonly resetTimeoutMs = 15_000
  ) {}

  canExecute(nowMs = Date.now()): boolean {
    if (this.openedAtMs === null) return true;
    if (nowMs - this.openedAtMs >= this.resetTimeoutMs) {
      this.openedAtMs = null;
      this.failureCount = 0;
      return true;
    }
    return false;
  }

  recordSuccess(): void {
    this.failureCount = 0;
    this.openedAtMs = null;
  }

  recordFailure(nowMs = Date.now()): void {
    this.failureCount += 1;
    if (this.failureCount >= this.failureThreshold) {
      this.openedAtMs = nowMs;
    }
  }

  getState(): "closed" | "open" {
    return this.canExecute() ? "closed" : "open";
  }
}

