from datetime import timedelta
from typing import Any
from fastapi import APIRouter, Depends, HTTPException, Request, status
from pymongo import ASCENDING, DESCENDING
from pymongo.database import Database
from app.api.deps import (
    AuthContext,
    DEFAULT_PERMISSIONS_BY_ROLE,
    get_client_ip,
    iso_or_none,
    require_approved_org_member,
    require_org_admin_for,
)
from app.core.config import settings
from app.core.security import generate_token, hash_token, utc_now
from app.db.mongo import get_mongo_db, new_id
from app.schemas.auth import MemberInviteRequest, MemberUpdateRequest
from app.services.audit import record_audit
from app.services.email import send_email

router = APIRouter(prefix="/organisations/{organisation_id}", tags=["organisation"])


def _validate_ward_codes(db: Database, ward_ids: list[str]) -> list[str]:
    cleaned: list[str] = []
    for raw in ward_ids:
        code = raw.strip().upper()
        if not code:
            continue
        if db["wards"].find_one({"code": code}) is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Unknown ward code '{code}'. Select supported wards only.",
            )
        if code not in cleaned:
            cleaned.append(code)
    return cleaned


@router.get("/dashboard")
def organisation_dashboard(
    organisation_id: str,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    member_count = db["organisation_members"].count_documents(
        {"organisation_id": org["id"], "status": {"$ne": "REMOVED"}}
    )
    return {
        "organisation": {
            "id": org["id"],
            "name": org["name"],
            "org_type": org["org_type"],
            "official_email": org["official_email"],
            "city": org.get("city"),
            "state": org.get("state"),
            "status": org["status"],
        },
        "membership": {
            "id": mem["id"],
            "member_role": mem["member_role"],
            "status": mem["status"],
            "ward_ids": mem.get("ward_ids", []),
            "permissions": mem.get("permissions", []),
        },
        "member_count": member_count,
    }


@router.get("/wards")
def list_wards(
    organisation_id: str,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    wards = list(db["wards"].find().sort("code", ASCENDING))
    return {
        "items": [
            {"id": w["id"], "code": w["code"], "name": w["name"], "city": w.get("city"), "state": w.get("state")}
            for w in wards
        ]
    }


@router.get("/members")
def list_members(
    organisation_id: str,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_org_admin_for(organisation_id, ctx, db)
    rows = list(
        db["organisation_members"].find(
            {"organisation_id": organisation_id, "status": {"$ne": "REMOVED"}}
        )
    )
    items = []
    for m in rows:
        u = db["users"].find_one({"id": m["user_id"]})
        if not u:
            continue
        items.append(
            {
                "id": m["id"],
                "user_id": u["id"],
                "full_name": u["full_name"],
                "email": u["email"],
                "member_role": m["member_role"],
                "status": m["status"],
                "ward_ids": m.get("ward_ids", []),
                "permissions": m.get("permissions", []),
                "joined_at": iso_or_none(m.get("joined_at")),
            }
        )
    return {"items": items}


@router.get("/invitations")
def list_invitations(
    organisation_id: str,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_org_admin_for(organisation_id, ctx, db)
    rows = list(
        db["organisation_invitations"]
        .find({"organisation_id": organisation_id})
        .sort("created_at", DESCENDING)
    )
    return {
        "items": [
            {
                "id": inv["id"],
                "email": inv["email"],
                "invite_kind": inv["invite_kind"],
                "member_role": inv["member_role"],
                "status": inv["status"],
                "ward_ids": inv.get("ward_ids", []),
                "expires_at": iso_or_none(inv.get("expires_at")),
                "created_at": iso_or_none(inv.get("created_at")),
            }
            for inv in rows
        ]
    }


@router.post("/invitations", status_code=status.HTTP_201_CREATED)
def invite_member(
    organisation_id: str,
    payload: MemberInviteRequest,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_org_admin_for(organisation_id, ctx, db)
    assert verified.active_organisation is not None
    org = verified.active_organisation
    email = payload.email.strip().lower()

    dup = db["organisation_invitations"].find_one(
        {"organisation_id": org["id"], "email": email, "status": "ACTIVE"}
    )
    if dup is not None:
        raise HTTPException(
            status_code=409,
            detail="An active invitation already exists for this email in this organisation.",
        )

    existing_user = db["users"].find_one({"email": email})
    if existing_user:
        existing_mem = db["organisation_members"].find_one(
            {
                "organisation_id": org["id"],
                "user_id": existing_user["id"],
                "status": {"$ne": "REMOVED"},
            }
        )
        if existing_mem is not None:
            raise HTTPException(status_code=409, detail="This user is already a member of this organisation.")

    validated_wards = _validate_ward_codes(db, payload.ward_ids)
    raw_token = generate_token(32)
    perms = payload.permissions or list(DEFAULT_PERMISSIONS_BY_ROLE[payload.member_role])
    now = utc_now()
    inv_id = new_id()
    expires_at = now + timedelta(hours=settings.invitation_ttl_hours)
    db["organisation_invitations"].insert_one(
        {
            "_id": inv_id,
            "id": inv_id,
            "organisation_id": org["id"],
            "email": email,
            "invite_kind": "MEMBER",
            "member_role": payload.member_role,
            "token_hash": hash_token(raw_token),
            "status": "ACTIVE",
            "target_org_approval_status": "ACTIVE",
            "ward_ids": validated_wards,
            "permissions": perms,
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
        action="organisation.member_invited",
        target_type="organisation_invitation",
        target_id=inv_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={"email": email, "member_role": payload.member_role, "ward_ids": payload.ward_ids},
        ip_address=get_client_ip(request),
    )

    invite_url = f"{settings.frontend_origin}/invitation/accept?token={raw_token}"
    email_res = send_email(
        to_email=email,
        subject=f"You are invited to join {org['name']} on CIVICLENS",
        body_text=(
            f"You have been invited to join {org['name']} as {payload.member_role}.\n\n"
            f"Accept your invitation here:\n{invite_url}"
        ),
        action_url=invite_url,
    )

    resp: dict[str, Any] = {
        "invitation_id": inv_id,
        "email": email,
        "member_role": payload.member_role,
        "status": "ACTIVE",
        "expires_at": expires_at.isoformat(),
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
        "message": email_res.message,
    }
    if email_res.dev_link:
        resp["dev_invite_link"] = email_res.dev_link
    return resp


@router.post("/invitations/{invitation_id}/resend")
def resend_invitation(
    organisation_id: str,
    invitation_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_org_admin_for(organisation_id, ctx, db)
    assert verified.active_organisation is not None
    org = verified.active_organisation

    invite = db["organisation_invitations"].find_one(
        {"id": invitation_id, "organisation_id": organisation_id}
    )
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if invite["status"] == "ACCEPTED":
        raise HTTPException(status_code=400, detail="Cannot resend an already accepted invitation.")

    raw_token = generate_token(32)
    now = utc_now()
    expires_at = now + timedelta(hours=settings.invitation_ttl_hours)
    db["organisation_invitations"].update_one(
        {"id": invitation_id},
        {
            "$set": {
                "token_hash": hash_token(raw_token),
                "status": "ACTIVE",
                "revoked_at": None,
                "expires_at": expires_at,
                "updated_at": now,
            }
        },
    )

    record_audit(
        db,
        action="organisation.invitation_resent",
        target_type="organisation_invitation",
        target_id=invitation_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={"email": invite["email"]},
        ip_address=get_client_ip(request),
    )

    invite_url = f"{settings.frontend_origin}/invitation/accept?token={raw_token}"
    email_res = send_email(
        to_email=invite["email"],
        subject=f"Reminder: Join {org['name']} on CIVICLENS",
        body_text=f"Your invitation has been renewed. Accept here:\n{invite_url}",
        action_url=invite_url,
    )

    resp: dict[str, Any] = {
        "invitation_id": invitation_id,
        "status": "ACTIVE",
        "expires_at": expires_at.isoformat(),
        "email_sent": email_res.email_sent,
        "email_status": email_res.status,
        "message": email_res.message,
    }
    if email_res.dev_link:
        resp["dev_invite_link"] = email_res.dev_link
    return resp


@router.post("/invitations/{invitation_id}/revoke")
def revoke_invitation(
    organisation_id: str,
    invitation_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_org_admin_for(organisation_id, ctx, db)
    invite = db["organisation_invitations"].find_one(
        {"id": invitation_id, "organisation_id": organisation_id}
    )
    if invite is None:
        raise HTTPException(status_code=404, detail="Invitation not found.")
    if invite["status"] != "ACTIVE":
        raise HTTPException(status_code=400, detail="Only active invitations can be revoked.")

    now = utc_now()
    db["organisation_invitations"].update_one(
        {"id": invitation_id},
        {"$set": {"status": "REVOKED", "revoked_at": now, "updated_at": now}},
    )
    record_audit(
        db,
        action="organisation.invitation_revoked",
        target_type="organisation_invitation",
        target_id=invitation_id,
        actor=ctx.user,
        organisation_id=organisation_id,
        details={"email": invite["email"]},
        ip_address=get_client_ip(request),
    )
    return {"invitation_id": invitation_id, "status": "REVOKED"}


@router.patch("/members/{member_id}")
def update_member(
    organisation_id: str,
    member_id: str,
    payload: MemberUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_org_admin_for(organisation_id, ctx, db)
    mem = db["organisation_members"].find_one(
        {"id": member_id, "organisation_id": organisation_id}
    )
    if mem is None or mem["status"] == "REMOVED":
        raise HTTPException(status_code=404, detail="Member not found in this organisation.")

    now = utc_now()
    updates: dict[str, Any] = {"updated_at": now}
    if payload.member_role is not None:
        updates["member_role"] = payload.member_role
        if payload.permissions is None:
            updates["permissions"] = list(DEFAULT_PERMISSIONS_BY_ROLE[payload.member_role])
    if payload.permissions is not None:
        updates["permissions"] = payload.permissions
    if payload.ward_ids is not None:
        updates["ward_ids"] = _validate_ward_codes(db, payload.ward_ids)
    if payload.status is not None:
        updates["status"] = payload.status
        if payload.status == "SUSPENDED":
            db["sessions"].update_many(
                {
                    "user_id": mem["user_id"],
                    "active_organisation_id": organisation_id,
                    "revoked_at": None,
                },
                {"$set": {"revoked_at": now}},
            )

    db["organisation_members"].update_one({"id": member_id}, {"$set": updates})
    updated = db["organisation_members"].find_one({"id": member_id})

    record_audit(
        db,
        action="organisation.member_updated",
        target_type="organisation_member",
        target_id=member_id,
        actor=ctx.user,
        organisation_id=organisation_id,
        details=payload.model_dump(exclude_none=True),
        ip_address=get_client_ip(request),
    )
    return {
        "id": updated["id"],
        "member_role": updated["member_role"],
        "status": updated["status"],
        "ward_ids": updated.get("ward_ids", []),
        "permissions": updated.get("permissions", []),
    }


@router.delete("/members/{member_id}")
def remove_member(
    organisation_id: str,
    member_id: str,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    require_org_admin_for(organisation_id, ctx, db)
    mem = db["organisation_members"].find_one(
        {"id": member_id, "organisation_id": organisation_id}
    )
    if mem is None or mem["status"] == "REMOVED":
        raise HTTPException(status_code=404, detail="Member not found in this organisation.")
    if mem["user_id"] == ctx.user["id"]:
        raise HTTPException(status_code=400, detail="You cannot remove yourself from the organisation.")

    now = utc_now()
    db["organisation_members"].update_one(
        {"id": member_id}, {"$set": {"status": "REMOVED", "updated_at": now}}
    )
    db["sessions"].update_many(
        {
            "user_id": mem["user_id"],
            "active_organisation_id": organisation_id,
            "revoked_at": None,
        },
        {"$set": {"revoked_at": now}},
    )

    record_audit(
        db,
        action="organisation.member_removed",
        target_type="organisation_member",
        target_id=member_id,
        actor=ctx.user,
        organisation_id=organisation_id,
        ip_address=get_client_ip(request),
    )
    return {"id": member_id, "status": "REMOVED"}
