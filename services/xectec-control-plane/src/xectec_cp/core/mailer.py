"""Email delivery via Microsoft Graph (default for production) or SMTP (Mailpit / fallback)."""

from __future__ import annotations

import asyncio
import base64
import html
import logging
import smtplib
import ssl
import time
from datetime import datetime
from email.message import EmailMessage
from urllib.parse import quote

import httpx

from xectec_cp.core.config import get_settings

logger = logging.getLogger("xectec_cp.mailer")

_GRAPH_TOKEN_LOCK = asyncio.Lock()
_GRAPH_TOKEN_CACHE: dict[str, object] = {
    "token": None,
    "expires_at": 0.0,
    "cache_key": None,
}


def reset_graph_token_cache() -> None:
    """Clear the cached Microsoft Graph OAuth2 token (used on 401 retry and in tests)."""
    _GRAPH_TOKEN_CACHE["token"] = None
    _GRAPH_TOKEN_CACHE["expires_at"] = 0.0
    _GRAPH_TOKEN_CACHE["cache_key"] = None


def _extract_graph_error(response: httpx.Response) -> str:
    """Extract a safe, concise error description from a Microsoft Graph/Entra response."""
    try:
        payload = response.json()
        if isinstance(payload, dict):
            # Graph API error format: {"error": {"code": "...", "message": "..."}}
            err = payload.get("error")
            if isinstance(err, dict):
                code = str(err.get("code") or "").strip()
                message = str(err.get("message") or "").strip()
                if code or message:
                    return f"{code}: {message}".strip(": ")[:300]
            # Entra OAuth2 error format: {"error": "...", "error_description": "..."}
            desc = str(payload.get("error_description") or err or "").strip()
            if desc:
                return desc[:300]
    except ValueError:
        pass
    text = response.text.strip()
    return text[:300] if text else f"HTTP {response.status_code}"


async def _get_graph_access_token(
    client: httpx.AsyncClient,
    *,
    tenant_id: str,
    client_id: str,
    client_secret: str,
    force_refresh: bool = False,
) -> tuple[str | None, str | None]:
    cache_key = f"{tenant_id}:{client_id}"
    async with _GRAPH_TOKEN_LOCK:
        now = time.monotonic()
        cached_token = _GRAPH_TOKEN_CACHE.get("token")
        expires_at = float(_GRAPH_TOKEN_CACHE.get("expires_at") or 0.0)
        if (
            not force_refresh
            and isinstance(cached_token, str)
            and cached_token
            and _GRAPH_TOKEN_CACHE.get("cache_key") == cache_key
            and now < expires_at
        ):
            return cached_token, None

        token_url = (
            f"https://login.microsoftonline.com/{quote(tenant_id, safe='')}/oauth2/v2.0/token"
        )
        try:
            resp = await client.post(
                token_url,
                data={
                    "client_id": client_id,
                    "client_secret": client_secret,
                    "scope": "https://graph.microsoft.com/.default",
                    "grant_type": "client_credentials",
                },
                headers={"Content-Type": "application/x-www-form-urlencoded"},
            )
        except httpx.TimeoutException:
            return None, "Microsoft Entra token request timed out."
        except httpx.HTTPError as exc:
            return None, f"Microsoft Entra token request failed: {exc.__class__.__name__}"

        if resp.status_code != 200:
            detail = _extract_graph_error(resp)
            return None, f"Microsoft Entra token error ({resp.status_code}): {detail}"

        try:
            data = resp.json()
        except ValueError:
            return None, "Microsoft Entra returned invalid JSON."

        token = data.get("access_token")
        if not isinstance(token, str) or not token:
            return None, "Microsoft Entra response missing access_token."

        try:
            expires_in = int(data.get("expires_in", 3600))
        except (TypeError, ValueError):
            expires_in = 3600
        # Refresh 60 seconds before expiry (minimum 30s TTL floor when expires_in > 90)
        _GRAPH_TOKEN_CACHE["token"] = token
        _GRAPH_TOKEN_CACHE["expires_at"] = now + max(30, expires_in - 60)
        _GRAPH_TOKEN_CACHE["cache_key"] = cache_key
        return token, None


