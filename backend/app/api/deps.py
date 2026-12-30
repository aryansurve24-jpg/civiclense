from dataclasses import dataclass
from typing import Any
from fastapi import Depends, HTTPException, Request, status
from pymongo.database import Database
from app.core.config import settings
from app.core.security import constant_time_equal, ensure_utc, hash_token, utc_now
from app.db.mongo import get_mongo_db

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}

DEFAULT_PERMISSIONS_BY_ROLE: dict[str, list[str]] = {
    "ORGANISATION_ADMIN": [
        "org:read",
        "org:manage_members",
        "org:invite_members",
        "org:assign_wards",
        "inspections:read",
        "inspections:write",
        "analytics:read",
    ],
    "FIELD_OFFICER": ["org:read", "inspections:read", "inspections:write"],
    "INSPECTOR": ["org:read", "inspections:read", "inspections:write"],
    "ANALYST": ["org:read", "inspections:read", "analytics:read"],
}


@dataclass
class AuthContext:
    user: dict[str, Any]
    session: dict[str, Any]
    active_membership: dict[str, Any] | None = None
    active_organisation: dict[str, Any] | None = None


def get_client_ip(request: Request) -> str | None:
    fwd = request.headers.get("x-forwarded-for")
    if fwd:
        return fwd.split(",")[0].strip()[:64]
    return request.client.host if request.client else None


def iso_or_none(dt: Any) -> str | None:
    if dt is None:
        return None
    utc_dt = ensure_utc(dt)
    return utc_dt.isoformat() if utc_dt else None


def serialize_user_safe(
    user: dict[str, Any], db: Database, active_org_id: str | None = None
) -> dict[str, Any]:
    memberships = list(
        db["organisation_members"].find(
            {"user_id": user["id"], "status": {"$ne": "REMOVED"}}
        )
    )

    membership_items = []
    for m in memberships:
        org = db["organisations"].find_one({"id": m["organisation_id"]})
        if not org:
            continue
        membership_items.append(
            {
                "id": m["id"],
                "organisation_id": org["id"],
                "organisation_name": org["name"],
                "organisation_type": org["org_type"],
                "organisation_status": org["status"],
                "member_role": m["member_role"],
                "status": m["status"],
                "ward_ids": m.get("ward_ids", []),
                "permissions": m.get("permissions", []),
                "joined_at": iso_or_none(m.get("joined_at")),
            }
        )

    return {
        "id": user["id"],
        "full_name": user["full_name"],
        "email": user["email"],
        "phone": user.get("phone"),
        "primary_role": user["primary_role"],
        "status": user["status"],
        "has_citizen_profile": bool(user.get("has_citizen_profile", False)),
        "ward_code": user.get("ward_code"),
        "active_organisation_id": active_org_id,
        "memberships": membership_items,
        "last_login_at": iso_or_none(user.get("last_login_at")),
        "created_at": iso_or_none(user.get("created_at")),
    }


def get_auth_context(request: Request, db: Database = Depends(get_mongo_db)) -> AuthContext:
    raw_token = request.cookies.get(settings.session_cookie_name)
    if not raw_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")

    token_hash = hash_token(raw_token)
    session = db["sessions"].find_one({"token_hash": token_hash})
    now = utc_now()

    if session is None or session.get("revoked_at") is not None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session is invalid or revoked.")

    expires_at = ensure_utc(session.get("expires_at"))
    if expires_at is None or expires_at <= now:
        db["sessions"].update_one({"id": session["id"]}, {"$set": {"revoked_at": now}})
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Session has expired.")

    user = db["users"].find_one({"id": session["user_id"]})
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Account not found.")

    if user["status"] == "SUSPENDED":
        db["sessions"].update_one({"id": session["id"]}, {"$set": {"revoked_at": now}})
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your account has been suspended.")

    # Double-submit CSRF check on every state-changing authenticated request
    if request.method.upper() not in SAFE_METHODS:
        csrf_header = request.headers.get("x-csrf-token", "")
        csrf_cookie = request.cookies.get(settings.csrf_cookie_name, "")
        if (
            not csrf_header
            or not csrf_cookie
            or not constant_time_equal(csrf_header, session["csrf_token"])
            or not constant_time_equal(csrf_cookie, session["csrf_token"])
        ):
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF verification failed.")

    active_membership = None
    active_org = None
    active_org_id = session.get("active_organisation_id")
    if active_org_id:
        active_org = db["organisations"].find_one({"id": active_org_id})
        active_membership = db["organisation_members"].find_one(
            {"organisation_id": active_org_id, "user_id": user["id"]}
        )

    db["sessions"].update_one({"id": session["id"]}, {"$set": {"last_seen_at": now}})
    session["last_seen_at"] = now

    return AuthContext(
        user=user,
        session=session,
        active_membership=active_membership,
        active_organisation=active_org,
    )


def require_platform_admin(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
    if ctx.user["primary_role"] != "PLATFORM_ADMIN" or ctx.user["status"] != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Platform administrator access required.")
    return ctx


def require_citizen(ctx: AuthContext = Depends(get_auth_context)) -> AuthContext:
    if ctx.user["status"] != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Active account required.")
    if ctx.user["primary_role"] != "CITIZEN" and not ctx.user.get("has_citizen_profile", False):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Citizen access required.")
    return ctx


def require_approved_org_member(
    organisation_id: str | None = None,
    ctx: AuthContext = Depends(get_auth_context),
    db: Database = Depends(get_mongo_db),
) -> AuthContext:
    target_org_id = organisation_id or ctx.session.get("active_organisation_id")
    if not target_org_id:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="No active organisation membership.")

    org = db["organisations"].find_one({"id": target_org_id})
    if org is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Organisation not found.")

    membership = db["organisation_members"].find_one(
        {"organisation_id": target_org_id, "user_id": ctx.user["id"]}
    )
    if membership is None or membership["status"] == "REMOVED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="You do not belong to this organisation.")
    if membership["status"] == "SUSPENDED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your organisation membership is suspended.")
    if org["status"] == "PENDING_APPROVAL":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation application is pending approval.")
    if org["status"] == "REJECTED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation application was rejected.")
    if org["status"] == "SUSPENDED":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation is suspended.")
    if org["status"] != "ACTIVE" or membership["status"] != "ACTIVE":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation membership is not active.")

    return AuthContext(
        user=ctx.user,
        session=ctx.session,
        active_membership=membership,
        active_organisation=org,
    )


def require_org_admin_for(org_id: str, ctx: AuthContext, db: Database) -> AuthContext:
    verified = require_approved_org_member(organisation_id=org_id, ctx=ctx, db=db)
    assert verified.active_membership is not None
    if verified.active_membership["member_role"] != "ORGANISATION_ADMIN":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Organisation administrator role required.")
    return verified
