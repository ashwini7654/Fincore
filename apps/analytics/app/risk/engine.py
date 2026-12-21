"""Deterministic synthetic risk scoring rules (decision support only)."""

from datetime import datetime, timedelta, timezone
from decimal import Decimal

from app.risk.models import (
    OperationsRiskReport,
    PatternAnalysisRequest,
    PatternAnalysisResponse,
    RiskFlag,
    Severity,
    SyntheticTransactionEvent,
    VelocityRequest,
    VelocityResponse,
)


def score_to_severity(score: int) -> Severity:
    if score >= 80:
        return "critical"
    if score >= 60:
        return "high"
    if score >= 35:
        return "medium"
    return "low"


def evaluate_velocity(req: VelocityRequest) -> VelocityResponse:
    wallet_events = sorted(
        (e for e in req.events if e.wallet_id == req.wallet_id),
        key=lambda e: e.timestamp,
    )
    if not wallet_events:
        return VelocityResponse(
            wallet_id=req.wallet_id,
            window_minutes=req.window_minutes,
            peak_tx_count_in_window=0,
            total_volume=Decimal("0.00"),
            threshold_exceeded=False,
            velocity_score=0,
            severity="low",
        )

    window = timedelta(minutes=req.window_minutes)
    peak = 0
    left = 0
    for right in range(len(wallet_events)):
        while wallet_events[right].timestamp - wallet_events[left].timestamp > window:
            left += 1
        peak = max(peak, right - left + 1)

    total_volume = sum((e.amount for e in wallet_events), Decimal("0.00"))
    exceeded = peak > req.max_tx_threshold
    raw_score = min(100, int((peak / max(1, req.max_tx_threshold)) * 55))
    if exceeded:
        raw_score = min(100, max(65, raw_score + 15))

    return VelocityResponse(
        wallet_id=req.wallet_id,
        window_minutes=req.window_minutes,
        peak_tx_count_in_window=peak,
        total_volume=total_volume.quantize(Decimal("0.01")),
        threshold_exceeded=exceeded,
        velocity_score=raw_score,
        severity=score_to_severity(raw_score),
    )


def detect_patterns(req: PatternAnalysisRequest) -> PatternAnalysisResponse:
    wallet_events = [e for e in req.events if e.wallet_id == req.wallet_id]
    flags: list[RiskFlag] = []
    score = 0

    if not wallet_events:
        return PatternAnalysisResponse(
            wallet_id=req.wallet_id,
            risk_score=0,
            severity="low",
            flags=[],
        )

    # Rule 1: Amount spike vs baseline average (>= 3x)
    spikes = [e for e in wallet_events if e.amount >= req.baseline_avg_amount * Decimal("3")]
    if spikes:
        pts = min(40, 25 + len(spikes) * 5)
        score += pts
        flags.append(
            RiskFlag(
                flag_id=f"flg_spike_{req.wallet_id}",
                wallet_id=req.wallet_id,
                rule_name="AMOUNT_SPIKE_VS_BASELINE",
                score=pts,
                severity=score_to_severity(pts + 20),
                evidence_tx_ids=[e.tx_id for e in spikes],
                explanation=(
                    f"{len(spikes)} transaction(s) exceeded 3x the baseline "
                    f"average ({req.baseline_avg_amount})."
                ),
            )
        )

    # Rule 2: Repeated failed attempts (>= 2)
    failed = [e for e in wallet_events if e.status == "failed"]
    if len(failed) >= 2:
        pts = min(35, 15 + len(failed) * 8)
        score += pts
        flags.append(
            RiskFlag(
                flag_id=f"flg_retry_{req.wallet_id}",
                wallet_id=req.wallet_id,
                rule_name="REPEATED_FAILED_ATTEMPTS",
                score=pts,
                severity=score_to_severity(pts + 15),
                evidence_tx_ids=[e.tx_id for e in failed],
                explanation=f"{len(failed)} failed transaction attempts detected.",
            )
        )

    # Rule 3: Off-hours UTC burst (00:00–04:59 UTC)
    off_hours = [e for e in wallet_events if 0 <= e.timestamp.astimezone(timezone.utc).hour < 5]
    if len(off_hours) >= 2:
        pts = 20
        score += pts
        flags.append(
            RiskFlag(
                flag_id=f"flg_offhours_{req.wallet_id}",
                wallet_id=req.wallet_id,
                rule_name="OFF_HOURS_ACTIVITY_BURST",
                score=pts,
                severity="medium",
                evidence_tx_ids=[e.tx_id for e in off_hours],
                explanation=f"{len(off_hours)} events occurred between 00:00 and 04:59 UTC.",
            )
        )

    bounded = min(100, score)
    return PatternAnalysisResponse(
        wallet_id=req.wallet_id,
        risk_score=bounded,
        severity=score_to_severity(bounded),
        flags=flags,
    )


def get_synthetic_events() -> list[SyntheticTransactionEvent]:
    base = datetime(2026, 12, 21, 2, 0, 0, tzinfo=timezone.utc)
    return [
        SyntheticTransactionEvent(tx_id="tx_s1", wallet_id="wal_usd_01", amount=Decimal("950.00"), status="failed", timestamp=base),
        SyntheticTransactionEvent(tx_id="tx_s2", wallet_id="wal_usd_01", amount=Decimal("950.00"), status="failed", timestamp=base + timedelta(minutes=2)),
        SyntheticTransactionEvent(tx_id="tx_s3", wallet_id="wal_usd_01", amount=Decimal("120.00"), status="completed", timestamp=base + timedelta(minutes=4)),
        SyntheticTransactionEvent(tx_id="tx_s4", wallet_id="wal_usd_01", amount=Decimal("80.00"), status="pending", timestamp=base + timedelta(minutes=6)),
        SyntheticTransactionEvent(tx_id="tx_s5", wallet_id="wal_eur_01", amount=Decimal("45.00"), status="completed", timestamp=base + timedelta(hours=8)),
    ]


def build_operations_report() -> OperationsRiskReport:
    events = get_synthetic_events()
    wallet_ids = sorted({e.wallet_id for e in events})
    breakdown: dict[Severity, int] = {"low": 0, "medium": 0, "high": 0, "critical": 0}
    all_flags: list[RiskFlag] = []
    wallet_scores: list[dict[str, object]] = []

    for wid in wallet_ids:
        res = detect_patterns(PatternAnalysisRequest(wallet_id=wid, events=events))
        all_flags.extend(res.flags)
        for flag in res.flags:
            breakdown[flag.severity] += 1
        wallet_scores.append(
            {
                "wallet_id": wid,
                "risk_score": res.risk_score,
                "severity": res.severity,
                "flag_count": len(res.flags),
            }
        )

    wallet_scores.sort(key=lambda w: int(str(w["risk_score"])), reverse=True)
    return OperationsRiskReport(
        generated_at=datetime.now(timezone.utc).isoformat(),
        total_wallets_evaluated=len(wallet_ids),
        total_flags=len(all_flags),
        severity_breakdown=breakdown,
        top_flagged_wallets=wallet_scores,
    )

