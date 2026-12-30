import uuid
from datetime import timedelta
from pathlib import Path
from typing import Any
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, Response, UploadFile, status
from pydantic import EmailStr, TypeAdapter, ValidationError
from pymongo.database import Database
from app.api.deps import (
    AuthContext,
    DEFAULT_PERMISSIONS_BY_ROLE,
    get_auth_context,
    get_client_ip,
    iso_or_none,
    require_citizen,
    serialize_user_safe,
)
from app.core.config import settings
from app.core.rate_limit import rate_limiter
from app.core.security import (
    ensure_utc,
    generate_token,
    hash_password,
    hash_token,
    needs_rehash,
    utc_now,
    validate_password_strength,
    verify_password,
)
from app.db.mongo import get_mongo_db, new_id
from app.schemas.auth import (
    AcceptInvitationRequest,
    CitizenRegisterRequest,
    CitizenWardUpdateRequest,
    ForgotPasswordRequest,
    LoginRequest,
    ResetPasswordRequest,
)
from app.services.audit import record_audit
from app.services.email import send_email

router = APIRouter(prefix="/auth", tags=["auth"])
_email_adapter = TypeAdapter(EmailStr)

ALLOWED_DOC_EXTENSIONS = {".pdf", ".png", ".jpg", ".jpeg", ".webp"}
ALLOWED_DOC_TYPES = {"application/pdf", "image/png", "image/jpeg", "image/webp"}


def _set_auth_cookies(response: Response, raw_token: str, csrf_token: str, remember_me: bool) -> None:
    max_age = (
        settings.remember_session_ttl_days * 86400
        if remember_me
        else settings.session_ttl_hours * 3600
    )
    response.set_cookie(
        key=settings.session_cookie_name,
        value=raw_token,
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=max_age,
        path="/",
    )
    response.set_cookie(
        key=settings.csrf_cookie_name,
        value=csrf_token,
        httponly=False,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        max_age=max_age,
        path="/",
    )


def _clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(key=settings.session_cookie_name, path="/")
    response.delete_cookie(key=settings.csrf_cookie_name, path="/")


def _create_session(
    db: Database,
    response: Response,
    request: Request,
    *,
    user: dict[str, Any],
    login_portal: str,
    remember_me: bool,
    active_organisation_id: str | None = None,
) -> dict[str, Any]:
    now = utc_now()
    raw_token = generate_token(32)
    csrf_token = generate_token(24)
    ttl = (
        timedelta(days=settings.remember_session_ttl_days)
        if remember_me
        else timedelta(hours=settings.session_ttl_hours)
    )
    sess_id = new_id()
    session = {
        "_id": sess_id,
        "id": sess_id,
        "user_id": user["id"],
        "token_hash": hash_token(raw_token),
        "csrf_token": csrf_token,
        "login_portal": login_portal,
        "active_organisation_id": active_organisation_id,
        "remember_me": remember_me,
        "ip_address": get_client_ip(request),
        "user_agent": (request.headers.get("user-agent") or "")[:255],
        "expires_at": now + ttl,
        "revoked_at": None,
        "created_at": now,
        "last_seen_at": now,
    }
    db["sessions"].insert_one(session)
    db["users"].update_one({"id": user["id"]}, {"$set": {"last_login_at": now, "updated_at": now}})
    user["last_login_at"] = now
    _set_auth_cookies(response, raw_token, csrf_token, remember_me)
    return session


