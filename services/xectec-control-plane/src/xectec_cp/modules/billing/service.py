from __future__ import annotations

import secrets
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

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
from xectec_cp.modules.catalog.service import compute_quote_preview
from xectec_cp.modules.governance.service import record_audit
from xectec_cp.modules.identity.models import AdminUser
from xectec_cp.modules.subscriptions.lifecycle import (
    activate_subscription_on_invoice_paid,
)
from xectec_cp.modules.tenants.models import Organization, Workspace


def generate_invoice_number() -> str:
    year = utcnow().year
    token = secrets.token_hex(3).upper()
    return f"INV-{year}-{token}"


def generate_credit_note_number() -> str:
    year = utcnow().year
    token = secrets.token_hex(3).upper()
    return f"CN-{year}-{token}"


def serialize_payment(p: Payment) -> PaymentOut:
    return PaymentOut.model_validate(p)


def serialize_invoice(inv: Invoice) -> InvoiceOut:
    payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
    lines = sorted(inv.lines, key=lambda x: x.sort_order)
    return InvoiceOut(
        id=inv.id,
        invoice_number=inv.invoice_number,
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
        due_at=inv.due_at,
        paid_at=inv.paid_at,
        created_at=inv.created_at,
        lines=[InvoiceLineOut.model_validate(ln) for ln in lines],
        payments=[serialize_payment(p) for p in payments],
    )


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
        status=InvoiceStatus.OPEN.value,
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


