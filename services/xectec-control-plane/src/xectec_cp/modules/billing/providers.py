"""Pluggable payment provider abstraction (Manual Invoice Reference Day 1; Gateway plug-in ready)."""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol


@dataclass(frozen=True)
class CheckoutInstructions:
    provider: str
    mode: str
    instructions: dict[str, Any]


class PaymentProvider(Protocol):
    name: str

    def prepare_instructions(
        self,
        *,
        invoice_number: str,
        total_minor: int,
        currency_code: str,
    ) -> CheckoutInstructions: ...


BANK_INSTRUCTIONS_BY_CURRENCY: dict[str, dict[str, str]] = {
    "THB": {
        "bankName": "Kasikornbank (KBank)",
        "accountName": "XecTec Document Systems Co., Ltd.",
        "accountNumber": "123-4-56789-0",
        "promptPayId": "0105568001234",
        "referenceNote": "Include your Invoice Number in the bank/PromptPay memo and submit your transfer reference ID in the portal.",
    },
    "INR": {
        "bankName": "HDFC Bank (Current Account)",
        "accountName": "XecTec Software India Pvt. Ltd.",
        "accountNumber": "50200088112233",
        "ifscCode": "HDFC0000499",
        "referenceNote": "Transfer via NEFT/RTGS/IMPS/UPI and submit your UTR / Reference ID along with your Invoice Number.",
    },
    "USD": {
        "bankName": "Citibank International Wire",
        "accountName": "XecTec Global Systems Ltd.",
        "swiftCode": "CITIUS33XXX",
        "accountNumber": "4099881122",
        "referenceNote": "Include your Invoice Number in the wire memo and submit your Wire Reference ID.",
    },
}


class ManualInvoiceProvider:
    name = "manual_invoice"

    def prepare_instructions(
        self,
        *,
        invoice_number: str,
        total_minor: int,
        currency_code: str,
    ) -> CheckoutInstructions:
        bank = BANK_INSTRUCTIONS_BY_CURRENCY.get(
            currency_code.upper(), BANK_INSTRUCTIONS_BY_CURRENCY["THB"]
        )
        return CheckoutInstructions(
            provider=self.name,
            mode="manual_invoice",
            instructions={
                "invoiceNumber": invoice_number,
                "currencyCode": currency_code.upper(),
                "amountMinor": total_minor,
                **bank,
            },
        )


def get_payment_provider(mode: str = "manual_invoice") -> PaymentProvider:
    return ManualInvoiceProvider()
