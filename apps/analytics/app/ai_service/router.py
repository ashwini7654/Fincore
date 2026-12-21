"""FastAPI routes for grounded Q&A and anomaly explanation."""

from fastapi import APIRouter, Depends, Header, HTTPException, Request

from app.ai_service.models import (
    AnomalyExplainRequest,
    AnomalyExplainResponse,
    GroundedQueryRequest,
    GroundedQueryResponse,
)
from app.ai_service.providers import ModelProviderError
from app.ai_service.runtime import AiRuntimeService

router = APIRouter(prefix="/api/v1/ai", tags=["ai-service"])


def get_ai_runtime(request: Request) -> AiRuntimeService:
    return request.app.state.ai_runtime  # type: ignore[no-any-return]


@router.post("/query", response_model=GroundedQueryResponse)
async def grounded_query(
    payload: GroundedQueryRequest,
    request: Request,
    x_user_role: str = Header(default="customer"),
    runtime: AiRuntimeService = Depends(get_ai_runtime),
) -> GroundedQueryResponse:
    corr_id = getattr(request.state, "correlation_id", "unknown")
    rate_key = f"{payload.tenant_id}:{x_user_role.lower()}:{request.client.host if request.client else 'local'}"
    try:
        (
            answer,
            evidence,
            degraded,
            provider,
            used_fallback,
            attempts,
            latency_ms,
            usage,
            confidence,
        ) = await runtime.execute_grounded(
            query=payload.query,
            tenant_id=payload.tenant_id,
            role=x_user_role.lower(),
            top_k=payload.top_k,
            rate_key=rate_key,
            correlation_id=corr_id,
        )
    except PermissionError as exc:
        if str(exc) == "RATE_LIMITED":
            raise HTTPException(
                status_code=429,
                detail="Rate limit exceeded. Please retry shortly.",
            ) from exc
        raise
    except ModelProviderError as exc:
        raise HTTPException(
            status_code=503,
            detail="AI service is temporarily unavailable.",
        ) from exc

    return GroundedQueryResponse(
        generated_answer=answer,
        confidence=confidence,
        evidence=evidence,
        retrieval_degraded=degraded,
        provider=provider,
        used_fallback=used_fallback,
        attempts=attempts,
        latency_ms=latency_ms,
        token_usage=usage,
    )


@router.post("/explain-anomaly", response_model=AnomalyExplainResponse)
async def explain_anomaly(
    payload: AnomalyExplainRequest,
    request: Request,
    x_user_role: str = Header(default="customer"),
    runtime: AiRuntimeService = Depends(get_ai_runtime),
) -> AnomalyExplainResponse:
    role = x_user_role.lower()
    if role not in {"ops_analyst", "finance_admin", "platform_admin"}:
        raise HTTPException(
            status_code=403,
            detail="Operations role is required for anomaly explanations.",
        )

    corr_id = getattr(request.state, "correlation_id", "unknown")
    rules_text = ", ".join(payload.triggered_rules)
    query = f"Explain risk alert rules {rules_text} for wallet {payload.wallet_id}"
    rate_key = f"{payload.tenant_id}:{role}:explain"

    try:
        (
            answer,
            evidence,
            _degraded,
            provider,
            used_fallback,
            _attempts,
            latency_ms,
            usage,
            confidence,
        ) = await runtime.execute_grounded(
            query=query,
            tenant_id=payload.tenant_id,
            role=role,
            top_k=2,
            rate_key=rate_key,
            correlation_id=corr_id,
        )
    except PermissionError as exc:
        if str(exc) == "RATE_LIMITED":
            raise HTTPException(status_code=429, detail="Rate limit exceeded.") from exc
        raise
    except ModelProviderError as exc:
        raise HTTPException(
            status_code=503,
            detail="AI explanation service is temporarily unavailable.",
        ) from exc

    return AnomalyExplainResponse(
        wallet_id=payload.wallet_id,
        generated_explanation=(
            f"Wallet {payload.wallet_id} received decision-support score {payload.risk_score}/100 "
            f"due to: {rules_text}. {answer}"
        ),
        recommended_review_steps=[
            "Verify recent synthetic transaction statuses and timeout retries.",
            "Compare provider settlement totals before escalating any hold.",
            "Document analyst review rationale (scores are never proof of fraud).",
        ],
        confidence=confidence,
        evidence=evidence,
        provider=provider,
        used_fallback=used_fallback,
        latency_ms=latency_ms,
        token_usage=usage,
    )

