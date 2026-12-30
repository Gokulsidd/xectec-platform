from __future__ import annotations

import secrets
from datetime import UTC, datetime, timedelta
from pathlib import Path

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from xectec_cp.core.attachments import resolve_attachment_path, save_attachment
from xectec_cp.core.config import get_settings
from xectec_cp.core.db import ensure_utc, utcnow
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.modules.app_nodes.models import AppNode
from xectec_cp.modules.billing.models import (
    CreditNote,
    Invoice,
    InvoiceLine,
    InvoiceStatus,
    InvoiceType,
    Payment,
    PaymentMethod,
    PaymentStatus,
)
from xectec_cp.modules.billing.schemas import (
    AdminInvoiceQueueItem,
    AdminPaymentQueueItem,
    AdminVerifyPaymentRequest,
    CreateCreditNoteRequest,
    CreditNoteOut,
    InvoiceLineOut,
    InvoiceOut,
    PaymentOut,
    SubmitPaymentReferenceRequest,
)
from xectec_cp.modules.catalog.models import Plan
from xectec_cp.modules.catalog.service import compute_quote_preview
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser, User
from xectec_cp.modules.subscriptions.lifecycle import (
    activate_subscription_on_invoice_paid,
)
from xectec_cp.modules.subscriptions.models import Subscription
from xectec_cp.modules.tenants.models import (
    MembershipStatus,
    Organization,
    Workspace,
    WorkspaceMembership,
    WorkspaceRole,
)


def generate_invoice_number() -> str:
    year = utcnow().year
    token = secrets.token_hex(3).upper()
    return f"INV-{year}-{token}"


def generate_credit_note_number() -> str:
    year = utcnow().year
    token = secrets.token_hex(3).upper()
    return f"CN-{year}-{token}"


def serialize_payment(p: Payment) -> PaymentOut:
    return PaymentOut(
        id=p.id,
        invoice_id=p.invoice_id,
        method=p.method,
        transaction_ref=p.transaction_ref,
        submitted_minor=p.submitted_minor,
        received_minor=p.received_minor,
        transfer_date=p.transfer_date,
        payer_note=p.payer_note,
        submitted_by_actor=p.submitted_by_actor,
        status=p.status,
        verified_by_admin_id=p.verified_by_admin_id,
        verification_note=p.verification_note,
        verified_at=p.verified_at,
        has_receipt=bool(p.receipt_path),
        receipt_name=p.receipt_name,
        receipt_mime=p.receipt_mime,
        receipt_size=p.receipt_size,
        created_at=p.created_at,
    )


def serialize_invoice(inv: Invoice) -> InvoiceOut:
    payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
    lines = sorted(inv.lines, key=lambda x: x.sort_order)
    return InvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
        invoice_date=inv.invoice_date,
        workspace_id=inv.workspace_id,
        subscription_id=inv.subscription_id,
        invoice_type=inv.invoice_type,
        plan_code=inv.plan_code,
        billing_cycle=inv.billing_cycle,
        seat_count=inv.seat_count,
        currency_code=inv.currency_code,
        subtotal_minor=inv.subtotal_minor,
        tax_name=inv.tax_name,
        tax_rate_bps=inv.tax_rate_bps,
        tax_minor=inv.tax_minor,
        total_minor=inv.total_minor,
        amount_paid_minor=inv.amount_paid_minor,
        balance_minor=max(0, inv.total_minor - inv.amount_paid_minor),
        status=inv.status,
        notes=inv.notes,
        has_attachment=bool(inv.attachment_path),
        attachment_name=inv.attachment_name,
        attachment_mime=inv.attachment_mime,
        attachment_size=inv.attachment_size,
        created_by_admin_id=inv.created_by_admin_id,
        due_at=inv.due_at,
        paid_at=inv.paid_at,
        created_at=inv.created_at,
        lines=[InvoiceLineOut.model_validate(ln) for ln in lines],
        payments=[serialize_payment(p) for p in payments],
    )


def _parse_due_date(due_date_str: str | None) -> datetime:
    if due_date_str and due_date_str.strip():
        raw = due_date_str.strip()
        try:
            if len(raw) == 10:
                dt = datetime.strptime(raw, "%Y-%m-%d").replace(
                    hour=23, minute=59, second=59, tzinfo=UTC
                )
                return dt
            parsed = datetime.fromisoformat(raw.replace("Z", "+00:00"))
            return parsed if parsed.tzinfo else parsed.replace(tzinfo=UTC)
        except ValueError as exc:
            raise ProblemDetailError(
                status_code=422,
                code="invalid_due_date",
                title="Invalid Due Date",
                detail="Due date must be formatted as YYYY-MM-DD.",
            ) from exc
    return utcnow() + timedelta(days=14)


