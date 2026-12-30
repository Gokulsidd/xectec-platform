from __future__ import annotations

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.modules.app_nodes.service import select_least_loaded_node


async def _admin_token(client: AsyncClient, email: str, password: str) -> str:
    res = await client.post(
        "/api/v1/admin/auth/login",
        json={"email": email, "password": password},
    )
    assert res.status_code == 200, res.text
    return res.json()["accessToken"]


@pytest.mark.asyncio
async def test_health_and_request_id_header(client: AsyncClient):
    res = await client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "xectec-control-plane"
    assert "X-Request-ID" in res.headers

    alias = await client.get("/api/v1/health")
    assert alias.status_code == 200
    assert alias.json()["status"] == "ok"


@pytest.mark.asyncio
async def test_public_catalog_multi_currency_and_quote_preview(client: AsyncClient):
    # Default THB catalog matches xectec-web exact plan tiers & matrix
    res_thb = await client.get("/api/v1/public/catalog?currency=THB")
    assert res_thb.status_code == 200
    data_thb = res_thb.json()
    assert data_thb["currency"]["code"] == "THB"
    assert data_thb["tax"]["rateBps"] == 700
    assert [p["id"] for p in data_thb["plans"]] == ["individual", "bronze", "silver", "gold"]
    assert all(p["trialDays"] > 0 for p in data_thb["plans"])
    assert all(p["cta"]["action"] == "signup" for p in data_thb["plans"])
    silver_thb = next(p for p in data_thb["plans"] if p["id"] == "silver")
    assert silver_thb["priceDisplay"]["yearly"] == 590
    assert silver_thb["features"]["ai_classification"] is True
    assert silver_thb["features"]["lms"] is False

    # Switch to INR & USD from DB price book
    res_inr = await client.get("/api/v1/public/catalog?currency=INR")
    assert res_inr.status_code == 200
    assert res_inr.json()["currency"]["code"] == "INR"
    assert res_inr.json()["tax"]["rateBps"] == 1800

    res_usd = await client.get("/api/v1/public/catalog?currency=USD")
    assert res_usd.status_code == 200
    assert res_usd.json()["currency"]["symbol"] == "$"

    # Integer minor-unit quote calculation (Silver, 10 users, yearly, THB + 7% VAT)
    quote = await client.get(
        "/api/v1/public/catalog/quote-preview?plan=silver&cycle=yearly&seats=10&currency=THB"
    )
    assert quote.status_code == 200
    q = quote.json()
    assert q["unitPriceMinor"] == 59000
    assert q["subtotalMinor"] == 59000 * 10 * 12  # 7,080,000 satang (฿70,800)
    assert q["taxMinor"] == 495600                # 7% VAT = ฿4,956
    assert q["totalMinor"] == 7575600

    # Seat lower bound returns RFC 9457 ProblemDetails
    bad_quote = await client.get(
        "/api/v1/public/catalog/quote-preview?plan=bronze&cycle=yearly&seats=3&currency=THB"
    )
    assert bad_quote.status_code == 422
    assert bad_quote.headers["content-type"].startswith("application/problem+json")
    assert bad_quote.json()["code"] == "seats_below_minimum"


