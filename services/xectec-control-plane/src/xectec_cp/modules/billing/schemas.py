from datetime import datetime
from typing import Literal

from pydantic import Field

from xectec_cp.core.schemas import CamelModel
from xectec_cp.modules.billing.models import PaymentMethod


class InvoiceLineOut(CamelModel):
    id: str
    description: str
    quantity: int
    unit_price_minor: int
    amount_minor: int


class PaymentOut(CamelModel):
    id: str
    invoice_id: str
    method: str
    transaction_ref: str | None = None
    submitted_minor: int
    received_minor: int
    transfer_date: str | None = None
    payer_note: str | None = None
    submitted_by_actor: str
    status: str
    verified_by_admin_id: str | None = None
    verification_note: str | None = None
    verified_at: datetime | None = None
    has_receipt: bool = False
    receipt_name: str | None = None
    receipt_mime: str | None = None
    receipt_size: int | None = None
    created_at: datetime


class InvoiceOut(CamelModel):
    id: str
    invoice_number: str
    invoice_date: str | None = None
    workspace_id: str
    subscription_id: str | None = None
    invoice_type: str
    plan_code: str
    billing_cycle: str
    seat_count: int
    currency_code: str
    subtotal_minor: int
    tax_name: str
    tax_rate_bps: int
    tax_minor: int
    total_minor: int
    amount_paid_minor: int
    balance_minor: int
    status: str
    notes: str | None = None
    has_attachment: bool = False
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size: int | None = None
    created_by_admin_id: str | None = None
    due_at: datetime
    paid_at: datetime | None = None
    created_at: datetime
    lines: list[InvoiceLineOut] = Field(default_factory=list)
    payments: list[PaymentOut] = Field(default_factory=list)


class SubmitPaymentReferenceRequest(CamelModel):
    method: PaymentMethod = PaymentMethod.BANK_TRANSFER
    transaction_ref: str = Field(min_length=4, max_length=128)
    amount_minor: int = Field(gt=0)
    transfer_date: str = Field(min_length=8, max_length=32)
    payer_note: str | None = Field(default=None, max_length=400)


class AdminVerifyPaymentRequest(CamelModel):
    decision: Literal["settled", "short_paid", "info_requested", "rejected"]
    received_minor: int | None = Field(default=None, ge=0)
    app_node_id: str | None = Field(
        default=None,
        description="Optional target app_node selected by Admin when activating a pending tenant.",
    )
    note: str = Field(min_length=3, max_length=400)


class AdminPaymentQueueItem(PaymentOut):
    invoice_number: str
    invoice_total_minor: int
    invoice_paid_minor: int
    invoice_status: str
    currency_code: str
    workspace_id: str
    organization_name: str
    plan_code: str
    assigned_app_node_id: str | None = None
    status_reason: str = ""


class AdminInvoiceQueueItem(CamelModel):
    id: str
    invoice_number: str
    invoice_date: str | None = None
    invoice_type: str
    workspace_id: str
    organization_name: str
    workspace_status: str
    owner_email: str | None = None
    contact_phone: str | None = None
    assigned_app_node_code: str | None = None
    plan_code: str
    billing_cycle: str
    seat_count: int
    currency_code: str
    subtotal_minor: int
    tax_name: str
    tax_rate_bps: int
    tax_minor: int
    total_minor: int
    amount_paid_minor: int
    balance_minor: int
    status: str
    status_stage: str
    status_reason: str
    notes: str | None = None
    has_attachment: bool = False
    attachment_name: str | None = None
    attachment_mime: str | None = None
    attachment_size: int | None = None
    payments_count: int
    pending_payments_count: int
    latest_payment_id: str | None = None
    latest_payment_method: str | None = None
    latest_payment_ref: str | None = None
    latest_payment_date: str | None = None
    latest_payment_status: str | None = None
    latest_payment_note: str | None = None
    has_receipt: bool = False
    receipt_name: str | None = None
    due_at: datetime
    paid_at: datetime | None = None
    created_at: datetime


class CreateCreditNoteRequest(CamelModel):
    amount_minor: int = Field(gt=0)
    reason: str = Field(min_length=4, max_length=400)


class CreditNoteOut(CamelModel):
    id: str
    credit_note_number: str
    invoice_id: str
    workspace_id: str
    currency_code: str
    amount_minor: int
    reason: str
    issued_by_admin_id: str | None = None
    created_at: datetime
