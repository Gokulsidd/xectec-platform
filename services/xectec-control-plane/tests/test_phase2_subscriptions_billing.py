from __future__ import annotations

import json
import time
from datetime import timedelta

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


async def _customer_token(client: AsyncClient, email: str, full_name: str = "Test User") -> str:
    res = await client.post(
        "/api/v1/auth/microsoft/verify",
        json={
            "email": email,
            "fullName": full_name,
            "msOid": f"oid-{email}",
            "msTid": "tid-common-school",
        },
    )
    assert res.status_code == 200, res.text
    return res.json()["accessToken"]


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
async def test_jwks_free_onboarding_seat_locks_and_invites(client: AsyncClient):
    # 1. Public Ed25519 JWKS published cleanly
    jwks_res = await client.get("/.well-known/jwks.json")
    assert jwks_res.status_code == 200
    keys = jwks_res.json()["keys"]
    assert len(keys) == 1
    assert keys[0]["crv"] == "Ed25519"
    assert keys[0]["alg"] == "EdDSA"

    # 2. Free workspace signup (max 2 seats) auto-assigns least-loaded th-app-02
    owner_token = await _customer_token(client, "owner@pilot.school", "Pilot Owner")
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={
            "Authorization": f"Bearer {owner_token}",
            "Idempotency-Key": "reg-free-pilot-001",
        },
        json={
            "organizationName": "Bangkok Pilot School",
            "orgType": "school",
            "countryCode": "TH",
            "fullName": "Pilot Owner",
            "planCode": "free",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatCount": 2,
            "activationChoice": "instant",
        },
    )
    assert reg.status_code == 201, reg.text
    reg_body = reg.json()
    assert reg_body["workspace"]["status"] == "active"
    assert reg_body["workspace"]["appNodeCode"] == "th-app-02"
    assert reg_body["workspace"]["launchUrl"] == "http://localhost:3012"
    assert reg_body["invoice"] is None

    # Idempotency replay returns identical workspace without duplicate
    reg_replay = await client.post(
        "/api/v1/onboarding/register",
        headers={
            "Authorization": f"Bearer {owner_token}",
            "Idempotency-Key": "reg-free-pilot-001",
        },
        json={
            "organizationName": "Bangkok Pilot School",
            "orgType": "school",
            "countryCode": "TH",
            "fullName": "Pilot Owner",
            "planCode": "free",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatCount": 2,
            "activationChoice": "instant",
        },
    )
    assert reg_replay.status_code == 201
    assert reg_replay.json()["workspace"]["id"] == reg_body["workspace"]["id"]

    # 3. Invite 1st teammate -> consumes seat 2 of 2
    inv1 = await client.post(
        "/api/v1/console/invites",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"email": "teacher1@pilot.school", "fullName": "Teacher One", "role": "member"},
    )
    assert inv1.status_code == 201, inv1.text
    join_url = inv1.json()["joinUrl"]
    raw_token = join_url.split("token=")[1]

    # 4. Inviting 2nd teammate exceeds 2-seat limit -> 409 seat_limit_reached
    inv2 = await client.post(
        "/api/v1/console/invites",
        headers={"Authorization": f"Bearer {owner_token}"},
        json={"email": "teacher2@pilot.school", "fullName": "Teacher Two", "role": "member"},
    )
    assert inv2.status_code == 409
    assert inv2.json()["code"] == "seat_limit_reached"

    # 5. Teammate inspects & accepts invite via Microsoft identity
    info = await client.get(f"/api/v1/invites/{raw_token}")
    assert info.status_code == 200
    assert info.json()["organizationName"] == "Bangkok Pilot School"

    accept = await client.post(
        f"/api/v1/invites/{raw_token}/accept",
        json={
            "msOid": "oid-teacher1-pilot",
            "msTid": "tid-common-school",
            "fullName": "Teacher One",
        },
    )
    assert accept.status_code == 200, accept.text

    # 6. Removing teammate frees seat and enqueues user.synced (isActive: false)
    members_res = await client.get(
        "/api/v1/console/members",
        headers={"Authorization": f"Bearer {owner_token}"},
    )
    members = members_res.json()["members"]
    teacher_mem = next(m for m in members if m["email"] == "teacher1@pilot.school")
    owner_mem = next(m for m in members if m["role"] == "org_owner")

    # Sole owner cannot be removed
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
async def test_silver_reference_billing_maker_checker_dp_resolve_and_telemetry(
    client: AsyncClient,
):
    buyer_token = await _customer_token(client, "director@stpaul.ac.th", "Director Sompong")
    finance_token = await _admin_token(client, "finance@xectec.app", "XecTecFinance!2026")
    super_token = await _admin_token(client, "super@xectec.app", "XecTecAdmin!2026")

    # 1. Register Silver (10 seats, yearly, THB) -> PENDING_PAYMENT + Invoice INV-...
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {buyer_token}"},
        json={
            "organizationName": "St. Paul International Academy",
            "orgType": "school",
            "countryCode": "TH",
            "fullName": "Director Sompong",
            "planCode": "silver",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatCount": 10,
            "activationChoice": "manual_invoice",
        },
    )
    assert reg.status_code == 201, reg.text
    ws_id = reg.json()["workspace"]["id"]
    inv = reg.json()["invoice"]
    inv_number = inv["invoiceNumber"]
    assert inv["status"] == "open"
    assert inv["totalMinor"] == 7575600  # 10 * 12 * ฿590 + 7% VAT

    # 2. Data Plane login while pending payment -> blocked with billing recovery URL
    dp_payload = {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-01"}
    raw, headers = _signed_dp_headers(dp_payload)
    pending_dp = await client.post("/api/v1/dp/auth/resolve", content=raw, headers=headers)
    assert pending_dp.status_code == 200
    assert pending_dp.json()["allowed"] is False
    assert pending_dp.json()["reason"] == "WORKSPACE_PENDING_PAYMENT"
    assert pending_dp.json()["billingUrl"].endswith("/billing")

    # Unsigned DP request rejected (401)
    unauth_dp = await client.post("/api/v1/dp/auth/resolve", json=dp_payload)
    assert unauth_dp.status_code == 401

    # 3. Customer submits bank reference using human Invoice Number (NO S3 needed!)
    pay = await client.post(
        f"/api/v1/console/invoices/{inv_number}/payments",
        headers={"Authorization": f"Bearer {buyer_token}"},
        json={
            "method": "bank_transfer",
            "transactionRef": "KBANK-2026-998877",
            "amountMinor": 7575600,
            "transferDate": "2026-12-29",
            "payerNote": "Transferred from St. Paul school account",
        },
    )
    assert pay.status_code == 201, pay.text
    payment_id = pay.json()["id"]

    # Duplicate active transactionRef rejected -> 409
    dup_pay = await client.post(
        f"/api/v1/console/invoices/{inv_number}/payments",
        headers={"Authorization": f"Bearer {buyer_token}"},
        json={
            "method": "bank_transfer",
            "transactionRef": "KBANK-2026-998877",
            "amountMinor": 7575600,
            "transferDate": "2026-12-29",
        },
    )
    assert dup_pay.status_code == 409
    assert dup_pay.json()["code"] == "duplicate_transaction_ref"

    # 4. Maker-Checker proof: finance admin records an offline ref and cannot self-verify!
    rec = await client.post(
        f"/api/v1/admin/invoices/{inv_number}/payments/record",
        headers={"Authorization": f"Bearer {finance_token}"},
        json={
            "method": "corporate_po",
            "transactionRef": "PO-STPAUL-2026-01",
            "amountMinor": 100000,
            "transferDate": "2026-12-29",
        },
    )
    assert rec.status_code == 201
    self_verify = await client.post(
        f"/api/v1/admin/payments/{rec.json()['id']}/verify",
        headers={"Authorization": f"Bearer {finance_token}"},
        json={"decision": "rejected", "note": "Self-verify must be blocked"},
    )
    assert self_verify.status_code == 403
    assert self_verify.json()["code"] == "maker_checker_violation"

    # 5. Super admin picks app1 (th-app-01) and approves customer payment -> auto-activates!
    nodes = (
        await client.get(
            "/api/v1/admin/app-nodes?region=TH",
            headers={"Authorization": f"Bearer {super_token}"},
        )
    ).json()
    app1_id = next(n["id"] for n in nodes if n["code"] == "th-app-01")

    verify = await client.post(
        f"/api/v1/admin/payments/{payment_id}/verify",
        headers={"Authorization": f"Bearer {super_token}"},
        json={
            "decision": "settled",
            "receivedMinor": 7575600,
            "appNodeId": app1_id,
            "note": "Matched KBank statement ref KBANK-2026-998877",
        },
    )
    assert verify.status_code == 200, verify.text
    assert verify.json()["status"] == "settled"

    # 6. User accidentally opens app2 (th-app-02) -> graceful WRONG_NODE redirect to app1!
    wrong_payload = {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-02"}
    raw_w, headers_w = _signed_dp_headers(wrong_payload)
    wrong_res = await client.post("/api/v1/dp/auth/resolve", content=raw_w, headers=headers_w)
    assert wrong_res.status_code == 200
    assert wrong_res.json()["allowed"] is False
    assert wrong_res.json()["reason"] == "WRONG_NODE"
    assert wrong_res.json()["redirectUrl"] == "http://localhost:3011"

    # 7. User opens assigned app1 (th-app-01) -> gets Ed25519 capabilityToken verified offline!
    right_payload = {"email": "director@stpaul.ac.th", "appNodeCode": "th-app-01"}
    raw_r, headers_r = _signed_dp_headers(right_payload)
    ok_res = await client.post("/api/v1/dp/auth/resolve", content=raw_r, headers=headers_r)
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["allowed"] is True
    assert body["memberRole"] == "org_owner"
    claims = verify_entitlement_jwt(body["capabilityToken"])
    assert claims["workspace_id"] == ws_id
    assert claims["plan_code"] == "silver"
    assert claims["features"]["ai_classification"] is True
    assert claims["features"]["lms"] is False
    assert claims["read_only_mode"] is False

    # 8. App Workspace pushes 90% storage usage telemetry -> reflected in Console & Admin Overview
    telemetry_payload = {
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
    raw_t, headers_t = _signed_dp_headers(telemetry_payload)
    tel_res = await client.post("/api/v1/dp/telemetry/usage", content=raw_t, headers=headers_t)
    assert tel_res.status_code == 200
    assert tel_res.json()[0]["storagePct"] == 90
    assert tel_res.json()[0]["alertLevel"] == "warn_85"

    console = await client.get(
        "/api/v1/console/overview",
        headers={"Authorization": f"Bearer {buyer_token}"},
    )
    assert console.status_code == 200
    assert console.json()["usage"]["storagePct"] == 90
    assert console.json()["workspace"]["launchUrl"] == "http://localhost:3011"

    # 9. Credit note issued cleanly
    cn = await client.post(
        f"/api/v1/admin/invoices/{inv_number}/credit-notes",
        headers={"Authorization": f"Bearer {super_token}"},
        json={"amountMinor": 50000, "reason": "Goodwill onboarding credit"},
    )
    assert cn.status_code == 201
    assert cn.json()["creditNoteNumber"].startswith("CN-")


@pytest.mark.asyncio
async def test_overrides_lifecycle_sweep_gold_inquiry_and_outbox_relay(
    client: AsyncClient, db_session: AsyncSession
):
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")
    trial_user_token = await _customer_token(client, "dean@trial.edu", "Dean Trial")

    # 1. Start Bronze 14-day Trial
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {trial_user_token}"},
        json={
            "organizationName": "Chiang Mai Trial College",
            "orgType": "school",
            "countryCode": "TH",
            "fullName": "Dean Trial",
            "planCode": "bronze",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatCount": 10,
            "activationChoice": "trial",
        },
    )
    assert reg.status_code == 201
    ws_id = reg.json()["workspace"]["id"]
    assert reg.json()["subscription"]["status"] == "trialing"

    # 2. Admin grants temporary LMS feature override + +200 GB storage boost
    ov = await client.post(
        f"/api/v1/admin/workspaces/{ws_id}/overrides",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "overrideType": "feature_flag",
            "overrideKey": "lms",
            "overrideValue": {"enabled": True},
            "reason": "14-day LMS evaluation pilot",
            "expiresInDays": 7,
        },
    )
    assert ov.status_code == 201

    detail = (
        await client.get(
            f"/api/v1/admin/workspaces/{ws_id}",
            headers={"Authorization": f"Bearer {ops_token}"},
        )
    ).json()
    claims_with_ov = verify_entitlement_jwt(detail["latestEntitlement"]["capabilityToken"])
    assert claims_with_ov["features"]["lms"] is True

    # 3. Expire trial & expire override in DB -> run automated lifecycle sweep!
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

    sweep1 = await client.post(
        "/api/v1/admin/subscriptions/run-lifecycle-sweep",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert sweep1.status_code == 200
    assert sweep1.json()["trialsToGrace"] == 1
    assert sweep1.json()["expiredOverridesRecomputed"] == 1

    # Verify fresh Ed25519 JWT now enforces read_only_mode=True AND revoked expired LMS override
    detail_grace = (
        await client.get(
            f"/api/v1/admin/workspaces/{ws_id}",
            headers={"Authorization": f"Bearer {ops_token}"},
        )
    ).json()
    grace_claims = verify_entitlement_jwt(detail_grace["latestEntitlement"]["capabilityToken"])
    assert grace_claims["status"] == "grace_read_only"
    assert grace_claims["read_only_mode"] is True
    assert grace_claims["features"]["lms"] is False

    # 4. Elapsed grace window -> automatic SUSPENDED
    sub = (
        await db_session.execute(select(Subscription).where(Subscription.workspace_id == ws_id))
    ).scalar_one()
    sub.grace_ends_at = utcnow() - timedelta(minutes=1)
    await db_session.commit()

    sweep2 = await client.post(
        "/api/v1/admin/subscriptions/run-lifecycle-sweep",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert sweep2.status_code == 200
    assert sweep2.json()["graceToSuspended"] == 1

    # DP resolve now rejects suspended workspace
    dp_req = {"email": "dean@trial.edu", "appNodeCode": "th-app-02"}
    raw_s, headers_s = _signed_dp_headers(dp_req)
    dp_susp = await client.post("/api/v1/dp/auth/resolve", content=raw_s, headers=headers_s)
    assert dp_susp.json()["allowed"] is False
    assert dp_susp.json()["reason"] == "WORKSPACE_SUSPENDED"

    # 5. Outbox Relay test with signed HMAC verification & retry backoff
    delivered_requests: list[tuple[str, str, bytes, dict[str, str]]] = []
    fail_first = {"flag": True}

    def _mock_bridge_handler(request: httpx.Request) -> httpx.Response:
        if fail_first["flag"]:
            fail_first["flag"] = False
            return httpx.Response(500, text="temporary bridge restart")
        ts = request.headers["X-XecTec-Timestamp"]
        sig = request.headers["X-XecTec-Signature"]
        assert verify_bridge_signature(ts, request.content, sig)
        delivered_requests.append((request.method, str(request.url), request.content, dict(request.headers)))
        return httpx.Response(200, json={"ok": True})

    async with httpx.AsyncClient(transport=httpx.MockTransport(_mock_bridge_handler)) as mock_http:
        summary = await relay_pending_outbox_events(db_session, http_client=mock_http)
        assert summary.processed >= 3
        assert summary.failed == 1
        assert summary.delivered >= 2

    # Verify the failed event can be manually retried via Admin Outbox API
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

    # 6. Gold Enterprise Inquiry -> 1-click Admin Conversion -> Custom Invoice
    inq = await client.post(
        "/api/v1/sales/inquiries",
        json={
            "fullName": "Chancellor Malee",
            "workEmail": "chancellor@national.edu.th",
            "organizationName": "National University Thailand",
            "countryCode": "TH",
            "planCode": "gold",
            "estimatedUsers": 25,
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "notes": "5-year LMS + Public Chat rollout",
        },
    )
    assert inq.status_code == 201
    conv = await client.post(
        f"/api/v1/admin/inquiries/{inq.json()['id']}/convert",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "planCode": "gold",
            "billingCycle": "yearly",
            "currencyCode": "THB",
            "seatCount": 25,
            "customSubtotalMinor": 25000000,
            "activateImmediately": True,
            "note": "Signed 5-year institutional PO",
        },
    )
    assert conv.status_code == 200, conv.text
    assert conv.json()["workspace"]["status"] == "active"
    assert conv.json()["subscription"]["planCode"] == "gold"
    assert conv.json()["invoice"]["status"] == "paid"
