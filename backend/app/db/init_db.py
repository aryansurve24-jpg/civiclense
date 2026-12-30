import logging
from pymongo.database import Database
from app.core.config import settings
from app.core.security import hash_password, utc_now, validate_password_strength
from app.db.mongo import ensure_indexes, get_mongo_db, new_id

logger = logging.getLogger("civiclens.init_db")

DEFAULT_WARDS = [
    {"code": "WARD-01", "name": "Central Market Ward", "city": "Bengaluru", "state": "Karnataka"},
    {"code": "WARD-02", "name": "North Drainage Ward", "city": "Bengaluru", "state": "Karnataka"},
    {"code": "WARD-03", "name": "East Transit Ward", "city": "Bengaluru", "state": "Karnataka"},
    {"code": "WARD-04", "name": "South Residential Ward", "city": "Bengaluru", "state": "Karnataka"},
    {"code": "WARD-07", "name": "Demo Ward 07", "city": "Bengaluru", "state": "Karnataka"},
    {"code": "WARD-11", "name": "Shivaji Nagar Ward", "city": "Pune", "state": "Maharashtra"},
    {"code": "WARD-12", "name": "Kothrud Green Ward", "city": "Pune", "state": "Maharashtra"},
]


def seed_default_wards(db: Database) -> None:
    now = utc_now()
    for item in DEFAULT_WARDS:
        if db["wards"].find_one({"code": item["code"]}) is None:
            doc_id = new_id()
            db["wards"].insert_one(
                {
                    "_id": doc_id,
                    "id": doc_id,
                    **item,
                    "organisation_id": None,
                    "created_at": now,
                }
            )


def bootstrap_platform_admin(db: Database) -> bool:
    """
    Securely provisions the initial PLATFORM_ADMIN account solely from environment variables.
    Never uses hardcoded passwords and never overwrites an existing account.
    """
    email = settings.bootstrap_admin_email
    password = settings.bootstrap_admin_password
    if not email or not password:
        return False

    if db["users"].find_one({"email": email}) is not None:
        return False

    err = validate_password_strength(password)
    if err:
        logger.warning("BOOTSTRAP_ADMIN_PASSWORD skipped because it did not meet strength policy: %s", err)
        return False

    now = utc_now()
    doc_id = new_id()
    db["users"].insert_one(
        {
            "_id": doc_id,
            "id": doc_id,
            "full_name": settings.bootstrap_admin_name or "Platform Administrator",
            "email": email,
            "phone": None,
            "password_hash": hash_password(password),
            "primary_role": "PLATFORM_ADMIN",
            "status": "ACTIVE",
            "has_citizen_profile": False,
            "terms_accepted_at": now,
            "privacy_accepted_at": now,
            "last_login_at": None,
            "created_at": now,
            "updated_at": now,
        }
    )
    logger.info("Provisioned initial PLATFORM_ADMIN account for %s from environment.", email)
    return True


def init_database() -> None:
    settings.upload_dir.mkdir(parents=True, exist_ok=True)
    db = get_mongo_db()
    ensure_indexes(db)
    seed_default_wards(db)
    bootstrap_platform_admin(db)


if __name__ == "__main__":
    init_database()
    print(f"MongoDB database '{settings.database_name}' initialized.")