async def _ensure_unique_active_tx_ref(db: AsyncSession, tx_ref: str) -> None:
    existing = (
        await db.execute(
            select(Payment.id).where(
                Payment.transaction_ref == tx_ref,
                Payment.status.in_(
                    [
                        PaymentStatus.PENDING_VERIFICATION.value,
                        PaymentStatus.SETTLED.value,
                        PaymentStatus.SHORT_PAID.value,
                    ]
                ),
            )
        )
    ).scalar_one_or_none()
    if existing is not None:
        raise ProblemDetailError(
            status_code=409,
            code="duplicate_transaction_ref",
            title="Duplicate Payment Reference",
            detail=f"Transaction reference '{tx_ref}' has already been submitted on an active or settled payment.",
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
    if inv.status in {InvoiceStatus.PAID.value, InvoiceStatus.VOIDED.value}:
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
    if inv.status in {InvoiceStatus.PAID.value, InvoiceStatus.VOIDED.value}:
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
            detail="You cannot verify a payment reference that you recorded yourself. Another finance reviewer must verify it.",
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

        # 1% wire-fee tolerance or full settlement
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
    if p.status == PaymentStatus.PENDING_VERIFICATION.value:
        if p.submitted_by_actor.startswith("admin:"):
            return (
                f"Offline ref {p.transaction_ref} recorded by Finance — "
                "waiting for 2nd Finance reviewer (Maker-Checker)"
            )
        return (
            f"Ref {p.transaction_ref} submitted by customer — "
            "waiting for Finance bank statement verification"
        )
    if p.status == PaymentStatus.INFO_REQUESTED.value:
        note = f" ({p.verification_note})" if p.verification_note else ""
        return f"Clarification requested from customer — waiting for reply{note}"
    if p.status == PaymentStatus.SHORT_PAID.value:
        bal = max(0, inv.total_minor - inv.amount_paid_minor)
        return (
            f"Partial payment verified — remaining balance "
            f"{bal / 100:,.2f} {inv.currency_code} still due"
        )
    if p.status == PaymentStatus.SETTLED.value:
        if inv.status == InvoiceStatus.PAID.value:
            return "Verified in bank statement — invoice settled in full & workspace activated"
        return "Payment settled — partial invoice credit applied, remaining balance open"
    if p.status == PaymentStatus.REJECTED.value:
        note = f" ({p.verification_note})" if p.verification_note else ""
        return f"Reference rejected by Finance — waiting for valid customer payment ref{note}"
    return f"Payment status: {p.status}"


def _describe_invoice_status(inv: Invoice) -> tuple[str, str]:
    payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
    pending_p = [
        p for p in payments if p.status == PaymentStatus.PENDING_VERIFICATION.value
    ]
    info_p = [p for p in payments if p.status == PaymentStatus.INFO_REQUESTED.value]
    rejected_p = [p for p in payments if p.status == PaymentStatus.REJECTED.value]
    balance = max(0, inv.total_minor - inv.amount_paid_minor)

    if inv.status == InvoiceStatus.PAID.value:
        return (
            "settled",
            "Paid in full — subscription active & synced to regional App Node",
        )
    if inv.status == InvoiceStatus.VOIDED.value:
        return ("voided", "Invoice voided by Finance — no payment required")
    if inv.status == InvoiceStatus.PARTIALLY_PAID.value:
        if pending_p:
            return (
                "awaiting_verification",
                f"Partially paid; follow-up ref {pending_p[0].transaction_ref} waiting for Finance verification",
            )
        return (
            "balance_due",
            f"Partial payment verified — waiting for remaining {balance / 100:,.2f} {inv.currency_code}",
        )

    # Status == OPEN
    if pending_p:
        latest = pending_p[0]
        if latest.submitted_by_actor.startswith("admin:"):
            return (
                "awaiting_checker",
                f"Offline ref {latest.transaction_ref} recorded by Finance — waiting for 2nd Finance reviewer",
            )
        return (
            "awaiting_verification",
            f"Customer submitted ref {latest.transaction_ref} — waiting for Finance bank confirmation",
        )
    if info_p:
        return (
            "info_requested",
            f"Finance requested clarification on ref {info_p[0].transaction_ref} — waiting for customer",
        )
    if rejected_p:
        return (
            "ref_rejected",
            f"Previous ref {rejected_p[0].transaction_ref} rejected — waiting for new customer payment ref",
        )
    if ensure_utc(inv.due_at) < utcnow():
        return (
            "overdue",
            f"Invoice {inv.invoice_number} is past due — customer has not submitted a payment ref yet",
        )
    return (
        "awaiting_customer",
        f"Invoice {inv.invoice_number} sent — waiting for customer payment / bank ref",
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
    items: list[AdminInvoiceQueueItem] = []
    for inv, ws, org, node in rows:
        payments = sorted(inv.payments, key=lambda x: x.created_at, reverse=True)
        pending_count = sum(
            1 for p in payments if p.status == PaymentStatus.PENDING_VERIFICATION.value
        )
        stage, reason = _describe_invoice_status(inv)

        if status_filter and status_filter != "all":
            if status_filter == "awaiting_customer":
                if stage not in {
                    "awaiting_customer",
                    "overdue",
                    "ref_rejected",
                    "info_requested",
                    "balance_due",
                }:
                    continue
            elif status_filter == "awaiting_verification":
                if stage not in {"awaiting_verification", "awaiting_checker"}:
                    continue
            elif inv.status != status_filter:
                continue

        latest = payments[0] if payments else None
        items.append(
            AdminInvoiceQueueItem(
                id=inv.id,
                invoice_number=inv.invoice_number,
                invoice_type=inv.invoice_type,
                workspace_id=ws.id,
                organization_name=org.name,
                workspace_status=ws.status,
                assigned_app_node_code=node.code if node else None,
                plan_code=inv.plan_code,
                billing_cycle=inv.billing_cycle,
                seat_count=inv.seat_count,
                currency_code=inv.currency_code,
                total_minor=inv.total_minor,
                amount_paid_minor=inv.amount_paid_minor,
                balance_minor=max(0, inv.total_minor - inv.amount_paid_minor),
                status=inv.status,
                status_stage=stage,
                status_reason=reason,
                payments_count=len(payments),
                pending_payments_count=pending_count,
                latest_payment_ref=latest.transaction_ref if latest else None,
                latest_payment_status=latest.status if latest else None,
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