async def create_invoice_for_workspace(
    db: AsyncSession,
    *,
    workspace_id: str,
    subscription_id: str | None,
    plan_code: str,
    plan_version_id: str | None,
    billing_cycle: str,
    seat_count: int,
    currency_code: str,
    country_code: str | None,
    invoice_type: InvoiceType = InvoiceType.INITIAL,
    custom_subtotal_minor: int | None = None,
    notes: str | None = None,
    due_days: int = 14,
) -> Invoice:
    quote = await compute_quote_preview(
        db,
        plan_code=plan_code,
        billing_cycle=billing_cycle,
        seats=seat_count,
        currency_code=currency_code,
        country_code=country_code,
    )
    if custom_subtotal_minor is not None:
        subtotal_minor = custom_subtotal_minor
        tax_minor = (subtotal_minor * quote.tax_rate_bps + 5000) // 10_000
        total_minor = subtotal_minor + tax_minor
        unit_minor = subtotal_minor // max(1, seat_count * quote.billing_months)
    else:
        subtotal_minor = quote.subtotal_minor
        tax_minor = quote.tax_minor
        total_minor = quote.total_minor
        unit_minor = quote.unit_price_minor

    now = utcnow()
    inv = Invoice(
        invoice_number=generate_invoice_number(),
        invoice_date=now.strftime("%Y-%m-%d"),
        workspace_id=workspace_id,
        subscription_id=subscription_id,
        invoice_type=invoice_type.value,
        plan_code=plan_code.strip().lower(),
        plan_version_id=plan_version_id,
        billing_cycle=billing_cycle,
        seat_count=seat_count,
        currency_code=quote.currency.code,
        subtotal_minor=subtotal_minor,
        tax_name=quote.tax_name,
        tax_rate_bps=quote.tax_rate_bps,
        tax_minor=tax_minor,
        total_minor=total_minor,
        amount_paid_minor=0,
        status=InvoiceStatus.PENDING.value,
        notes=notes,
        due_at=now + timedelta(days=due_days),
    )
    db.add(inv)
    await db.flush()

    cycle_label = "Annual (12 months)" if billing_cycle == "yearly" else "Monthly (1 month)"
    db.add(
        InvoiceLine(
            invoice_id=inv.id,
            description=f"XecTec {plan_code.title()} Plan — {seat_count} seats · {cycle_label}",
            quantity=seat_count * quote.billing_months,
            unit_price_minor=unit_minor,
            amount_minor=subtotal_minor,
            sort_order=1,
        )
    )
    if tax_minor > 0:
        db.add(
            InvoiceLine(
                invoice_id=inv.id,
                description=f"{quote.tax_name} ({quote.tax_rate_bps / 100:.2f}%)",
                quantity=1,
                unit_price_minor=tax_minor,
                amount_minor=tax_minor,
                sort_order=2,
            )
        )
    await db.flush()
    return inv


async def _ensure_unique_active_tx_ref(
    db: AsyncSession, tx_ref: str, *, exclude_payment_id: str | None = None
) -> None:
    if not tx_ref:
        return
    stmt = select(Payment.id).where(
        Payment.transaction_ref == tx_ref,
        Payment.status.in_(
            [
                PaymentStatus.PENDING_VERIFICATION.value,
                PaymentStatus.SETTLED.value,
                PaymentStatus.SHORT_PAID.value,
            ]
        ),
    )
    if exclude_payment_id:
        stmt = stmt.where(Payment.id != exclude_payment_id)
    existing = (await db.execute(stmt)).scalar_one_or_none()
    if existing is not None:
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_transaction_ref",
            title="Duplicate Payment Reference",
            detail=f"Transaction reference '{tx_ref}' has already been recorded on another active or settled payment.",
        )


async def _resolve_invoice_by_id_or_number(
    db: AsyncSession, *, invoice_ref: str, workspace_id: str | None = None
) -> Invoice:
    """Allow lookup by either UUID id or human invoice_number (e.g. INV-2026-AB12CD)."""
    stmt = select(Invoice).where(
        (Invoice.id == invoice_ref) | (Invoice.invoice_number == invoice_ref)
    )
    if workspace_id is not None:
        stmt = stmt.where(Invoice.workspace_id == workspace_id)
    inv = (await db.execute(stmt)).scalar_one_or_none()
    if inv is None:
        raise ProblemDetailError(
            status_code=404,
            code="invoice_not_found",
            title="Invoice Not Found",
            detail=f"Invoice '{invoice_ref}' was not found.",
        )
    return inv


