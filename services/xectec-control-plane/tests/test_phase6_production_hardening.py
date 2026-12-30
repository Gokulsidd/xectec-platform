"""Phase 6 Production Hardening & Security Guardrail verification suite."""

from __future__ import annotations

import json
import time

import pytest
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from httpx import AsyncClient
from pydantic import ValidationError

from xectec_cp.core.config import Settings
from xectec_cp.core.security import sign_bridge_payload


def _generate_ed25519_pem() -> str:
    key = Ed25519PrivateKey.generate()
    return (
        key.private_bytes(
            encoding=serialization.Encoding.PEM,
            format=serialization.PrivateFormat.PKCS8,
            encryption_algorithm=serialization.NoEncryption(),
        )
        .decode("utf-8")
        .strip()
        .replace("\n", "\\n")
    )


def _valid_prod_kwargs() -> dict[str, object]:
    return {
        "app_env": "production",
        "auth_echo_dev_otp": False,
        "auth_allow_dev_ms_simulator": False,
        "cookie_secure": True,
        "jwt_customer_secret": "a" * 64,
        "jwt_admin_secret": "b" * 64,
        "otp_hmac_secret": "c" * 64,
        "bridge_hmac_secret": "d" * 64,
        "entitlement_signing_private_key_pem": _generate_ed25519_pem(),
    }


def test_production_config_blocks_insecure_defaults() -> None:
    """APP_ENV=production MUST hard-fail on dev secrets, dev OTP/MS flags, non-secure cookies, or missing Ed25519 key."""
    # 1. Valid production config succeeds
    ok = Settings(**_valid_prod_kwargs())
    assert ok.app_env == "production"
    assert ok.cookie_secure is True

    # 2. Dev OTP echo blocked
    bad_otp = _valid_prod_kwargs()
    bad_otp["auth_echo_dev_otp"] = True
    with pytest.raises(ValidationError, match="Dev OTP echo"):
        Settings(**bad_otp)

    # 3. Dev MS simulator blocked
    bad_ms = _valid_prod_kwargs()
    bad_ms["auth_allow_dev_ms_simulator"] = True
    with pytest.raises(ValidationError, match="MS simulator"):
        Settings(**bad_ms)

    # 4. Insecure cookie blocked
    bad_cookie = _valid_prod_kwargs()
    bad_cookie["cookie_secure"] = False
    with pytest.raises(ValidationError, match="COOKIE_SECURE"):
        Settings(**bad_cookie)

    # 5. Dev/weak secret blocked
    bad_secret = _valid_prod_kwargs()
    bad_secret["bridge_hmac_secret"] = "dev-not-safe-secret-12345678901234567890"
    with pytest.raises(ValidationError, match="bridge_hmac_secret"):
        Settings(**bad_secret)

    # 6. Missing Ed25519 PEM blocked
    bad_key = _valid_prod_kwargs()
    bad_key["entitlement_signing_private_key_pem"] = ""
    with pytest.raises(ValidationError, match="ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM"):
        Settings(**bad_key)


async def test_dp_hmac_rejects_missing_tampered_and_expired_signatures(
    client: AsyncClient,
) -> None:
    """Data Plane /dp/auth/resolve MUST enforce HMAC signature presence, validity, and 5-minute replay window."""
    payload = json.dumps({"email": "anyone@school.ac.th", "appNodeCode": "th-app-01"}).encode(
        "utf-8"
    )

    # 1. Missing headers -> 401
    r_missing = await client.post(
        "/api/v1/dp/auth/resolve",
        content=payload,
        headers={"Content-Type": "application/json"},
    )
    assert r_missing.status_code == 401
    assert r_missing.json()["code"] == "bridge_signature_missing"

    # 2. Expired timestamp (> 5 min ago) -> 401
    old_ts = str(int(time.time()) - 600)
    old_sig = sign_bridge_payload(old_ts, payload)
    r_expired = await client.post(
        "/api/v1/dp/auth/resolve",
        content=payload,
        headers={
            "Content-Type": "application/json",
            "X-XecTec-Timestamp": old_ts,
            "X-XecTec-Signature": old_sig,
        },
    )
    assert r_expired.status_code == 401
    assert r_expired.json()["code"] == "bridge_timestamp_expired"

    # 3. Tampered payload with valid timestamp -> 401
    now_ts = str(int(time.time()))
    sig_for_original = sign_bridge_payload(now_ts, payload)
    tampered = json.dumps({"email": "admin@school.ac.th", "appNodeCode": "th-app-01"}).encode(
        "utf-8"
    )
    r_tampered = await client.post(
        "/api/v1/dp/auth/resolve",
        content=tampered,
        headers={
            "Content-Type": "application/json",
            "X-XecTec-Timestamp": now_ts,
            "X-XecTec-Signature": sig_for_original,
        },
    )
    assert r_tampered.status_code == 401
    assert r_tampered.json()["code"] == "bridge_signature_invalid"


