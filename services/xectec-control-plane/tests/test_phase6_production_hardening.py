"""Phase 6 Production Hardening & Security Guardrail verification suite."""

from __future__ import annotations

import json
import time

import httpx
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


async def _otp_token(client: AsyncClient, email: str, full_name: str) -> str:
    send = await client.post("/api/v1/auth/otp/send", json={"email": email})
    assert send.status_code == 200
    verify = await client.post(
        "/api/v1/auth/otp/verify",
        json={"email": email, "code": send.json()["devOtp"], "fullName": full_name},
    )
    assert verify.status_code == 200
    return verify.json()["accessToken"]


def test_production_config_blocks_insecure_defaults() -> None:
    """APP_ENV=production MUST hard-fail on dev secrets, dev OTP/MS flags, non-secure cookies, or missing Ed25519 key."""
    ok = Settings(**_valid_prod_kwargs())
    assert ok.app_env == "production"
    assert ok.cookie_secure is True

    bad_otp = _valid_prod_kwargs()
    bad_otp["auth_echo_dev_otp"] = True
    with pytest.raises(ValidationError, match="Dev OTP echo"):
        Settings(**bad_otp)

    bad_ms = _valid_prod_kwargs()
    bad_ms["auth_allow_dev_ms_simulator"] = True
    with pytest.raises(ValidationError, match="MS simulator"):
        Settings(**bad_ms)

    bad_cookie = _valid_prod_kwargs()
    bad_cookie["cookie_secure"] = False
    with pytest.raises(ValidationError, match="COOKIE_SECURE"):
        Settings(**bad_cookie)

    bad_secret = _valid_prod_kwargs()
    bad_secret["bridge_hmac_secret"] = "dev-not-safe-secret-12345678901234567890"
    with pytest.raises(ValidationError, match="bridge_hmac_secret"):
        Settings(**bad_secret)

    bad_key = _valid_prod_kwargs()
    bad_key["entitlement_signing_private_key_pem"] = ""
    with pytest.raises(ValidationError, match="ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM"):
        Settings(**bad_key)

    bad_graph = _valid_prod_kwargs()
    bad_graph["email_provider"] = "graph"
    with pytest.raises(ValidationError, match="MS_GRAPH_TENANT_ID"):
        Settings(**bad_graph)

    ok_graph = _valid_prod_kwargs()
    ok_graph.update(
        {
            "email_provider": "Graph",
            "email_from": "no-reply@xectec.in",
            "ms_graph_tenant_id": "11111111-2222-3333-4444-555555555555",
            "ms_graph_client_id": "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
            "ms_graph_client_secret": "super-secret-graph-value",
        }
    )
    cfg_graph = Settings(**ok_graph)
    assert cfg_graph.email_provider == "graph"
    assert cfg_graph.resolved_graph_sender == "no-reply@xectec.in"


@pytest.mark.asyncio
async def test_ms_graph_mailer_caches_token_retries_401_and_surfaces_errors(
    monkeypatch,
) -> None:
    """Microsoft Graph mailer caches OAuth2 token, refreshes once on 401, and returns safe errors."""
    from xectec_cp.core import mailer

    mailer.reset_graph_token_cache()
    fake_settings = Settings(
        app_env="development",
        email_provider="graph",
        ms_graph_tenant_id="tenant-123",
        ms_graph_client_id="client-456",
        ms_graph_client_secret="secret-789",
        ms_graph_sender_email="no-reply@xectec.in",
        ms_graph_save_to_sent_items=False,
    )
    monkeypatch.setattr(mailer, "get_settings", lambda: fake_settings)

    token_calls = 0
    send_calls = 0

    def _ok_handler(request: httpx.Request) -> httpx.Response:
        nonlocal token_calls, send_calls
        if "oauth2/v2.0/token" in str(request.url):
            token_calls += 1
            return httpx.Response(
                200,
                json={"access_token": f"tok-{token_calls}", "expires_in": 3600},
            )
        assert request.url.path == "/v1.0/users/no-reply@xectec.in/sendMail"
        send_calls += 1
        body = json.loads(request.content.decode("utf-8"))
        assert body["saveToSentItems"] is False
        assert body["message"]["toRecipients"][0]["emailAddress"]["address"] == "user@xectec.in"
        # First send returns 401 to verify automatic single token refresh + retry
        if send_calls == 2:
            assert request.headers["Authorization"] == "Bearer tok-1"
            return httpx.Response(
                401,
                json={"error": {"code": "InvalidAuthenticationToken", "message": "expired"}},
            )
        return httpx.Response(202)

    client = httpx.AsyncClient(transport=httpx.MockTransport(_ok_handler))
    try:
        ok1, err1 = await mailer._send_email_graph(
            to_email="user@xectec.in",
            subject="Code",
            text_body="123456",
            html_body="<p>123456</p>",
            http_client=client,
        )
        assert ok1 is True and err1 is None
        assert token_calls == 1 and send_calls == 1

        # Second call triggers 401 -> refreshes token -> retries and succeeds
        ok2, err2 = await mailer._send_email_graph(
            to_email="user@xectec.in",
            subject="Code",
            text_body="654321",
            html_body="<p>654321</p>",
            http_client=client,
        )
        assert ok2 is True and err2 is None
        assert token_calls == 2 and send_calls == 3
    finally:
        await client.aclose()
        mailer.reset_graph_token_cache()

    def _err_handler(request: httpx.Request) -> httpx.Response:
        if "oauth2/v2.0/token" in str(request.url):
            return httpx.Response(200, json={"access_token": "tok-err", "expires_in": 3600})
        return httpx.Response(
            403,
            json={
                "error": {
                    "code": "ErrorAccessDenied",
                    "message": "Access is denied. Check Mail.Send permission.",
                }
            },
        )

    err_client = httpx.AsyncClient(transport=httpx.MockTransport(_err_handler))
    try:
        ok3, err3 = await mailer._send_email_graph(
            to_email="user@xectec.in",
            subject="Code",
            text_body="111111",
            http_client=err_client,
        )
        assert ok3 is False
        assert err3 is not None and "ErrorAccessDenied" in err3
    finally:
        await err_client.aclose()
        mailer.reset_graph_token_cache()


