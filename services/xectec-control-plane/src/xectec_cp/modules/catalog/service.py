from __future__ import annotations

from typing import Any

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.catalog.models import (
    CatalogPresentation,
    Plan,
    PlanPrice,
    PlanVersion,
    TaxRule,
)
from xectec_cp.modules.catalog.schemas import (
    AdminPlanSummaryOut,
    AdminPlanVersionOut,
    CurrencyInfoOut,
    PlanPriceOut,
    PublicCatalogOut,
    PublishPlanVersionRequest,
    QuotePreviewOut,
    TaxInfoOut,
    UpdateTaxRuleRequest,
)
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser

CURRENCY_META: dict[str, CurrencyInfoOut] = {
    "THB": CurrencyInfoOut(code="THB", symbol="฿", locale="th-TH"),
    "INR": CurrencyInfoOut(code="INR", symbol="₹", locale="en-IN"),
    "USD": CurrencyInfoOut(code="USD", symbol="$", locale="en-US"),
}

CURRENCY_DEFAULT_COUNTRY: dict[str, str] = {
    "THB": "TH",
    "INR": "IN",
    "USD": "US",
}


def normalize_currency_code(raw: str | None) -> str:
    code = (raw or "THB").strip().upper()
    return code if code in CURRENCY_META else "THB"


async def _get_tax_rule(
    db: AsyncSession, *, country_code: str | None, currency_code: str
) -> TaxInfoOut:
    target_country = (
        country_code.strip().upper()
        if country_code
        else CURRENCY_DEFAULT_COUNTRY.get(currency_code, "TH")
    )
    row = (
        await db.execute(
            select(TaxRule).where(
                TaxRule.country_code == target_country, TaxRule.is_active.is_(True)
            )
        )
    ).scalar_one_or_none()
    if row is None:
        return TaxInfoOut(
            country_code=target_country,
            currency_code=currency_code,
            tax_name="Tax",
            rate_bps=0,
        )
    return TaxInfoOut(
        country_code=row.country_code,
        currency_code=row.currency_code,
        tax_name=row.tax_name,
        rate_bps=row.rate_bps,
    )


