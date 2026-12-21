"""Strict Pydantic v2 contracts for exact Decimal financial calculations."""

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.calculations.rounding import parse_exact_decimal

CurrencyCode = Literal["USD", "EUR", "GBP"]
RoundingPolicy = Literal["HALF_EVEN", "HALF_UP"]


def _reject_float(value: object, info) -> Decimal:
    return parse_exact_decimal(value, field_name=info.field_name or "value")


StrictDecimal = Annotated[Decimal, Field(strict=False)]


class FeeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    amount: Decimal
    currency: CurrencyCode = "USD"
    rate: Decimal = Field(default=Decimal("0.025"))  # 2.5%
    fixed_fee: Decimal = Field(default=Decimal("0.30"))
    min_fee: Decimal = Field(default=Decimal("0.00"))
    max_fee: Decimal | None = None
    rounding: RoundingPolicy = "HALF_UP"

    @field_validator("amount", "rate", "fixed_fee", "min_fee", mode="before")
    @classmethod
    def check_no_float(cls, v: object, info) -> Decimal:
        return _reject_float(v, info)

    @field_validator("max_fee", mode="before")
    @classmethod
    def check_max_fee(cls, v: object, info) -> Decimal | None:
        if v is None:
            return None
        return _reject_float(v, info)

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v: Decimal) -> Decimal:
        if v <= 0:
            raise ValueError("amount must be greater than zero.")
        return v

    @field_validator("rate")
    @classmethod
    def rate_bounds(cls, v: Decimal) -> Decimal:
        if v < 0 or v > Decimal("1"):
            raise ValueError("rate must be between 0 and 1.")
        return v

    @field_validator("fixed_fee", "min_fee")
    @classmethod
    def fee_non_negative(cls, v: Decimal) -> Decimal:
        if v < 0:
            raise ValueError("fee fields must be non-negative.")
        return v

    @field_validator("max_fee")
    @classmethod
    def max_fee_non_negative(cls, v: Decimal | None) -> Decimal | None:
        if v is not None and v < 0:
            raise ValueError("max_fee must be non-negative.")
        return v


class FeeResult(BaseModel):
    gross_amount: Decimal
    fee_amount: Decimal
    net_amount: Decimal
    currency: CurrencyCode
    rounding_used: RoundingPolicy
    capped: bool = False


class InterestRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    principal: Decimal
    annual_rate: Decimal  # e.g. Decimal("0.045") for 4.5% APY/APR
    days: int = Field(ge=0, le=3650)
    day_count_basis: Literal[360, 365] = 365
    compound_daily: bool = False
    currency: CurrencyCode = "USD"
    rounding: RoundingPolicy = "HALF_EVEN"

    @field_validator("principal", "annual_rate", mode="before")
    @classmethod
    def check_no_float(cls, v: object, info) -> Decimal:
        return _reject_float(v, info)

    @field_validator("principal")
    @classmethod
    def principal_non_negative(cls, v: Decimal) -> Decimal:
        if v < 0:
            raise ValueError("principal must be non-negative.")
        return v

    @field_validator("annual_rate")
    @classmethod
    def annual_rate_bounds(cls, v: Decimal) -> Decimal:
        if v < 0 or v > Decimal("1"):
            raise ValueError("annual_rate must be between 0 and 1.")
        return v


class InterestResult(BaseModel):
    principal: Decimal
    interest_earned: Decimal
    ending_balance: Decimal
    days: int
    day_count_basis: Literal[360, 365]
    compound_daily: bool
    currency: CurrencyCode
    rounding_used: RoundingPolicy


class StatementEntry(BaseModel):
    model_config = ConfigDict(extra="forbid")

    entry_id: str = Field(min_length=1)
    direction: Literal["credit", "debit", "fee"]
    amount: Decimal
    status: Literal["posted", "pending", "failed", "reversed"] = "posted"

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, v: object, info) -> Decimal:
        return _reject_float(v, info)

    @field_validator("amount")
    @classmethod
    def amount_positive(cls, v: Decimal) -> Decimal:
        if v <= 0:
            raise ValueError("entry amount must be greater than zero.")
        return v


class StatementSummaryRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    period: str = Field(pattern=r"^\d{4}-\d{2}$")
    currency: CurrencyCode = "USD"
    opening_balance: Decimal
    expected_closing_balance: Decimal | None = None
    entries: list[StatementEntry]

    @field_validator("opening_balance", "expected_closing_balance", mode="before")
    @classmethod
    def check_no_float(cls, v: object, info) -> Decimal | None:
        if v is None:
            return None
        return _reject_float(v, info)


class StatementSummaryResult(BaseModel):
    period: str
    currency: CurrencyCode
    opening_balance: Decimal
    total_credits: Decimal
    total_debits: Decimal
    total_fees: Decimal
    closing_balance: Decimal
    posted_entry_count: int
    ignored_entry_count: int
    invariant_matched: bool


class ReconRecord(BaseModel):
    model_config = ConfigDict(extra="forbid")

    reference: str = Field(min_length=1)
    amount: Decimal
    currency: CurrencyCode = "USD"

    @field_validator("amount", mode="before")
    @classmethod
    def check_no_float(cls, v: object, info) -> Decimal:
        return _reject_float(v, info)


class ReconMismatch(BaseModel):
    reference: str
    kind: Literal["amount_mismatch", "currency_mismatch", "missing_in_provider", "missing_in_ledger"]
    ledger_amount: Decimal | None = None
    provider_amount: Decimal | None = None
    difference: Decimal | None = None


class ReconciliationResult(BaseModel):
    matched_count: int
    mismatched_count: int
    ledger_total: Decimal
    provider_total: Decimal
    total_difference: Decimal
    mismatches: list[ReconMismatch]
    is_balanced: bool

