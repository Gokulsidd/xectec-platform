from __future__ import annotations

from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    Header,
    Query,
    Request,
    Response,
    UploadFile,
    status,
)
from fastapi.responses import FileResponse, JSONResponse
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import get_db
from xectec_cp.core.idempotency import check_idempotency, store_idempotency
from xectec_cp.modules.billing.schemas import (
    AdminInvoiceQueueItem,
    AdminPaymentQueueItem,
    AdminVerifyPaymentRequest,
    CreateCreditNoteRequest,
    CreditNoteOut,
    InvoiceOut,
    PaymentOut,
    SubmitPaymentReferenceRequest,
)
from xectec_cp.modules.billing.service import (
    admin_create_manual_invoice,
    admin_record_payment,
    admin_update_manual_invoice_payment,
    admin_verify_payment,
    get_invoice_attachment_file,
    get_payment_receipt_file,
    issue_credit_note,
    list_admin_invoices,
    list_admin_payment_queue,
)
from xectec_cp.modules.identity.dependencies import require_admin_roles
from xectec_cp.modules.identity.models import AdminRole, AdminUser

admin_billing_router = APIRouter(prefix="/admin", tags=["admin-billing"])

BILLING_MANAGE_ROLES = (
    AdminRole.SUPER_ADMIN,
    AdminRole.OPS_ADMIN,
    AdminRole.FINANCE_ADMIN,
)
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
    "/invoices/manual",
    response_model=InvoiceOut,
    status_code=status.HTTP_201_CREATED,
)
async def admin_create_manual_invoice_route(
    request: Request,
    workspace_id: str = Form(..., alias="workspaceId"),
    invoice_number: str = Form(..., alias="invoiceNumber"),
    invoice_date: str | None = Form(default=None, alias="invoiceDate"),
    due_date: str | None = Form(default=None, alias="dueDate"),
    plan_code: str = Form(default="bronze", alias="planCode"),
    billing_cycle: str = Form(default="yearly", alias="billingCycle"),
    seat_count: int = Form(default=1, alias="seatCount"),
    currency_code: str = Form(default="THB", alias="currencyCode"),
    subtotal_minor: int = Form(default=0, alias="subtotalMinor"),
    tax_name: str = Form(default="VAT", alias="taxName"),
    tax_rate_bps: int = Form(default=0, alias="taxRateBps"),
    tax_minor: int = Form(default=0, alias="taxMinor"),
    total_minor: int = Form(..., alias="totalMinor"),
    payment_method: str = Form(default="bank_transfer", alias="paymentMethod"),
    transaction_ref: str | None = Form(default=None, alias="transactionRef"),
    notes: str | None = Form(default=None, alias="notes"),
    attachment: UploadFile | None = File(default=None),
    admin: AdminUser = Depends(require_admin_roles(*BILLING_MANAGE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_create_manual_invoice(
        db,
        admin=admin,
        workspace_id=workspace_id,
        invoice_number=invoice_number,
        invoice_date=invoice_date,
        due_date=due_date,
        plan_code=plan_code,
        billing_cycle=billing_cycle,
        seat_count=seat_count,
        currency_code=currency_code,
        subtotal_minor=subtotal_minor,
        tax_name=tax_name,
        tax_rate_bps=tax_rate_bps,
        tax_minor=tax_minor,
        total_minor=total_minor,
        payment_method=payment_method,
        transaction_ref=transaction_ref,
        notes=notes,
        attachment=attachment,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_billing_router.patch(
    "/invoices/{invoice_id}/payment-status",
    response_model=InvoiceOut,
)
async def admin_update_manual_invoice_payment_route(
    invoice_id: str,
    request: Request,
    new_status: str = Form(..., alias="status"),
    payment_method: str | None = Form(default=None, alias="paymentMethod"),
    transaction_ref: str | None = Form(default=None, alias="transactionRef"),
    amount_paid_minor: int | None = Form(default=None, alias="amountPaidMinor"),
    payment_date: str | None = Form(default=None, alias="paymentDate"),
    note: str | None = Form(default=None, alias="note"),
    app_node_id: str | None = Form(default=None, alias="appNodeId"),
    receipt: UploadFile | None = File(default=None),
    admin: AdminUser = Depends(require_admin_roles(*BILLING_MANAGE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await admin_update_manual_invoice_payment(
        db,
        admin=admin,
        invoice_id=invoice_id,
        new_status=new_status,
        payment_method=payment_method,
        transaction_ref=transaction_ref,
        amount_paid_minor=amount_paid_minor,
        payment_date=payment_date,
        note=note,
        app_node_id=app_node_id,
        receipt=receipt,
        request_id=getattr(request.state, "request_id", None),
    )


@admin_billing_router.get("/invoices/{invoice_id}/attachment")
async def admin_download_invoice_attachment(
    invoice_id: str,
    download: bool = Query(default=False),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    file_path, filename, mime_type = await get_invoice_attachment_file(
        db, invoice_id=invoice_id
    )
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    )


@admin_billing_router.get("/payments/{payment_id}/receipt")
async def admin_download_payment_receipt(
    payment_id: str,
    download: bool = Query(default=False),
    _admin: AdminUser = Depends(require_admin_roles(*ALL_VIEW_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    file_path, filename, mime_type = await get_payment_receipt_file(
        db, payment_id=payment_id
    )
    disposition = "attachment" if download else "inline"
    return FileResponse(
        path=file_path,
        media_type=mime_type,
        headers={
            "Content-Disposition": f'{disposition}; filename="{filename}"',
            "Cache-Control": "no-store, no-cache, must-revalidate",
            "X-Content-Type-Options": "nosniff",
        },
    )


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
    admin: AdminUser = Depends(require_admin_roles(*BILLING_MANAGE_ROLES)),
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
    admin: AdminUser = Depends(require_admin_roles(*BILLING_MANAGE_ROLES)),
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
    admin: AdminUser = Depends(require_admin_roles(*BILLING_MANAGE_ROLES)),
    db: AsyncSession = Depends(get_db),
):
    return await issue_credit_note(
        db,
        admin=admin,
        invoice_ref=invoice_ref,
        payload=payload,
        request_id=getattr(request.state, "request_id", None),
    )
