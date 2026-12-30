from typing import Any
from pymongo.database import Database
from app.core.security import utc_now
from app.db.mongo import new_id


def record_audit(
    db: Database,
    *,
    action: str,
    target_type: str,
    target_id: str | None = None,
    actor: dict[str, Any] | None = None,
    actor_email: str | None = None,
    actor_role: str | None = None,
    organisation_id: str | None = None,
    details: dict[str, Any] | None = None,
    ip_address: str | None = None,
) -> dict[str, Any]:
    doc_id = new_id()
    entry = {
        "_id": doc_id,
        "id": doc_id,
        "actor_user_id": actor["id"] if actor else None,
        "actor_email": actor["email"] if actor else actor_email,
        "actor_role": actor["primary_role"] if actor else actor_role,
        "action": action,
        "target_type": target_type,
        "target_id": target_id,
        "organisation_id": organisation_id,
        "details": details or {},
        "ip_address": ip_address,
        "created_at": utc_now(),
    }
    db["audit_logs"].insert_one(entry)
    return entry