def _normalize_email(email: str) -> str:
    try:
        return str(_email_adapter.validate_python(email.strip().lower())).lower()
    except ValidationError as exc:
        raise HTTPException(status_code=status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Invalid email address.") from exc


@router.get("/csrf")
def get_csrf_token(ctx: AuthContext = Depends(get_auth_context)):
    return {"csrf_token": ctx.session["csrf_token"]}


@router.get("/me")
def get_me(ctx: AuthContext = Depends(get_auth_context), db: Database = Depends(get_mongo_db)):
    return {
        "user": serialize_user_safe(ctx.user, db, active_org_id=ctx.session.get("active_organisation_id")),
        "login_portal": ctx.session["login_portal"],
        "csrf_token": ctx.session["csrf_token"],
    }


@router.post("/register/citizen", status_code=status.HTTP_201_CREATED)
def register_citizen(
    payload: CitizenRegisterRequest,
    request: Request,
    response: Response,
    db: Database = Depends(get_mongo_db),
):
    ip = get_client_ip(request) or "unknown"
    rate_limiter.check(f"reg_citizen:{ip}", limit=10, window_seconds=300)

    if not payload.accept_terms:
        raise HTTPException(status_code=400, detail="You must accept the terms and privacy notice.")
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    pwd_err = validate_password_strength(payload.password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)

    email = payload.email.strip().lower()
    if db["users"].find_one({"email": email}) is not None:
        raise HTTPException(status_code=409, detail="An account with this email already exists.")

    now = utc_now()
    user_id = new_id()
    # Role is strictly server-assigned; citizens cannot choose or escalate their role.
    user = {
        "_id": user_id,
        "id": user_id,
        "full_name": payload.full_name.strip(),
        "email": email,
        "phone": payload.phone.strip(),
        "password_hash": hash_password(payload.password),
        "primary_role": "CITIZEN",
        "status": "ACTIVE",
        "has_citizen_profile": True,
        "ward_code": None,
        "terms_accepted_at": now,
        "privacy_accepted_at": now,
        "last_login_at": None,
        "created_at": now,
        "updated_at": now,
    }
    db["users"].insert_one(user)

    record_audit(
        db,
        action="citizen.registered",
        target_type="user",
        target_id=user["id"],
        actor=user,
        ip_address=ip,
    )

    session = _create_session(db, response, request, user=user, login_portal="CITIZEN", remember_me=False)
    return {
        "user": serialize_user_safe(user, db),
        "redirect_to": "/dashboard/citizen",
        "csrf_token": session["csrf_token"],
    }


@router.post("/register/organisation", status_code=status.HTTP_201_CREATED)
async def register_organisation(
    request: Request,
    organisation_name: str = Form(..., min_length=2, max_length=200),
    org_type: str = Form(...),
    official_email: str = Form(...),
    contact_number: str = Form(..., min_length=6, max_length=32),
    registration_identifier: str = Form(default="", max_length=120),
    state: str = Form(..., min_length=2, max_length=120),
    city: str = Form(..., min_length=2, max_length=120),
    address: str = Form(..., min_length=4, max_length=500),
    description: str = Form(..., min_length=10, max_length=2000),
    admin_full_name: str = Form(..., min_length=2, max_length=160),
    admin_email: str = Form(...),
    password: str = Form(..., min_length=8, max_length=128),
    confirm_password: str = Form(..., min_length=8, max_length=128),
    supporting_document: UploadFile | None = File(default=None),
    db: Database = Depends(get_mongo_db),
):
    ip = get_client_ip(request) or "unknown"
    rate_limiter.check(f"reg_org:{ip}", limit=8, window_seconds=600)

    if org_type not in {"NGO", "MUNICIPAL_AUTHORITY"}:
        raise HTTPException(status_code=400, detail="Organisation type must be NGO or MUNICIPAL_AUTHORITY.")
    if password != confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    pwd_err = validate_password_strength(password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)

    org_email = _normalize_email(official_email)
    applicant_email = _normalize_email(admin_email)

    if db["organisations"].find_one({"official_email": org_email}) is not None:
        raise HTTPException(status_code=409, detail="An organisation with this official email already exists.")
    if db["users"].find_one({"email": applicant_email}) is not None:
        raise HTTPException(status_code=409, detail="A user account with this administrator email already exists.")

    doc_key = None
    doc_name = None
    doc_type = None
    doc_size = None
    if supporting_document and supporting_document.filename:
        ext = Path(supporting_document.filename).suffix.lower()
        if ext not in ALLOWED_DOC_EXTENSIONS:
            raise HTTPException(status_code=400, detail="Supporting document must be PDF, PNG, JPG, or WEBP.")
        content_type = supporting_document.content_type or ""
        if content_type and content_type not in ALLOWED_DOC_TYPES:
            raise HTTPException(status_code=400, detail="Unsupported document MIME type.")
        raw = await supporting_document.read(settings.max_upload_bytes + 1)
        if len(raw) > settings.max_upload_bytes:
            raise HTTPException(status_code=400, detail="Supporting document exceeds the maximum allowed size.")
        settings.upload_dir.mkdir(parents=True, exist_ok=True)
        doc_key = f"{uuid.uuid4()}{ext}"
        (settings.upload_dir / doc_key).write_bytes(raw)
        doc_name = Path(supporting_document.filename).name[:255]
        doc_type = content_type or "application/octet-stream"
        doc_size = len(raw)

    now = utc_now()
    org_id = new_id()
    org = {
        "_id": org_id,
        "id": org_id,
        "name": organisation_name.strip(),
        "org_type": org_type,
        "official_email": org_email,
        "contact_number": contact_number.strip(),
        "registration_identifier": registration_identifier.strip() or None,
        "state": state.strip(),
        "city": city.strip(),
        "address": address.strip(),
        "description": description.strip(),
        "status": "PENDING_APPROVAL",
        "approved_by_user_id": None,
        "approved_at": None,
        "rejection_reason": None,
        "created_at": now,
        "updated_at": now,
    }
    db["organisations"].insert_one(org)

    user_id = new_id()
    applicant = {
        "_id": user_id,
        "id": user_id,
        "full_name": admin_full_name.strip(),
        "email": applicant_email,
        "phone": contact_number.strip(),
        "password_hash": hash_password(password),
        "primary_role": "ORGANISATION",
        "status": "PENDING_APPROVAL",
        "has_citizen_profile": False,
        "terms_accepted_at": now,
        "privacy_accepted_at": now,
        "last_login_at": None,
        "created_at": now,
        "updated_at": now,
    }
    db["users"].insert_one(applicant)

    mem_id = new_id()
    db["organisation_members"].insert_one(
        {
            "_id": mem_id,
            "id": mem_id,
            "organisation_id": org_id,
            "user_id": user_id,
            "member_role": "ORGANISATION_ADMIN",
            "status": "PENDING",
            "ward_ids": [],
            "permissions": list(DEFAULT_PERMISSIONS_BY_ROLE["ORGANISATION_ADMIN"]),
            "joined_at": None,
            "created_at": now,
            "updated_at": now,
        }
    )

    app_id = new_id()
    db["organisation_applications"].insert_one(
        {
            "_id": app_id,
            "id": app_id,
            "organisation_id": org_id,
            "applicant_user_id": user_id,
            "status": "PENDING_APPROVAL",
            "doc_storage_key": doc_key,
            "doc_original_name": doc_name,
            "doc_content_type": doc_type,
            "doc_size_bytes": doc_size,
            "submitted_at": now,
            "reviewed_by_user_id": None,
            "reviewed_at": None,
            "rejection_reason": None,
        }
    )

    record_audit(
        db,
        action="organisation.application_submitted",
        target_type="organisation_application",
        target_id=app_id,
        actor=applicant,
        organisation_id=org_id,
        details={"org_name": org["name"], "org_type": org["org_type"]},
        ip_address=ip,
    )

    email_result = send_email(
        to_email=applicant["email"],
        subject=f"CIVICLENS application received: {org['name']}",
        body_text=(
            f"Your {org['org_type']} application for {org['name']} has been received and is pending "
            "platform administrator review. Operational dashboard access will be enabled once approved."
        ),
    )

    return {
        "application_id": app_id,
        "organisation_id": org_id,
        "organisation_name": org["name"],
        "organisation_status": "PENDING_APPROVAL",
        "message": (
            "Application submitted and set to PENDING_APPROVAL. "
            "You will not have operational dashboard access until a platform administrator approves it."
        ),
        "email_sent": email_result.email_sent,
        "email_status": email_result.status,
    }


def _authenticate_portal(
    payload: LoginRequest,
    portal: str,
    request: Request,
    response: Response,
    db: Database,
):
    ip = get_client_ip(request) or "unknown"
    email = payload.email.strip().lower()
    rate_limiter.check(f"login:{portal}:{ip}:{email}", limit=10, window_seconds=300)

    user = db["users"].find_one({"email": email})
    if user is None or not verify_password(payload.password, user["password_hash"]):
        record_audit(
            db,
            action="auth.login_failed",
            target_type="user",
            actor_email=email,
            actor_role=portal,
            details={"reason": "invalid_credentials", "portal": portal},
            ip_address=ip,
        )
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid email or password.")

    if user["status"] == "SUSPENDED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been suspended.")
    if user["status"] == "PENDING_INVITATION":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Please accept your invitation link to activate your account.")

    active_org_id: str | None = None
    redirect_to = "/dashboard/citizen"

    if portal == "CITIZEN":
        if user["primary_role"] != "CITIZEN" and not user.get("has_citizen_profile", False):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Please sign in using your assigned portal.")
        if user["status"] != "ACTIVE":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your citizen account is not active.")
        redirect_to = "/dashboard/citizen"

    elif portal == "ORGANISATION":
        memberships = list(
            db["organisation_members"].find(
                {"user_id": user["id"], "status": {"$ne": "REMOVED"}}
            )
        )
        if not memberships:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No organisation membership is associated with this account.")

        active_membership = None
        pending_org = False
        rejected_org = False
        suspended_org = False
        suspended_member = False

        for m in memberships:
            org = db["organisations"].find_one({"id": m["organisation_id"]})
            if not org:
                continue
            if org["status"] == "ACTIVE" and m["status"] == "ACTIVE":
                active_membership = m
                active_org_id = org["id"]
                break
            if org["status"] == "PENDING_APPROVAL":
                pending_org = True
            elif org["status"] == "REJECTED":
                rejected_org = True
            elif org["status"] == "SUSPENDED":
                suspended_org = True
            elif m["status"] == "SUSPENDED":
                suspended_member = True

        if active_membership is None:
            if pending_org:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="Your organisation application is pending approval. Operational access is restricted until approved.",
                )
            if rejected_org:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your organisation application was rejected.")
            if suspended_org:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your organisation is currently suspended.")
            if suspended_member:
                raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your organisation membership is suspended.")
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No active organisation membership found.")
        redirect_to = "/dashboard/organisation"

    elif portal == "PLATFORM_ADMIN":
        if user["primary_role"] != "PLATFORM_ADMIN" or user["status"] != "ACTIVE":
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform administrator access required.")
        redirect_to = "/dashboard/admin"

    if needs_rehash(user["password_hash"]):
        db["users"].update_one({"id": user["id"]}, {"$set": {"password_hash": hash_password(payload.password)}})

    session = _create_session(
        db,
        response,
        request,
        user=user,
        login_portal=portal,
        remember_me=payload.remember_me,
        active_organisation_id=active_org_id,
    )
    record_audit(
        db,
        action="auth.login_success",
        target_type="user",
        target_id=user["id"],
        actor=user,
        organisation_id=active_org_id,
        details={"portal": portal, "remember_me": payload.remember_me},
        ip_address=ip,
    )

    return {
        "user": serialize_user_safe(user, db, active_org_id=active_org_id),
        "redirect_to": redirect_to,
        "csrf_token": session["csrf_token"],
    }