async def get_public_catalog(
    db: AsyncSession, *, currency_code: str = "THB", country_code: str | None = None
) -> PublicCatalogOut:
    curr_code = normalize_currency_code(currency_code)
    curr_info = CURRENCY_META[curr_code]

    presentation = (
        await db.execute(
            select(CatalogPresentation).where(CatalogPresentation.key == "default")
        )
    ).scalar_one_or_none()
    if presentation is None:
        raise ProblemDetailError(
            status_code=503,
            code="catalog_not_seeded",
            title="Catalog Unavailable",
            detail="Product catalog has not been initialized yet.",
        )

    plans = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions).selectinload(PlanVersion.prices))
            .where(Plan.is_active.is_(True), Plan.is_public.is_(True))
            .order_by(Plan.display_order.asc())
        )
    ).scalars().all()

    plan_cards: list[dict[str, Any]] = []
    for plan in plans:
        current = next((v for v in plan.versions if v.is_current), None)
        if current is None:
            continue
        price_row = next(
            (p for p in current.prices if p.currency_code == curr_code), None
        ) or next((p for p in current.prices if p.currency_code == "THB"), None)

        monthly_major = (price_row.monthly_minor // 100) if price_row else 0
        yearly_major = (price_row.yearly_minor // 100) if price_row else 0

        plan_cards.append(
            {
                "id": plan.code,
                "versionNumber": current.version_number,
                "name": current.name,
                "badge": current.badge,
                "accent": current.accent,
                "tagline": current.tagline,
                "priceDisplay": {
                    "mode": current.price_mode,
                    "freeLabel": current.free_label,
                    "prefix": current.price_prefix,
                    "monthly": monthly_major,
                    "yearly": yearly_major,
                    "unit": current.unit_label,
                    "savingsBadge": current.savings_badge,
                    "billingNote": current.billing_note,
                },
                "seatConstraints": {
                    "minUsers": current.min_users,
                    "maxUsers": current.max_users,
                    "label": current.seat_label,
                },
                "storage": current.storage_label,
                "storageGb": int(current.storage_quota_bytes // (1024**3)),
                "trialDays": current.trial_days,
                "termNote": current.term_note,
                "popular": current.popular,
                "cta": {
                    "label": current.cta_label,
                    "action": current.cta_action,
                },
                "highlightsHeading": current.highlights_heading,
                "highlights": current.highlights_json or [],
                "features": current.features_json or {},
            }
        )

    tax_info = await _get_tax_rule(
        db, country_code=country_code, currency_code=curr_code
    )
    return PublicCatalogOut(
        version=presentation.version_label,
        brand=presentation.brand_json,
        currency=curr_info,
        available_currencies=list(CURRENCY_META.values()),
        tax=tax_info,
        billing=presentation.billing_json,
        hero=presentation.hero_json,
        footnote=presentation.footnote,
        plans=plan_cards,
        matrix_categories=presentation.matrix_categories_json,
        faqs=presentation.faqs_json,
    )


async def compute_quote_preview(
    db: AsyncSession,
    *,
    plan_code: str,
    billing_cycle: str,
    seats: int,
    currency_code: str = "THB",
    country_code: str | None = None,
) -> QuotePreviewOut:
    curr_code = normalize_currency_code(currency_code)
    cycle = "yearly" if billing_cycle == "yearly" else "monthly"

    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions).selectinload(PlanVersion.prices))
            .where(Plan.code == plan_code.strip().lower(), Plan.is_active.is_(True))
        )
    ).scalar_one_or_none()
    if plan is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_not_found",
            title="Plan Not Found",
            detail=f"Plan '{plan_code}' does not exist.",
        )

    current = next((v for v in plan.versions if v.is_current), None)
    if current is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_version_missing",
            title="Plan Version Unavailable",
            detail=f"No active version found for plan '{plan_code}'.",
        )

    if seats < current.min_users:
        raise ProblemDetailError(
            status_code=422,
            code="seats_below_minimum",
            title="Minimum Seat Requirement",
            detail=f"{current.name} requires a minimum of {current.min_users} users.",
            errors={"seats": [f"Minimum {current.min_users} users required."]},
        )
    if current.max_users is not None and seats > current.max_users:
        raise ProblemDetailError(
            status_code=422,
            code="seats_above_maximum",
            title="Maximum Seat Limit Exceeded",
            detail=f"{current.name} supports up to {current.max_users} users.",
            errors={"seats": [f"Maximum {current.max_users} users allowed."]},
        )

    price_row = next((p for p in current.prices if p.currency_code == curr_code), None)
    if price_row is None:
        raise ProblemDetailError(
            status_code=422,
            code="currency_not_configured",
            title="Currency Not Configured",
            detail=f"Currency '{curr_code}' is not configured for {current.name}.",
        )

    unit_minor = price_row.yearly_minor if cycle == "yearly" else price_row.monthly_minor
    billing_months = 12 if cycle == "yearly" else 1
    subtotal_minor = unit_minor * seats * billing_months
    tax_info = await _get_tax_rule(
        db, country_code=country_code, currency_code=curr_code
    )
    tax_minor = (subtotal_minor * tax_info.rate_bps + 5000) // 10_000
    total_minor = subtotal_minor + tax_minor

    return QuotePreviewOut(
        plan_code=plan.code,
        plan_version=current.version_number,
        billing_cycle=cycle,
        seats=seats,
        currency=CURRENCY_META[curr_code],
        unit_price_minor=unit_minor,
        billing_months=billing_months,
        subtotal_minor=subtotal_minor,
        tax_name=tax_info.tax_name,
        tax_rate_bps=tax_info.rate_bps,
        tax_minor=tax_minor,
        total_minor=total_minor,
    )


def _serialize_admin_version(plan_code: str, ver: PlanVersion) -> AdminPlanVersionOut:
    return AdminPlanVersionOut(
        id=ver.id,
        plan_code=plan_code,
        version_number=ver.version_number,
        is_current=ver.is_current,
        name=ver.name,
        badge=ver.badge,
        tagline=ver.tagline,
        price_mode=ver.price_mode,
        min_users=ver.min_users,
        max_users=ver.max_users,
        storage_label=ver.storage_label,
        storage_quota_bytes=ver.storage_quota_bytes,
        min_term_months=ver.min_term_months,
        trial_days=ver.trial_days,
        popular=ver.popular,
        features=ver.features_json or {},
        prices=[
            PlanPriceOut(
                currency_code=p.currency_code,
                monthly_minor=p.monthly_minor,
                yearly_minor=p.yearly_minor,
            )
            for p in sorted(ver.prices, key=lambda x: x.currency_code)
        ],
        created_at=ver.created_at,
    )


async def list_admin_plans(db: AsyncSession) -> list[AdminPlanSummaryOut]:
    plans = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions).selectinload(PlanVersion.prices))
            .order_by(Plan.display_order.asc())
        )
    ).scalars().all()
    results: list[AdminPlanSummaryOut] = []
    for plan in plans:
        current = next((v for v in plan.versions if v.is_current), None)
        if current is None:
            continue
        results.append(
            AdminPlanSummaryOut(
                id=plan.id,
                code=plan.code,
                display_order=plan.display_order,
                is_public=plan.is_public,
                is_active=plan.is_active,
                current_version=_serialize_admin_version(plan.code, current),
                versions_count=len(plan.versions),
            )
        )
    return results


