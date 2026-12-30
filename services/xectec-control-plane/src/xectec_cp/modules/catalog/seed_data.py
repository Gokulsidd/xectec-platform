"""Idempotent Phase 1 seed data anchored strictly to Features List V1.0.xlsx."""

from __future__ import annotations

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from xectec_cp.core.config import get_settings
from xectec_cp.core.security import hash_password
from xectec_cp.modules.app_nodes.models import AppNode, AppNodeStatus
from xectec_cp.modules.catalog.models import (
    CatalogPresentation,
    Plan,
    PlanPrice,
    PlanVersion,
    TaxRule,
)
from xectec_cp.modules.identity.models import AdminRole, AdminUser

GB = 1024**3
TB = 1024**4

SEED_PLANS = [
    {
        "code": "free",
        "display_order": 1,
        "name": "Free",
        "badge": None,
        "accent": "free",
        "tagline": "For individuals and tiny pilots testing core document workflows.",
        "price_mode": "free",
        "free_label": "Always free",
        "price_prefix": None,
        "unit_label": "/user/mo",
        "savings_badge": None,
        "billing_note": "Up to 2 users · No credit card required",
        "min_users": 1,
        "max_users": 2,
        "seat_label": "Up to 2 users",
        "storage_label": "100 GB",
        "storage_quota_bytes": 100 * GB,
        "term_note": "Restricted (2 users)",
        "min_term_months": 0,
        "trial_days": 0,
        "popular": False,
        "cta_label": "Get started",
        "cta_action": "signup",
        "highlights_heading": "Includes:",
        "highlights": [
            "100 GB workspace storage*",
            "Up to 2 users with folder security",
            "Upload, preview, edit & organize files",
            "Metadata file search (name & date)",
            "Email download, open & reply",
        ],
        "features": {
            "workspace_core": True,
            "workspace_advanced": False,
            "ocr_keyword_search": False,
            "document_chat": False,
            "reporting": False,
            "ai_classification": False,
            "school_integrations": False,
            "lms": False,
            "public_chat": False,
        },
        "prices": {
            "THB": (0, 0),
            "INR": (0, 0),
            "USD": (0, 0),
        },
    },
    {
        "code": "bronze",
        "display_order": 2,
        "name": "Bronze",
        "badge": None,
        "accent": "bronze",
        "tagline": "For departments unlocking AI Document Chat, OCR search, and reporting.",
        "price_mode": "per_user",
        "free_label": None,
        "price_prefix": None,
        "unit_label": "/user/mo",
        "savings_badge": "Save 17%",
        "billing_note": "Minimum 10 users · Restricted license",
        "min_users": 10,
        "max_users": None,
        "seat_label": "Minimum 10 users",
        "storage_label": "300 GB",
        "storage_quota_bytes": 300 * GB,
        "term_note": "Restricted license",
        "min_term_months": 12,
        "trial_days": 14,
        "popular": False,
        "cta_label": "Get started",
        "cta_action": "signup",
        "highlights_heading": "Everything in Free, plus:",
        "highlights": [
            "300 GB workspace storage* (min 10 users)",
            "Full Document Chat & OCR keyword search",
            "Collections, column profiles & sharing",
            "Reporting dashboards & data export",
            "Remote support (฿1,000/hr tech support)",
        ],
        "features": {
            "workspace_core": True,
            "workspace_advanced": True,
            "ocr_keyword_search": True,
            "document_chat": True,
            "reporting": True,
            "ai_classification": False,
            "school_integrations": False,
            "lms": False,
            "public_chat": False,
        },
        "prices": {
            "THB": (35000, 29000),  # ฿350/mo, ฿290/mo yearly
            "INR": (89900, 74900),  # ₹899/mo, ₹749/mo yearly
            "USD": (1100, 900),     # $11/mo, $9/mo yearly
        },
    },
    {
        "code": "silver",
        "display_order": 3,
        "name": "Silver",
        "badge": "Recommended",
        "accent": "silver",
        "tagline": "For schools automating classification, student packs, and system integrations.",
        "price_mode": "per_user",
        "free_label": None,
        "price_prefix": None,
        "unit_label": "/user/mo",
        "savings_badge": "Save 14%",
        "billing_note": "Minimum 7 users · 3-year minimum term",
        "min_users": 7,
        "max_users": None,
        "seat_label": "Minimum 7 users",
        "storage_label": "1 TB",
        "storage_quota_bytes": 1 * TB,
        "term_note": "3 years minimum",
        "min_term_months": 36,
        "trial_days": 0,
        "popular": True,
        "cta_label": "Get started",
        "cta_action": "signup",
        "highlights_heading": "Everything in Bronze, plus:",
        "highlights": [
            "1 TB storage* (min 7 users)",
            "AI Document Classification & auto-filing",
            "Student Pack, School integrations & IDP",
            "3 months free tech support, then ฿1,000/hr",
            "Dedicated School Relationship Manager",
        ],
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
        "prices": {
            "THB": (69000, 59000),   # ฿690/mo, ฿590/mo yearly
            "INR": (169900, 144900), # ₹1,699/mo, ₹1,449/mo yearly
            "USD": (2100, 1800),     # $21/mo, $18/mo yearly
        },
    },
    {
        "code": "gold",
        "display_order": 4,
        "name": "Gold",
        "badge": "Enterprise",
        "accent": "gold",
        "tagline": "For institutions requiring LMS, Knowledge Pack, Public Chat, and onsite care.",
        "price_mode": "starting_at",
        "free_label": None,
        "price_prefix": "Starts at",
        "unit_label": "/user/mo",
        "savings_badge": None,
        "billing_note": "Minimum 5 users · 5-year minimum term",
        "min_users": 5,
        "max_users": None,
        "seat_label": "Minimum 5 users",
        "storage_label": "1–5 TB",
        "storage_quota_bytes": 5 * TB,
        "term_note": "5 years minimum",
        "min_term_months": 60,
        "trial_days": 0,
        "popular": False,
        "cta_label": "Talk to sales",
        "cta_action": "sales",
        "highlights_heading": "Everything in Silver, plus:",
        "highlights": [
            "1–5 TB scalable storage* (min 5 users)",
            "LMS, Knowledge Pack & Public Chat",
            "Remote and onsite support included",
            "6 months free tech support, then ฿1,000/hr",
            "Partner & Product Relationship Manager",
        ],
        "features": {
            "workspace_core": True,
            "workspace_advanced": True,
            "ocr_keyword_search": True,
            "document_chat": True,
            "reporting": True,
            "ai_classification": True,
            "school_integrations": True,
            "lms": True,
            "public_chat": True,
        },
        "prices": {
            "THB": (115000, 99000),  # ฿1,150/mo, ฿990/mo yearly
            "INR": (279900, 239900), # ₹2,799/mo, ₹2,399/mo yearly
            "USD": (3500, 2900),     # $35/mo, $29/mo yearly
        },
    },
]

