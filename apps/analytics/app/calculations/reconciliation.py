"""Exact Decimal reconciliation between ledger records and provider batches."""

from decimal import ROUND_HALF_EVEN, Decimal

from app.calculations.models import (
    ReconMismatch,
    ReconciliationResult,
    ReconRecord,
)
from app.calculations.rounding import MONEY_QUANT, round_money


def reconcile_batches(
    ledger_records: list[ReconRecord],
    provider_records: list[ReconRecord],
) -> ReconciliationResult:
    """Compare ledger entries against provider settlement entries using Decimal."""
    ledger_map: dict[str, ReconRecord] = {}
    for rec in ledger_records:
        if rec.reference in ledger_map:
            raise ValueError(f"Duplicate ledger reference: {rec.reference}")
        ledger_map[rec.reference] = rec

    provider_map: dict[str, ReconRecord] = {}
    for rec in provider_records:
        if rec.reference in provider_map:
            raise ValueError(f"Duplicate provider reference: {rec.reference}")
        provider_map[rec.reference] = rec

    all_refs = sorted(set(ledger_map.keys()) | set(provider_map.keys()))
    mismatches: list[ReconMismatch] = []
    matched = 0
    ledger_total = Decimal("0.00")
    provider_total = Decimal("0.00")

    for ref in all_refs:
        l_rec = ledger_map.get(ref)
        p_rec = provider_map.get(ref)

        l_amt = (
            round_money(l_rec.amount, quant=MONEY_QUANT, mode=ROUND_HALF_EVEN)
            if l_rec
            else None
        )
        p_amt = (
            round_money(p_rec.amount, quant=MONEY_QUANT, mode=ROUND_HALF_EVEN)
            if p_rec
            else None
        )

        if l_amt is not None:
            ledger_total += l_amt
        if p_amt is not None:
            provider_total += p_amt

        if l_rec and not p_rec:
            mismatches.append(
                ReconMismatch(
                    reference=ref,
                    kind="missing_in_provider",
                    ledger_amount=l_amt,
                    difference=l_amt,
                )
            )
        elif p_rec and not l_rec:
            mismatches.append(
                ReconMismatch(
                    reference=ref,
                    kind="missing_in_ledger",
                    provider_amount=p_amt,
                    difference=-p_amt if p_amt is not None else None,
                )
            )
        elif l_rec and p_rec:
            if l_rec.currency != p_rec.currency:
                mismatches.append(
                    ReconMismatch(
                        reference=ref,
                        kind="currency_mismatch",
                        ledger_amount=l_amt,
                        provider_amount=p_amt,
                    )
                )
            elif l_amt != p_amt:
                mismatches.append(
                    ReconMismatch(
                        reference=ref,
                        kind="amount_mismatch",
                        ledger_amount=l_amt,
                        provider_amount=p_amt,
                        difference=(l_amt - p_amt) if (l_amt is not None and p_amt is not None) else None,
                    )
                )
            else:
                matched += 1

    total_diff = round_money(
        ledger_total - provider_total,
        quant=MONEY_QUANT,
        mode=ROUND_HALF_EVEN,
    )

    return ReconciliationResult(
        matched_count=matched,
        mismatched_count=len(mismatches),
        ledger_total=ledger_total,
        provider_total=provider_total,
        total_difference=total_diff,
        mismatches=mismatches,
        is_balanced=len(mismatches) == 0 and total_diff == Decimal("0.00"),
    )