async def admin_create_manual_invoice(
    db: AsyncSession,
    *,
    admin: AdminUser,
    workspace_id: str,
    invoice_number: str,
    invoice_date: str | None,
    due_date: str | None,
    plan_code: str,
    billing_cycle: str,
    seat_count: int,
    currency_code: str,
    subtotal_minor: int,
    tax_name: str,
    tax_rate_bps: int,
    tax_minor: int,
    total_minor: int,
    payment_method: str,
    transaction_ref: str | None,
    notes: str | None,
    attachment: UploadFile | None,
    request_id: str | None = None,
) -> InvoiceOut:
    ws = (
        await db.execute(select(Workspace).where(Workspace.id == workspace_id))
    ).scalar_one_or_none()
    if ws is None:
        raise ProblemDetailError(
            status_code=404,
            code="workspace_not_found",
            title="Customer Workspace Not Found",
            detail="Selected customer workspace does not exist.",
        )

    sub = (
        await db.execute(
            select(Subscription)
            .where(Subscription.workspace_id == ws.id)
            .order_by(Subscription.created_at.desc())
            .limit(1)
        )
    ).scalar_one_or_none()

    clean_inv_num = invoice_number.strip() or generate_invoice_number()
    dup = (
        await db.execute(
            select(Invoice.id).where(Invoice.invoice_number == clean_inv_num)
        )
    ).scalar_one_or_none()
    if dup is not None:
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_invoice_number",
            title="Duplicate Invoice Number",
            detail=f"Invoice number '{clean_inv_num}' already exists.",
        )

    clean_plan_code = plan_code.strip().lower()
    plan = (
        await db.execute(
            select(Plan)
            .options(selectinload(Plan.versions))
            .where(Plan.code == clean_plan_code)
        )
    ).scalar_one_or_none()
    plan_ver_id = None
    if plan is not None:
        cur = next((v for v in plan.versions if v.is_current), None)
        plan_ver_id = cur.id if cur else None

    clean_method = payment_method.strip().lower() if payment_method else PaymentMethod.BANK_TRANSFER.value
    valid_methods = {m.value for m in PaymentMethod}
    if clean_method not in valid_methods:
        clean_method = PaymentMethod.OTHER.value

    clean_tx_ref = transaction_ref.strip() if transaction_ref and transaction_ref.strip() else None
    if clean_tx_ref:
        await _ensure_unique_active_tx_ref(db, clean_tx_ref)

    if total_minor <= 0:
        raise ProblemDetailError(
            status_code=422,
            code="invalid_amount",
            title="Invalid Total Amount",
            detail="Invoice total amount must be greater than zero.",
        )

    stored = None
    if attachment is not None and attachment.filename:
        stored = await save_attachment(attachment, category="invoices")

    now = utcnow()
    inv_date_clean = (
        invoice_date.strip() if invoice_date and invoice_date.strip() else now.strftime("%Y-%m-%d")
    )
    due_at = _parse_due_date(due_date)
    clean_currency = currency_code.strip().upper()
    if clean_currency not in {"THB", "INR", "USD"}:
        clean_currency = "THB"
    clean_cycle = "yearly" if billing_cycle == "yearly" else "monthly"

    inv = Invoice(
        invoice_number=clean_inv_num,
        invoice_date=inv_date_clean,
        workspace_id=ws.id,
        subscription_id=sub.id if sub else None,
        invoice_type=InvoiceType.CUSTOM.value,
        plan_code=clean_plan_code,
        plan_version_id=plan_ver_id,
        billing_cycle=clean_cycle,
        seat_count=max(1, seat_count),
        currency_code=clean_currency,
        subtotal_minor=max(0, subtotal_minor),
        tax_name=(tax_name or "Tax").strip()[:32],
        tax_rate_bps=max(0, min(5000, tax_rate_bps)),
        tax_minor=max(0, tax_minor),
        total_minor=total_minor,
        amount_paid_minor=0,
        status=InvoiceStatus.PENDING.value,
        notes=notes.strip() if notes and notes.strip() else None,
        attachment_path=stored.rel_path if stored else None,
        attachment_name=stored.original_name if stored else None,
        attachment_mime=stored.mime_type if stored else None,
        attachment_size=stored.size_bytes if stored else None,
        created_by_admin_id=admin.id,
        due_at=due_at,
    )
    db.add(inv)
    await db.flush()

    cycle_label = "Annual (12 months)" if clean_cycle == "yearly" else "Monthly (1 month)"
    db.add(
        InvoiceLine(
            invoice_id=inv.id,
            description=f"XecTec {clean_plan_code.title()} Plan — {max(1, seat_count)} seats · {cycle_label}",
            quantity=max(1, seat_count),
            unit_price_minor=max(0, subtotal_minor) // max(1, seat_count),
            amount_minor=max(0, subtotal_minor),
            sort_order=1,
        )
    )
    if tax_minor > 0:
        db.add(
            InvoiceLine(
                invoice_id=inv.id,
                description=f"{inv.tax_name} ({inv.tax_rate_bps / 100:.2f}%)",
                quantity=1,
                unit_price_minor=tax_minor,
                amount_minor=tax_minor,
                sort_order=2,
            )
        )

    payment = Payment(
        invoice_id=inv.id,
        method=clean_method,
        transaction_ref=clean_tx_ref,
        submitted_minor=total_minor,
        received_minor=0,
        transfer_date=None,
        payer_note=notes.strip() if notes and notes.strip() else None,
        submitted_by_actor=f"admin:{admin.id}",
        status=PaymentStatus.PENDING.value,
    )
    db.add(payment)

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="invoice.manual_created",
        target_type="invoice",
        target_id=inv.id,
        after_json={
            "invoiceNumber": inv.invoice_number,
            "workspaceId": ws.id,
            "totalMinor": inv.total_minor,
            "currencyCode": inv.currency_code,
            "status": inv.status,
            "hasAttachment": bool(stored),
        },
        request_id=request_id,
    )
    await db.commit()

    loaded = (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.id == inv.id)
        )
    ).scalar_one()
    return serialize_invoice(loaded)


