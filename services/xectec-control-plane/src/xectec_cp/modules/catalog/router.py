from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.idempotency import check_idempotency, store_idempotency
from xectec_cp.modules.catalog.schemas import (
    AdminPlanSummaryOut,
    AdminPlanVersionOut,
    PublicCatalogOut,
    PublishPlanVersionRequest,
    QuotePreviewOut,
    TaxInfoOut,
    UpdateTaxRuleRequest,
)
from xectec_cp.modules.catalog.service import (
    compute_quote_preview,
    get_public_catalog,
    list_admin_plans,
    list_tax_rules,
    publish_new_plan_version,
    upsert_tax_rule,
)
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser

public_catalog_router = APIRouter(prefix="/public/catalog", tags=["public-catalog"])
admin_catalog_router = APIRouter(prefix="/admin/catalog", tags=["admin-catalog"])


@public_catalog_router.get("", response_model=PublicCatalogOut)
async def public_catalog(
    response: Response,
    currency: str = Query(default="THB"),
    country: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await get_public_catalog(db, currency_code=currency, country_code=country)


@public_catalog_router.get("/quote-preview", response_model=QuotePreviewOut)
async def public_quote_preview(
    response: Response,
    plan: str = Query(...),
    cycle: str = Query(default="yearly"),
    seats: int = Query(default=10, ge=1, le=10000),
    currency: str = Query(default="THB"),
    country: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await compute_quote_preview(
        db,
        plan_code=plan,
        billing_cycle=cycle,
        seats=seats,
        currency_code=currency,
        country_code=country,
    )


@admin_catalog_router.get("/plans", response_model=list[AdminPlanSummaryOut])
async def admin_get_plans(
    response: Response,
    _admin: AdminUser = Depends(
        require_admin_roles(
            AdminRole.SUPER_ADMIN,
            AdminRole.OPS_ADMIN,
            AdminRole.FINANCE_ADMIN,
            AdminRole.SUPPORT_READONLY,
        )
    ),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_admin_plans(db)


@admin_catalog_router.post(
    "/plans/{plan_code}/versions",
    response_model=AdminPlanVersionOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_publish_plan_version(
    plan_code: str,
    payload: PublishPlanVersionRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    actor: AdminUser = Depends(require_admin_roles(AdminRole.SUPER_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    payload_dict = payload.model_dump(mode="json")
    scope = f"admin.catalog.publish:{plan_code.strip().lower()}"
    cached = await check_idempotency(
        db, key=idempotency_key, scope=scope, request_payload=payload_dict
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    created = await publish_new_plan_version(
        db,
        actor=actor,
        plan_code=plan_code,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
    if idempotency_key:
        await store_idempotency(
            db,
            key=idempotency_key,
            scope=scope,
            request_payload=payload_dict,
            status_code=status.HTTP_201_CREATED,
            response_json=created.model_dump(mode="json", by_alias=True),
        )
        await db.commit()
    return created


@admin_catalog_router.get("/tax-rules", response_model=list[TaxInfoOut])
async def admin_get_tax_rules(
    response: Response,
    _admin: AdminUser = Depends(
        require_admin_roles(
            AdminRole.SUPER_ADMIN,
            AdminRole.OPS_ADMIN,
            AdminRole.FINANCE_ADMIN,
            AdminRole.SUPPORT_READONLY,
        )
    ),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_tax_rules(db)


@admin_catalog_router.put("/tax-rules/{country_code}", response_model=TaxInfoOut)
async def admin_upsert_tax_rule(
    country_code: str,
    payload: UpdateTaxRuleRequest,
    request: Request,
    actor: AdminUser = Depends(require_admin_roles(AdminRole.SUPER_ADMIN)),
    db: AsyncSession = Depends(get_db),
):
    return await upsert_tax_rule(
        db,
        actor=actor,
        country_code=country_code,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
