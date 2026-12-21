/**
 * FinCore Observability & Privacy-Safe Logging Foundation:
 * - Zero-PII/zero-secret structured JSON log redactor
 * - Lightweight Prometheus-compatible text metrics registry (`/metrics`)
 */

const SENSITIVE_KEYS = new Set([
  "password",
  "secret",
  "token",
  "accesstoken",
  "refreshtoken",
  "authorization",
  "apikey",
  "api_key",
  "email",
  "accountnumber",
  "rawprompt",
  "prompt",
]);

export function redactLogString(text: string): string {
  return text
    .replace(/bearer\s+[a-z0-9._-]+/gi, "[REDACTED_TOKEN]")
    .replace(/sk-[a-z0-9_-]{8,}/gi, "[REDACTED_API_KEY]")
    .replace(/postgres(ql)?:\/\/\S+/gi, "[REDACTED_DB_URL]")
    .replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z|a-z]{2,}\b/g, "[REDACTED_EMAIL]")
    .replace(/\b\d{10,19}\b/g, "[REDACTED_NUMBER]");
}

export function sanitizeLogPayload(input: Record<string, unknown>): Record<string, unknown> {
  const clean: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(input)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) {
      clean[key] = "[REDACTED]";
    } else if (typeof value === "string") {
      clean[key] = redactLogString(value);
    } else if (value && typeof value === "object" && !Array.isArray(value)) {
      clean[key] = sanitizeLogPayload(value as Record<string, unknown>);
    } else {
      clean[key] = value;
    }
  }
  return clean;
}

export function emitStructuredLog(
  level: "info" | "warn" | "error",
  message: string,
  fields: Record<string, unknown> = {}
): string {
  const line = JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    service: "fincore-api",
    message: redactLogString(message),
    ...sanitizeLogPayload(fields),
  });
  if (process.env.NODE_ENV !== "test") {
    if (level === "error") console.error(line);
    else console.log(line);
  }
  return line;
}

export class MetricsRegistry {
  public httpRequestsTotal = 0;
  public httpErrorsTotal = 0;
  public httpLatencyMsSum = 0;
  public transfersPosted = 0;
  public transfersFailed = 0;
  public aiRequestsTotal = 0;
  public aiFallbacksTotal = 0;
  public aiPromptBlocksTotal = 0;
  public aiTokensTotal = 0;
  public ragLatencyMsSum = 0;
  public toolCallsTotal = 0;
  public agentWorkflowStepsTotal = 0;

  toPrometheusText(): string {
    return [
      "# HELP fincore_http_requests_total Total HTTP requests handled.",
      "# TYPE fincore_http_requests_total counter",
      `fincore_http_requests_total ${this.httpRequestsTotal}`,
      "# HELP fincore_http_errors_total Total HTTP 5xx errors.",
      "# TYPE fincore_http_errors_total counter",
      `fincore_http_errors_total ${this.httpErrorsTotal}`,
      "# HELP fincore_http_latency_ms_sum Cumulative HTTP latency in milliseconds.",
      "# TYPE fincore_http_latency_ms_sum counter",
      `fincore_http_latency_ms_sum ${this.httpLatencyMsSum.toFixed(2)}`,
      "# HELP fincore_transfers_total Total transfers by outcome.",
      "# TYPE fincore_transfers_total counter",
      `fincore_transfers_total{outcome="posted"} ${this.transfersPosted}`,
      `fincore_transfers_total{outcome="failed"} ${this.transfersFailed}`,
      "# HELP fincore_ai_requests_total Total AI requests handled.",
      "# TYPE fincore_ai_requests_total counter",
      `fincore_ai_requests_total ${this.aiRequestsTotal}`,
      "# HELP fincore_ai_fallbacks_total Total AI fallback activations.",
      "# TYPE fincore_ai_fallbacks_total counter",
      `fincore_ai_fallbacks_total ${this.aiFallbacksTotal}`,
      "# HELP fincore_ai_prompt_blocks_total Total blocked prompt-injection attempts.",
      "# TYPE fincore_ai_prompt_blocks_total counter",
      `fincore_ai_prompt_blocks_total ${this.aiPromptBlocksTotal}`,
      "# HELP fincore_ai_tokens_total Total LLM tokens consumed.",
      "# TYPE fincore_ai_tokens_total counter",
      `fincore_ai_tokens_total ${this.aiTokensTotal}`,
      "# HELP fincore_rag_latency_ms_sum Cumulative RAG retrieval latency in ms.",
      "# TYPE fincore_rag_latency_ms_sum counter",
      `fincore_rag_latency_ms_sum ${this.ragLatencyMsSum.toFixed(2)}`,
      "# HELP fincore_tool_calls_total Total MCP tool invocations.",
      "# TYPE fincore_tool_calls_total counter",
      `fincore_tool_calls_total ${this.toolCallsTotal}`,
      "# HELP fincore_agent_workflow_steps_total Total agent workflow steps executed.",
      "# TYPE fincore_agent_workflow_steps_total counter",
      `fincore_agent_workflow_steps_total ${this.agentWorkflowStepsTotal}`,
      "",
    ].join("\n");
  }
}

