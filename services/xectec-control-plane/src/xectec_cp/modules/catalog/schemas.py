from datetime import datetime
from typing import Any, Literal

from pydantic import Field

from xectec_cp.core.schemas import CamelModel


class CurrencyInfoOut(CamelModel):
    code: str
    symbol: str
    locale: str


class TaxInfoOut(CamelModel):
    country_code: str
    currency_code: str
    tax_name: str
    rate_bps: int


class QuotePreviewOut(CamelModel):
    plan_code: str
    plan_version: int
    billing_cycle: Literal["monthly", "yearly"]
    seats: int
    currency: CurrencyInfoOut
    unit_price_minor: int
    billing_months: int
    subtotal_minor: int
    tax_name: str
    tax_rate_bps: int
    tax_minor: int
    total_minor: int


class PlanPriceInput(CamelModel):
    currency_code: Literal["THB", "INR", "USD"]
    monthly_minor: int = Field(ge=0)
    yearly_minor: int = Field(ge=0)


class PublishPlanVersionRequest(CamelModel):
    name: str = Field(min_length=2, max_length=80)
    badge: str | None = Field(default=None, max_length=48)
    tagline: str = Field(min_length=4, max_length=280)
    price_mode: Literal["free", "per_user", "starting_at"]
    free_label: str | None = None
    price_prefix: str | None = None
    unit_label: str = "/user/mo"
    savings_badge: str | None = None
    billing_note: str = ""
    min_users: int = Field(ge=1, le=10000)
    max_users: int | None = Field(default=None, ge=1, le=100000)
    seat_label: str = Field(min_length=2, max_length=64)
    storage_label: str = Field(min_length=2, max_length=48)
    storage_quota_bytes: int = Field(ge=1024**3)
    term_note: str = Field(min_length=2, max_length=80)
    min_term_months: int = Field(default=0, ge=0, le=120)
    trial_days: int = Field(default=0, ge=0, le=90)
    popular: bool = False
    cta_label: str = Field(min_length=2, max_length=64)
    cta_action: Literal["signup", "sales"] = "signup"
    highlights_heading: str = "Includes:"
    highlights: list[str] = Field(default_factory=list)
    features: dict[str, bool] = Field(default_factory=dict)
    prices: list[PlanPriceInput] = Field(min_length=1)
    reason: str = Field(min_length=4, max_length=300)


class PlanPriceOut(CamelModel):
    currency_code: str
    monthly_minor: int
    yearly_minor: int


class AdminPlanVersionOut(CamelModel):
    id: str
    plan_code: str
    version_number: int
    is_current: bool
    name: str
    badge: str | None = None
    tagline: str
    price_mode: str
    min_users: int
    max_users: int | None = None
    storage_label: str
    storage_quota_bytes: int
    min_term_months: int
    trial_days: int
    popular: bool
    features: dict[str, bool]
    prices: list[PlanPriceOut]
    created_at: datetime


class AdminPlanSummaryOut(CamelModel):
    id: str
    code: str
    display_order: int
    is_public: bool
    is_active: bool
    current_version: AdminPlanVersionOut
    versions_count: int


class UpdateTaxRuleRequest(CamelModel):
    currency_code: Literal["THB", "INR", "USD"]
    tax_name: str = Field(min_length=2, max_length=32)
    rate_bps: int = Field(ge=0, le=5000)
    is_active: bool = True
    reason: str = Field(min_length=4, max_length=300)


class PublicCatalogOut(CamelModel):
    version: str
    brand: dict[str, Any]
    currency: CurrencyInfoOut
    available_currencies: list[CurrencyInfoOut]
    tax: TaxInfoOut
    billing: dict[str, Any]
    hero: dict[str, Any]
    footnote: str
    plans: list[dict[str, Any]]
    matrix_categories: list[dict[str, Any]]
    faqs: list[dict[str, Any]]