SEED_TAX_RULES = [
    {"country_code": "TH", "currency_code": "THB", "tax_name": "VAT", "rate_bps": 700},
    {"country_code": "IN", "currency_code": "INR", "tax_name": "GST", "rate_bps": 1800},
    {"country_code": "US", "currency_code": "USD", "tax_name": "Tax", "rate_bps": 0},
]

def get_seed_app_nodes() -> list[dict]:
    """Return environment-aware regional nodes (localhost:3011/3012 in dev; app1/app2.onedrive.in in prod)."""
    env = get_settings().app_env
    is_local = env in {"development", "test"}
    return [
        {
            "code": "th-app-01",
            "display_name": (
                "Thailand Node 1 (Local app1 :3011)"
                if is_local
                else "Thailand Node 1 (app1)"
            ),
            "region_code": "TH",
            "launch_url": (
                "http://localhost:3011"
                if is_local
                else "https://app1.onedrive.in/thai"
            ),
            "bridge_api_url": (
                "http://localhost:3011"
                if is_local
                else "https://app1.onedrive.in/thai"
            ),
            "max_tenants": 50,
            "max_users": 2500,
            "active_tenants": 12,
            "status": AppNodeStatus.ACTIVE.value,
            "is_self_serve_eligible": True,
        },
        {
            "code": "th-app-02",
            "display_name": (
                "Thailand Node 2 (Local app2 :3012)"
                if is_local
                else "Thailand Node 2 (app2)"
            ),
            "region_code": "TH",
            "launch_url": (
                "http://localhost:3012"
                if is_local
                else "https://app2.onedrive.in/thai"
            ),
            "bridge_api_url": (
                "http://localhost:3012"
                if is_local
                else "https://app2.onedrive.in/thai"
            ),
            "max_tenants": 50,
            "max_users": 2500,
            "active_tenants": 4,
            "status": AppNodeStatus.ACTIVE.value,
            "is_self_serve_eligible": True,
        },
        {
            "code": "in-app-01",
            "display_name": (
                "India Node 1 (Local app1 :3011)"
                if is_local
                else "India Node 1 (app1)"
            ),
            "region_code": "IN",
            "launch_url": (
                "http://localhost:3011"
                if is_local
                else "https://app1.onedrive.in/india"
            ),
            "bridge_api_url": (
                "http://localhost:3011"
                if is_local
                else "https://app1.onedrive.in/india"
            ),
            "max_tenants": 100,
            "max_users": 5000,
            "active_tenants": 3,
            "status": AppNodeStatus.ACTIVE.value,
            "is_self_serve_eligible": True,
        },
    ]