async def publish_new_plan_version(
    db: AsyncSession,
    *,
    actor: AdminUser,
    plan_code: str,
    payload: PublishPlanVersionRequest,
    request_id: str | None = None,
) -> AdminPlanVersionOut:
    """Create an immutable version_number = v + 1 so active subscriptions keep their locked version."""
    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions).selectinload(PlanVersion.prices))
            .where(Plan.code == plan_code.strip().lower())
        )
    ).scalar_one_or_none()
    if plan is None:
        raise ProblemDetailError(
            status_code=404,
            code="plan_not_found",
            title="Plan Not Found",
            detail=f"Plan '{plan_code}' does not exist.",
        )

    if payload.max_users is not None and payload.max_users < payload.min_users:
        raise ProblemDetailError(
            status_code=422,
            code="invalid_seat_bounds",
            title="Invalid Seat Bounds",
            detail="maxUsers must be greater than or equal to minUsers.",
        )

    prev = next((v for v in plan.versions if v.is_current), None)
    next_version_num = max((v.version_number for v in plan.versions), default=0) + 1

    await db.execute(
        update(PlanVersion)
        .where(PlanVersion.plan_id == plan.id, PlanVersion.is_current.is_(True))
        .values(is_current=False)
    )

    new_ver = PlanVersion(
        plan_id=plan.id,
        version_number=next_version_num,
        is_current=True,
        name=payload.name.strip(),
        badge=payload.badge,
        accent=plan.code,
        tagline=payload.tagline.strip(),
        price_mode=payload.price_mode,
        free_label=payload.free_label,
        price_prefix=payload.price_prefix,
        unit_label=payload.unit_label,
        savings_badge=payload.savings_badge,
        billing_note=payload.billing_note,
        min_users=payload.min_users,
        max_users=payload.max_users,
        seat_label=payload.seat_label,
        storage_label=payload.storage_label,
        storage_quota_bytes=payload.storage_quota_bytes,
        term_note=payload.term_note,
        min_term_months=payload.min_term_months,
        trial_days=payload.trial_days,
        popular=payload.popular,
        cta_label=payload.cta_label,
        cta_action=payload.cta_action,
        highlights_heading=payload.highlights_heading,
        highlights_json=payload.highlights,
        features_json=payload.features,
    )
    db.add(new_ver)
    await db.flush()

    for pr in payload.prices:
        db.add(
            PlanPrice(
                plan_version_id=new_ver.id,
                currency_code=pr.currency_code,
                monthly_minor=pr.monthly_minor,
                yearly_minor=pr.yearly_minor,
            )
        )

    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="catalog.plan_version_published",
        target_type="plan",
        target_id=plan.id,
        reason=payload.reason.strip(),
        before_json=(
            {"versionNumber": prev.version_number, "name": prev.name} if prev else None
        ),
        after_json={
            "versionNumber": next_version_num,
            "name": new_ver.name,
            "prices": [p.model_dump() for p in payload.prices],
        },
        request_id=request_id,
    )
    await db.commit()

    loaded = (
        await db.execute(
            select(PlanVersion)
            .options(selectinload(PlanVersion.prices))
            .where(PlanVersion.id == new_ver.id)
        )
    ).scalar_one()
    return _serialize_admin_version(plan.code, loaded)


async def list_tax_rules(db: AsyncSession) -> list[TaxInfoOut]:
    rows = (
        await db.execute(select(TaxRule).order_by(TaxRule.country_code.asc()))
    ).scalars().all()
    return [
        TaxInfoOut(
            country_code=r.country_code,
            currency_code=r.currency_code,
            tax_name=r.tax_name,
            rate_bps=r.rate_bps,
        )
        for r in rows
    ]


async def upsert_tax_rule(
    db: AsyncSession,
    *,
    actor: AdminUser,
    country_code: str,
    payload: UpdateTaxRuleRequest,
    request_id: str | None = None,
) -> TaxInfoOut:
    cc = country_code.strip().upper()
    row = (
        await db.execute(select(TaxRule).where(TaxRule.country_code == cc))
    ).scalar_one_or_none()

    before = (
        {"taxName": row.tax_name, "rateBps": row.rate_bps, "isActive": row.is_active}
        if row
        else None
    )
    if row is None:
        row = TaxRule(
            country_code=cc,
            currency_code=payload.currency_code,
            tax_name=payload.tax_name.strip(),
            rate_bps=payload.rate_bps,
            is_active=payload.is_active,
        )
        db.add(row)
        await db.flush()
    else:
        row.currency_code = payload.currency_code
        row.tax_name = payload.tax_name.strip()
        row.rate_bps = payload.rate_bps
        row.is_active = payload.is_active

    record_audit(
        db,
        actor_type="admin",
        actor_id=actor.id,
        action="catalog.tax_rule_updated",
        target_type="tax_rule",
        target_id=row.id,
        reason=payload.reason.strip(),
        before_json=before,
        after_json={
            "countryCode": row.country_code,
            "taxName": row.tax_name,
            "rateBps": row.rate_bps,
            "isActive": row.is_active,
        },
        request_id=request_id,
    )
    await db.commit()
    return TaxInfoOut(
        country_code=row.country_code,
        currency_code=row.currency_code,
        tax_name=row.tax_name,
        rate_bps=row.rate_bps,
    )
