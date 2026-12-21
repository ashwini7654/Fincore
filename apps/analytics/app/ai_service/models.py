"""Pydantic contracts for FastAPI AI model and retrieval endpoints."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class EvidenceItem(BaseModel):
    source_ref: str
    title: str
    snippet: str
    relevance_score: float = Field(ge=0.0, le=1.0)


class TokenUsage(BaseModel):
    prompt_tokens: int = Field(ge=0)
    completion_tokens: int = Field(ge=0)
    total_tokens: int = Field(ge=0)


class GroundedQueryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    query: str = Field(min_length=3, max_length=500)
    tenant_id: str = Field(default="tenant_alpha", min_length=1, max_length=64)
    top_k: int = Field(default=3, ge=1, le=10)


class GroundedQueryResponse(BaseModel):
    generated_answer: str
    is_verified_fact: Literal[False] = False
    fact_distinction_notice: str = (
        "Generated explanation synthesized from evidence snippets; verify against authoritative ledger records."
    )
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: list[EvidenceItem]
    retrieval_degraded: bool = False
    provider: str
    used_fallback: bool = False
    attempts: int = Field(ge=1)
    latency_ms: float = Field(ge=0.0)
    token_usage: TokenUsage


class AnomalyExplainRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wallet_id: str = Field(min_length=1, max_length=64)
    risk_score: int = Field(ge=0, le=100)
    triggered_rules: list[str] = Field(min_length=1, max_length=10)
    tenant_id: str = Field(default="tenant_alpha", min_length=1, max_length=64)


class AnomalyExplainResponse(BaseModel):
    wallet_id: str
    generated_explanation: str
    recommended_review_steps: list[str]
    is_verified_fact: Literal[False] = False
    decision_support_notice: str = (
        "Generated narrative is decision support only, not proof of fraud."
    )
    confidence: float = Field(ge=0.0, le=1.0)
    evidence: list[EvidenceItem]
    provider: str
    used_fallback: bool = False
    latency_ms: float = Field(ge=0.0)
    token_usage: TokenUsage