SEED_ADMINS = [
    ("super@xectec.app", "XecTec Super Admin", "XecTecAdmin!2026", AdminRole.SUPER_ADMIN),
    ("ops@xectec.app", "XecTec Ops Lead", "XecTecOps!2026", AdminRole.OPS_ADMIN),
    ("finance@xectec.app", "XecTec Finance Reviewer", "XecTecFinance!2026", AdminRole.FINANCE_ADMIN),
    ("support@xectec.app", "XecTec Support Analyst", "XecTecSupport!2026", AdminRole.SUPPORT_READONLY),
]

SEED_PRESENTATION = {
    "version_label": "1.0.0",
    "brand_json": {
        "name": "XecTec",
        "tagline": "Intelligent document workspace for modern schools and teams.",
    },
    "billing_json": {
        "defaultCycle": "yearly",
        "monthlyLabel": "Billed monthly",
        "yearlyLabel": "Billed yearly",
        "yearlyBadge": "Save up to 17%",
    },
    "hero_json": {
        "eyebrow": "Plans & Pricing",
        "title": "Enterprise document management plans built for your organization",
        "subtitle": "Compare storage, OCR search, AI document chat, reporting, and institutional support across Free, Bronze, Silver, and Gold tiers.",
    },
    "footnote": "* Storage size allocations are subject to standard workspace fair-use policies. Hourly technical support rates exclude applicable local taxes unless otherwise specified in your subscription agreement.",
    "matrix_categories_json": [
        {
            "id": "document-workspace",
            "name": "Document Workspace",
            "icon": "folder",
            "rows": [
                {"id": "create-folder", "label": "Create folder", "tooltip": "Create top-level structured folders to organize institutional records.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "create-subfolder", "label": "Create subfolder", "tooltip": "Build nested folder hierarchies by academic year, department, or project.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "folder-security", "label": "Add security to folder", "tooltip": "Apply granular read/write access controls to protect sensitive folders.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "edit-folder", "label": "Edit folder", "tooltip": "Rename folders and update folder properties and metadata.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "delete-folder", "label": "Delete folder", "tooltip": "Safely remove obsolete folders according to workspace permissions.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "upload-files", "label": "Upload files", "tooltip": "Upload single or batched documents directly into workspace folders.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "show-files", "label": "Show files", "tooltip": "Browse workspace files with clean list and detail views.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "preview-files", "label": "Preview files", "tooltip": "Inspect PDFs, Office documents, and images inline without downloading.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "edit-file", "label": "Edit file", "tooltip": "Update file details, versions, and attributes directly in XecTec.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "delete-file", "label": "Delete file", "tooltip": "Remove outdated files with role-gated delete controls.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "copy-paste-file", "label": "Copy & paste file", "tooltip": "Duplicate or relocate files smoothly across workspace folders.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "download-file", "label": "Download file", "tooltip": "Export original files locally whenever offline copies are needed.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "column-profile", "label": "Column profile", "tooltip": "Save custom metadata column layouts tailored to each team workflow.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "collection", "label": "Collection", "tooltip": "Group related files across folders into virtual cross-cutting collections.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "email-file", "label": "Email file", "tooltip": "Send workspace documents as email attachments directly from XecTec.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "view-email-xectec", "label": "View email in XecTec", "tooltip": "Render archived email threads and attachments natively inside XecTec.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "download-open-reply-email", "label": "Download, open & reply email", "tooltip": "Download archived messages, open locally, and respond seamlessly.", "values": {"free": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "document-share", "label": "Document share", "tooltip": "Share controlled document links with internal colleagues or partners.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "document-chat",
            "name": "Document Chat",
            "icon": "message",
            "rows": [
                {"id": "chat-search-document", "label": "Search document", "tooltip": "Locate passages and answers inside dense files using conversational search.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "chat-preview-document", "label": "Preview document", "tooltip": "View cited pages side-by-side while reviewing AI-assisted answers.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "chat-document", "label": "Chat with document", "tooltip": "Ask questions, summarize policies, and extract insights from documents.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "search-engine",
            "name": "Search Engine",
            "icon": "search",
            "rows": [
                {"id": "search-file-metadata-ocr", "label": "Search file (metadata — name, date, OCR text)", "tooltip": "Free supports name & date metadata search; paid plans unlock full OCR and keyword search inside scanned files.", "values": {"free": "Metadata only (No OCR)", "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "reporting",
            "name": "Reporting",
            "icon": "chart",
            "rows": [
                {"id": "widget-name", "label": "Custom widget names", "tooltip": "Label analytics widgets clearly for leadership and department reports.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "search-widgets", "label": "Search widgets across multiple dashboards", "tooltip": "Filter and discover metrics across multi-dashboard reporting suites.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "filter-date", "label": "Filter by date", "tooltip": "Slice workspace activity and document KPIs across custom date ranges.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "sorting", "label": "Sorting", "tooltip": "Sort tabular reporting results by any metric, date, or category.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "export-data", "label": "Export data", "tooltip": "Export reporting snapshots for offline review and stakeholder sharing.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "faster-response", "label": "Faster response engine", "tooltip": "Accelerated query indexing for near-instant dashboard load times.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "search-across-datasets", "label": "Search across datasets", "tooltip": "Run unified queries spanning multiple institutional reporting datasets.", "values": {"free": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "document-classification",
            "name": "Document Classification",
            "icon": "sparkles",
            "rows": [
                {"id": "context-understanding", "label": "Context-based document understanding", "tooltip": "AI analyzes document content and structure to identify document types accurately.", "values": {"free": False, "bronze": False, "silver": True, "gold": True}},
                {"id": "auto-metadata-tagging", "label": "Automatic metadata tagging", "tooltip": "Automatically extract and apply structured metadata fields upon upload.", "values": {"free": False, "bronze": False, "silver": True, "gold": True}},
                {"id": "auto-filing", "label": "Auto-filing to correct folder", "tooltip": "Route incoming documents automatically into the right destination folder.", "values": {"free": False, "bronze": False, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "commercial-support",
            "name": "License, Storage & Support",
            "icon": "shield",
            "rows": [
                {"id": "users", "label": "Users", "tooltip": "Seat allocations and minimum user commitments per tier.", "values": {"free": "Up to 2 users", "bronze": "Minimum 10 users", "silver": "Minimum 7 users", "gold": "Minimum 5 users"}},
                {"id": "storage-size", "label": "Storage size*", "tooltip": "Included workspace document storage capacity.", "values": {"free": "100 GB", "bronze": "300 GB", "silver": "1 TB", "gold": "1–5 TB"}},
                {"id": "license-terms", "label": "License terms", "tooltip": "Subscription commitment and feature licensing rules.", "values": {"free": "Restricted (2 users, No OCR/Keyword)", "bronze": "Restricted", "silver": "3 years minimum", "gold": "5 years minimum"}},
                {"id": "deliverables", "label": "Deliverables", "tooltip": "Core solution packs and integrations delivered with the plan.", "values": {"free": "100 GB storage*, upload, search", "bronze": "Document Chat", "silver": "Upload, search, Reporting, Student Pack, School integrations, IDP", "gold": "LMS, Knowledge Pack, Public Chat"}},
                {"id": "support-type", "label": "Support type", "tooltip": "Support delivery channels available to your organization.", "values": {"free": "No support", "bronze": "Remote support", "silver": "Remote support", "gold": "Remote & onsite support"}},
                {"id": "technical-support-taxes", "label": "Technical support + taxes", "tooltip": "Hourly technical engineering support pricing and complimentary onboarding period.", "values": {"free": "฿1,500 / hour", "bronze": "฿1,000 / hour", "silver": "3 months free, then ฿1,000 / hour", "gold": "6 months free, then ฿1,000 / hour"}},
                {"id": "school-relationship-manager", "label": "School Relationship Manager", "tooltip": "Dedicated partner & product advisor supporting school rollouts.", "values": {"free": False, "bronze": False, "silver": "Yes (Partner Support)", "gold": "Yes (Partner Support / Product)"}},
            ],
        },
    ],
    "faqs_json": [
        {"question": "How do minimum user seats work across Bronze, Silver, and Gold?", "answer": "Free supports up to 2 users for evaluation. Paid plans are structured around team and campus rollouts: Bronze starts at 10 users, Silver at 7 users, and Gold at 5 users. You can add additional seats anytime as your organization grows."},
        {"question": "What does the 3-year or 5-year license term mean on Silver and Gold?", "answer": "Silver includes a 3-year minimum subscription commitment and Gold includes a 5-year minimum commitment, reflecting included implementation deliverables such as School system integrations, IDP, LMS, and dedicated relationship management."},
        {"question": "How is hourly Technical Support billed?", "answer": "Silver includes 3 months of complimentary technical support and Gold includes 6 months complimentary; afterward, additional engineering support is billed at ฿1,000/hour (+ applicable taxes). Bronze is ฿1,000/hour and Free is ฿1,500/hour on demand."},
        {"question": "Does the Free plan include OCR and keyword search?", "answer": "The Free plan includes file search by metadata (file name and date). Full OCR text extraction and keyword search across scanned documents unlock starting with the Bronze plan."},
        {"question": "Can we upgrade from Free or Bronze to Silver or Gold later?", "answer": "Yes. Your folders, permissions, and archived documents carry over seamlessly when upgrading tiers, and our onboarding team will coordinate any Student Pack, IDP, or LMS integrations."},
    ],
}


async def seed_phase1_data(db: AsyncSession) -> None:
    """Idempotently seed plans, multi-currency prices, tax rules, app nodes, and dev admins."""
    for pdata in SEED_PLANS:
        existing_plan = (
            await db.execute(select(Plan).where(Plan.code == pdata["code"]))
        ).scalar_one_or_none()
        if existing_plan is None:
            plan = Plan(
                code=pdata["code"],
                display_order=pdata["display_order"],
                is_public=True,
                is_active=True,
            )
            db.add(plan)
            await db.flush()

            ver = PlanVersion(
                plan_id=plan.id,
                version_number=1,
                is_current=True,
                name=pdata["name"],
                badge=pdata["badge"],
                accent=pdata["accent"],
                tagline=pdata["tagline"],
                price_mode=pdata["price_mode"],
                free_label=pdata["free_label"],
                price_prefix=pdata["price_prefix"],
                unit_label=pdata["unit_label"],
                savings_badge=pdata["savings_badge"],
                billing_note=pdata["billing_note"],
                min_users=pdata["min_users"],
                max_users=pdata["max_users"],
                seat_label=pdata["seat_label"],
                storage_label=pdata["storage_label"],
                storage_quota_bytes=pdata["storage_quota_bytes"],
                term_note=pdata["term_note"],
                min_term_months=pdata["min_term_months"],
                trial_days=pdata["trial_days"],
                popular=pdata["popular"],
                cta_label=pdata["cta_label"],
                cta_action=pdata["cta_action"],
                highlights_heading=pdata["highlights_heading"],
                highlights_json=pdata["highlights"],
                features_json=pdata["features"],
            )
            db.add(ver)
            await db.flush()

            for curr_code, (monthly_minor, yearly_minor) in pdata["prices"].items():
                db.add(
                    PlanPrice(
                        plan_version_id=ver.id,
                        currency_code=curr_code,
                        monthly_minor=monthly_minor,
                        yearly_minor=yearly_minor,
                    )
                )

    for tax in SEED_TAX_RULES:
        exists = (
            await db.execute(
                select(TaxRule).where(TaxRule.country_code == tax["country_code"])
            )
        ).scalar_one_or_none()
        if exists is None:
            db.add(TaxRule(**tax, is_active=True))

    pres = (
        await db.execute(
            select(CatalogPresentation).where(CatalogPresentation.key == "default")
        )
    ).scalar_one_or_none()
    if pres is None:
        db.add(CatalogPresentation(key="default", **SEED_PRESENTATION))

    is_dev_env = get_settings().app_env == "development"
    for node_data in get_seed_app_nodes():
        exists = (
            await db.execute(select(AppNode).where(AppNode.code == node_data["code"]))
        ).scalar_one_or_none()
        if exists is None:
            db.add(AppNode(**node_data))
        elif is_dev_env and exists.launch_url.startswith("https://app"):
            # Upgrade previously seeded undeployed prod placeholder URLs to local POC URLs in dev
            exists.launch_url = node_data["launch_url"]
            exists.bridge_api_url = node_data["bridge_api_url"]
            exists.display_name = node_data["display_name"]

    for email, full_name, password, role in SEED_ADMINS:
        exists = (
            await db.execute(select(AdminUser).where(AdminUser.email == email))
        ).scalar_one_or_none()
        if exists is None:
            db.add(
                AdminUser(
                    email=email,
                    full_name=full_name,
                    password_hash=hash_password(password),
                    role=role.value,
                    is_active=True,
                )
            )

    await db.commit()
