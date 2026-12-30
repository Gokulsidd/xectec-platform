from __future__ import annotations

from fastapi import APIRouter, Depends, Header, Query, Request, Response, status
from fastapi.responses import JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.idempotency import check_idempotency, store_idempotency
from xectec_cp.modules.billing.schemas import (
    AdminInvoiceQueueItem,
    AdminPaymentQueueItem,
    AdminVerifyPaymentRequest,
    CreateCreditNoteRequest,
    CreditNoteOut,
    PaymentOut,
    SubmitPaymentReferenceRequest,
)
from xectec_cp.modules.billing.service import (
    admin_record_payment,
    admin_verify_payment,
    issue_credit_note,
    list_admin_invoices,
    list_admin_payment_queue,
)
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser

admin_billing_router = APIRouter(prefix="/admin", tags=["admin-billing"])

FINANCE_ROLES = (AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN)
ALL_VIEW_ROLES = (
    AdminRole.SUPER_ADMIN,
    AdminRole.OPS_ADMIN,
    AdminRole.FINANCE_ADMIN,
    AdminRole.SUPPORT_READONLY,
)


@admin_billing_router.get("/payments", response_model=list[AdminPaymentQueueItem])
async def admin_payments_queue(
    response: Response,
    status_filter: str | None = Query(default=None, alias="status"),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_admin_payment_queue(db, status_filter=status_filter)


@admin_billing_router.get("/invoices", response_model=list[AdminInvoiceQueueItem])
async def admin_invoices_queue(
    response: Response,
    status_filter: str | None = Query(default=None, alias="status"),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    response.headers["Cache-Control"] = "no-store, no-cache, must-revalidate"
    return await list_admin_invoices(db, status_filter=status_filter)


@admin_billing_router.post(
    "/invoices/{invoice_ref}/payments/record",
    response_model=PaymentOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_record_payment_route(
    invoice_ref: str,
    payload: SubmitPaymentReferenceRequest,
    request: Request,
    idempotency_key: str | None = Header(default=None, alias="Idempotency-Key"),
    admin: AdminUser = Depends(require_admin_roles(*FINANCE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    payload_dict = payload.model_dump(mode="json")
    scope = f"admin.payments.record:{invoice_ref}"
    cached = await check_idempotency(
        db, key=idempotency_key, scope=scope, request_payload=payload_dict
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    out = await admin_record_payment(
        db,
        admin=admin,
        invoice_ref=invoice_ref,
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
            response_json=out.model_dump(mode="json", by_alias=True),
        )
        await db.commit()
    return out


@admin_billing_router.post("/payments/{payment_id}/verify", response_model=PaymentOut)
async def admin_verify_payment_route(
    payment_id: str,
    payload: AdminVerifyPaymentRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*FINANCE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_verify_payment(
        db,
        admin=admin,
        payment_id=payment_id,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_billing_router.post(
    "/invoices/{invoice_ref}/credit-notes",
    response_model=CreditNoteOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_issue_credit_note_route(
    invoice_ref: str,
    payload: CreateCreditNoteRequest,
    request: Request,
    admin: AdminUser = Depends(require_admin_roles(*FINANCE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await issue_credit_note(
        db,
        admin=admin,
        invoice_ref=invoice_ref,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
