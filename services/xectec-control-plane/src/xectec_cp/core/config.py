from functools import lru_cache
from typing import Literal

from pydantic import Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: Literal["development", "staging", "production", "test"] = "development"
    app_name: str = "xectec-control-plane"
    app_version: str = "1.0.0"
    app_root_path: str = ""
    app_allowed_origins: list[str] = Field(
        default_factory=lambda: [
            "http://localhost:3000",
            "http://localhost:3001",
            "http://localhost:3011",
            "http://localhost:3012",
        ]
    )

    database_url: str = (
        "postgresql+asyncpg://xectec:xectec_dev_password@localhost:5432/xectec_control_plane"
    )
    redis_url: str = "redis://localhost:6379/0"

    jwt_customer_secret: str = (
        "dev-customer-jwt-secret-change-me-in-production-64-bytes-minimum"
    )
    jwt_admin_secret: str = (
        "dev-admin-jwt-secret-change-me-in-production-64-bytes-minimum"
    )
    otp_hmac_secret: str = (
        "dev-otp-hmac-secret-change-me-in-production-64-bytes-minimum"
    )
    bridge_hmac_secret: str = (
        "dev-bridge-hmac-secret-change-me-in-production-64-bytes-minimum"
    )
    entitlement_signing_private_key_pem: str = ""
    entitlement_signing_kid: str = "xectec-ed25519-2026-01"
    entitlement_token_ttl_seconds: int = 86400
    portal_base_url: str = "http://localhost:3000"
    past_due_grace_days: int = 7
    read_only_grace_days: int = 14
    invite_ttl_days: int = 7

    customer_access_ttl_minutes: int = 15
    customer_refresh_ttl_days: int = 14
    admin_access_ttl_minutes: int = 20
    admin_refresh_ttl_hours: int = 12
    otp_ttl_minutes: int = 10
    otp_max_attempts: int = 5

    ms_oidc_client_id: str = ""
    ms_oidc_authority: str = "https://login.microsoftonline.com/common"

    auth_echo_dev_otp: bool = True
    auth_allow_dev_ms_simulator: bool = False
    cookie_secure: bool = False
    enforce_maker_checker: bool = False

    email_provider: Literal["graph", "smtp"] = "smtp"
    email_from: str = ""

    # Microsoft Graph API email provider (recommended for production over HTTPS :443)
    ms_graph_tenant_id: str = ""
    ms_graph_client_id: str = ""
    ms_graph_client_secret: str = ""
    ms_graph_sender_email: str = ""
    ms_graph_timeout_seconds: float = 10.0
    ms_graph_save_to_sent_items: bool = False

    smtp_host: str = "localhost"
    smtp_port: int = 1025
    smtp_username: str = ""
    smtp_password: str = ""
    smtp_access_token: str = ""
    smtp_use_tls: bool = False
    smtp_use_ssl: bool = False
    smtp_timeout_seconds: float = 10.0
    smtp_from: str = "no-reply@xectec.app"

    @field_validator("email_provider", mode="before")
    @classmethod
    def _normalize_email_provider(cls, value: object) -> object:
        if isinstance(value, str):
            return value.strip().lower()
        return value

    @property
    def resolved_graph_sender(self) -> str:
        return (self.email_from or self.ms_graph_sender_email).strip()

    @property
    def resolved_smtp_from(self) -> str:
        return (self.email_from or self.smtp_from).strip()

    upload_dir: str = "./uploads"
    max_upload_bytes: int = 10 * 1024 * 1024

    @model_validator(mode="after")
    def _enforce_production_guardrails(self) -> "Settings":
        if self.app_env == "production":
            if self.auth_echo_dev_otp or self.auth_allow_dev_ms_simulator:
                raise ValueError(
                    "Dev OTP echo and MS simulator MUST be disabled in production."
                )
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be true in production.")
            for field_name in (
                "jwt_customer_secret",
                "jwt_admin_secret",
                "otp_hmac_secret",
                "bridge_hmac_secret",
            ):
                val = getattr(self, field_name)
                if "dev-" in val or len(val) < 32:
                    raise ValueError(
                        f"{field_name} must be a strong >=32-char secret in production."
                    )
            if not self.entitlement_signing_private_key_pem.strip():
                raise ValueError(
                    "ENTITLEMENT_SIGNING_PRIVATE_KEY_PEM must be configured in production."
                )
            if self.email_provider == "graph":
                for field_name in (
                    "ms_graph_tenant_id",
                    "ms_graph_client_id",
                    "ms_graph_client_secret",
                ):
                    if not getattr(self, field_name).strip():
                        raise ValueError(
                            f"{field_name.upper()} must be configured when EMAIL_PROVIDER=graph in production."
                        )
                if not self.resolved_graph_sender:
                    raise ValueError(
                        "EMAIL_FROM (or MS_GRAPH_SENDER_EMAIL) must be configured when EMAIL_PROVIDER=graph in production."
                    )
        return self


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()
