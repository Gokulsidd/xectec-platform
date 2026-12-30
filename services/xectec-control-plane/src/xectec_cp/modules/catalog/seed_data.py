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
        "code": "individual",
        "display_order": 1,
        "name": "Individual",
        "badge": "Free Trial",
        "accent": "individual",
        "tagline": "For solo professionals evaluating core document workflows before upgrading.",
        "price_mode": "per_user",
        "free_label": None,
        "price_prefix": None,
        "unit_label": "/user/mo",
        "savings_badge": "Save 17%",
        "billing_note": "1 user · Starts with Free Trial",
        "min_users": 1,
        "max_users": 1,
        "seat_label": "1 user",
        "storage_label": "100 GB",
        "storage_quota_bytes": 100 * GB,
        "term_note": "Free trial first, then paid",
        "min_term_months": 0,
        "trial_days": 14,
        "popular": False,
        "cta_label": "Start Free Trial",
        "cta_action": "signup",
        "highlights_heading": "Includes:",
        "highlights": [
            "100 GB workspace storage*",
            "1 user with personal folder security",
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
            "THB": (15000, 12500),  # ฿150/mo, ฿125/mo yearly
            "INR": (39900, 32900),  # ₹399/mo, ₹329/mo yearly
            "USD": (500, 400),      # $5/mo, $4/mo yearly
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
        "billing_note": "Minimum 10 users · Starts with Free Trial",
        "min_users": 10,
        "max_users": None,
        "seat_label": "Minimum 10 users",
        "storage_label": "300 GB",
        "storage_quota_bytes": 300 * GB,
        "term_note": "Free trial first · Restricted license",
        "min_term_months": 12,
        "trial_days": 14,
        "popular": False,
        "cta_label": "Start Free Trial",
        "cta_action": "signup",
        "highlights_heading": "Everything in Individual, plus:",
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
        "billing_note": "Minimum 7 users · Starts with Free Trial",
        "min_users": 7,
        "max_users": None,
        "seat_label": "Minimum 7 users",
        "storage_label": "1 TB",
        "storage_quota_bytes": 1 * TB,
        "term_note": "Free trial first · 3 years minimum",
        "min_term_months": 36,
        "trial_days": 14,
        "popular": True,
        "cta_label": "Start Free Trial",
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
        "billing_note": "Minimum 5 users · Starts with Free Trial",
        "min_users": 5,
        "max_users": None,
        "seat_label": "Minimum 5 users",
        "storage_label": "1–5 TB",
        "storage_quota_bytes": 5 * TB,
        "term_note": "Free trial first · 5 years minimum",
        "min_term_months": 60,
        "trial_days": 14,
        "popular": False,
        "cta_label": "Start Free Trial",
        "cta_action": "signup",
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
        "subtitle": "Every plan begins with a guided free trial. Compare storage, OCR search, AI document chat, reporting, and institutional support across Individual, Bronze, Silver, and Gold tiers.",
    },
    "footnote": "* Storage size allocations are subject to standard workspace fair-use policies. Hourly technical support rates exclude applicable local taxes unless otherwise specified in your subscription agreement.",
    "matrix_categories_json": [
        {
            "id": "document-workspace",
            "name": "Document Workspace",
            "icon": "folder",
            "rows": [
                {"id": "create-folder", "label": "Create folder", "tooltip": "Create top-level structured folders to organize institutional records.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "create-subfolder", "label": "Create subfolder", "tooltip": "Build nested folder hierarchies by academic year, department, or project.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "folder-security", "label": "Add security to folder", "tooltip": "Apply granular read/write access controls to protect sensitive folders.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "edit-folder", "label": "Edit folder", "tooltip": "Rename folders and update folder properties and metadata.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "delete-folder", "label": "Delete folder", "tooltip": "Safely remove obsolete folders according to workspace permissions.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "upload-files", "label": "Upload files", "tooltip": "Upload single or batched documents directly into workspace folders.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "show-files", "label": "Show files", "tooltip": "Browse workspace files with clean list and detail views.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "preview-files", "label": "Preview files", "tooltip": "Inspect PDFs, Office documents, and images inline without downloading.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "edit-file", "label": "Edit file", "tooltip": "Update file details, versions, and attributes directly in XecTec.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "delete-file", "label": "Delete file", "tooltip": "Remove outdated files with role-gated delete controls.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "copy-paste-file", "label": "Copy & paste file", "tooltip": "Duplicate or relocate files smoothly across workspace folders.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "download-file", "label": "Download file", "tooltip": "Export original files locally whenever offline copies are needed.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "column-profile", "label": "Column profile", "tooltip": "Save custom metadata column layouts tailored to each team workflow.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "collection", "label": "Collection", "tooltip": "Group related files across folders into virtual cross-cutting collections.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "email-file", "label": "Email file", "tooltip": "Send workspace documents as email attachments directly from XecTec.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "view-email-xectec", "label": "View email in XecTec", "tooltip": "Render archived email threads and attachments natively inside XecTec.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "download-open-reply-email", "label": "Download, open & reply email", "tooltip": "Download archived messages, open locally, and respond seamlessly.", "values": {"individual": True, "bronze": True, "silver": True, "gold": True}},
                {"id": "document-share", "label": "Document share", "tooltip": "Share controlled document links with internal colleagues or partners.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "document-chat",
            "name": "Document Chat",
            "icon": "message",
            "rows": [
                {"id": "chat-search-document", "label": "Search document", "tooltip": "Locate passages and answers inside dense files using conversational search.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "chat-preview-document", "label": "Preview document", "tooltip": "View cited pages side-by-side while reviewing AI-assisted answers.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "chat-document", "label": "Chat with document", "tooltip": "Ask questions, summarize policies, and extract insights from documents.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "search-engine",
            "name": "Search Engine",
            "icon": "search",
            "rows": [
                {"id": "search-file-metadata-ocr", "label": "Search file (metadata — name, date, OCR text)", "tooltip": "Individual supports name & date metadata search; Bronze and above unlock full OCR and keyword search inside scanned files.", "values": {"individual": "Metadata only (No OCR)", "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "reporting",
            "name": "Reporting",
            "icon": "chart",
            "rows": [
                {"id": "widget-name", "label": "Custom widget names", "tooltip": "Label analytics widgets clearly for leadership and department reports.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "search-widgets", "label": "Search widgets across multiple dashboards", "tooltip": "Filter and discover metrics across multi-dashboard reporting suites.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "filter-date", "label": "Filter by date", "tooltip": "Slice workspace activity and document KPIs across custom date ranges.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "sorting", "label": "Sorting", "tooltip": "Sort tabular reporting results by any metric, date, or category.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "export-data", "label": "Export data", "tooltip": "Export reporting snapshots for offline review and stakeholder sharing.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "faster-response", "label": "Faster response engine", "tooltip": "Accelerated query indexing for near-instant dashboard load times.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
                {"id": "search-across-datasets", "label": "Search across datasets", "tooltip": "Run unified queries spanning multiple institutional reporting datasets.", "values": {"individual": False, "bronze": True, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "document-classification",
            "name": "Document Classification",
            "icon": "sparkles",
            "rows": [
                {"id": "context-understanding", "label": "Context-based document understanding", "tooltip": "AI analyzes document content and structure to identify document types accurately.", "values": {"individual": False, "bronze": False, "silver": True, "gold": True}},
                {"id": "auto-metadata-tagging", "label": "Automatic metadata tagging", "tooltip": "Automatically extract and apply structured metadata fields upon upload.", "values": {"individual": False, "bronze": False, "silver": True, "gold": True}},
                {"id": "auto-filing", "label": "Auto-filing to correct folder", "tooltip": "Route incoming documents automatically into the right destination folder.", "values": {"individual": False, "bronze": False, "silver": True, "gold": True}},
            ],
        },
        {
            "id": "commercial-support",
            "name": "License, Storage & Support",
            "icon": "shield",
            "rows": [
                {"id": "users", "label": "Users", "tooltip": "Seat allocations and minimum user commitments per tier.", "values": {"individual": "1 user", "bronze": "Minimum 10 users", "silver": "Minimum 7 users", "gold": "Minimum 5 users"}},
                {"id": "storage-size", "label": "Storage size*", "tooltip": "Included workspace document storage capacity.", "values": {"individual": "100 GB", "bronze": "300 GB", "silver": "1 TB", "gold": "1–5 TB"}},
                {"id": "license-terms", "label": "License terms", "tooltip": "Subscription commitment and feature licensing rules.", "values": {"individual": "Free trial first · 1 user", "bronze": "Free trial first · Restricted", "silver": "Free trial first · 3 years min", "gold": "Free trial first · 5 years min"}},
                {"id": "deliverables", "label": "Deliverables", "tooltip": "Core solution packs and integrations delivered with the plan.", "values": {"individual": "100 GB storage*, upload, search", "bronze": "Document Chat", "silver": "Upload, search, Reporting, Student Pack, School integrations, IDP", "gold": "LMS, Knowledge Pack, Public Chat"}},
                {"id": "support-type", "label": "Support type", "tooltip": "Support delivery channels available to your organization.", "values": {"individual": "Email onboarding support", "bronze": "Remote support", "silver": "Remote support", "gold": "Remote & onsite support"}},
                {"id": "technical-support-taxes", "label": "Technical support + taxes", "tooltip": "Hourly technical engineering support pricing and complimentary onboarding period.", "values": {"individual": "฿1,500 / hour", "bronze": "฿1,000 / hour", "silver": "3 months free, then ฿1,000 / hour", "gold": "6 months free, then ฿1,000 / hour"}},
                {"id": "school-relationship-manager", "label": "School Relationship Manager", "tooltip": "Dedicated partner & product advisor supporting school rollouts.", "values": {"individual": False, "bronze": False, "silver": "Yes (Partner Support)", "gold": "Yes (Partner Support / Product)"}},
            ],
        },
    ],
    "faqs_json": [
        {"question": "How does the Free Trial onboarding process work?", "answer": "Every plan begins with a guided free trial. Submit your details and verify your email via OTP, our onboarding team calls to confirm your requirements (seats, tax details, and trial duration), and we provision your workspace and email your App URL."},
        {"question": "How do user seats work across Individual, Bronze, Silver, and Gold?", "answer": "Individual covers 1 solo user. Team plans are structured around department and institutional rollouts: Bronze starts at 10 users, Silver at 7 users, and Gold at 5 users—our onboarding team can customize seat counts during setup."},
        {"question": "What happens after the free trial?", "answer": "Before or at the end of your free trial, our team sends your tax invoice by email. Once your payment is confirmed, your workspace converts smoothly to a paid subscription with all your files and folders intact."},
        {"question": "Does the Individual plan include OCR and keyword search?", "answer": "The Individual plan includes file search by metadata (file name and date). Full OCR text extraction and keyword search across scanned documents unlock starting with the Bronze plan."},
        {"question": "Can we upgrade from Individual or Bronze to Silver or Gold later?", "answer": "Yes. Your folders, permissions, and archived documents carry over seamlessly when upgrading tiers, and our onboarding team will coordinate any Student Pack, IDP, or LMS integrations."},
    ],
}


async def seed_phase1_data(db: AsyncSession) -> None:
    """Idempotently seed plans, multi-currency prices, tax rules, app nodes, and dev admins."""
    # Retire legacy perpetual 'free' plan from public catalog if upgrading an existing DB
    legacy_free = (
        await db.execute(select(Plan).where(Plan.code == "free"))
    ).scalar_one_or_none()
    if legacy_free is not None:
        legacy_free.is_public = False
        legacy_free.is_active = False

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
        else:
            # Ensure existing v1 seeded plans pick up trial-first CTAs cleanly
            v1 = (
                await db.execute(
                    select(PlanVersion).where(
                        PlanVersion.plan_id == existing_plan.id,
                        PlanVersion.is_current.is_(True),
                        PlanVersion.version_number == 1,
                    )
                )
            ).scalar_one_or_none()
            if v1 is not None and (v1.trial_days == 0 or v1.cta_action != "signup"):
                v1.trial_days = pdata["trial_days"]
                v1.cta_label = pdata["cta_label"]
                v1.cta_action = pdata["cta_action"]
                v1.billing_note = pdata["billing_note"]
                v1.term_note = pdata["term_note"]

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
    elif pres.version_label == "1.0.0":
        pres.version_label = "2.0.0"
        pres.hero_json = SEED_PRESENTATION["hero_json"]
        pres.matrix_categories_json = SEED_PRESENTATION["matrix_categories_json"]
        pres.faqs_json = SEED_PRESENTATION["faqs_json"]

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