@router.post("/login/citizen")
def login_citizen(payload: LoginRequest, request: Request, response: Response, db: Database = Depends(get_mongo_db)):
    return _authenticate_portal(payload, "CITIZEN", request, response, db)


@router.post("/login/organisation")
def login_organisation(payload: LoginRequest, request: Request, response: Response, db: Database = Depends(get_mongo_db)):
    return _authenticate_portal(payload, "ORGANISATION", request, response, db)


@router.post("/login/admin")
def login_admin(payload: LoginRequest, request: Request, response: Response, db: Database = Depends(get_mongo_db)):
    return _authenticate_portal(payload, "PLATFORM_ADMIN", request, response, db)


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    ctx: AuthContext = Depends(get_auth_context),
    db: Database = Depends(get_mongo_db),
):
    db["sessions"].update_one({"id": ctx.session["id"]}, {"$set": {"revoked_at": utc_now()}})
    record_audit(
        db,
        action="auth.logout",
        target_type="session",
        target_id=ctx.session["id"],
        actor=ctx.user,
        organisation_id=ctx.session.get("active_organisation_id"),
        ip_address=get_client_ip(request),
    )
    _clear_auth_cookies(response)
    return {"message": "Signed out successfully."}


@router.post("/forgot-password")
def forgot_password(payload: ForgotPasswordRequest, request: Request, db: Database = Depends(get_mongo_db)):
    ip = get_client_ip(request) or "unknown"
    email = payload.email.strip().lower()
    rate_limiter.check(f"forgot:{ip}:{email}", limit=6, window_seconds=300)

    user = db["users"].find_one({"email": email})
    email_sent = False
    email_status = "not_configured" if not settings.smtp_configured else "queued"
    dev_link = None

    if user is not None and user["status"] != "SUSPENDED":
        now = utc_now()
        db["password_reset_tokens"].update_many(
            {"user_id": user["id"], "used_at": None},
            {"$set": {"used_at": now}},
        )

        raw_token = generate_token(32)
        tok_id = new_id()
        db["password_reset_tokens"].insert_one(
            {
                "_id": tok_id,
                "id": tok_id,
                "user_id": user["id"],
                "token_hash": hash_token(raw_token),
                "expires_at": now + timedelta(minutes=settings.password_reset_ttl_minutes),
                "used_at": None,
                "created_at": now,
            }
        )
        record_audit(
            db,
            action="auth.password_reset_requested",
            target_type="user",
            target_id=user["id"],
            actor=user,
            ip_address=ip,
        )

        reset_url = f"{settings.frontend_origin}/reset-password?token={raw_token}"
        result = send_email(
            to_email=user["email"],
            subject="Reset your CIVICLENS password",
            body_text=(
                f"Use the following link within {settings.password_reset_ttl_minutes} minutes "
                f"to reset your CIVICLENS password:\n\n{reset_url}"
            ),
            action_url=reset_url,
        )
        email_sent = result.email_sent
        email_status = result.status
        dev_link = result.dev_link

    resp: dict[str, Any] = {
        "message": "If an eligible account exists for that email, a password reset link has been generated.",
        "email_sent": email_sent,
        "email_status": email_status,
    }
    if dev_link:
        resp["dev_reset_link"] = dev_link
    return resp


