"""Exact Decimal simple & daily compound interest accrual."""

from decimal import ROUND_HALF_EVEN, ROUND_HALF_UP, Decimal

from app.calculations.models import InterestRequest, InterestResult
from app.calculations.rounding import MONEY_QUANT, round_money


def calculate_interest(req: InterestRequest) -> InterestResult:
    """Compute accrued interest without binary floating-point arithmetic."""
    mode = ROUND_HALF_EVEN if req.rounding == "HALF_EVEN" else ROUND_HALF_UP
    principal = round_money(req.principal, quant=MONEY_QUANT, mode=mode)
    basis = Decimal(req.day_count_basis)

    if req.days == 0 or principal == 0 or req.annual_rate == 0:
        return InterestResult(
            principal=principal,
            interest_earned=Decimal("0.00"),
            ending_balance=principal,
            days=req.days,
            day_count_basis=req.day_count_basis,
            compound_daily=req.compound_daily,
            currency=req.currency,
            rounding_used=req.rounding,
        )

    daily_rate = req.annual_rate / basis
    if req.compound_daily:
        # Compound using exact Decimal power on high-precision local context
        ending_raw = principal * ((Decimal("1") + daily_rate) ** req.days)
        interest_raw = ending_raw - principal
    else:
        interest_raw = principal * daily_rate * Decimal(req.days)

    interest = round_money(interest_raw, quant=MONEY_QUANT, mode=mode)
    ending = round_money(principal + interest, quant=MONEY_QUANT, mode=mode)

    return InterestResult(
        principal=principal,
        interest_earned=interest,
        ending_balance=ending,
        days=req.days,
        day_count_basis=req.day_count_basis,
        compound_daily=req.compound_daily,
        currency=req.currency,
        rounding_used=req.rounding,
    )