@pytest.mark.asyncio
async def test_individual_registration_requires_no_org_or_invoice_and_launches_locally(
    client: AsyncClient,
) -> None:
    """Individual users register directly without Organization Name, Tax ID, or Invoice."""
    ms_res = await client.post(
        "/api/v1/auth/microsoft/verify",
        json={
            "email": "solo.creator@gmail.com",
            "fullName": "Niran Solo",
            "msOid": "oid-solo-creator",
            "msTid": "9188040d-6c67-4c5b-b112-36a304b66dad",
        },
    )
    assert ms_res.status_code == 200
    token = ms_res.json()["accessToken"]

    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "orgType": "individual",
            "countryCode": "TH",
            "fullName": "Niran Solo",
            "planCode": "free",
        },
    )
    assert reg.status_code == 201, reg.text
    body = reg.json()
    assert body["workspace"]["orgType"] == "individual"
    assert body["workspace"]["organizationName"] == "Niran Solo's Personal Workspace"
    assert body["workspace"]["status"] == "active"
    assert body["workspace"]["seatLimit"] == 1
    assert body["workspace"]["launchUrl"] == "http://localhost:3012"
    assert body["invoice"] is None
    assert body["paymentInstructions"] is None

    # Business registration without organizationName MUST still fail with 422
    bad_biz = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "orgType": "business",
            "countryCode": "TH",
            "fullName": "Niran Solo",
            "planCode": "free",
        },
    )
    assert bad_biz.status_code == 422
    assert bad_biz.json()["code"] == "organization_name_required"

    # India personal user assigned to in-app-01 (http://localhost:3011) signing in on
    # local :3011 (th-app-01, same http://localhost:3011 host) MUST succeed without WRONG_NODE loop!
    in_ms = await client.post(
        "/api/v1/auth/microsoft/verify",
        json={
            "email": "gokul.india@gmail.com",
            "fullName": "Gokul",
            "msOid": "oid-gokul-india",
            "msTid": "9188040d-6c67-4c5b-b112-36a304b66dad",
        },
    )
    in_reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {in_ms.json()['accessToken']}"},
        json={
            "orgType": "individual",
            "countryCode": "IN",
            "fullName": "Gokul",
            "planCode": "free",
        },
    )
    assert in_reg.status_code == 201
    assert in_reg.json()["workspace"]["appNodeCode"] == "in-app-01"
    assert in_reg.json()["workspace"]["launchUrl"] == "http://localhost:3011"

    dp_body = json.dumps(
        {"email": "gokul.india@gmail.com", "appNodeCode": "th-app-01"}
    ).encode("utf-8")
    ts = str(int(time.time()))
    sig = sign_bridge_payload(ts, dp_body)
    dp_res = await client.post(
        "/api/v1/dp/auth/resolve",
        content=dp_body,
        headers={
            "Content-Type": "application/json",
            "X-XecTec-Timestamp": ts,
            "X-XecTec-Signature": sig,
        },
    )
    assert dp_res.status_code == 200
    assert dp_res.json()["allowed"] is True
    assert dp_res.json()["assignedNodeCode"] == "in-app-01"