@pytest.mark.asyncio
async def test_customer_otp_refresh_rotation_and_ms_linking(client: AsyncClient):
    # 1. Send OTP
    send_res = await client.post(
        "/api/v1/auth/otp/send", json={"email": "principal@school.ac.th"}
    )
    assert send_res.status_code == 200
    dev_otp = send_res.json()["devOtp"]
    assert len(dev_otp) == 6

    # 2. Verify OTP -> issues HttpOnly cookies + access token
    verify_res = await client.post(
        "/api/v1/auth/otp/verify",
        json={
            "email": "principal@school.ac.th",
            "code": dev_otp,
            "fullName": "Dr. Somchai",
        },
    )
    assert verify_res.status_code == 200
    token = verify_res.json()["accessToken"]
    assert verify_res.json()["user"]["isEmailVerified"] is True
    first_refresh_cookie = verify_res.cookies.get("xt_portal_refresh")
    assert first_refresh_cookie

    # 3. Link Microsoft /common identity permanently (ms_oid + ms_tid)
    ms_res = await client.post(
        "/api/v1/auth/microsoft/verify",
        json={
            "email": "principal@school.ac.th",
            "fullName": "Dr. Somchai",
            "msOid": "ms-oid-0001-school",
            "msTid": "ms-tid-0001-school",
        },
    )
    assert ms_res.status_code == 200
    assert ms_res.json()["user"]["isMsVerified"] is True
    assert ms_res.json()["user"]["msOid"] == "ms-oid-0001-school"

    # 4. Customer token MUST NOT access admin routes (strict audience isolation)
    forbidden_admin = await client.get(
        "/api/v1/admin/app-nodes",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert forbidden_admin.status_code == 401
    assert forbidden_admin.json()["code"] == "admin_token_invalid"

    # 5. Refresh rotation & replay protection
    client.cookies.set("xt_portal_refresh", first_refresh_cookie)
    rot1 = await client.post("/api/v1/auth/refresh")
    assert rot1.status_code == 200
    second_refresh_cookie = rot1.cookies.get("xt_portal_refresh")
    assert second_refresh_cookie and second_refresh_cookie != first_refresh_cookie

    # Reusing first (already rotated) refresh token triggers family revocation!
    client.cookies.set("xt_portal_refresh", first_refresh_cookie)
    replay = await client.post("/api/v1/auth/refresh")
    assert replay.status_code == 401
    assert replay.json()["code"] == "refresh_reused"


@pytest.mark.asyncio
async def test_app_nodes_capacity_optimistic_lock_and_idempotency(
    client: AsyncClient, db_session: AsyncSession
):
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")
    readonly_token = await _admin_token(
        client, "support@xectec.app", "XecTecSupport!2026"
    )

    # List nodes -> th-app-02 (4/50) is recommended over th-app-01 (12/50)
    list_res = await client.get(
        "/api/v1/admin/app-nodes?region=TH",
        headers={"Authorization": f"Bearer {ops_token}"},
    )
    assert list_res.status_code == 200
    nodes = list_res.json()
    assert len(nodes) == 2
    rec = next(n for n in nodes if n["isRecommended"])
    assert rec["code"] == "th-app-02"

    # Least-loaded helper picks th-app-02
    best = await select_least_loaded_node(db_session, region_code="TH")
    assert best.code == "th-app-02"

    # Read-only staff cannot create nodes (RBAC 403)
    denied = await client.post(
        "/api/v1/admin/app-nodes",
        headers={"Authorization": f"Bearer {readonly_token}"},
        json={
            "code": "th-app-03",
            "displayName": "Thailand Node 3",
            "regionCode": "TH",
            "launchUrl": "https://app3.onedrive.in/thai",
            "bridgeApiUrl": "http://localhost:3013",
        },
    )
    assert denied.status_code == 403

    # Create node with Idempotency-Key -> replay returns exact cached response
    create_payload = {
        "code": "th-app-03",
        "displayName": "Thailand Node 3 (app3)",
        "regionCode": "TH",
        "launchUrl": "https://app3.onedrive.in/thai",
        "bridgeApiUrl": "http://localhost:3013",
        "maxTenants": 60,
    }
    idem_headers = {
        "Authorization": f"Bearer {ops_token}",
        "Idempotency-Key": "create-node-th-app-03-key",
    }
    c1 = await client.post(
        "/api/v1/admin/app-nodes", headers=idem_headers, json=create_payload
    )
    assert c1.status_code == 201
    c2 = await client.post(
        "/api/v1/admin/app-nodes", headers=idem_headers, json=create_payload
    )
    assert c2.status_code == 201
    assert c1.json()["id"] == c2.json()["id"]

    # Optimistic locking on PATCH
    node_id = c1.json()["id"]
    upd = await client.patch(
        f"/api/v1/admin/app-nodes/{node_id}",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "expectedVersion": 1,
            "status": "draining",
            "reason": "Scheduled capacity rebalance",
        },
    )
    assert upd.status_code == 200
    assert upd.json()["version"] == 2
    assert upd.json()["status"] == "draining"

    stale = await client.patch(
        f"/api/v1/admin/app-nodes/{node_id}",
        headers={"Authorization": f"Bearer {ops_token}"},
        json={
            "expectedVersion": 1,
            "status": "active",
            "reason": "Stale client attempt",
        },
    )
    assert stale.status_code == 409
    assert stale.json()["code"] == "version_conflict"


