from datetime import datetime

from pydantic import EmailStr, Field

from xectec_cp.core.schemas import CamelModel
from xectec_cp.modules.identity.models import AdminRole


class SendOtpRequest(CamelModel):
    email: EmailStr


class SendOtpResponse(CamelModel):
    email: str
    expires_in_seconds: int
    dev_otp: str | None = None


class VerifyOtpRequest(CamelModel):
    email: EmailStr
    code: str = Field(min_length=6, max_length=6, pattern=r"^\d{6}$")
    full_name: str | None = Field(default=None, max_length=160)


class MicrosoftVerifyRequest(CamelModel):
    """Links a verified Microsoft Entra (/common) identity to the user account."""

    email: EmailStr
    full_name: str = Field(min_length=1, max_length=160)
    ms_oid: str = Field(min_length=8, max_length=64)
    ms_tid: str = Field(min_length=8, max_length=64)
    id_token: str | None = None


class CustomerUserOut(CamelModel):
    id: str
    email: str
    full_name: str
    phone: str | None = None
    ms_oid: str | None = None
    ms_tid: str | None = None
    is_ms_verified: bool
    is_email_verified: bool
    status: str
    last_login_at: datetime | None = None
    created_at: datetime


class CustomerAuthResponse(CamelModel):
    user: CustomerUserOut
    access_token: str
    expires_in_seconds: int


class AdminLoginRequest(CamelModel):
    email: EmailStr
    password: str = Field(min_length=6, max_length=128)


class AdminUserOut(CamelModel):
    id: str
    email: str
    full_name: str
    role: str
    is_active: bool
    last_login_at: datetime | None = None
    created_at: datetime


class AdminAuthResponse(CamelModel):
    admin: AdminUserOut
    access_token: str
    expires_in_seconds: int


class CreateAdminStaffRequest(CamelModel):
    email: EmailStr
    full_name: str = Field(min_length=2, max_length=160)
    password: str = Field(min_length=10, max_length=128)
    role: AdminRole = AdminRole.OPS_ADMIN
