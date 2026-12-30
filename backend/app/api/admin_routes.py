from datetime import timedelta
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import FileResponse
from pymongo import DESCENDING
from pymongo.database import Database
from app.api.deps import (
    AuthContext,
    DEFAULT_PERMISSIONS_BY_ROLE,
    get_client_ip,
    iso_or_none,
    require_platform_admin,
)
from app.core.config import settings
from app.core.security import generate_token, hash_token, utc_now
from app.db.mongo import get_mongo_db, new_id
from app.schemas.auth import (
    AdminCreateOrgRequest,
    AdminInviteOrgAdminRequest,
    AdminOrgStatusRequest,
    AdminRejectApplicationRequest,
    AdminUserUpdateRequest,
)
from app.services.audit import record_audit
from app.services.email import send_email

router = APIRouter(prefix="/admin", tags=["platform-admin"])


@router.get("/applications")
def list_applications(
    status_filter: str | None = None,
    _ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    query = {"status": status_filter} if status_filter else {}
    rows = list(db["organisation_applications"].find(query).sort("submitted_at", DESCENDING))

    items = []
    for app_row in rows:
        org = db["organisations"].find_one({"id": app_row["organisation_id"]})
        applicant = db["users"].find_one({"id": app_row["applicant_user_id"]})
        if not org or not applicant:
            continue
        items.append(
            {
                "id": app_row["id"],
                "status": app_row["status"],
                "submitted_at": iso_or_none(app_row.get("submitted_at")),
                "reviewed_at": iso_or_none(app_row.get("reviewed_at")),
                "rejection_reason": app_row.get("rejection_reason"),
                "has_document": bool(app_row.get("doc_storage_key")),
                "document_name": app_row.get("doc_original_name"),
                "organisation": {
                    "id": org["id"],
                    "name": org["name"],
                    "org_type": org["org_type"],
                    "official_email": org["official_email"],
                    "contact_number": org.get("contact_number"),
                    "registration_identifier": org.get("registration_identifier"),
                    "state": org.get("state"),
                    "city": org.get("city"),
                    "address": org.get("address"),
                    "description": org.get("description"),
                    "status": org["status"],
                },
                "applicant": {
                    "id": applicant["id"],
                    "full_name": applicant["full_name"],
                    "email": applicant["email"],
                },
            }
        )
    return {"items": items}


@router.get("/applications/{application_id}/document")
def download_application_document(
    application_id: str,
    _ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    app_row = db["organisation_applications"].find_one({"id": application_id})
    if app_row is None or not app_row.get("doc_storage_key"):
        raise HTTPException(status_code=404, detail="Supporting document not found.")
    file_path = (settings.upload_dir / app_row["doc_storage_key"]).resolve()
    if settings.upload_dir not in file_path.parents or not file_path.exists():
        raise HTTPException(status_code=404, detail="Supporting document file is missing.")
    return FileResponse(
        path=file_path,
        media_type=app_row.get("doc_content_type") or "application/octet-stream",
        filename=app_row.get("doc_original_name") or file_path.name,
    )


@router.post("/applications/{application_id}/approve")
def approve_application(
    application_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    app_row = db["organisation_applications"].find_one({"id": application_id})
    if app_row is None:
        raise HTTPException(status_code=404, detail="Application not found.")
    if app_row["status"] != "PENDING_APPROVAL":
        raise HTTPException(status_code=400, detail="Only pending applications can be approved.")

    org = db["organisations"].find_one({"id": app_row["organisation_id"]})
    applicant = db["users"].find_one({"id": app_row["applicant_user_id"]})
    if org is None or applicant is None:
        raise HTTPException(status_code=404, detail="Related organisation or applicant not found.")

    now = utc_now()
    db["organisation_applications"].update_one(
        {"id": application_id},
        {
            "$set": {
                "status": "APPROVED",
                "reviewed_by_user_id": ctx.user["id"],
                "reviewed_at": now,
                "rejection_reason": None,
            }
        },
    )
    db["organisations"].update_one(
        {"id": org["id"]},
        {
            "$set": {
                "status": "ACTIVE",
                "approved_by_user_id": ctx.user["id"],
                "approved_at": now,
                "rejection_reason": None,
                "updated_at": now,
            }
        },
    )
    if applicant["status"] == "PENDING_APPROVAL":
        db["users"].update_one({"id": applicant["id"]}, {"$set": {"status": "ACTIVE", "updated_at": now}})

    db["organisation_members"].update_one(
        {"organisation_id": org["id"], "user_id": applicant["id"]},
        {"$set": {"status": "ACTIVE", "joined_at": now, "updated_at": now}},
    )

    record_audit(
        db,
        action="admin.organisation_application_approved",
        target_type="organisation_application",
        target_id=application_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={"org_name": org["name"], "applicant_email": applicant["email"]},
        ip_address=get_client_ip(request),
    )

    email_res = send_email(
        to_email=applicant["email"],
        subject=f"CIVICLENS application approved: {org['name']}",
        body_text=f"Your organisation {org['name']} has been approved. You may now sign in at {settings.frontend_origin}/login/organisation.",
    )
    return {
        "application_id": application_id,
        "status": "APPROVED",
        "organisation_status": "ACTIVE",
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
    }


@router.post("/applications/{application_id}/reject")
def reject_application(
    application_id: str,
    payload: AdminRejectApplicationRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    app_row = db["organisation_applications"].find_one({"id": application_id})
    if app_row is None:
        raise HTTPException(status_code=404, detail="Application not found.")
    if app_row["status"] != "PENDING_APPROVAL":
        raise HTTPException(status_code=400, detail="Only pending applications can be rejected.")

    org = db["organisations"].find_one({"id": app_row["organisation_id"]})
    applicant = db["users"].find_one({"id": app_row["applicant_user_id"]})
    if org is None or applicant is None:
        raise HTTPException(status_code=404, detail="Related organisation or applicant not found.")

    now = utc_now()
    reason = payload.reason.strip()
    db["organisation_applications"].update_one(
        {"id": application_id},
        {
            "$set": {
                "status": "REJECTED",
                "reviewed_by_user_id": ctx.user["id"],
                "reviewed_at": now,
                "rejection_reason": reason,
            }
        },
    )
    db["organisations"].update_one(
        {"id": org["id"]},
        {"$set": {"status": "REJECTED", "rejection_reason": reason, "updated_at": now}},
    )

    record_audit(
        db,
        action="admin.organisation_application_rejected",
        target_type="organisation_application",
        target_id=application_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={"org_name": org["name"], "reason": reason},
        ip_address=get_client_ip(request),
    )

    email_res = send_email(
        to_email=applicant["email"],
        subject=f"CIVICLENS application update: {org['name']}",
        body_text=f"Your organisation application for {org['name']} was rejected.\n\nReason: {reason}",
    )
    return {
        "application_id": application_id,
        "status": "REJECTED",
        "organisation_status": "REJECTED",
        "rejection_reason": reason,
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
    }


@router.get("/organisations")
def list_organisations(
    _ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    rows = list(db["organisations"].find().sort("created_at", DESCENDING))
    items = []
    for org in rows:
        member_count = db["organisation_members"].count_documents(
            {"organisation_id": org["id"], "status": {"$ne": "REMOVED"}}
        )
        items.append(
            {
                "id": org["id"],
                "name": org["name"],
                "org_type": org["org_type"],
                "official_email": org["official_email"],
                "city": org.get("city"),
                "state": org.get("state"),
                "registration_identifier": org.get("registration_identifier"),
                "status": org["status"],
                "member_count": member_count,
                "created_at": iso_or_none(org.get("created_at")),
            }
        )
    return {"items": items}


@router.post("/organisations", status_code=status.HTTP_201_CREATED)
def create_organisation_and_invite_admin(
    payload: AdminCreateOrgRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    org_email = payload.official_email.strip().lower()
    admin_email = payload.admin_email.strip().lower()

    if db["organisations"].find_one({"official_email": org_email}) is not None:
        raise HTTPException(status_code=409, detail="An organisation with this official email already exists.")

    now = utc_now()
    org_id = new_id()
    org = {
        "_id": org_id,
        "id": org_id,
        "name": payload.name.strip(),
        "org_type": payload.org_type,
        "official_email": org_email,
        "contact_number": payload.contact_number.strip() if payload.contact_number else None,
        "registration_identifier": payload.registration_identifier.strip() if payload.registration_identifier else None,
        "state": payload.state.strip() if payload.state else None,
        "city": payload.city.strip() if payload.city else None,
        "address": payload.address.strip() if payload.address else None,
        "description": payload.description.strip() if payload.description else None,
        "status": payload.initial_status,
        "approved_by_user_id": ctx.user["id"] if payload.initial_status == "ACTIVE" else None,
        "approved_at": now if payload.initial_status == "ACTIVE" else None,
        "rejection_reason": None,
        "created_at": now,
        "updated_at": now,
    }
    db["organisations"].insert_one(org)

    raw_token = generate_token(32)
    inv_id = new_id()
    expires_at = now + timedelta(hours=settings.invitation_ttl_hours)
    db["organisation_invitations"].insert_one(
        {
            "_id": inv_id,
            "id": inv_id,
            "organisation_id": org_id,
            "email": admin_email,
            "invite_kind": "ORG_ADMIN",
            "member_role": "ORGANISATION_ADMIN",
            "token_hash": hash_token(raw_token),
            "status": "ACTIVE",
            "target_org_approval_status": payload.initial_status,
            "ward_ids": [],
            "permissions": list(DEFAULT_PERMISSIONS_BY_ROLE["ORGANISATION_ADMIN"]),
            "invited_by_user_id": ctx.user["id"],
            "accepted_by_user_id": None,
            "expires_at": expires_at,
            "accepted_at": None,
            "revoked_at": None,
            "created_at": now,
            "updated_at": now,
        }
    )

    record_audit(
        db,
        action="admin.organisation_created",
        target_type="organisation",
        target_id=org_id,
        actor=ctx.user,
        organisation_id=org_id,
        details={
            "org_name": org["name"],
            "org_type": org["org_type"],
            "admin_email": admin_email,
            "initial_status": payload.initial_status,
        },
        ip_address=get_client_ip(request),
    )

    invite_url = f"{settings.frontend_origin}/invitation/accept?token={raw_token}"
    email_res = send_email(
        to_email=admin_email,
        subject=f"CIVICLENS administrator invitation: {org['name']}",
        body_text=(
            f"You have been invited to administer {org['name']} ({org['org_type']}) on CIVICLENS.\n\n"
            f"Accept your invitation here:\n{invite_url}"
        ),
        action_url=invite_url,
    )

    resp: dict[str, Any] = {
        "organisation": {"id": org_id, "name": org["name"], "org_type": org["org_type"], "status": org["status"]},
        "invitation": {"id": inv_id, "email": admin_email, "status": "ACTIVE", "expires_at": expires_at.isoformat()},
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
        "message": email_res.message,
    }
    if email_res.dev_link:
        resp["dev_invite_link"] = email_res.dev_link
    return resp


@router.post("/organisations/{organisation_id}/invite-admin", status_code=status.HTTP_201_CREATED)
def invite_org_admin(
    organisation_id: str,
    payload: AdminInviteOrgAdminRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    org = db["organisations"].find_one({"id": organisation_id})
    if org is None:
        raise HTTPException(status_code=404, detail="Organisation not found.")
    email = payload.email.strip().lower()

    dup = db["organisation_invitations"].find_one(
        {"organisation_id": org["id"], "email": email, "status": "ACTIVE"}
    )
    if dup is not None:
        raise HTTPException(status_code=409, detail="An active invitation already exists for this email.")

    raw_token = generate_token(32)
    now = utc_now()
    inv_id = new_id()
    db["organisation_invitations"].insert_one(
        {
            "_id": inv_id,
            "id": inv_id,
            "organisation_id": org["id"],
            "email": email,
            "invite_kind": "ORG_ADMIN",
            "member_role": "ORGANISATION_ADMIN",
            "token_hash": hash_token(raw_token),
            "status": "ACTIVE",
            "target_org_approval_status": payload.target_org_approval_status,
            "ward_ids": [],
            "permissions": list(DEFAULT_PERMISSIONS_BY_ROLE["ORGANISATION_ADMIN"]),
            "invited_by_user_id": ctx.user["id"],
            "accepted_by_user_id": None,
            "expires_at": now + timedelta(hours=settings.invitation_ttl_hours),
            "accepted_at": None,
            "revoked_at": None,
            "created_at": now,
            "updated_at": now,
        }
    )

    record_audit(
        db,
        action="admin.organisation_admin_invited",
        target_type="organisation_invitation",
        target_id=inv_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={"email": email},
        ip_address=get_client_ip(request),
    )

    invite_url = f"{settings.frontend_origin}/invitation/accept?token={raw_token}"
    email_res = send_email(
        to_email=email,
        subject=f"CIVICLENS administrator invitation: {org['name']}",
        body_text=f"Accept your administrator invitation for {org['name']}:\n{invite_url}",
        action_url=invite_url,
    )
    resp: dict[str, Any] = {
        "invitation_id": inv_id,
        "email": email,
        "status": "ACTIVE",
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
    }
    if email_res.dev_link:
        resp["dev_invite_link"] = email_res.dev_link
    return resp


@router.patch("/organisations/{organisation_id}/status")
def set_organisation_status(
    organisation_id: str,
    payload: AdminOrgStatusRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    org = db["organisations"].find_one({"id": organisation_id})
    if org is None:
        raise HTTPException(status_code=404, detail="Organisation not found.")

    now = utc_now()
    db["organisations"].update_one(
        {"id": organisation_id}, {"$set": {"status": payload.status, "updated_at": now}}
    )
    if payload.status == "SUSPENDED":
        db["sessions"].update_many(
            {"active_organisation_id": organisation_id, "revoked_at": None},
            {"$set": {"revoked_at": now}},
        )

    record_audit(
        db,
        action=f"admin.organisation_{payload.status.lower()}",
        target_type="organisation",
        target_id=organisation_id,
        actor=ctx.user,
        organisation_id=organisation_id,
        details={"reason": payload.reason},
        ip_address=get_client_ip(request),
    )
    return {"id": organisation_id, "status": payload.status}


@router.get("/users")
def list_users(
    _ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    rows = list(db["users"].find().sort("created_at", DESCENDING))
    return {
        "items": [
            {
                "id": u["id"],
                "full_name": u["full_name"],
                "email": u["email"],
                "primary_role": u["primary_role"],
                "status": u["status"],
                "has_citizen_profile": bool(u.get("has_citizen_profile", False)),
                "last_login_at": iso_or_none(u.get("last_login_at")),
                "created_at": iso_or_none(u.get("created_at")),
            }
            for u in rows
        ]
    }


@router.patch("/users/{user_id}")
def update_user(
    user_id: str,
    payload: AdminUserUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    user = db["users"].find_one({"id": user_id})
    if user is None:
        raise HTTPException(status_code=404, detail="User not found.")
    if user["id"] == ctx.user["id"] and payload.status == "SUSPENDED":
        raise HTTPException(status_code=400, detail="You cannot suspend your own administrator account.")

    now = utc_now()
    updates: dict[str, Any] = {"updated_at": now}
    if payload.status is not None:
        updates["status"] = payload.status
        if payload.status == "SUSPENDED":
            db["sessions"].update_many(
                {"user_id": user_id, "revoked_at": None},
                {"$set": {"revoked_at": now}},
            )
    if payload.primary_role is not None:
        updates["primary_role"] = payload.primary_role

    db["users"].update_one({"id": user_id}, {"$set": updates})
    updated = db["users"].find_one({"id": user_id})

    record_audit(
        db,
        action="admin.user_updated",
        target_type="user",
        target_id=user_id,
        actor=ctx.user,
        details=payload.model_dump(exclude_none=True),
        ip_address=get_client_ip(request),
    )
    return {"id": updated["id"], "status": updated["status"], "primary_role": updated["primary_role"]}


@router.get("/audit-logs")
def list_audit_logs(
    limit: int = 100,
    _ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    safe_limit = max(1, min(250, limit))
    rows = list(db["audit_logs"].find().sort("created_at", DESCENDING).limit(safe_limit))
    return {
        "items": [
            {
                "id": log["id"],
                "actor_email": log.get("actor_email"),
                "actor_role": log.get("actor_role"),
                "action": log["action"],
                "target_type": log["target_type"],
                "target_id": log.get("target_id"),
                "organisation_id": log.get("organisation_id"),
                "details": log.get("details", {}),
                "ip_address": log.get("ip_address"),
                "created_at": iso_or_none(log.get("created_at")),
            }
            for log in rows
        ]
    }