@pytest.mark.asyncio
async def test_otp_send_returns_502_and_skips_challenge_on_email_failure(
    client: AsyncClient, db_session, monkeypatch
) -> None:
    """When email delivery fails, /auth/otp/send MUST return 502 and NOT persist an undelivered OTP."""
    from sqlalchemy import select

    from xectec_cp.modules.identity import service as identity_service
    from xectec_cp.modules.identity.models import OtpChallenge

    async def _fail_email(**_kwargs):
        return False, "Microsoft Graph sendMail error (403): ErrorAccessDenied"

    monkeypatch.setattr(identity_service, "send_otp_email", _fail_email)

    res = await client.post(
        "/api/v1/auth/otp/send", json={"email": "broken.mail@xectec.in"}
    )
    assert res.status_code == 502
    body = res.json()
    assert body["code"] == "email_delivery_failed"
    assert "secret" not in res.text.lower()
    assert "ErrorAccessDenied" not in res.text

    rows = (
        await db_session.execute(
            select(OtpChallenge).where(OtpChallenge.email == "broken.mail@xectec.in")
        )
    ).scalars().all()
    assert rows == []


async def test_dp_hmac_rejects_missing_tampered_and_expired_signatures(
    client: AsyncClient,
) -> None:
    """Data Plane /dp/auth/resolve MUST enforce HMAC signature presence, validity, and 5-minute replay window."""
    payload = json.dumps({"email": "anyone@school.ac.th", "appNodeCode": "th-app-01"}).encode(
        "utf-8"
    )

    r_missing = await client.post(
        "/api/v1/dp/auth/resolve",
        content=payload,
        headers={"Content-Type": "application/json"},
    )
    assert r_missing.status_code == 401
    assert r_missing.json()["code"] == "bridge_signature_missing"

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
async def test_individual_registration_queues_cleanly_and_provisions_on_admin_trial(
    client: AsyncClient,
) -> None:
    """Individual users submit only basic fields (no Org Name), queue for Admin, and launch locally once Admin starts trial."""
    token = await _otp_token(client, "solo.creator@gmail.com", "Niran Solo")
    admin_login = await client.post(
        "/api/v1/admin/auth/login",
        json={"email": "ops@xectec.app", "password": "XecTecOps!2026"},
    )
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['accessToken']}"}

    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "accountType": "individual",
            "countryCode": "TH",
            "fullName": "Niran Solo",
            "phone": "+66 80 111 2222",
            "termsAccepted": True,
        },
    )
    assert reg.status_code == 201, reg.text
    body = reg.json()
    assert body["workspace"]["orgType"] == "individual"
    assert body["workspace"]["status"] == "queued_registration"
    assert body["workspace"]["seatLimit"] == 1
    assert body["workspace"]["launchUrl"] is None
    assert body["invoice"] is None

    # Organization registration without organizationName MUST fail with 422
    org_token = await _otp_token(client, "no.org@gmail.com", "No Org")
    bad_biz = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {org_token}"},
        json={
            "accountType": "organization",
            "countryCode": "TH",
            "fullName": "No Org",
            "phone": "+66 80 111 3333",
            "termsAccepted": True,
        },
    )
    assert bad_biz.status_code == 422
    assert bad_biz.json()["code"] == "organization_name_required"

    # India personal user assigned to in-app-01 (http://localhost:3011) signing in on
    # local :3011 (th-app-01, same http://localhost:3011 host) MUST succeed without WRONG_NODE loop!
    in_token = await _otp_token(client, "gokul.india@gmail.com", "Gokul")
    in_reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {in_token}"},
        json={
            "accountType": "individual",
            "countryCode": "IN",
            "fullName": "Gokul",
            "phone": "+91 9876500001",
            "termsAccepted": True,
        },
    )
    assert in_reg.status_code == 201
    in_ws_id = in_reg.json()["workspace"]["id"]

    start_in = await client.post(
        f"/api/v1/admin/customers/{in_ws_id}/start-trial",
        headers=admin_headers,
        json={
            "phoneVerified": True,
            "planCode": "individual",
            "billingCycle": "monthly",
            "currencyCode": "INR",
            "seatLimit": 1,
            "trialDays": 14,
        },
    )
    assert start_in.status_code == 200
    assert start_in.json()["customer"]["workspace"]["appNodeCode"] == "in-app-01"
    assert start_in.json()["appUrl"] == "http://localhost:3011"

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
async def test_admin_queue_manual_invoice_status_and_live_api_activity(
    client: AsyncClient,
) -> None:
    """Admin sees queued registrations, manual pending invoices, and redacted live API activity."""
    token = await _otp_token(client, "finance.buyer@siamcorp.co.th", "Narin Buyer")
    reg = await client.post(
        "/api/v1/onboarding/register",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "accountType": "organization",
            "organizationName": "Siam Corp Ltd",
            "countryCode": "TH",
            "fullName": "Narin Buyer",
            "phone": "+66 2 555 9000",
            "termsAccepted": True,
            "requestedPlanCode": "silver",
        },
    )
    assert reg.status_code == 201, reg.text
    ws_id = reg.json()["workspace"]["id"]

    admin_login = await client.post(
        "/api/v1/admin/auth/login",
        json={"email": "super@xectec.app", "password": "XecTecAdmin!2026"},
    )
    assert admin_login.status_code == 200, admin_login.text
    admin_headers = {"Authorization": f"Bearer {admin_login.json()['accessToken']}"}

    # Queued customer appears in Customers & Plans with clear status stage
    ws_res = await client.get("/api/v1/admin/customers", headers=admin_headers)
    assert ws_res.status_code == 200
    ws_item = next(
        (w for w in ws_res.json() if w["workspace"]["id"] == ws_id),
        None,
    )
    assert ws_item is not None
    assert ws_item["statusStage"] == "queued_registration"

    # Manual pending invoice appears in Payments & Invoices
    inv_res = await client.post(
        "/api/v1/admin/invoices/manual",
        headers=admin_headers,
        data={
            "workspaceId": ws_id,
            "invoiceNumber": "SIAM-2026-01",
            "planCode": "silver",
            "billingCycle": "monthly",
            "seatCount": "8",
            "currencyCode": "THB",
            "subtotalMinor": "552000",
            "taxName": "VAT",
            "taxRateBps": "700",
            "taxMinor": "38640",
            "totalMinor": "590640",
            "paymentMethod": "bank_transfer",
        },
    )
    assert inv_res.status_code == 201

    invs_res = await client.get("/api/v1/admin/invoices?status=pending", headers=admin_headers)
    assert invs_res.status_code == 200
    inv_item = next(
        (i for i in invs_res.json() if i["invoiceNumber"] == "SIAM-2026-01"), None
    )
    assert inv_item is not None
    assert inv_item["statusStage"] == "pending"

    # Live API activity captured calls without leaking passwords
    act_res = await client.get("/api/v1/admin/api-activity", headers=admin_headers)
    assert act_res.status_code == 200
    entries = act_res.json()["items"]
    paths = [e["path"] for e in entries]
    assert "/api/v1/onboarding/register" in paths
    assert "/api/v1/admin/auth/login" in paths
    assert "/api/v1/admin/api-activity" not in paths
    assert "XecTecAdmin!2026" not in json.dumps(entries)