async def admin_update_manual_invoice_payment(
    db: AsyncSession,
    *,
    admin: AdminUser,
    invoice_id: str,
    new_status: str,
    payment_method: str | None,
    transaction_ref: str | None,
    amount_paid_minor: int | None,
    payment_date: str | None,
    note: str | None,
    app_node_id: str | None,
    receipt: UploadFile | None,
    request_id: str | None = None,
) -> InvoiceOut:
    stmt = (
        select(Invoice)
        .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
        .where((Invoice.id == invoice_id) | (Invoice.invoice_number == invoice_id))
    )
    inv = (await db.execute(stmt)).scalar_one_or_none()
    if inv is None:
        raise ProblemDetailError(
            status_code=404,
            code="invoice_not_found",
            title="Invoice Not Found",
            detail=f"Invoice '{invoice_id}' was not found.",
        )

    allowed_statuses = {"pending", "partially_paid", "settled", "overdue", "cancelled"}
    norm_status = new_status.strip().lower()
    if norm_status not in allowed_statuses:
        raise ProblemDetailError(
            status_code=422,
            code="invalid_payment_status",
            title="Invalid Payment Status",
            detail=f"Status must be one of: {', '.join(sorted(allowed_statuses))}.",
        )

    if inv.status == InvoiceStatus.PAID.value and norm_status != "settled":
        raise ProblemDetailError(
            status_code=409,
            code="invoice_already_paid",
            title="Invoice Already Settled",
            detail="A settled invoice cannot be reverted to pending or cancelled. Issue a credit note if needed.",
        )

    payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
    payment = payments[0] if payments else None

    clean_method = (
        payment_method.strip().lower()
        if payment_method and payment_method.strip()
        else (payment.method if payment else PaymentMethod.BANK_TRANSFER.value)
    )
    if clean_method not in {m.value for m in PaymentMethod}:
        clean_method = PaymentMethod.OTHER.value

    clean_tx_ref = (
        transaction_ref.strip()
        if transaction_ref and transaction_ref.strip()
        else (payment.transaction_ref if payment else None)
    )
    if clean_tx_ref:
        await _ensure_unique_active_tx_ref(
            db, clean_tx_ref, exclude_payment_id=payment.id if payment else None
        )

    stored_receipt = None
    if receipt is not None and receipt.filename:
        stored_receipt = await save_attachment(receipt, category="receipts")

    now = utcnow()
    pay_date_clean = (
        payment_date.strip()
        if payment_date and payment_date.strip()
        else (
            payment.transfer_date
            if payment and payment.transfer_date
            else now.strftime("%Y-%m-%d")
        )
    )

    if payment is None:
        payment = Payment(
            invoice_id=inv.id,
            method=clean_method,
            transaction_ref=clean_tx_ref,
            submitted_minor=inv.total_minor,
            received_minor=0,
            transfer_date=pay_date_clean,
            submitted_by_actor=f"admin:{admin.id}",
            status=PaymentStatus.PENDING.value,
        )
        db.add(payment)
        await db.flush()

    before_inv_status = inv.status
    payment.method = clean_method
    payment.transaction_ref = clean_tx_ref
    payment.transfer_date = pay_date_clean if norm_status in {"settled", "partially_paid"} else payment.transfer_date
    if note is not None and note.strip():
        payment.verification_note = note.strip()
    payment.verified_by_admin_id = admin.id
    payment.verified_by_actor = f"admin:{admin.id}"
    payment.verified_at = now
    if stored_receipt is not None:
        payment.receipt_path = stored_receipt.rel_path
        payment.receipt_name = stored_receipt.original_name
        payment.receipt_mime = stored_receipt.mime_type
        payment.receipt_size = stored_receipt.size_bytes

    if norm_status == "settled":
        received = (
            amount_paid_minor
            if amount_paid_minor is not None and amount_paid_minor > 0
            else inv.total_minor
        )
        payment.received_minor = received
        payment.status = PaymentStatus.SETTLED.value
        inv.amount_paid_minor = received
        inv.status = InvoiceStatus.PAID.value
        inv.paid_at = now
        inv.version += 1
        await activate_subscription_on_invoice_paid(
            db,
            invoice=inv,
            preferred_app_node_id=app_node_id or None,
            actor_type="admin",
            actor_id=admin.id,
        )
    elif norm_status == "partially_paid":
        if amount_paid_minor is None or amount_paid_minor <= 0:
            raise ProblemDetailError(
                status_code=422,
                code="received_amount_required",
                title="Paid Amount Required",
                detail="Enter the amount received (> 0) when marking an invoice Partially Paid.",
            )
        payment.received_minor = amount_paid_minor
        payment.status = PaymentStatus.PARTIALLY_PAID.value
        inv.amount_paid_minor = amount_paid_minor
        inv.status = InvoiceStatus.PARTIALLY_PAID.value
        inv.version += 1
    elif norm_status == "overdue":
        payment.status = PaymentStatus.OVERDUE.value
        inv.status = InvoiceStatus.OVERDUE.value
        inv.version += 1
    elif norm_status == "cancelled":
        payment.status = PaymentStatus.CANCELLED.value
        inv.status = InvoiceStatus.CANCELLED.value
        inv.version += 1
    else:
        payment.status = PaymentStatus.PENDING.value
        inv.status = InvoiceStatus.PENDING.value
        inv.version += 1

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action=f"invoice.payment_status.{norm_status}",
        target_type="invoice",
        target_id=inv.id,
        reason=note.strip() if note and note.strip() else None,
        before_json={"invoiceStatus": before_inv_status},
        after_json={
            "invoiceNumber": inv.invoice_number,
            "invoiceStatus": inv.status,
            "paymentStatus": payment.status,
            "amountPaidMinor": inv.amount_paid_minor,
            "transactionRef": payment.transaction_ref,
        },
        request_id=request_id,
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_transaction_ref",
            title="Duplicate Payment Reference",
            detail="Transaction reference is already in use on another settled payment.",
        ) from exc

    loaded = (
        await db.execute(
            select(Invoice)
            .options(selectinload(Invoice.lines), selectinload(Invoice.payments))
            .where(Invoice.id == inv.id)
        )
    ).scalar_one()
    return serialize_invoice(loaded)