@pytest.mark.asyncio
async def test_db_versioned_plan_publish_and_audit_trail(client: AsyncClient):
    super_token = await _admin_token(client, "super@xectec.app", "XecTecAdmin!2026")
    ops_token = await _admin_token(client, "ops@xectec.app", "XecTecOps!2026")

    publish_body = {
        "name": "Silver",
        "badge": "Recommended",
        "tagline": "Updated 2027 Silver institutional tier.",
        "priceMode": "per_user",
        "unitLabel": "/user/mo",
        "savingsBadge": "Save 15%",
        "billingNote": "Minimum 7 users · 3-year minimum term",
        "minUsers": 7,
        "maxUsers": None,
        "seatLabel": "Minimum 7 users",
        "storageLabel": "1.5 TB",
        "storageQuotaBytes": 1536 * 1024**3,
        "termNote": "3 years minimum",
        "minTermMonths": 36,
        "trialDays": 0,
        "popular": True,
        "ctaLabel": "Get started",
        "ctaAction": "signup",
        "highlightsHeading": "Everything in Bronze, plus:",
        "highlights": ["1.5 TB storage*", "AI Document Classification"],
        "features": {
            "workspace_core": True,
            "workspace_advanced": True,
            "ocr_keyword_search": True,
            "document_chat": True,
            "reporting": True,
            "ai_classification": True,
            "school_integrations": True,
            "lms": False,
            "public_chat": False,
        },
        "prices": [
            {"currencyCode": "THB", "monthlyMinor": 75000, "yearlyMinor": 64000},
            {"currencyCode": "INR", "monthlyMinor": 179900, "yearlyMinor": 154900},
            {"currencyCode": "USD", "monthlyMinor": 2300, "yearlyMinor": 1900},
        ],
        "reason": "Annual 2027 catalog storage upgrade",
    }

    # Ops admin cannot publish catalog versions (super_admin only)
    denied = await client.post(
        "/api/v1/admin/catalog/plans/silver/versions",
        headers={"Authorization": f"Bearer {ops_token}"},
        json=publish_body,
    )
    assert denied.status_code == 403

    # Super admin publishes v2 -> immediately reflected in public catalog without touching disk
    pub = await client.post(
        "/api/v1/admin/catalog/plans/silver/versions",
        headers={
            "Authorization": f"Bearer {super_token}",
            "Idempotency-Key": "publish-silver-v2-key",
        },
        json=publish_body,
    )
    assert pub.status_code == 201
    assert pub.json()["versionNumber"] == 2

    public = await client.get("/api/v1/public/catalog?currency=THB")
    silver = next(p for p in public.json()["plans"] if p["id"] == "silver")
    assert silver["versionNumber"] == 2
    assert silver["priceDisplay"]["yearly"] == 640
    assert silver["storage"] == "1.5 TB"

    # Audit log recorded before/after diff + mandatory reason
    audits = await client.get(
        "/api/v1/admin/audit-logs?action=catalog.plan_version_published",
        headers={"Authorization": f"Bearer {super_token}"},
    )
    assert audits.status_code == 200
    assert audits.json()["total"] == 1
    entry = audits.json()["items"][0]
    assert entry["reason"] == "Annual 2027 catalog storage upgrade"
    assert entry["beforeJson"]["versionNumber"] == 1
    assert entry["afterJson"]["versionNumber"] == 2
