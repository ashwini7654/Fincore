"""Runtime controls: bounded concurrency, timeouts, retries, rate limiting & metrics."""

import asyncio
import json
import logging
import time
from collections import defaultdict

from app.ai_service.models import EvidenceItem, TokenUsage
from app.ai_service.providers import (
    DeterministicInMemoryRetriever,
    DeterministicMockModelProvider,
    ModelProviderError,
    ModelProviderProtocol,
    RetrieverError,
    RetrieverProtocol,
)

logger = logging.getLogger("fincore.analytics")


class ServiceMetrics:
    """In-memory operational counters (never stores secrets or prompt contents)."""

    def __init__(self) -> None:
        self.requests_total: int = 0
        self.fallback_total: int = 0
        self.error_total: int = 0
        self.rate_limited_total: int = 0
        self.retrieval_degraded_total: int = 0
        self.total_latency_ms: float = 0.0
        self.total_tokens: int = 0

    def snapshot(self) -> dict[str, int | float]:
        avg_latency = (
            round(self.total_latency_ms / self.requests_total, 2)
            if self.requests_total > 0
            else 0.0
        )
        return {
            "requests_total": self.requests_total,
            "fallback_total": self.fallback_total,
            "error_total": self.error_total,
            "rate_limited_total": self.rate_limited_total,
            "retrieval_degraded_total": self.retrieval_degraded_total,
            "avg_latency_ms": avg_latency,
            "total_tokens": self.total_tokens,
        }


class SlidingWindowRateLimiter:
    def __init__(self, max_requests: int, window_seconds: int = 60) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._hits: dict[str, list[float]] = defaultdict(list)

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        bucket = [ts for ts in self._hits[key] if ts > cutoff]
        if len(bucket) >= self.max_requests:
            self._hits[key] = bucket
            return False
        bucket.append(now)
        self._hits[key] = bucket
        return True


class AiRuntimeService:
    """Orchestrates retrieval + generation with resilience and observability."""

    def __init__(
        self,
        *,
        retriever: RetrieverProtocol | None = None,
        model_provider: ModelProviderProtocol | None = None,
        timeout_seconds: float = 2.0,
        max_retries: int = 2,
        retry_base_delay_seconds: float = 0.02,
        max_concurrency: int = 8,
        rate_limit_per_minute: int = 30,
        fallback_enabled: bool = True,
    ) -> None:
        self.retriever = retriever or DeterministicInMemoryRetriever()
        self.model_provider = model_provider or DeterministicMockModelProvider()
        self.fallback_provider = DeterministicMockModelProvider()
        self.timeout_seconds = timeout_seconds
        self.max_retries = max_retries
        self.retry_base_delay_seconds = retry_base_delay_seconds
        self.semaphore = asyncio.Semaphore(max_concurrency)
        self.max_concurrency = max_concurrency
        self.rate_limiter = SlidingWindowRateLimiter(rate_limit_per_minute)
        self.fallback_enabled = fallback_enabled
        self.metrics = ServiceMetrics()

    async def execute_grounded(
        self,
        *,
        query: str,
        tenant_id: str,
        role: str,
        top_k: int,
        rate_key: str,
        correlation_id: str,
    ) -> tuple[str, list[EvidenceItem], bool, str, bool, int, float, TokenUsage, float]:
        t0 = time.perf_counter()
        self.metrics.requests_total += 1

        if not self.rate_limiter.allow(rate_key):
            self.metrics.rate_limited_total += 1
            raise PermissionError("RATE_LIMITED")

        async with self.semaphore:
            # Step 1: Retrieval with graceful degradation
            retrieval_degraded = False
            evidence: list[EvidenceItem] = []
            try:
                evidence = await asyncio.wait_for(
                    self.retriever.search(
                        query=query,
                        tenant_id=tenant_id,
                        role=role,
                        top_k=top_k,
                    ),
                    timeout=self.timeout_seconds,
                )
            except (TimeoutError, RetrieverError):
                retrieval_degraded = True
                self.metrics.retrieval_degraded_total += 1

            # Step 2: Model call with bounded retries + fallback
            attempts = 0
            used_fallback = False
            provider_name = self.model_provider.name
            last_error: str | None = None

            for attempt in range(self.max_retries + 1):
                attempts += 1
                try:
                    answer, usage, confidence = await asyncio.wait_for(
                        self.model_provider.generate(prompt=query, evidence=evidence),
                        timeout=self.timeout_seconds,
                    )
                    latency_ms = round((time.perf_counter() - t0) * 1000, 2)
                    self.metrics.total_latency_ms += latency_ms
                    self.metrics.total_tokens += usage.total_tokens
                    self._log_event(correlation_id, provider_name, False, latency_ms, usage.total_tokens, retrieval_degraded)
                    return answer, evidence, retrieval_degraded, provider_name, False, attempts, latency_ms, usage, confidence
                except (TimeoutError, ModelProviderError) as exc:
                    last_error = type(exc).__name__
                    if attempt < self.max_retries:
                        await asyncio.sleep(min(0.5, self.retry_base_delay_seconds * (2**attempt)))
                        continue
                    break

            if self.fallback_enabled:
                used_fallback = True
                self.metrics.fallback_total += 1
                provider_name = f"{self.fallback_provider.name}-fallback"
                answer, usage, confidence = await self.fallback_provider.generate(
                    prompt=query,
                    evidence=evidence,
                )
                confidence = round(max(0.15, confidence - 0.15), 2)
                latency_ms = round((time.perf_counter() - t0) * 1000, 2)
                self.metrics.total_latency_ms += latency_ms
                self.metrics.total_tokens += usage.total_tokens
                self._log_event(correlation_id, provider_name, True, latency_ms, usage.total_tokens, retrieval_degraded, error=last_error)
                return answer, evidence, retrieval_degraded, provider_name, used_fallback, attempts, latency_ms, usage, confidence

            self.metrics.error_total += 1
            raise ModelProviderError("Model provider unavailable after retries.")

    @staticmethod
    def _log_event(
        correlation_id: str,
        provider: str,
        used_fallback: bool,
        latency_ms: float,
        total_tokens: int,
        retrieval_degraded: bool,
        error: str | None = None,
    ) -> None:
        logger.info(
            json.dumps(
                {
                    "event": "ai_inference",
                    "correlation_id": correlation_id,
                    "provider": provider,
                    "used_fallback": used_fallback,
                    "retrieval_degraded": retrieval_degraded,
                    "latency_ms": latency_ms,
                    "total_tokens": total_tokens,
                    **({"error": error} if error else {}),
                }
            )
        )

