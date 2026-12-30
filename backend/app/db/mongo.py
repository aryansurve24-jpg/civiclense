import uuid
from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database
from app.core.config import settings

_client: MongoClient | None = None


def new_id() -> str:
    return str(uuid.uuid4())


def get_mongo_client() -> MongoClient:
    global _client
    if _client is None:
        if not settings.mongodb_uri:
            raise RuntimeError("MONGODB_URI is not set. Add it to backend/.env.")
        _client = MongoClient(
            settings.mongodb_uri,
            tz_aware=True,
            serverSelectionTimeoutMS=10000,
        )
    return _client


def get_mongo_db() -> Database:
    return get_mongo_client()[settings.database_name]


def close_mongo_client() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


def ensure_indexes(db: Database) -> None:
    db["users"].create_index([("email", ASCENDING)], unique=True, name="uq_users_email")
    db["users"].create_index([("primary_role", ASCENDING)], name="ix_users_primary_role")
    db["users"].create_index([("status", ASCENDING)], name="ix_users_status")

    db["organisations"].create_index(
        [("official_email", ASCENDING)], unique=True, name="uq_orgs_official_email"
    )
    db["organisations"].create_index([("org_type", ASCENDING)], name="ix_orgs_type")
    db["organisations"].create_index([("status", ASCENDING)], name="ix_orgs_status")

    db["organisation_applications"].create_index(
        [("organisation_id", ASCENDING)], name="ix_org_apps_org"
    )
    db["organisation_applications"].create_index(
        [("applicant_user_id", ASCENDING)], name="ix_org_apps_applicant"
    )
    db["organisation_applications"].create_index(
        [("status", ASCENDING)], name="ix_org_apps_status"
    )

    db["wards"].create_index([("code", ASCENDING)], unique=True, name="uq_wards_code")
    db["wards"].create_index([("organisation_id", ASCENDING)], name="ix_wards_org")

    db["organisation_members"].create_index(
        [("organisation_id", ASCENDING), ("user_id", ASCENDING)],
        unique=True,
        name="uq_org_member_org_user",
    )
    db["organisation_members"].create_index(
        [("organisation_id", ASCENDING), ("status", ASCENDING)],
        name="ix_org_member_org_status",
    )
    db["organisation_members"].create_index([("user_id", ASCENDING)], name="ix_org_member_user")

    db["organisation_invitations"].create_index(
        [("token_hash", ASCENDING)], unique=True, name="uq_org_inv_token_hash"
    )
    db["organisation_invitations"].create_index(
        [("organisation_id", ASCENDING), ("email", ASCENDING), ("status", ASCENDING)],
        name="ix_org_inv_org_email_status",
    )

    db["password_reset_tokens"].create_index(
        [("token_hash", ASCENDING)], unique=True, name="uq_pwd_reset_token_hash"
    )
    db["password_reset_tokens"].create_index(
        [("user_id", ASCENDING)], name="ix_pwd_reset_user"
    )

    db["sessions"].create_index([("token_hash", ASCENDING)], unique=True, name="uq_sessions_token_hash")
    db["sessions"].create_index([("user_id", ASCENDING)], name="ix_sessions_user")
    db["sessions"].create_index([("expires_at", ASCENDING)], name="ix_sessions_expires_at")

    db["audit_logs"].create_index([("action", ASCENDING)], name="ix_audit_action")
    db["audit_logs"].create_index([("created_at", DESCENDING)], name="ix_audit_created_at")
    db["audit_logs"].create_index([("organisation_id", ASCENDING)], name="ix_audit_org")
