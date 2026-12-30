from __future__ import annotations

import json
import time
from datetime import datetime, timedelta

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.db import utcnow
from xectec_cp.core.entitlement_keys import verify_entitlement_jwt
from xectec_cp.core.security import sign_bridge_payload, verify_bridge_signature
from xectec_cp.modules.entitlements.models import EntitlementOverride
from xectec_cp.modules.subscriptions.models import Subscription
from xectec_cp.modules.workspace_bridge.models import OutboxEvent, OutboxStatus
from xectec_cp.modules.workspace_bridge.service import relay_pending_outbox_events

# Minimal valid 1x1 PNG file bytes
TINY_PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
    b"\x08\x06\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01"
    b"\x00\x00\x05\x00\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


async def _customer_otp_token(
    client: AsyncClient, email: str, full_name: str = "Test User"
) -> str:
    send = await client.post("/api/v1/auth/otp/send", json={"email": email})
    assert send.status_code == 200, send.text
    code = send.json()["devOtp"]
    verify = await client.post(
        "/api/v1/auth/otp/verify",
        json={"email": email, "code": code, "fullName": full_name},
    )
    assert verify.status_code == 200, verify.text
    return verify.json()["accessToken"]


async def _admin_token(client: AsyncClient, email: str, password: str) -> str:
    res = await client.post(
        "/api/v1/admin/auth/login",
        json={"email": email, "password": password},
    )
    assert res.status_code == 200, res.text
    return res.json()["accessToken"]


def _signed_dp_headers(payload: dict) -> tuple[bytes, dict[str, str]]:
    raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
    ts = str(int(time.time()))
    sig = sign_bridge_payload(ts, raw)
    return raw, {
        "Content-Type": "application/json",
        "X-XecTec-Timestamp": ts,
        "X-XecTec-Signature": sig,
    }