@router.post("/reset-password")
def reset_password(payload: ResetPasswordRequest, request: Request, db: Database = Depends(get_mongo_db)):
    ip = get_client_ip(request) or "unknown"
    rate_limiter.check(f"reset:{ip}", limit=10, window_seconds=300)

    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")
    pwd_err = validate_password_strength(payload.password)
    if pwd_err:
        raise HTTPException(status_code=400, detail=pwd_err)

    token_row = db["password_reset_tokens"].find_one({"token_hash": hash_token(payload.token)})
    now = utc_now()
    if token_row is None or token_row.get("used_at") is not None:
        raise HTTPException(status_code=400, detail="Invalid or already used password reset token.")
    expires_at = ensure_utc(token_row.get("expires_at"))
    if expires_at is None or expires_at <= now:
        raise HTTPException(status_code=400, detail="Password reset token has expired.")

    user = db["users"].find_one({"id": token_row["user_id"]})
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid reset token.")

    db["users"].update_one(
        {"id": user["id"]},
        {"$set": {"password_hash": hash_password(payload.password), "updated_at": now}},
    )
    db["password_reset_tokens"].update_one({"id": token_row["id"]}, {"$set": {"used_at": now}})
    db["sessions"].update_many(
        {"user_id": user["id"], "revoked_at": None},
        {"$set": {"revoked_at": now}},
    )

    record_audit(
        db,
        action="auth.password_reset_completed",
        target_type="user",
        target_id=user["id"],
        actor=user,
        ip_address=ip,
    )
    return {"message": "Password updated successfully. Please sign in with your new password."}


