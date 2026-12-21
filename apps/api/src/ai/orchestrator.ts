import { randomUUID } from "node:crypto";
import type { AppConfig } from "../config/env.js";
import type { UserRole } from "../domain/types.js";
import { Errors } from "../lib/errors.js";
import { log } from "../lib/logger.js";
import type { FinCoreRepository } from "../repositories/fincore.repository.js";
import { PROMPT_TEMPLATES } from "./prompts.js";
import {
  DeterministicMockLlmProvider,
  LlmProviderError,
  type LlmProvider,
} from "./provider.js";
import {
  aiStructuredOutputSchema,
  type AiAssistRequest,
  type AiStructuredOutput,
} from "./schemas.js";

export interface AiAssistResult {
  promptId: string;
  promptVersion: string;
  provider: string;
  model: string;
  usedFallback: boolean;
  attempts: number;
  latencyMs: number;
  tokenUsage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  output: AiStructuredOutput;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class AiOrchestrator {
  private readonly fallbackProvider = new DeterministicMockLlmProvider();

  constructor(
    private readonly repo: FinCoreRepository,
    private readonly aiConfig: AppConfig["ai"],
    private readonly primaryProvider: LlmProvider
  ) {}

  async execute(
    input: AiAssistRequest,
    context: { correlationId: string; role: UserRole }
  ): Promise<AiAssistResult> {
    const startMs = Date.now();
    const prompt = PROMPT_TEMPLATES[input.promptId];

    if (!this.aiConfig.enabled) {
      await this.repo.recordAiRun({
        id: `air_${randomUUID().slice(0, 8)}`,
        correlationId: context.correlationId,
        promptId: prompt.id,
        promptVersion: prompt.version,
        provider: "none",
        model: "disabled",
        outcome: "disabled",
        attempts: 0,
        latencyMs: Date.now() - startMs,
        tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
        usedFallback: false,
        errorCode: "AI_DISABLED",
        promptCharCount: input.question.length,
        role: context.role,
        createdAt: new Date().toISOString(),
      });
      throw Errors.serviceUnavailable(
        "AI orchestration is currently disabled. Core financial APIs remain available.",
        "AI_DISABLED"
      );
    }

    const { contextSummary, groundedRecordIds } = await this.buildContext(input);
    const maxTokens = Math.min(prompt.maxTokens, this.aiConfig.maxTokens);

    let attempts = 0;
    let lastError: LlmProviderError | null = null;

    for (let attempt = 0; attempt <= this.aiConfig.maxRetries; attempt += 1) {
      attempts += 1;
      try {
        const result = await this.primaryProvider.generate({
          prompt,
          userQuestion: input.question,
          contextSummary,
          groundedRecordIds,
          maxTokens,
          timeoutMs: this.aiConfig.timeoutMs,
        });

        const validated = aiStructuredOutputSchema.safeParse(result.rawJson);
        if (!validated.success) {
          throw new LlmProviderError(
            "AI_SCHEMA_VALIDATION_FAILED",
            "Model output failed structured schema validation.",
            false
          );
        }

        const latencyMs = Date.now() - startMs;
        await this.repo.recordAiRun({
          id: `air_${randomUUID().slice(0, 8)}`,
          correlationId: context.correlationId,
          promptId: prompt.id,
          promptVersion: prompt.version,
          provider: result.provider,
          model: result.model,
          outcome: "success",
          attempts,
          latencyMs,
          tokenUsage: result.tokenUsage,
          usedFallback: false,
          promptCharCount: input.question.length,
          role: context.role,
          createdAt: new Date().toISOString(),
        });

        return {
          promptId: prompt.id,
          promptVersion: prompt.version,
          provider: result.provider,
          model: result.model,
          usedFallback: false,
          attempts,
          latencyMs,
          tokenUsage: result.tokenUsage,
          output: validated.data,
        };
      } catch (err) {
        const providerErr =
          err instanceof LlmProviderError
            ? err
            : new LlmProviderError(
                "AI_UNKNOWN_ERROR",
                "Unexpected AI provider failure.",
                false
              );
        lastError = providerErr;

        log("warn", "AI provider attempt failed", {
          correlationId: context.correlationId,
          promptId: prompt.id,
          attempt,
          errorCode: providerErr.code,
          retryable: providerErr.retryable,
        });

        const canRetry =
          providerErr.retryable && attempt < this.aiConfig.maxRetries;
        if (canRetry) {
          // Bounded exponential backoff (capped at 2000ms)
          const delayMs = Math.min(
            2000,
            this.aiConfig.retryBaseDelayMs * 2 ** attempt
          );
          await sleep(delayMs);
          continue;
        }
        break;
      }
    }

    if (this.aiConfig.fallbackToMock) {
      const fallbackResult = await this.fallbackProvider.generate({
        prompt,
        userQuestion: input.question,
        contextSummary,
        groundedRecordIds,
        maxTokens,
        timeoutMs: this.aiConfig.timeoutMs,
      });
      const validated = aiStructuredOutputSchema.parse(fallbackResult.rawJson);
      const latencyMs = Date.now() - startMs;

      await this.repo.recordAiRun({
        id: `air_${randomUUID().slice(0, 8)}`,
        correlationId: context.correlationId,
        promptId: prompt.id,
        promptVersion: prompt.version,
        provider: `${fallbackResult.provider}-fallback`,
        model: fallbackResult.model,
        outcome: "fallback_success",
        attempts,
        latencyMs,
        tokenUsage: fallbackResult.tokenUsage,
        usedFallback: true,
        errorCode: lastError?.code ?? "AI_PROVIDER_FAILED",
        promptCharCount: input.question.length,
        role: context.role,
        createdAt: new Date().toISOString(),
      });

      return {
        promptId: prompt.id,
        promptVersion: prompt.version,
        provider: `${fallbackResult.provider}-fallback`,
        model: fallbackResult.model,
        usedFallback: true,
        attempts,
        latencyMs,
        tokenUsage: fallbackResult.tokenUsage,
        output: validated,
      };
    }

    await this.repo.recordAiRun({
      id: `air_${randomUUID().slice(0, 8)}`,
      correlationId: context.correlationId,
      promptId: prompt.id,
      promptVersion: prompt.version,
      provider: this.primaryProvider.name,
      model: this.aiConfig.model,
      outcome: "error",
      attempts,
      latencyMs: Date.now() - startMs,
      tokenUsage: { promptTokens: 0, completionTokens: 0, totalTokens: 0 },
      usedFallback: false,
      errorCode: lastError?.code ?? "AI_PROVIDER_FAILED",
      promptCharCount: input.question.length,
      role: context.role,
      createdAt: new Date().toISOString(),
    });

    throw Errors.serviceUnavailable(
      "AI assistant is temporarily unavailable. Core financial APIs remain fully usable.",
      lastError?.code ?? "AI_PROVIDER_UNAVAILABLE"
    );
  }

  private async buildContext(input: AiAssistRequest): Promise<{
    contextSummary: string;
    groundedRecordIds: string[];
  }> {
    const parts: string[] = [];
    const groundedRecordIds: string[] = [];

    if (input.walletId) {
      const wallet = await this.repo.getWalletById(input.walletId);
      if (wallet) {
        groundedRecordIds.push(wallet.id);
        parts.push(
          `Wallet ${wallet.name} (${wallet.currency}) has simulated balance ${(wallet.balanceCents / 100).toFixed(2)} and available ${(wallet.availableCents / 100).toFixed(2)}.`
        );
      }
    }

    if (input.transferId) {
      const transfer = await this.repo.getTransferById(input.transferId);
      if (transfer) {
        groundedRecordIds.push(transfer.id);
        parts.push(
          `Transfer ${transfer.reference} for ${(transfer.amountCents / 100).toFixed(2)} ${transfer.currency} is ${transfer.status}.`
        );
      }
    }

    if (input.disputeId) {
      const dispute = await this.repo.getDisputeById(input.disputeId);
      if (dispute) {
        groundedRecordIds.push(dispute.id);
        parts.push(
          `Dispute ${dispute.id} (${dispute.reason}) for ${(dispute.amountCents / 100).toFixed(2)} ${dispute.currency} is ${dispute.status}.`
        );
      }
    }

    if (parts.length === 0) {
      const wallets = await this.repo.listWallets();
      const transfers = await this.repo.listTransfers();
      for (const w of wallets.slice(0, 3)) {
        groundedRecordIds.push(w.id);
      }
      parts.push(
        `Session snapshot includes ${wallets.length} simulated wallet(s) and ${transfers.length} transfer record(s).`
      );
    }

    return {
      contextSummary: parts.join(" "),
      groundedRecordIds,
    };
  }
}