async def _send_email_graph(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
    http_client: httpx.AsyncClient | None = None,
) -> tuple[bool, str | None]:
    settings = get_settings()
    tenant_id = settings.ms_graph_tenant_id.strip()
    client_id = settings.ms_graph_client_id.strip()
    client_secret = settings.ms_graph_client_secret.strip()
    sender_email = settings.resolved_graph_sender

    missing = [
        name
        for name, val in (
            ("MS_GRAPH_TENANT_ID", tenant_id),
            ("MS_GRAPH_CLIENT_ID", client_id),
            ("MS_GRAPH_CLIENT_SECRET", client_secret),
            ("EMAIL_FROM", sender_email),
        )
        if not val
    ]
    if missing:
        err = f"Missing Microsoft Graph config: {', '.join(missing)}"
        logger.error("Graph email send aborted for %s: %s", to_email, err)
        return False, err

    timeout = max(2.0, float(settings.ms_graph_timeout_seconds))
    send_url = f"https://graph.microsoft.com/v1.0/users/{quote(sender_email, safe='')}/sendMail"
    payload = {
        "message": {
            "subject": subject,
            "body": {
                "contentType": "HTML" if html_body else "Text",
                "content": html_body if html_body else text_body,
            },
            "toRecipients": [{"emailAddress": {"address": to_email}}],
        },
        "saveToSentItems": bool(settings.ms_graph_save_to_sent_items),
    }

    owns_client = http_client is None
    client = http_client or httpx.AsyncClient(timeout=timeout)
    try:
        for attempt in range(2):
            token, token_err = await _get_graph_access_token(
                client,
                tenant_id=tenant_id,
                client_id=client_id,
                client_secret=client_secret,
                force_refresh=(attempt == 1),
            )
            if not token:
                logger.error("Graph token acquisition failed for %s: %s", to_email, token_err)
                return False, token_err

            try:
                resp = await client.post(
                    send_url,
                    json=payload,
                    headers={
                        "Authorization": f"Bearer {token}",
                        "Content-Type": "application/json",
                    },
                )
            except httpx.TimeoutException:
                err = "Microsoft Graph sendMail request timed out."
                logger.error("Graph send failed for %s: %s", to_email, err)
                return False, err
            except httpx.HTTPError as exc:
                err = f"Microsoft Graph sendMail network error: {exc.__class__.__name__}"
                logger.error("Graph send failed for %s: %s", to_email, err)
                return False, err

            if resp.status_code in (200, 202):
                return True, None

            # Retry once with a fresh token if cached token was revoked/expired
            if resp.status_code == 401 and attempt == 0:
                reset_graph_token_cache()
                continue

            detail = _extract_graph_error(resp)
            err = f"Microsoft Graph sendMail error ({resp.status_code}): {detail}"
            logger.error("Graph send failed for %s: %s", to_email, err)
            return False, err

        return False, "Microsoft Graph sendMail failed after token refresh."
    finally:
        if owns_client:
            await client.aclose()


def _smtp_authenticate(smtp: smtplib.SMTP) -> None:
    """Authenticate SMTP using OAuth2 XOAUTH2 (AccessToken) when provided, else password."""
    settings = get_settings()
    username = settings.smtp_username.strip()
    if not username:
        return
    access_token = settings.smtp_access_token.strip()
    if access_token:
        auth_string = f"user={username}\x01auth=Bearer {access_token}\x01\x01"
        encoded = base64.b64encode(auth_string.encode("utf-8")).decode("ascii")
        code, resp = smtp.docmd("AUTH", f"XOAUTH2 {encoded}")
        if code != 235:
            raise smtplib.SMTPAuthenticationError(code, resp)
        return
    smtp.login(username, settings.smtp_password)


def _send_email_smtp_sync(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> tuple[bool, str | None]:
    settings = get_settings()
    if not settings.smtp_host.strip():
        return False, "SMTP_HOST is not configured."

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.resolved_smtp_from
    msg["To"] = to_email
    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")

    timeout = max(2.0, float(settings.smtp_timeout_seconds))
    try:
        if settings.smtp_use_ssl:
            ctx = ssl.create_default_context()
            with smtplib.SMTP_SSL(
                settings.smtp_host, settings.smtp_port, timeout=timeout, context=ctx
            ) as smtp:
                _smtp_authenticate(smtp)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=timeout) as smtp:
                if settings.smtp_use_tls:
                    ctx = ssl.create_default_context()
                    smtp.starttls(context=ctx)
                _smtp_authenticate(smtp)
                smtp.send_message(msg)
        return True, None
    except Exception as exc:
        logger.error("SMTP send failed for %s: %s", to_email, exc)
        return False, str(exc)


