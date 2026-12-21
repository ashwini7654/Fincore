"""FastAPI routes for FinCore risk analytics."""

from fastapi import APIRouter, Header, HTTPException

from app.risk.engine import (
    build_operations_report,
    detect_patterns,
    evaluate_velocity,
    get_synthetic_events,
)
from app.risk.models import (
    OperationsRiskReport,
    PatternAnalysisRequest,
    PatternAnalysisResponse,
    RiskFlag,
    VelocityRequest,
    VelocityResponse,
)

OPS_ROLES = {"ops_analyst", "finance_admin", "platform_admin"}

router = APIRouter(prefix="/api/v1/risk", tags=["risk-analytics"])


@router.post("/velocity", response_model=VelocityResponse)
async def risk_velocity(payload: VelocityRequest) -> VelocityResponse:
    return evaluate_velocity(payload)


@router.post("/patterns", response_model=PatternAnalysisResponse)
async def risk_patterns(payload: PatternAnalysisRequest) -> PatternAnalysisResponse:
    return detect_patterns(payload)


@router.get("/flags", response_model=list[RiskFlag])
async def risk_flags(
    x_user_role: str = Header(default="customer"),
) -> list[RiskFlag]:
    if x_user_role.lower() not in OPS_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Operations role is required to view risk flags.",
        )
    events = get_synthetic_events()
    flags: list[RiskFlag] = []
    for wid in sorted({e.wallet_id for e in events}):
        flags.extend(detect_patterns(PatternAnalysisRequest(wallet_id=wid, events=events)).flags)
    return flags


@router.get("/report", response_model=OperationsRiskReport)
async def operations_report(
    x_user_role: str = Header(default="customer"),
) -> OperationsRiskReport:
    if x_user_role.lower() not in OPS_ROLES:
        raise HTTPException(
            status_code=403,
            detail="Operations role is required to view the operations risk report.",
        )
    return build_operations_report()