@router.get("/invitations/preview")
def preview_invitation(token: str, db: Database = Depends(get_mongo_db)):
    invite = db["organisation_invitations"].find_one({"token_hash": hash_token(token)})
    now = utc_now()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if invite["status"] == "REVOKED":
        raise HTTPException(status_code=400, detail="This invitation has been revoked.")
    if invite["status"] == "ACCEPTED":
        raise HTTPException(status_code=400, detail="This invitation has already been used.")
    expires_at = ensure_utc(invite.get("expires_at"))
    if expires_at is None or expires_at <= now:
        db["organisation_invitations"].update_one({"id": invite["id"]}, {"$set": {"status": "EXPIRED"}})
        raise HTTPException(status_code=400, detail="This invitation has expired.")

    org = db["organisations"].find_one({"id": invite["organisation_id"]})
    if org is None:
        raise HTTPException(status_code=404, detail="Organisation not found.")

    existing_user = db["users"].find_one({"email": invite["email"]})
    return {
        "email": invite["email"],
        "invite_kind": invite["invite_kind"],
        "member_role": invite["member_role"],
        "organisation_name": org["name"],
        "organisation_type": org["org_type"],
        "target_org_approval_status": invite["target_org_approval_status"],
        "existing_account": existing_user is not None,
        "expires_at": iso_or_none(expires_at),
    }


