"""Pytest + HTTPX tests for FastAPI AI model & retrieval service."""

import asyncio

import pytest
from httpx import ASGITransport, AsyncClient

from app.ai_service.models import EvidenceItem, TokenUsage
from app.ai_service.providers import ModelProviderError, RetrieverError
from app.ai_service.runtime import AiRuntimeService
from app.main import create_app


class TimeoutModelProvider:
    name = "slow-timeout-provider"

    async def generate(self, *, prompt: str, evidence: list[EvidenceItem]) -> tuple[str, TokenUsage, float]:
        await asyncio.sleep(0.2)
        return "too slow", TokenUsage(prompt_tokens=1, completion_tokens=1, total_tokens=2), 0.5


class BrokenRetriever:
    async def search(self, *, query: str, tenant_id: str, role: str, top_k: int) -> list[EvidenceItem]:
        raise RetrieverError("Vector store unreachable")


class FailingModelProvider:
    name = "failing-provider"

    async def generate(self, *, prompt: str, evidence: list[EvidenceItem]) -> tuple[str, TokenUsage, float]:
        raise ModelProviderError("Upstream 503")


@pytest.mark.anyio
async def test_grounded_query_distinguishes_generated_output_and_enforces_tenant_role() -> None:
    app = create_app()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        # Customer asks about disputes -> gets policy, NOT beta tenant or ops runbook
        res = await client.post(
            "/api/v1/ai/query",
            headers={"X-User-Role": "customer"},
            json={"query": "dispute policy velocity runbook beta treasury", "tenant_id": "tenant_alpha", "top_k": 5},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["is_verified_fact"] is False
        assert body["confidence"] > 0
        refs = {e["source_ref"] for e in body["evidence"]}
        assert "policy://disputes-v1" in refs
        assert "runbook://risk-velocity-v1" not in refs
        assert "policy://beta-confidential" not in refs

        # Ops analyst allowed to explain anomaly
        exp = await client.post(
            "/api/v1/ai/explain-anomaly",
            headers={"X-User-Role": "ops_analyst"},
            json={"wallet_id": "wal_usd_01", "risk_score": 78, "triggered_rules": ["REPEATED_FAILED_ATTEMPTS"]},
        )
        assert exp.status_code == 200
        assert exp.json()["is_verified_fact"] is False
        assert "not proof of fraud" in exp.json()["decision_support_notice"].lower()

        # Customer blocked from anomaly explanation
        denied = await client.post(
            "/api/v1/ai/explain-anomaly",
            headers={"X-User-Role": "customer"},
            json={"wallet_id": "wal_usd_01", "risk_score": 78, "triggered_rules": ["REPEATED_FAILED_ATTEMPTS"]},
        )
        assert denied.status_code == 403

        metrics = await client.get("/metrics")
        assert metrics.status_code == 200
        assert metrics.json()["requests_total"] == 2
        assert metrics.json()["total_tokens"] > 0


@pytest.mark.anyio
async def test_provider_timeout_fallback_and_degraded_retrieval() -> None:
    runtime = AiRuntimeService(
        retriever=BrokenRetriever(),
        model_provider=TimeoutModelProvider(),
        timeout_seconds=0.03,
        max_retries=1,
        retry_base_delay_seconds=0.0,
        fallback_enabled=True,
    )
    app = create_app(ai_runtime=runtime)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        res = await client.post(
            "/api/v1/ai/query",
            json={"query": "dispute policy check", "tenant_id": "tenant_alpha"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["used_fallback"] is True
        assert body["retrieval_degraded"] is True
        assert body["attempts"] == 2

        m = (await client.get("/metrics")).json()
        assert m["fallback_total"] == 1
        assert m["retrieval_degraded_total"] == 1


@pytest.mark.anyio
async def test_rate_limiting_and_hard_failure_without_fallback() -> None:
    limited_runtime = AiRuntimeService(
        model_provider=FailingModelProvider(),
        max_retries=0,
        rate_limit_per_minute=1,
        fallback_enabled=False,
    )
    app = create_app(ai_runtime=limited_runtime)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        first = await client.post(
            "/api/v1/ai/query",
            json={"query": "hello world query", "tenant_id": "tenant_alpha"},
        )
        assert first.status_code == 503

        second = await client.post(
            "/api/v1/ai/query",
            json={"query": "hello world query", "tenant_id": "tenant_alpha"},
        )
        assert second.status_code == 429