@pytest.mark.asyncio
async def test_jwks_queued_onboarding_trial_seat_locks_and_otp_invites(client: AsyncClient):
    # 1. Public Ed25519 JWKS published cleanly
    jwks_res = await client.get("/.well-known/jwks.json")
    assert jwks_res.status_code == 200
    keys = jwks_res.json()["keys"]
    assert len(keys) == 1
    assert keys[0]["crv"] == "Ed25519"
    assert keys[0]["alg"] == "EdDSA"

    # 2. Customer registers via simplified card (OTP-verified email) -> queued_registration
    owner_token = await _customer_otp_token(client, "owner@pilot.school", "Pilot Owner")
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")

    # Reject if T&C not accepted
    no_tc = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={
            "accountType": "organization",
            "organizationName": "Bangkok Pilot School",
            "fullName": "Pilot Owner",
            "phone": "+66 81 234 5678",
            "countryCode": "TH",
            "termsAccepted": False,
        },
    )
    assert no_tc.status_code == 422
    assert no_tc.json()["code"] == "terms_not_accepted"

    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={
            "Authorization": f"Bearer {owner_token}",
            "Idempotency-Key": "reg-pilot-001",
        },
        json={
            "accountType": "organization",
            "organizationName": "Bangkok Pilot School",
            "fullName": "Pilot Owner",
            "phone": "+66 81 234 5678",
            "countryCode": "TH",
            "termsAccepted": True,
            "requestedPlanCode": "bronze",
        },
    )
    assert reg.status_code == 201, reg.text
    reg_body = reg.json()
    ws_id = reg_body["workspace"]["id"]
    assert reg_body["workspace"]["status"] == "queued_registration"
    assert reg_body["workspace"]["appNodeCode"] is None
    assert reg_body["workspace"]["launchUrl"] is None
    assert reg_body["invoice"] is None

    # Idempotency replay returns identical workspace without duplicate
    reg_replay = await client.post(
        "/api/v1/onboarding/register",
        headers={
            "Authorization": f"Bearer {owner_token}",
            "Idempotency-Key": "reg-pilot-001",
        },
        json={
            "accountType": "organization",
            "organizationName": "Bangkok Pilot School",
            "fullName": "Pilot Owner",
            "phone": "+66 81 234 5678",
            "countryCode": "TH",
            "termsAccepted": True,
            "requestedPlanCode": "bronze",
        },
    )
    assert reg_replay.status_code == 201
    assert reg_replay.json()["workspace"]["id"] == ws_id

    # Duplicate queued registration blocked
    dup_reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={
            "accountType": "organization",
            "organizationName": "Second School",
            "fullName": "Pilot Owner",
            "phone": "+66 81 234 5678",
            "countryCode": "TH",
            "termsAccepted": True,
        },
    )
    assert dup_reg.status_code == 409
    assert dup_reg.json()["code"] == "registration_already_queued"

    # 3. Admin verifies call details & starts 14-day Free Trial (2 seats override) -> auto-assigns least-loaded th-app-02
    start_trial = await client.post(
        f"/api/v1/admin/customers/{ws_id}/start-trial",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "phone": "+66 81 234 5678",
            "phoneVerified": True,
            "taxId": "TH-0105559999999",
            "billingAddress": "123 Sukhumvit Rd, Bangkok",
            "planCode": "bronze",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatLimit": 2,
            "trialDays": 14,
            "onboardingNotes": "Verified with principal over phone",
        },
    )
    assert start_trial.status_code == 200, start_trial.text
    st_body = start_trial.json()
    assert st_body["customer"]["workspace"]["status"] == "trialing"
    assert st_body["customer"]["workspace"]["phoneVerified"] is True
    assert st_body["customer"]["workspace"]["taxId"] == "TH-0105559999999"
    assert st_body["customer"]["workspace"]["appNodeCode"] == "th-app-02"
    assert st_body["appUrl"] == "http://localhost:3012"
    assert st_body["emailSent"] is True

    # 4. Invite 1st teammate -> consumes seat 2 of 2
    inv1 = await client.post(
        "/api/v1/console/invites",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"email": "teacher1@pilot.school", "fullName": "Teacher One", "role": "member"},
    )
    assert inv1.status_code == 201, inv1.text
    raw_token = inv1.json()["joinUrl"].split("token=")[1]

    # 5. Inviting 2nd teammate exceeds 2-seat limit -> 409 seat_limit_reached
    inv2 = await client.post(
        "/api/v1/console/invites",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"email": "teacher2@pilot.school", "fullName": "Teacher Two", "role": "member"},
    )
    assert inv2.status_code == 409
    assert inv2.json()["code"] == "seat_limit_reached"

    # 6. Teammate inspects & accepts invite via Email OTP
    info = await client.get(f"/api/v1/invites/{raw_token}")
    assert info.status_code == 200
    assert info.json()["organizationName"] == "Bangkok Pilot School"

    otp_send = await client.post(
        "/api/v1/auth/otp/send", json={"email": "teacher1@pilot.school"}
    )
    accept = await client.post(
        f"/api/v1/invites/{raw_token}/accept",
        json={"code": otp_send.json()["devOtp"], "fullName": "Teacher One"},
    )
    assert accept.status_code == 200, accept.text

    # 7. Sole owner cannot be removed; teammate can be removed
    members = (
        await client.get(
            "/api/v1/console/members",
            headers={"Authorization": f"Bearer {owner_token}"},
        )
    ).json()["members"]
    teacher_mem = next(m for m in members if m["email"] == "teacher1@pilot.school")
    owner_mem = next(m for m in members if m["role"] == "org_owner")

    sole_err = await client.delete(
        f"/api/v1/console/members/{owner_mem['membershipId']}",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert sole_err.status_code == 409
    assert sole_err.json()["code"] == "sole_owner_protected"

    rm = await client.delete(
        f"/api/v1/console/members/{teacher_mem['membershipId']}",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    assert rm.status_code == 204


@pytest.mark.asyncio
async def test_manual_invoice_attachment_single_admin_settlement_and_tenant_isolation(
    client: AsyncClient,
):
    buyer_token = await _customer_otp_token(client, "director@stpaul.ac.th", "Director Sompong")
    other_token = await _customer_otp_token(client, "other@rival.ac.th", "Other User")
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")

    # 1. Register St. Paul & Other Org
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {buyer_token}"},
        json={
            "accountType": "organization",
            "organizationName": "St. Paul International Academy",
            "fullName": "Director Sompong",
            "phone": "+66 82 555 0101",
            "countryCode": "TH",
            "termsAccepted": True,
            "requestedPlanCode": "silver",
        },
    )
    assert reg.status_code == 201, reg.text
    ws_id = reg.json()["workspace"]["id"]

    reg_other = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {other_token}"},
        json={
            "accountType": "individual",
            "fullName": "Other User",
            "phone": "+91 9876543210",
            "countryCode": "IN",
            "termsAccepted": True,
        },
    )
    assert reg_other.status_code == 201

    # 2. Data Plane login while queued -> blocked with WORKSPACE_PENDING_VERIFICATION
    dp_payload = {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-01"}
    raw, headers = _signed_dp_headers(dp_payload)
    queued_dp = await client.post("/api/v1/dp/auth/resolve", content=raw, headers=headers)
    assert queued_dp.status_code == 200
    assert queued_dp.json()["allowed"] is False
    assert queued_dp.json()["reason"] == "WORKSPACE_PENDING_VERIFICATION"

    # 3. Ops Admin selects app1 (th-app-01) and starts 14-day Silver free trial
    nodes = (
        await client.get(
            "/api/v1/admin/app-nodes?region=TH",
            headers={"Authorization": f"Bearer {ops_token}"},
        )
    ).json()
    app1_id = next(n["id"] for n in nodes if n["code"] == "th-app-01")

    trial = await client.post(
        f"/api/v1/admin/customers/{ws_id}/start-trial",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "phone": "+66 82 555 0101",
            "phoneVerified": True,
            "taxId": "VAT-TH-998811",
            "planCode": "silver",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatLimit": 10,
            "trialDays": 14,
            "appNodeId": app1_id,
        },
    )
    assert trial.status_code == 200, trial.text
    trial_ends_at_str = trial.json()["customer"]["subscription"]["trialEndsAt"]
    trial_ends_at = datetime.fromisoformat(trial_ends_at_str.replace("Z", "+00:00"))

    # 4. Same Ops Admin manually enters Invoice + PNG attachment as Pending
    inv_res = await client.post(
        "/api/v1/admin/invoices/manual",
        headers={"Authorization": f"Bearer {ops_token}"},
        data={
            "workspaceId": ws_id,
            "invoiceNumber": "EXT-INV-2026-0091",
            "invoiceDate": "2026-12-30",
            "dueDate": "2027-01-13",
            "planCode": "silver",
            "billingCycle": "yearly",
            "seatCount": "10",
            "currencyCode": "THB",
            "subtotalMinor": "7080000",
            "taxName": "VAT",
            "taxRateBps": "700",
            "taxMinor": "495600",
            "totalMinor": "7575600",
            "paymentMethod": "bank_transfer",
            "notes": "Sent externally by sales",
        },
        files={"attachment": ("stpaul-invoice.png", TINY_PNG, "image/png")},
    )
    assert inv_res.status_code == 201, inv_res.text
    inv_data = inv_res.json()
    inv_id = inv_data["id"]
    assert inv_data["status"] == "pending"
    assert inv_data["hasAttachment"] is True
    assert inv_data["attachmentName"] == "stpaul-invoice.png"

    # 5. Customer Console: owner CAN view/download their own invoice attachment; other tenant gets 404!
    dl_owner = await client.get(
        f"/api/v1/console/invoices/{inv_id}/attachment",
        headers={"Authorization": f"Bearer {buyer_token}"},
    )
    assert dl_owner.status_code == 200
    assert dl_owner.content == TINY_PNG
    assert dl_owner.headers["content-type"] == "image/png"

    dl_other = await client.get(
        f"/api/v1/console/invoices/{inv_id}/attachment",
        headers={"Authorization": f"Bearer {other_token}"},
    )
    assert dl_other.status_code == 404

    # Admin can also download attachment
    dl_admin = await client.get(
        f"/api/v1/admin/invoices/{inv_id}/attachment",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert dl_admin.status_code == 200
    assert dl_admin.content == TINY_PNG

    # 6. SAME Ops Admin marks the invoice Paid/Settled (NO maker-checker block!) with receipt image
    settle = await client.patch(
        f"/api/v1/admin/invoices/{inv_id}/payment-status",
        headers={"Authorization": f"Bearer {ops_token}"},
        data={
            "status": "settled",
            "paymentMethod": "bank_transfer",
            "transactionRef": "KBANK-2026-998877",
            "amountPaidMinor": "7575600",
            "paymentDate": "2026-12-30",
            "note": "Confirmed on bank statement & call",
        },
        files={"receipt": ("bank-slip.png", TINY_PNG, "image/png")},
    )
    assert settle.status_code == 200, settle.text
    assert settle.json()["status"] == "paid"
    assert settle.json()["payments"][0]["hasReceipt"] is True

    # 7. Verify workspace auto-converted to Active Paid AND preserved remaining trial days!
    cust_after = (
        await client.get(
            f"/api/v1/admin/customers/{ws_id}",
            headers={"Authorization": f"Bearer {ops_token}"},
        )
    ).json()
    assert cust_after["workspace"]["status"] == "active"
    assert cust_after["subscription"]["status"] == "active"
    period_start = datetime.fromisoformat(
        cust_after["subscription"]["periodStartAt"].replace("Z", "+00:00")
    ).replace(tzinfo=None)
    assert abs((period_start - trial_ends_at.replace(tzinfo=None)).total_seconds()) < 5

    # 8. Wrong-node redirect & right-node Ed25519 capability token
    raw_w, headers_w = _signed_dp_headers(
        {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-02"}
    )
    wrong_res = await client.post("/api/v1/dp/auth/resolve", content=raw_w, headers=headers_w)
    assert wrong_res.json()["allowed"] is False
    assert wrong_res.json()["reason"] == "WRONG_NODE"

    raw_r, headers_r = _signed_dp_headers(
        {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-01"}
    )
    ok_res = await client.post("/api/v1/dp/auth/resolve", content=raw_r, headers=headers_r)
    assert ok_res.json()["allowed"] is True
    claims = verify_entitlement_jwt(ok_res.json()["capabilityToken"])
    assert claims["workspace_id"] == ws_id
    assert claims["plan_code"] == "silver"
    assert claims["status"] == "active"

    # 9. Usage telemetry reflected in console
    tel_raw, tel_headers = _signed_dp_headers(
        {
            "appNodeCode": "th-app-01",
            "metrics": [
                {
                    "workspaceId": ws_id,
                    "storageUsedBytes": int(0.90 * 1024**4),
                    "fileCount": 4200,
                    "activeUsers30d": 9,
                    "ocrPagesMonth": 1500,
                    "aiQueriesMonth": 340,
                }
            ],
        }
    )
    tel_res = await client.post("/api/v1/dp/telemetry/usage", content=tel_raw, headers=tel_headers)
    assert tel_res.status_code == 200
    assert tel_res.json()[0]["storagePct"] == 90


@pytest.mark.asyncio
async def test_trial_expiry_no_auto_lockout_overrides_reject_and_outbox_relay(
    client: AsyncClient, db_session: AsyncSession
):
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")
    trial_user_token = await _customer_otp_token(client, "dean@trial.edu", "Dean Trial")

    # 1. Register & start 14-day Bronze free trial
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {trial_user_token}"},
        json={
            "accountType": "organization",
            "organizationName": "Chiang Mai Trial College",
            "fullName": "Dean Trial",
            "phone": "+66 89 000 1111",
            "countryCode": "TH",
            "termsAccepted": True,
            "requestedPlanCode": "bronze",
        },
    )
    assert reg.status_code == 201
    ws_id = reg.json()["workspace"]["id"]

    start = await client.post(
        f"/api/v1/admin/customers/{ws_id}/start-trial",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "phoneVerified": True,
            "planCode": "bronze",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatLimit": 10,
            "trialDays": 14,
            "manualLaunchUrl": "https://custom.xectec.app/cm-trial",
        },
    )
    assert start.status_code == 200
    assert start.json()["appUrl"] == "https://custom.xectec.app/cm-trial"

    # 2. Admin grants temporary LMS feature override
    ov = await client.post(
        f"/api/v1/admin/customers/{ws_id}/overrides",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "overrideType": "feature_flag",
            "overrideKey": "lms",
            "overrideValue": {"enabled": True},
            "reason": "LMS evaluation pilot",
            "expiresInDays": 7,
        },
    )
    assert ov.status_code == 201

    # 3. Expire trial & override in DB -> sweep flags trial_expired WITHOUT auto-lockout!
    sub = (
        await db_session.execute(select(Subscription).where(Subscription.workspace_id == ws_id))
    ).scalar_one()
    sub.trial_ends_at = utcnow() - timedelta(hours=1)
    ov_row = (
        await db_session.execute(
            select(EntitlementOverride).where(EntitlementOverride.workspace_id == ws_id)
        )
    ).scalar_one()
    ov_row.expires_at = utcnow() - timedelta(minutes=5)
    await db_session.commit()

    sweep = await client.post(
        "/api/v1/admin/subscriptions/run-lifecycle-sweep",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert sweep.status_code == 200
    assert sweep.json()["trialsToGrace"] == 1
    assert sweep.json()["expiredOverridesRecomputed"] == 1

    detail_exp = (
        await client.get(
            f"/api/v1/admin/customers/{ws_id}",
            headers={"Authorization": f"Bearer {ops_token}"},
        )
    ).json()
    assert detail_exp["workspace"]["status"] == "trial_expired"
    assert detail_exp["subscription"]["status"] == "trial_expired"
    exp_claims = verify_entitlement_jwt(detail_exp["latestEntitlement"]["capabilityToken"])
    assert exp_claims["read_only_mode"] is False
    assert exp_claims["features"]["lms"] is False

    # DP resolve STILL allows access on trial_expired (no auto-lockout!)
    raw_ok, headers_ok = _signed_dp_headers(
        {"email": "dean@trial.edu", "appNodeCode": "th-app-02"}
    )
    dp_ok = await client.post("/api/v1/dp/auth/resolve", content=raw_ok, headers=headers_ok)
    assert dp_ok.json()["allowed"] is True

    # Admin manually extends expired trial by 7 days -> flips back to trialing!
    ext = await client.patch(
        f"/api/v1/admin/customers/{ws_id}/control",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "expectedVersion": detail_exp["workspace"]["version"],
            "extendDays": 7,
            "reason": "Customer requested 7 more days to finalize bank transfer",
        },
    )
    assert ext.status_code == 200
    assert ext.json()["workspace"]["status"] == "trialing"

    # 4. Outbox Relay test with signed HMAC verification & retry backoff
    fail_first = {"flag": True}

    def _mock_bridge_handler(request: httpx.Request) -> httpx.Response:
        if fail_first["flag"]:
            fail_first["flag"] = False
            return httpx.Response(500, text="temporary bridge restart")
        ts = request.headers["X-XecTec-Timestamp"]
        sig = request.headers["X-XecTec-Signature"]
        assert verify_bridge_signature(ts, request.content, sig)
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(_mock_bridge_handler)) as mock_http:
        summary = await relay_pending_outbox_events(db_session, http_client=mock_http)
        assert summary.processed >= 3
        assert summary.failed == 1
        assert summary.delivered >= 2

    failed_ev = (
        await db_session.execute(
            select(OutboxEvent).where(OutboxEvent.status == OutboxStatus.FAILED.value)
        )
    ).scalar_one()
    retry_res = await client.post(
        f"/api/v1/admin/outbox/{failed_ev.id}/retry",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert retry_res.status_code == 200
    assert retry_res.json()["status"] == "pending"

    # 5. Admin rejects a spam registration cleanly
    spam_token = await _customer_otp_token(client, "spam@fakeorg.co", "Spam User")
    spam_reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {spam_token}"},
        json={
            "accountType": "individual",
            "fullName": "Spam User",
            "phone": "+1 000 000 0000",
            "countryCode": "US",
            "termsAccepted": True,
        },
    )
    assert spam_reg.status_code == 201
    spam_ws_id = spam_reg.json()["workspace"]["id"]
    rej = await client.post(
        f"/api/v1/admin/customers/{spam_ws_id}/reject",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={"reason": "Invalid phone number on verification call"},
    )
    assert rej.status_code == 200
    assert rej.json()["workspace"]["status"] == "rejected"
    assert rej.json()["workspace"]["rejectedReason"] == "Invalid phone number on verification call"
