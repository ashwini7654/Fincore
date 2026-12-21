"""Strict Pydantic v2 schemas for synthetic risk analytics endpoints."""

from datetime import datetime
from decimal import Decimal, InvalidOperation
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

DECISION_SUPPORT_NOTICE = (
    "Risk scores and anomaly flags are decision support only, not proof of fraud. "
    "Human analyst review is required before taking adverse account action."
)

Severity = Literal["low", "medium", "high", "critical"]


def _parse_money(value: object, field_name: str) -> Decimal:
    if isinstance(value, (bool, float)):
        raise ValueError(f"{field_name} must be a Decimal or string, not float/bool.")
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError) as exc:
        raise ValueError(f"{field_name} must be a valid decimal.") from exc
    if not dec.is_finite() or dec <= 0:
        raise ValueError(f"{field_name} must be finite and greater than zero.")
    return dec.quantize(Decimal("0.01"))


class SyntheticTransactionEvent(BaseModel):
    model_config = ConfigDict(extra="forbid")

    tx_id: str = Field(min_length=1, max_length=64)
    wallet_id: str = Field(min_length=1, max_length=64)
    amount: Decimal
    currency: Literal["USD", "EUR", "GBP"] = "USD"
    status: Literal["completed", "pending", "failed", "reversed"] = "completed"
    timestamp: datetime
    channel: Literal["web", "mobile", "api"] = "web"

    @field_validator("amount", mode="before")
    @classmethod
    def validate_amount(cls, v: object) -> Decimal:
        return _parse_money(v, "amount")


class VelocityRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wallet_id: str = Field(min_length=1, max_length=64)
    window_minutes: int = Field(default=10, ge=1, le=1440)
    max_tx_threshold: int = Field(default=3, ge=1, le=100)
    events: list[SyntheticTransactionEvent] = Field(min_length=1, max_length=500)


class VelocityResponse(BaseModel):
    wallet_id: str
    window_minutes: int
    peak_tx_count_in_window: int
    total_volume: Decimal
    threshold_exceeded: bool
    velocity_score: int = Field(ge=0, le=100)
    severity: Severity
    decision_support_notice: str = DECISION_SUPPORT_NOTICE


class PatternAnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    wallet_id: str = Field(min_length=1, max_length=64)
    baseline_avg_amount: Decimal = Field(default=Decimal("150.00"))
    events: list[SyntheticTransactionEvent] = Field(min_length=1, max_length=500)

    @field_validator("baseline_avg_amount", mode="before")
    @classmethod
    def validate_baseline(cls, v: object) -> Decimal:
        return _parse_money(v, "baseline_avg_amount")


class RiskFlag(BaseModel):
    flag_id: str
    wallet_id: str
    rule_name: str
    score: int = Field(ge=0, le=100)
    severity: Severity
    evidence_tx_ids: list[str]
    explanation: str


class PatternAnalysisResponse(BaseModel):
    wallet_id: str
    risk_score: int = Field(ge=0, le=100)
    severity: Severity
    flags: list[RiskFlag]
    decision_support_notice: str = DECISION_SUPPORT_NOTICE


class OperationsRiskReport(BaseModel):
    generated_at: str
    total_wallets_evaluated: int
    total_flags: int
    severity_breakdown: dict[Severity, int]
    top_flagged_wallets: list[dict[str, object]]
    simulated: bool = True
    decision_support_notice: str = DECISION_SUPPORT_NOTICE

