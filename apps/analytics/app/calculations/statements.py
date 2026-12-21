"""Exact Decimal statement summary and balance invariant verification."""

from decimal import ROUND_HALF_EVEN, Decimal

from app.calculations.models import StatementSummaryRequest, StatementSummaryResult
from app.calculations.rounding import MONEY_QUANT, round_money


def summarize_statement(req: StatementSummaryRequest) -> StatementSummaryResult:
    """Compute statement totals from posted entries and verify closing balance invariant."""
    opening = round_money(req.opening_balance, quant=MONEY_QUANT, mode=ROUND_HALF_EVEN)
    credits = Decimal("0.00")
    debits = Decimal("0.00")
    fees = Decimal("0.00")
    posted_count = 0
    ignored_count = 0

    for entry in req.entries:
        if entry.status != "posted":
            ignored_count += 1
            continue
        posted_count += 1
        amt = round_money(entry.amount, quant=MONEY_QUANT, mode=ROUND_HALF_EVEN)
        if entry.direction == "credit":
            credits += amt
        elif entry.direction == "debit":
            debits += amt
        else:
            fees += amt

    closing = round_money(
        opening + credits - debits - fees,
        quant=MONEY_QUANT,
        mode=ROUND_HALF_EVEN,
    )
    invariant_matched = True
    if req.expected_closing_balance is not None:
        expected = round_money(
            req.expected_closing_balance,
            quant=MONEY_QUANT,
            mode=ROUND_HALF_EVEN,
        )
        invariant_matched = closing == expected

    return StatementSummaryResult(
        period=req.period,
        currency=req.currency,
        opening_balance=opening,
        total_credits=credits,
        total_debits=debits,
        total_fees=fees,
        closing_balance=closing,
        posted_entry_count=posted_count,
        ignored_entry_count=ignored_count,
        invariant_matched=invariant_matched,
    )

