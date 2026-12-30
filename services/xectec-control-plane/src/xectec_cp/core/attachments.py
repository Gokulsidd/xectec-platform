"""Hardened local-disk storage for uploaded invoice images/PDFs and payment receipts."""

from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

from fastapi import UploadFile

from xectec_cp.core.config import get_settings
from xectec_cp.core.errors import ProblemDetailError
from xectec_cp.core.ids import new_uuid7

ALLOWED_MIME_TO_EXT: dict[str, str] = {
    "image/png": ".png",
    "image/jpeg": ".jpg",
    "image/webp": ".webp",
    "application/pdf": ".pdf",
}

_SAFE_FILENAME_RE = re.compile(r"[^A-Za-z0-9._-]+")


@dataclass(frozen=True)
class StoredAttachment:
    rel_path: str
    original_name: str
    mime_type: str
    size_bytes: int


def _detect_magic_mime(data: bytes) -> str | None:
    if len(data) >= 8 and data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(data) >= 3 and data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if len(data) >= 5 and data.startswith(b"%PDF-"):
        return "application/pdf"
    return None


def sanitize_display_filename(raw_name: str | None, fallback_ext: str) -> str:
    base = Path(raw_name or f"attachment{fallback_ext}").name.strip()
    cleaned = _SAFE_FILENAME_RE.sub("_", base).strip("._")
    if not cleaned:
        cleaned = f"attachment{fallback_ext}"
    if not cleaned.lower().endswith(fallback_ext):
        stem = Path(cleaned).stem or "attachment"
        cleaned = f"{stem}{fallback_ext}"
    return cleaned[:180]


def get_upload_root() -> Path:
    settings = get_settings()
    root = Path(settings.upload_dir).expanduser().resolve()
    root.mkdir(parents=True, exist_ok=True)
    return root


async def save_attachment(
    upload: UploadFile, *, category: Literal["invoices", "receipts"]
) -> StoredAttachment:
    settings = get_settings()
    max_bytes = settings.max_upload_bytes
    data = await upload.read(max_bytes + 1)
    if not data:
        raise ProblemDetailError(
            status_code=422,
            code="attachment_empty",
            title="Empty Attachment",
            detail="The uploaded file is empty.",
        )
    if len(data) > max_bytes:
        mb = max(1, max_bytes // (1024 * 1024))
        raise ProblemDetailError(
            status_code=413,
            code="attachment_too_large",
            title="File Too Large",
            detail=f"Attachments must be {mb} MB or smaller.",
        )

    detected_mime = _detect_magic_mime(data)
    if detected_mime is None or detected_mime not in ALLOWED_MIME_TO_EXT:
        raise ProblemDetailError(
            status_code=422,
            code="unsupported_attachment_type",
            title="Unsupported File Type",
            detail="Only PNG, JPEG, WEBP images and PDF documents are supported.",
        )

    ext = ALLOWED_MIME_TO_EXT[detected_mime]
    safe_name = sanitize_display_filename(upload.filename, ext)
    root = get_upload_root()
    target_dir = (root / category).resolve()
    target_dir.mkdir(parents=True, exist_ok=True)

    stored_name = f"{new_uuid7()}{ext}"
    dest = (target_dir / stored_name).resolve()
    if not dest.is_relative_to(root):
        raise ProblemDetailError(
            status_code=400,
            code="invalid_attachment_path",
            title="Invalid Storage Path",
            detail="Unable to store attachment safely.",
        )

    dest.write_bytes(data)
    rel_path = f"{category}/{stored_name}"
    return StoredAttachment(
        rel_path=rel_path,
        original_name=safe_name,
        mime_type=detected_mime,
        size_bytes=len(data),
    )


def resolve_attachment_path(rel_path: str) -> Path:
    root = get_upload_root()
    candidate = (root / rel_path).resolve()
    if not candidate.is_relative_to(root) or not candidate.is_file():
        raise ProblemDetailError(
            status_code=404,
            code="attachment_not_found",
            title="Attachment Not Found",
            detail="The requested file attachment could not be found.",
        )
    return candidate