async def _send_email(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> tuple[bool, str | None]:
    settings = get_settings()
    if settings.app_env == "test":
        return True, None
    if settings.email_provider == "graph":
        return await _send_email_graph(
            to_email=to_email,
            subject=subject,
            text_body=text_body,
            html_body=html_body,
        )
    return await asyncio.to_thread(
        _send_email_smtp_sync,
        to_email=to_email,
        subject=subject,
        text_body=text_body,
        html_body=html_body,
    )


async def send_otp_email(*, to_email: str, code: str) -> tuple[bool, str | None]:
    settings = get_settings()
    safe_code = html.escape(code)
    text_body = (
        f"Your XecTec 6-digit verification code is: {code}\n\n"
        f"This code expires in {settings.otp_ttl_minutes} minutes.\n"
        "If you did not request this code, you can safely ignore this email."
    )
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 520px; margin: 0 auto; color: #111827;">
      <h2 style="margin-bottom: 8px; color: #0f172a;">Verify your email address</h2>
      <p style="margin-top: 0; color: #475569;">Enter the 6-digit verification code below to confirm ownership of your email:</p>
      <div style="margin: 24px 0; padding: 18px 24px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; text-align: center; font-size: 32px; font-weight: 700; letter-spacing: 8px; color: #0f172a;">
        {safe_code}
      </div>
      <p style="font-size: 13px; color: #64748b;">This code expires in {settings.otp_ttl_minutes} minutes. If you did not request this, you can safely ignore this message.</p>
    </div>
    """
    return await _send_email(
        to_email=to_email,
        subject="Your XecTec verification code",
        text_body=text_body,
        html_body=html_body,
    )


async def send_trial_activated_email(
    *,
    to_email: str,
    full_name: str,
    organization_name: str,
    plan_name: str,
    seat_limit: int,
    trial_days: int,
    trial_ends_at: datetime,
    app_url: str,
    console_url: str,
) -> tuple[bool, str | None]:
    trial_end_label = trial_ends_at.strftime("%d %b %Y")
    safe_name = html.escape(full_name)
    safe_org = html.escape(organization_name)
    safe_plan = html.escape(plan_name)
    safe_app_url = html.escape(app_url)
    safe_console_url = html.escape(console_url)

    text_body = (
        f"Hello {full_name},\n\n"
        f"Your XecTec free trial for {organization_name} is now active!\n\n"
        f"Plan: {plan_name}\n"
        f"Seats: {seat_limit}\n"
        f"Free Trial Duration: {trial_days} days (ends {trial_end_label})\n"
        f"App URL: {app_url}\n"
        f"Account Console: {console_url}\n\n"
        "You can open your XecTec workspace right away using the App URL above.\n"
        "— XecTec Onboarding Team"
    )
    html_body = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 580px; margin: 0 auto; color: #111827;">
      <h2 style="margin-bottom: 8px; color: #0f172a;">Your XecTec Free Trial is Ready</h2>
      <p style="color: #475569;">Hello {safe_name},</p>
      <p style="color: #475569;">Your workspace <strong>{safe_org}</strong> has been provisioned and your <strong>{trial_days}-day free trial</strong> on the <strong>{safe_plan}</strong> plan is now active.</p>
      <table style="width: 100%; border-collapse: collapse; margin: 20px 0; font-size: 14px;">
        <tr><td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #e2e8f0;">Plan</td><td style="padding: 8px 0; font-weight: 600; border-bottom: 1px solid #e2e8f0;">{safe_plan}</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #e2e8f0;">Licensed Seats</td><td style="padding: 8px 0; font-weight: 600; border-bottom: 1px solid #e2e8f0;">{seat_limit}</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b; border-bottom: 1px solid #e2e8f0;">Trial Ends</td><td style="padding: 8px 0; font-weight: 600; border-bottom: 1px solid #e2e8f0;">{trial_end_label}</td></tr>
        <tr><td style="padding: 8px 0; color: #64748b;">App URL</td><td style="padding: 8px 0; font-weight: 600;"><a href="{safe_app_url}" style="color: #2563eb;">{safe_app_url}</a></td></tr>
      </table>
      <div style="margin: 24px 0;">
        <a href="{safe_app_url}" style="display: inline-block; padding: 12px 22px; background: #0f6cbd; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600;">Open XecTec App</a>
        <a href="{safe_console_url}" style="display: inline-block; margin-left: 10px; padding: 12px 18px; background: #f1f5f9; color: #0f172a; text-decoration: none; border-radius: 8px; font-weight: 600;">Account Console</a>
      </div>
      <p style="font-size: 13px; color: #64748b;">If you have any questions during your trial, reply to your onboarding contact and our team will be happy to assist.</p>
    </div>
    """
    return await _send_email(
        to_email=to_email,
        subject=f"Your XecTec Free Trial for {organization_name} is Ready",
        text_body=text_body,
        html_body=html_body,
    )