@pytest.mark.asyncio
async def test_outbox_after_commit_wakes_worker_on_admin_start_trial(
    client: AsyncClient, db_session
) -> None:
    """Starting a Free Trial triggers after_commit wake hook and relays provision, user sync, and entitlement webhooks."""
    from xectec_cp.modules.workspace_bridge import service as bridge_service

    woke_count = 0
    original_notify = bridge_service.notify_outbox_ready

    def _spy_notify() -> None:
        nonlocal woke_count
        woke_count += 1
        original_notify()

    bridge_service.notify_outbox_ready = _spy_notify
    try:
        token = await _otp_token(client, "webhook.check@gmail.com", "Webhook Tester")
        reg = await client.post(
            "/api/v1/onboarding/register",
            headers={"Authorization": f"Bearer {token}"},
            json={
                "accountType": "individual",
                "countryCode": "TH",
                "fullName": "Webhook Tester",
                "phone": "+66 80 999 8888",
                "termsAccepted": True,
            },
        )
        assert reg.status_code == 201, reg.text
        ws_id = reg.json()["workspace"]["id"]
        # Queued registration should NOT trigger provisioning yet!
        assert woke_count == 0

        admin_login = await client.post(
            "/api/v1/admin/auth/login",
            json={"email": "ops@xectec.app", "password": "XecTecOps!2026"},
        )
        admin_headers = {"Authorization": f"Bearer {admin_login.json()['accessToken']}"}

        start = await client.post(
            f"/api/v1/admin/customers/{ws_id}/start-trial",
            headers=admin_headers,
            json={
                "phoneVerified": True,
                "planCode": "individual",
                "billingCycle": "monthly",
                "currencyCode": "THB",
                "seatLimit": 1,
                "trialDays": 14,
            },
        )
        assert start.status_code == 200, start.text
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
    assert event_types.index("workspace.provision") < event_types.index("entitlement.updated")