@pytest.mark.asyncio
async def test_admin_invoices_status_reasons_and_live_api_activity(
    client: AsyncClient,
) -> None:
    """Admin sees why pending invoices/workspaces are waiting AND sees live redacted API activity."""
    # 1. Register a Silver business workspace (generates open invoice with 0 payments)
    ms_res = await client.post(
        "/api/v1/auth/microsoft/verify",
        json={
            "email": "finance.buyer@siamcorp.co.th",
            "fullName": "Narin Buyer",
            "msOid": "oid-narin-buyer",
            "msTid": "tid-siamcorp",
        },
    )
    assert ms_res.status_code == 200
    token = ms_res.json()["accessToken"]

    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "orgType": "business",
            "organizationName": "Siam Corp Ltd",
            "countryCode": "TH",
            "fullName": "Narin Buyer",
            "planCode": "silver",
            "billingCycle": "monthly",
            "currencyCode": "THB",
            "seatCount": 8,
        },
    )
    assert reg.status_code == 201, reg.text
    inv_num = reg.json()["invoice"]["invoiceNumber"]

    # 2. Sign in as Super Admin
    admin_login = await client.post(
        "/api/v1/admin/auth/login",
        json={"email": "super@xectec.app", "password": "XecTecAdmin!2026"},
    )
    assert admin_login.status_code == 200, admin_login.text
    admin_token = admin_login.json()["accessToken"]
    admin_headers = {"Authorization": f"Bearer {admin_token}"}

    # 3. Verify GET /api/v1/admin/invoices explains why the invoice is pending
    invs_res = await client.get("/api/v1/admin/invoices", headers=admin_headers)
    assert invs_res.status_code == 200
    inv_item = next(
        (i for i in invs_res.json() if i["invoiceNumber"] == inv_num), None
    )
    assert inv_item is not None
    assert inv_item["statusStage"] == "awaiting_customer"
    assert "waiting for customer" in inv_item["statusReason"].lower()

    # 4. Verify GET /api/v1/admin/workspaces explains why workspace is pending_payment
    ws_res = await client.get("/api/v1/admin/workspaces", headers=admin_headers)
    assert ws_res.status_code == 200
    ws_item = next(
        (
            w
            for w in ws_res.json()
            if w["workspace"]["organizationName"] == "Siam Corp Ltd"
        ),
        None,
    )
    assert ws_item is not None
    assert ws_item["statusStage"] == "invoice_sent"
    assert inv_num in ws_item["statusDetail"]
    assert "waiting for customer" in ws_item["statusDetail"].lower()

    # 5. Verify GET /api/v1/admin/api-activity captured onboarding & auth calls cleanly
    act_res = await client.get("/api/v1/admin/api-activity", headers=admin_headers)
    assert act_res.status_code == 200
    entries = act_res.json()["items"]
    assert len(entries) >= 3
    paths = [e["path"] for e in entries]
    assert "/api/v1/onboarding/register" in paths
    assert "/api/v1/auth/microsoft/verify" in paths
    assert "/api/v1/admin/auth/login" in paths
    # Never record self-polling or leak secrets
    assert "/api/v1/admin/api-activity" not in paths
    assert "XecTecAdmin!2026" not in json.dumps(entries)


@pytest.mark.asyncio
async def test_outbox_after_commit_wakes_worker_and_relays_all_three_webhooks(
    client: AsyncClient, db_session
) -> None:
    """Registering a Free workspace triggers after_commit wake hook and relays provision, user sync, and entitlement webhooks."""
    import httpx

    from xectec_cp.modules.workspace_bridge import service as bridge_service

    woke_count = 0
    original_notify = bridge_service.notify_outbox_ready

    def _spy_notify() -> None:
        nonlocal woke_count
        woke_count += 1
        original_notify()

    bridge_service.notify_outbox_ready = _spy_notify
    try:
        ms_res = await client.post(
            "/api/v1/auth/microsoft/verify",
            json={
                "email": "webhook.check@gmail.com",
                "fullName": "Webhook Tester",
                "msOid": "oid-webhook-tester",
                "msTid": "9188040d-6c67-4c5b-b112-36a304b66dad",
            },
        )
        assert ms_res.status_code == 200
        token = ms_res.json()["accessToken"]

        reg = await client.post(
            "/api/v1/onboarding/register",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "orgType": "individual",
                "countryCode": "TH",
                "fullName": "Webhook Tester",
                "planCode": "free",
            },
        )
        assert reg.status_code == 201, reg.text
        assert woke_count >= 1
    finally:
        bridge_service.notify_outbox_ready = original_notify

    received: list[tuple[str, str, str]] = []

    def _mock_handler(request: httpx.Request) -> httpx.Response:
        received.append(
            (
                request.method,
                request.url.path,
                request.headers.get("X-XecTec-Event", ""),
            )
        )
        assert request.headers.get("X-XecTec-Signature")
        assert request.headers.get("X-XecTec-Timestamp")
        return httpx.Response(200, json={"status": "ok"})

    mock_client = httpx.AsyncClient(transport=httpx.MockTransport(_mock_handler))
    try:
        summary = await bridge_service.relay_pending_outbox_events(
            db_session, http_client=mock_client
        )
    finally:
        await mock_client.aclose()

    assert summary.delivered >= 3
    event_types = [e[2] for e in received]
    assert "workspace.provision" in event_types
    assert "user.synced" in event_types
    assert "entitlement.updated" in event_types
    # Provision MUST be delivered before entitlement snapshot
    assert event_types.index("workspace.provision") < event_types.index("entitlement.updated")


