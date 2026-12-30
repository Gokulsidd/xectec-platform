"""Authenticated SMTP email delivery for OTP verification and Free Trial activation."""

from __future__ import annotations

import asyncio
import html
import logging
import smtplib
import ssl
from datetime import datetime
from email.message import EmailMessage

from xectec_cp.core.config import get_settings

logger = logging.getLogger("xectec_cp.mailer")


def _send_email_sync(
    *,
    to_email: str,
    subject: str,
    text_body: str,
    html_body: str | None = None,
) -> tuple[bool, str | None]:
    settings = get_settings()
    if settings.app_env == "test":
        return True, None
    if not settings.smtp_host.strip():
        return False, "SMTP_HOST is not configured."

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = settings.smtp_from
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
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(msg)
        else:
            with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=timeout) as smtp:
                if settings.smtp_use_tls:
                    ctx = ssl.create_default_context()
                    smtp.starttls(context=ctx)
                if settings.smtp_username:
                    smtp.login(settings.smtp_username, settings.smtp_password)
                smtp.send_message(msg)
        return True, None
    except Exception as exc:
        logger.warning("SMTP send failed for %s: %s", to_email, exc)
        return False, str(exc)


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
    return await asyncio.to_thread(
        _send_email_sync,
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
    return await asyncio.to_thread(
        _send_email_sync,
        to_email=to_email,
        subject=f"Your XecTec Free Trial for {organization_name} is Ready",
        text_body=text_body,
        html_body=html_body,
    )