async def get_invoice_attachment_file(
    db: AsyncSession, *, invoice_id: str, workspace_id: str | None = None
) -> tuple[Path, str, str]:
    inv = await _resolve_invoice_by_id_or_number(
        db, invoice_ref=invoice_id, workspace_id=workspace_id
    )
    if not inv.attachment_path:
        raise ProblemDetailError(
            status_code=404,
            code="attachment_not_found",
            title="No Invoice Attachment",
            detail="This invoice does not have an attached file.",
        )
    path = resolve_attachment_path(inv.attachment_path)
    return (
        path,
        inv.attachment_name or f"{inv.invoice_number}.pdf",
        inv.attachment_mime or "application/octet-stream",
    )


async def get_payment_receipt_file(
    db: AsyncSession, *, payment_id: str
) -> tuple[Path, str, str]:
    payment = (
        await db.execute(select(Payment).where(Payment.id == payment_id))
    ).scalar_one_or_none()
    if payment is None or not payment.receipt_path:
        raise ProblemDetailError(
            status_code=404,
            code="receipt_not_found",
            title="No Payment Receipt",
            detail="This payment does not have an attached receipt.",
        )
    path = resolve_attachment_path(payment.receipt_path)
    return (
        path,
        payment.receipt_name or f"receipt-{payment.id}.png",
        payment.receipt_mime or "application/octet-stream",
    )


async def submit_customer_payment(
    db: AsyncSession,
    *,
    workspace_id: str,
    user_id: str,
    invoice_ref: str,
    payload: SubmitPaymentReferenceRequest,
    request_id: str | None = None,
) -> PaymentOut:
    inv = await _resolve_invoice_by_id_or_number(
        db, invoice_ref=invoice_ref, workspace_id=workspace_id
    )
    if inv.status in {
        InvoiceStatus.PAID.value,
        InvoiceStatus.VOIDED.value,
        InvoiceStatus.CANCELLED.value,
    }:
        raise ProblemDetailError(
            status_code=409,
            code="invoice_closed",
            title="Invoice Already Closed",
            detail=f"Invoice {inv.invoice_number} is already {inv.status}.",
        )

    tx_ref = payload.transaction_ref.strip()
    await _ensure_unique_active_tx_ref(db, tx_ref)

    payment = Payment(
        invoice_id=inv.id,
        method=payload.method.value,
        transaction_ref=tx_ref,
        submitted_minor=payload.amount_minor,
        received_minor=0,
        transfer_date=payload.transfer_date.strip(),
        payer_note=payload.payer_note.strip() if payload.payer_note else None,
        submitted_by_actor=f"customer:{user_id}",
        status=PaymentStatus.PENDING_VERIFICATION.value,
    )
    db.add(payment)
    record_audit(
        db,
        actor_type="customer",
        actor_id=user_id,
        action="payment.reference_submitted",
        target_type="invoice",
        target_id=inv.id,
        after_json={
            "invoiceNumber": inv.invoice_number,
            "transactionRef": tx_ref,
            "submittedMinor": payload.amount_minor,
        },
        request_id=request_id,
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_transaction_ref",
            title="Duplicate Payment Reference",
            detail=f"Transaction reference '{tx_ref}' is already in use.",
        ) from exc
    await db.refresh(payment)
    return serialize_payment(payment)