@router.post("/invitations/accept")
def accept_invitation(
    payload: AcceptInvitationRequest,
    request: Request,
    response: Response,
    db: Database = Depends(get_mongo_db),
):
    ip = get_client_ip(request) or "unknown"
    rate_limiter.check(f"accept_inv:{ip}", limit=12, window_seconds=300)

    if not payload.accept_terms:
        raise HTTPException(status_code=400, detail="You must accept the terms and privacy notice.")
    if payload.password != payload.confirm_password:
        raise HTTPException(status_code=400, detail="Passwords do not match.")

    invite = db["organisation_invitations"].find_one({"token_hash": hash_token(payload.token)})
    now = utc_now()
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if invite["status"] == "REVOKED":
        raise HTTPException(status_code=400, detail="This invitation has been revoked.")
    if invite["status"] == "ACCEPTED":
        raise HTTPException(status_code=400, detail="This invitation has already been accepted.")
    expires_at = ensure_utc(invite.get("expires_at"))
    if expires_at is None or expires_at <= now:
        db["organisation_invitations"].update_one({"id": invite["id"]}, {"$set": {"status": "EXPIRED"}})
        raise HTTPException(status_code=400, detail="This invitation has expired.")

    org = db["organisations"].find_one({"id": invite["organisation_id"]})
    if org is None:
        raise HTTPException(status_code=404, detail="Organisation not found.")

    user = db["users"].find_one({"email": invite["email"]})
    if user is None:
        pwd_err = validate_password_strength(payload.password)
        if pwd_err:
            raise HTTPException(status_code=400, detail=pwd_err)
        user_id = new_id()
        user = {
            "_id": user_id,
            "id": user_id,
            "full_name": payload.full_name.strip(),
            "email": invite["email"],
            "phone": payload.phone.strip() if payload.phone else None,
            "password_hash": hash_password(payload.password),
            "primary_role": "ORGANISATION",
            "status": (
                "ACTIVE"
                if invite["target_org_approval_status"] == "ACTIVE" or org["status"] == "ACTIVE"
                else "PENDING_APPROVAL"
            ),
            "has_citizen_profile": False,
            "terms_accepted_at": now,
            "privacy_accepted_at": now,
            "last_login_at": None,
            "created_at": now,
            "updated_at": now,
        }
        db["users"].insert_one(user)
    else:
        if user["status"] == "SUSPENDED":
            raise HTTPException(status_code=403, detail="Your account is suspended.")
        if not verify_password(payload.password, user["password_hash"]):
            raise HTTPException(
                status_code=400,
                detail="An account already exists for this email. Enter your existing account password to link this organisation membership.",
            )

    if invite["invite_kind"] == "ORG_ADMIN" and org["status"] != "SUSPENDED":
        org_updates: dict[str, Any] = {"status": invite["target_org_approval_status"], "updated_at": now}
        if invite["target_org_approval_status"] == "ACTIVE":
            org_updates["approved_at"] = org.get("approved_at") or now
            db["users"].update_one({"id": user["id"]}, {"$set": {"status": "ACTIVE", "updated_at": now}})
            user["status"] = "ACTIVE"
        db["organisations"].update_one({"id": org["id"]}, {"$set": org_updates})
        org["status"] = invite["target_org_approval_status"]

    member_status = "ACTIVE" if org["status"] == "ACTIVE" else "PENDING"
    existing_member = db["organisation_members"].find_one(
        {"organisation_id": org["id"], "user_id": user["id"]}
    )
    if existing_member is None:
        mem_id = new_id()
        db["organisation_members"].insert_one(
            {
                "_id": mem_id,
                "id": mem_id,
                "organisation_id": org["id"],
                "user_id": user["id"],
                "member_role": invite["member_role"],
                "status": member_status,
                "ward_ids": invite.get("ward_ids", []),
                "permissions": invite.get("permissions", []),
                "joined_at": now if member_status == "ACTIVE" else None,
                "created_at": now,
                "updated_at": now,
            }
        )
    else:
        mem_updates: dict[str, Any] = {
            "member_role": invite["member_role"],
            "status": member_status,
            "ward_ids": invite.get("ward_ids", []),
            "permissions": invite.get("permissions", []),
            "updated_at": now,
        }
        if member_status == "ACTIVE" and existing_member.get("joined_at") is None:
            mem_updates["joined_at"] = now
        db["organisation_members"].update_one({"id": existing_member["id"]}, {"$set": mem_updates})

    db["organisation_invitations"].update_one(
        {"id": invite["id"]},
        {"$set": {"status": "ACCEPTED", "accepted_by_user_id": user["id"], "accepted_at": now, "updated_at": now}},
    )

    record_audit(
        db,
        action="organisation.invitation_accepted",
        target_type="organisation_invitation",
        target_id=invite["id"],
        actor=user,
        organisation_id=org["id"],
        details={"member_role": invite["member_role"], "org_status": org["status"]},
        ip_address=ip,
    )

    if org["status"] == "ACTIVE":
        session = _create_session(
            db,
            response,
            request,
            user=user,
            login_portal="ORGANISATION",
            remember_me=False,
            active_organisation_id=org["id"],
        )
        return {
            "message": f"Invitation accepted. Welcome to {org['name']}.",
            "organisation_status": org["status"],
            "redirect_to": "/dashboard/organisation",
            "user": serialize_user_safe(user, db, active_org_id=org["id"]),
            "csrf_token": session["csrf_token"],
        }

    return {
        "message": f"Invitation accepted for {org['name']}. Organisation status is {org['status']}; operational access awaits approval.",
        "organisation_status": org["status"],
        "redirect_to": "/login/organisation",
    }


