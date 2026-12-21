"""Provider & retriever abstractions with deterministic mock implementations."""

import re
from typing import Protocol

from app.ai_service.models import EvidenceItem, TokenUsage


class ModelProviderError(RuntimeError):
    """Raised when a model provider fails or times out."""


class RetrieverError(RuntimeError):
    """Raised when retrieval storage is degraded or unreachable."""


class RetrieverProtocol(Protocol):
    async def search(
        self,
        *,
        query: str,
        tenant_id: str,
        role: str,
        top_k: int,
    ) -> list[EvidenceItem]: ...


class ModelProviderProtocol(Protocol):
    name: str

    async def generate(
        self,
        *,
        prompt: str,
        evidence: list[EvidenceItem],
    ) -> tuple[str, TokenUsage, float]: ...


_SYNTHETIC_KB = [
    {
        "tenant_id": "tenant_alpha",
        "source_ref": "policy://disputes-v1",
        "title": "Customer Dispute Filing Policy",
        "content": "Customers may open disputes on simulated transfers within sixty days. Duplicate charges are prioritized and corrections use reversal entries.",
        "allowed_roles": {"customer", "support_agent", "ops_analyst", "finance_admin", "platform_admin"},
    },
    {
        "tenant_id": "tenant_alpha",
        "source_ref": "runbook://risk-velocity-v1",
        "title": "Risk Velocity & Timeout Retry Runbook",
        "content": "Repeated failed attempts or velocity spikes trigger decision-support alerts. Analysts should inspect webhook replay logs and timeout history before escalating.",
        "allowed_roles": {"ops_analyst", "finance_admin", "platform_admin"},
    },
    {
        "tenant_id": "tenant_alpha",
        "source_ref": "policy://fees-v1",
        "title": "Simulated Fee & Rounding Policy",
        "content": "Transaction fees use ROUND_HALF_UP commercial rounding and interest accrual uses ROUND_HALF_EVEN banker rounding with exact Decimal math.",
        "allowed_roles": {"customer", "support_agent", "ops_analyst", "finance_admin", "platform_admin"},
    },
    {
        "tenant_id": "tenant_beta",
        "source_ref": "policy://beta-confidential",
        "title": "Tenant Beta Treasury Rules",
        "content": "Confidential tenant beta settlement thresholds require dual approval.",
        "allowed_roles": {"customer", "ops_analyst", "finance_admin", "platform_admin"},
    },
]


def _tokenize(text: str) -> set[str]:
    return {
        tok
        for tok in re.sub(r"[^a-z0-9\s]+", " ", text.lower()).split()
        if len(tok) >= 3
    }


class DeterministicInMemoryRetriever:
    """Tenant- and role-scoped synthetic retriever for offline/CI verification."""

    async def search(
        self,
        *,
        query: str,
        tenant_id: str,
        role: str,
        top_k: int,
    ) -> list[EvidenceItem]:
        q_tokens = _tokenize(query)
        scored: list[EvidenceItem] = []

        for doc in _SYNTHETIC_KB:
            if doc["tenant_id"] != tenant_id:
                continue
            if role not in doc["allowed_roles"]:
                continue
            d_tokens = _tokenize(f"{doc['title']} {doc['content']}")
            overlap = len(q_tokens & d_tokens)
            score = round(min(0.99, overlap / max(1, len(q_tokens))), 3) if q_tokens else 0.1
            if score > 0:
                scored.append(
                    EvidenceItem(
                        source_ref=str(doc["source_ref"]),
                        title=str(doc["title"]),
                        snippet=str(doc["content"]),
                        relevance_score=score,
                    )
                )

        scored.sort(key=lambda item: item.relevance_score, reverse=True)
        return scored[:top_k]


class DeterministicMockModelProvider:
    """Deterministic grounded answer generator requiring zero paid API keys."""

    name = "deterministic-mock-v1"

    async def generate(
        self,
        *,
        prompt: str,
        evidence: list[EvidenceItem],
    ) -> tuple[str, TokenUsage, float]:
        if evidence:
            titles = ", ".join(item.title for item in evidence)
            lead = evidence[0].snippet
            answer = f"Based on retrieved synthetic guidance ({titles}): {lead}"
            confidence = round(min(0.92, 0.45 + evidence[0].relevance_score * 0.45), 2)
        else:
            answer = (
                "No authorized evidence documents matched this query. "
                "Verify your question or consult authoritative ledger records directly."
            )
            confidence = 0.25

        prompt_tokens = max(8, len(prompt) // 4)
        completion_tokens = max(12, len(answer) // 4)
        usage = TokenUsage(
            prompt_tokens=prompt_tokens,
            completion_tokens=completion_tokens,
            total_tokens=prompt_tokens + completion_tokens,
        )
        return answer, usage, confidence