async def admin_record_payment(
    db: AsyncSession,
    *,
    admin: AdminUser,
    invoice_ref: str,
    payload: SubmitPaymentReferenceRequest,
    request_id: str | None = None,
) -> PaymentOut:
    inv = await _resolve_invoice_by_id_or_number(db, invoice_ref=invoice_ref)
    if inv.status in {
        InvoiceStatus.PAID.value,
        InvoiceStatus.VOIDED.value,
        InvoiceStatus.CANCELLED.value,
    }:
        raise ProblemDetailError(
            status_code=409,
            code="invoice_closed",
            title="Invoice Already Closed",
            detail=f"Invoice {inv.invoice_number} is already {inv.status}.",
        )

    tx_ref = payload.transaction_ref.strip()
    await _ensure_unique_active_tx_ref(db, tx_ref)

    payment = Payment(
        invoice_id=inv.id,
        method=payload.method.value,
        transaction_ref=tx_ref,
        submitted_minor=payload.amount_minor,
        received_minor=0,
        transfer_date=payload.transfer_date.strip(),
        payer_note=payload.payer_note.strip() if payload.payer_note else None,
        submitted_by_actor=f"admin:{admin.id}",
        status=PaymentStatus.PENDING_VERIFICATION.value,
    )
    db.add(payment)
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="payment.recorded_by_admin",
        target_type="invoice",
        target_id=inv.id,
        after_json={
            "invoiceNumber": inv.invoice_number,
            "transactionRef": tx_ref,
            "submittedMinor": payload.amount_minor,
        },
        request_id=request_id,
    )
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_transaction_ref",
            title="Duplicate Payment Reference",
            detail=f"Transaction reference '{tx_ref}' is already in use.",
        ) from exc
    await db.refresh(payment)
    return serialize_payment(payment)


async def admin_verify_payment(
    db: AsyncSession,
    *,
    admin: AdminUser,
    payment_id: str,
    payload: AdminVerifyPaymentRequest,
    request_id: str | None = None,
) -> PaymentOut:
    stmt = (
        select(Payment)
        .options(selectinload(Payment.invoice))
        .where(Payment.id == payment_id)
    )
    if db.bind is not None and db.bind.dialect.name != "sqlite":
        stmt = stmt.with_for_update()

    payment = (await db.execute(stmt)).scalar_one_or_none()
    if payment is None:
        raise ProblemDetailError(
            status_code=404,
            code="payment_not_found",
            title="Payment Not Found",
            detail="The requested payment record does not exist.",
        )
    if payment.status == PaymentStatus.SETTLED.value:
        raise ProblemDetailError(
            status_code=409,
            code="payment_already_settled",
            title="Payment Already Settled",
            detail="This payment has already been verified and settled.",
        )

    verifier_actor = f"admin:{admin.id}"
    if get_settings().enforce_maker_checker and payment.submitted_by_actor == verifier_actor:
        raise ProblemDetailError(
            status_code=403,
            code="maker_checker_violation",
            title="Maker-Checker Separation Required",
            detail="You cannot verify a payment reference that you recorded yourself.",
        )

    inv = payment.invoice
    now = utcnow()
    before_status = payment.status
    payment.verified_by_admin_id = admin.id
    payment.verified_by_actor = verifier_actor
    payment.verification_note = payload.note.strip()
    payment.verified_at = now

    if payload.decision == "settled":
        received = (
            payload.received_minor
            if payload.received_minor is not None
            else payment.submitted_minor
        )
        payment.received_minor = received
        payment.status = PaymentStatus.SETTLED.value
        inv.amount_paid_minor += received
        inv.version += 1

        tolerance = int(inv.total_minor * 0.01)
        if inv.amount_paid_minor + tolerance >= inv.total_minor:
            inv.status = InvoiceStatus.PAID.value
            inv.paid_at = now
            await activate_subscription_on_invoice_paid(
                db,
                invoice=inv,
                preferred_app_node_id=payload.app_node_id,
                actor_type="admin",
                actor_id=admin.id,
            )
        else:
            inv.status = InvoiceStatus.PARTIALLY_PAID.value

    elif payload.decision == "short_paid":
        if payload.received_minor is None or payload.received_minor <= 0:
            raise ProblemDetailError(
                status_code=422,
                code="received_amount_required",
                title="Received Amount Required",
                detail="Specify receivedMinor > 0 when marking a payment short_paid.",
            )
        payment.received_minor = payload.received_minor
        payment.status = PaymentStatus.SHORT_PAID.value
        inv.amount_paid_minor += payload.received_minor
        inv.status = InvoiceStatus.PARTIALLY_PAID.value
        inv.version += 1

    elif payload.decision == "info_requested":
        payment.received_minor = 0
        payment.status = PaymentStatus.INFO_REQUESTED.value

    elif payload.decision == "rejected":
        payment.received_minor = 0
        payment.status = PaymentStatus.REJECTED.value

    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action=f"payment.verified.{payload.decision}",
        target_type="payment",
        target_id=payment.id,
        reason=payload.note.strip(),
        before_json={"status": before_status},
        after_json={
            "status": payment.status,
            "invoiceNumber": inv.invoice_number,
            "invoiceStatus": inv.status,
            "receivedMinor": payment.received_minor,
        },
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(payment)
    return serialize_payment(payment)