@router.patch("/me/ward")
def update_my_ward(
    payload: CitizenWardUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_citizen),
    db: Database = Depends(get_mongo_db),
):
    """
    Persists a citizen's personal associated ward (`ward_code`) in MongoDB.
    Validates strictly against the backend `wards` collection; rejects arbitrary codes.
    Passing null clears the association.
    """
    next_code: str | None = payload.ward_code.strip().upper() if payload.ward_code else None
    if next_code:
        ward_doc = db["wards"].find_one({"code": next_code})
        if ward_doc is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown ward code '{next_code}'. Please select a supported ward.",
            )

    now = utc_now()
    db["users"].update_one(
        {"id": ctx.user["id"]},
        {"$set": {"ward_code": next_code, "updated_at": now}},
    )
    updated_user = db["users"].find_one({"id": ctx.user["id"]})
    assert updated_user is not None

    record_audit(
        db,
        action="citizen.ward_updated",
        target_type="user",
        target_id=ctx.user["id"],
        actor=updated_user,
        details={"previous_ward_code": ctx.user.get("ward_code"), "new_ward_code": next_code},
        ip_address=get_client_ip(request),
    )

    return {
        "user": serialize_user_safe(
            updated_user, db, active_org_id=ctx.session.get("active_organisation_id")
        ),
        "message": (
            f"Associated ward updated to {next_code}."
            if next_code
            else "Associated ward cleared."
        ),
    }
