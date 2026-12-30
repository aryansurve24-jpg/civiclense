from typing import Literal
from pydantic import BaseModel, EmailStr, Field

PrimaryRole = Literal["CITIZEN", "ORGANISATION", "PLATFORM_ADMIN"]
OrgType = Literal["NGO", "MUNICIPAL_AUTHORITY"]
OrgMemberRole = Literal["ORGANISATION_ADMIN", "FIELD_OFFICER", "INSPECTOR", "ANALYST"]
OrgStatus = Literal["PENDING_APPROVAL", "ACTIVE", "REJECTED", "SUSPENDED"]
MemberStatus = Literal["ACTIVE", "PENDING", "SUSPENDED", "REMOVED"]
UserStatus = Literal["ACTIVE", "PENDING_APPROVAL", "PENDING_INVITATION", "SUSPENDED"]


class CitizenRegisterRequest(BaseModel):
    full_name: str = Field(min_length=2, max_length=160)
    email: EmailStr
    phone: str = Field(min_length=6, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    accept_terms: bool


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)


class AcceptInvitationRequest(BaseModel):
    token: str = Field(min_length=16, max_length=256)
    full_name: str = Field(min_length=2, max_length=160)
    phone: str | None = Field(default=None, max_length=32)
    password: str = Field(min_length=8, max_length=128)
    confirm_password: str = Field(min_length=8, max_length=128)
    accept_terms: bool


class MemberInviteRequest(BaseModel):
    email: EmailStr
    member_role: OrgMemberRole
    ward_ids: list[str] = Field(default_factory=list)
    permissions: list[str] = Field(default_factory=list)


class MemberUpdateRequest(BaseModel):
    member_role: OrgMemberRole | None = None
    status: Literal["ACTIVE", "SUSPENDED"] | None = None
    ward_ids: list[str] | None = None
    permissions: list[str] | None = None


class AdminCreateOrgRequest(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    org_type: OrgType
    official_email: EmailStr
    contact_number: str | None = Field(default=None, max_length=32)
    registration_identifier: str | None = Field(default=None, max_length=120)
    state: str | None = Field(default=None, max_length=120)
    city: str | None = Field(default=None, max_length=120)
    address: str | None = Field(default=None, max_length=500)
    description: str | None = Field(default=None, max_length=2000)
    admin_email: EmailStr
    initial_status: Literal["ACTIVE", "PENDING_APPROVAL"] = "ACTIVE"


class AdminRejectApplicationRequest(BaseModel):
    reason: str = Field(min_length=5, max_length=1000)


class AdminOrgStatusRequest(BaseModel):
    status: Literal["ACTIVE", "SUSPENDED"]
    reason: str | None = Field(default=None, max_length=1000)


class AdminUserUpdateRequest(BaseModel):
    status: Literal["ACTIVE", "SUSPENDED"] | None = None
    primary_role: PrimaryRole | None = None


class AdminInviteOrgAdminRequest(BaseModel):
    email: EmailStr
    target_org_approval_status: Literal["ACTIVE", "PENDING_APPROVAL"] = "ACTIVE"


class CitizenWardUpdateRequest(BaseModel):
    ward_code: str | None = Field(default=None, max_length=32)