def _describe_payment_reason(p: Payment, inv: Invoice) -> str:
    if p.status in {PaymentStatus.PENDING.value, PaymentStatus.PENDING_VERIFICATION.value}:
        ref = f" (ref {p.transaction_ref})" if p.transaction_ref else ""
        return f"Pending payment confirmation{ref} — verify via bank/call and mark Paid / Settled"
    if p.status in {PaymentStatus.PARTIALLY_PAID.value, PaymentStatus.SHORT_PAID.value}:
        bal = max(0, inv.total_minor - inv.amount_paid_minor)
        return f"Partially paid — remaining balance {bal / 100:,.2f} {inv.currency_code}"
    if p.status == PaymentStatus.SETTLED.value:
        return "Paid / Settled — subscription converted to Active and synced to App Node"
    if p.status == PaymentStatus.OVERDUE.value:
        return "Marked Overdue — follow up manually with customer"
    if p.status in {PaymentStatus.CANCELLED.value, PaymentStatus.REJECTED.value}:
        note = f" ({p.verification_note})" if p.verification_note else ""
        return f"Cancelled{note}"
    return f"Payment status: {p.status}"


def _describe_invoice_status(inv: Invoice) -> tuple[str, str]:
    balance = max(0, inv.total_minor - inv.amount_paid_minor)
    if inv.status == InvoiceStatus.PAID.value:
        return (
            "settled",
            "Paid / Settled — subscription active & synced to regional App Node",
        )
    if inv.status in {InvoiceStatus.CANCELLED.value, InvoiceStatus.VOIDED.value}:
        return ("cancelled", "Cancelled — no payment expected")
    if inv.status == InvoiceStatus.OVERDUE.value:
        return (
            "overdue",
            f"Overdue — {balance / 100:,.2f} {inv.currency_code} unpaid",
        )
    if inv.status == InvoiceStatus.PARTIALLY_PAID.value:
        return (
            "partially_paid",
            f"Partially paid — {balance / 100:,.2f} {inv.currency_code} remaining",
        )
    due_utc = ensure_utc(inv.due_at)
    if due_utc is not None and due_utc < utcnow():
        return (
            "overdue",
            f"Invoice {inv.invoice_number} past due date — awaiting payment check",
        )
    return (
        "pending",
        f"Invoice {inv.invoice_number} recorded as Pending — awaiting manual payment confirmation",
    )


async def list_admin_payment_queue(
    db: AsyncSession, *, status_filter: str | None = None
) -> list[AdminPaymentQueueItem]:
    stmt = (
        select(Payment, Invoice, Workspace, Organization)
        .join(Invoice, Payment.invoice_id == Invoice.id)
        .join(Workspace, Invoice.workspace_id == Workspace.id)
        .join(Organization, Workspace.organization_id == Organization.id)
        .order_by(Payment.created_at.desc())
    )
    if status_filter and status_filter != "all":
        if status_filter == "pending":
            stmt = stmt.where(
                Payment.status.in_(
                    [PaymentStatus.PENDING.value, PaymentStatus.PENDING_VERIFICATION.value]
                )
            )
        else:
            stmt = stmt.where(Payment.status == status_filter)

    rows = (await db.execute(stmt)).all()
    items: list[AdminPaymentQueueItem] = []
    for p, inv, ws, org in rows:
        items.append(
            AdminPaymentQueueItem(
                **serialize_payment(p).model_dump(),
                invoice_number=inv.invoice_number,
                invoice_total_minor=inv.total_minor,
                invoice_paid_minor=inv.amount_paid_minor,
                invoice_status=inv.status,
                currency_code=inv.currency_code,
                workspace_id=ws.id,
                organization_name=org.name,
                plan_code=inv.plan_code,
                assigned_app_node_id=ws.app_node_id,
                status_reason=_describe_payment_reason(p, inv),
            )
        )
    return items


