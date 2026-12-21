"""Automated tests for exact Decimal financial calculations."""

from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.calculations.fees import calculate_fee
from app.calculations.interest import calculate_interest
from app.calculations.models import (
    FeeRequest,
    InterestRequest,
    ReconRecord,
    StatementEntry,
    StatementSummaryRequest,
)
from app.calculations.reconciliation import reconcile_batches
from app.calculations.statements import summarize_statement


def test_fee_calculation_success_and_rounding_modes() -> None:
    # 1.00 * 0.025 = 0.025 -> HALF_UP rounds to 0.03, HALF_EVEN rounds to 0.02
    half_up = calculate_fee(
        FeeRequest(
            amount=Decimal("1.00"),
            rate=Decimal("0.025"),
            fixed_fee=Decimal("0.00"),
            rounding="HALF_UP",
        )
    )
    half_even = calculate_fee(
        FeeRequest(
            amount=Decimal("1.00"),
            rate=Decimal("0.025"),
            fixed_fee=Decimal("0.00"),
            rounding="HALF_EVEN",
        )
    )
    assert half_up.fee_amount == Decimal("0.03")
    assert half_up.net_amount == Decimal("0.97")
    assert half_even.fee_amount == Decimal("0.02")
    assert half_even.net_amount == Decimal("0.98")


def test_fee_floor_cap_and_exceeds_gross_failure() -> None:
    capped = calculate_fee(
        FeeRequest(
            amount=Decimal("1000.00"),
            rate=Decimal("0.05"),
            fixed_fee=Decimal("1.00"),
            max_fee=Decimal("15.00"),
        )
    )
    assert capped.fee_amount == Decimal("15.00")
    assert capped.capped is True

    floored = calculate_fee(
        FeeRequest(
            amount=Decimal("1.00"),
            rate=Decimal("0.001"),
            fixed_fee=Decimal("0.00"),
            min_fee=Decimal("0.25"),
        )
    )
    assert floored.fee_amount == Decimal("0.25")
    assert floored.capped is True

    with pytest.raises(ValueError, match="exceeds gross"):
        calculate_fee(
            FeeRequest(
                amount=Decimal("0.10"),
                rate=Decimal("0.0"),
                fixed_fee=Decimal("0.50"),
            )
        )


def test_rejects_binary_floats_and_invalid_inputs() -> None:
    with pytest.raises(ValidationError, match="binary float"):
        FeeRequest(amount=100.5)  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        FeeRequest(amount=Decimal("-5.00"))

    with pytest.raises(ValidationError):
        InterestRequest(principal=Decimal("1000.00"), annual_rate=Decimal("1.5"), days=30)

    with pytest.raises(ValidationError):
        StatementEntry(entry_id="e1", direction="debit", amount=Decimal("0.00"))


def test_interest_simple_compound_and_zero_boundaries() -> None:
    simple = calculate_interest(
        InterestRequest(
            principal=Decimal("10000.00"),
            annual_rate=Decimal("0.0365"),
            days=100,
            day_count_basis=365,
            compound_daily=False,
        )
    )
    assert simple.interest_earned == Decimal("100.00")
    assert simple.ending_balance == Decimal("10100.00")

    compound = calculate_interest(
        InterestRequest(
            principal=Decimal("10000.00"),
            annual_rate=Decimal("0.05"),
            days=365,
            day_count_basis=365,
            compound_daily=True,
        )
    )
    assert compound.interest_earned > Decimal("500.00")

    zero_days = calculate_interest(
        InterestRequest(principal=Decimal("500.00"), annual_rate=Decimal("0.05"), days=0)
    )
    assert zero_days.interest_earned == Decimal("0.00")


def test_statement_summary_invariant_and_ignores_non_posted() -> None:
    res = summarize_statement(
        StatementSummaryRequest(
            period="2026-12",
            opening_balance=Decimal("1000.00"),
            expected_closing_balance=Decimal("1247.50"),
            entries=[
                StatementEntry(entry_id="e1", direction="credit", amount=Decimal("500.00")),
                StatementEntry(entry_id="e2", direction="debit", amount=Decimal("250.00")),
                StatementEntry(entry_id="e3", direction="fee", amount=Decimal("2.50")),
                StatementEntry(entry_id="e4", direction="debit", amount=Decimal("99.00"), status="failed"),
                StatementEntry(entry_id="e5", direction="debit", amount=Decimal("10.00"), status="pending"),
            ],
        )
    )
    assert res.closing_balance == Decimal("1247.50")
    assert res.posted_entry_count == 3
    assert res.ignored_entry_count == 2
    assert res.invariant_matched is True


def test_reconciliation_balanced_mismatch_and_duplicate_failure() -> None:
    balanced = reconcile_batches(
        [ReconRecord(reference="FC-1", amount=Decimal("0.10")), ReconRecord(reference="FC-2", amount=Decimal("0.20"))],
        [ReconRecord(reference="FC-1", amount=Decimal("0.10")), ReconRecord(reference="FC-2", amount=Decimal("0.20"))],
    )
    assert balanced.is_balanced is True
    assert balanced.ledger_total == Decimal("0.30")

    mismatched = reconcile_batches(
        [
            ReconRecord(reference="FC-1", amount=Decimal("100.00")),
            ReconRecord(reference="FC-2", amount=Decimal("50.00")),
            ReconRecord(reference="FC-4", amount=Decimal("20.00"), currency="USD"),
        ],
        [
            ReconRecord(reference="FC-1", amount=Decimal("99.99")),
            ReconRecord(reference="FC-3", amount=Decimal("10.00")),
            ReconRecord(reference="FC-4", amount=Decimal("20.00"), currency="EUR"),
        ],
    )
    assert mismatched.is_balanced is False
    kinds = {m.reference: m.kind for m in mismatched.mismatches}
    assert kinds == {
        "FC-1": "amount_mismatch",
        "FC-2": "missing_in_provider",
        "FC-3": "missing_in_ledger",
        "FC-4": "currency_mismatch",
    }

    with pytest.raises(ValueError, match="Duplicate ledger reference"):
        reconcile_batches(
            [ReconRecord(reference="DUP", amount=Decimal("1.00")), ReconRecord(reference="DUP", amount=Decimal("2.00"))],
            [],
        )