async def list_admin_invoices(
    db: AsyncSession, *, status_filter: str | None = None
) -> list[AdminInvoiceQueueItem]:
    stmt = (
        select(Invoice, Workspace, Organization, AppNode)
        .options(selectinload(Invoice.payments))
        .join(Workspace, Invoice.workspace_id == Workspace.id)
        .join(Organization, Workspace.organization_id == Organization.id)
        .outerjoin(AppNode, Workspace.app_node_id == AppNode.id)
        .order_by(Invoice.created_at.desc())
    )
    rows = (await db.execute(stmt)).all()

    ws_ids = [ws.id for _, ws, _, _ in rows]
    owner_email_by_ws: dict[str, str] = {}
    if ws_ids:
        owner_rows = (
            await db.execute(
                select(WorkspaceMembership.workspace_id, User.email)
                .join(User, WorkspaceMembership.user_id == User.id)
                .where(
                    WorkspaceMembership.workspace_id.in_(ws_ids),
                    WorkspaceMembership.role == WorkspaceRole.ORG_OWNER.value,
                    WorkspaceMembership.status == MembershipStatus.ACTIVE.value,
                )
            )
        ).all()
        for ws_id, email in owner_rows:
            owner_email_by_ws[ws_id] = email

    items: list[AdminInvoiceQueueItem] = []
    for inv, ws, org, node in rows:
        payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
        pending_count = sum(
            1
            for p in payments
            if p.status
            in {PaymentStatus.PENDING.value, PaymentStatus.PENDING_VERIFICATION.value}
        )
        stage, reason = _describe_invoice_status(inv)

        if status_filter and status_filter != "all":
            if status_filter == "pending":
                if inv.status not in {InvoiceStatus.PENDING.value, InvoiceStatus.OPEN.value}:
                    continue
            elif status_filter == "overdue":
                if stage != "overdue":
                    continue
            elif status_filter == "cancelled":
                if inv.status not in {
                    InvoiceStatus.CANCELLED.value,
                    InvoiceStatus.VOIDED.value,
                }:
                    continue
            elif inv.status != status_filter:
                continue

        latest = payments[0] if payments else None
        items.append(
            AdminInvoiceQueueItem(
                id=inv.id,
                invoice_number=inv.invoice_number,
                invoice_date=inv.invoice_date,
                invoice_type=inv.invoice_type,
                workspace_id=ws.id,
                organization_name=org.name,
                workspace_status=ws.status,
                owner_email=owner_email_by_ws.get(ws.id),
                contact_phone=ws.contact_phone,
                assigned_app_node_code=node.code if node else None,
                plan_code=inv.plan_code,
                billing_cycle=inv.billing_cycle,
                seat_count=inv.seat_count,
                currency_code=inv.currency_code,
                subtotal_minor=inv.subtotal_minor,
                tax_name=inv.tax_name,
                tax_rate_bps=inv.tax_rate_bps,
                tax_minor=inv.tax_minor,
                total_minor=inv.total_minor,
                amount_paid_minor=inv.amount_paid_minor,
                balance_minor=max(0, inv.total_minor - inv.amount_paid_minor),
                status=inv.status,
                status_stage=stage,
                status_reason=reason,
                notes=inv.notes,
                has_attachment=bool(inv.attachment_path),
                attachment_name=inv.attachment_name,
                attachment_mime=inv.attachment_mime,
                attachment_size=inv.attachment_size,
                payments_count=len(payments),
                pending_payments_count=pending_count,
                latest_payment_id=latest.id if latest else None,
                latest_payment_method=latest.method if latest else None,
                latest_payment_ref=latest.transaction_ref if latest else None,
                latest_payment_date=latest.transfer_date if latest else None,
                latest_payment_status=latest.status if latest else None,
                latest_payment_note=latest.verification_note if latest else None,
                has_receipt=bool(latest and latest.receipt_path),
                receipt_name=latest.receipt_name if latest else None,
                due_at=inv.due_at,
                paid_at=inv.paid_at,
                created_at=inv.created_at,
            )
        )
    return items


async def issue_credit_note(
    db: AsyncSession,
    *,
    admin: AdminUser,
    invoice_ref: str,
    payload: CreateCreditNoteRequest,
    request_id: str | None = None,
) -> CreditNoteOut:
    inv = await _resolve_invoice_by_id_or_number(db, invoice_ref=invoice_ref)
    if payload.amount_minor > inv.total_minor:
        raise ProblemDetailError(
            status_code=422,
            code="credit_exceeds_invoice",
            title="Credit Amount Too High",
            detail="Credit note amount cannot exceed the original invoice total.",
        )

    cn = CreditNote(
        credit_note_number=generate_credit_note_number(),
        invoice_id=inv.id,
        workspace_id=inv.workspace_id,
        currency_code=inv.currency_code,
        amount_minor=payload.amount_minor,
        reason=payload.reason.strip(),
        issued_by_admin_id=admin.id,
    )
    db.add(cn)
    await db.flush()
    record_audit(
        db,
        actor_type="admin",
        actor_id=admin.id,
        action="billing.credit_note_issued",
        target_type="invoice",
        target_id=inv.id,
        reason=payload.reason.strip(),
        after_json={
            "creditNoteNumber": cn.credit_note_number,
            "amountMinor": cn.amount_minor,
            "invoiceNumber": inv.invoice_number,
        },
        request_id=request_id,
    )
    await db.commit()
    await db.refresh(cn)
    return CreditNoteOut.model_validate(cn)
