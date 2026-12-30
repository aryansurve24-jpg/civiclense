"""CLI helper to securely provision a PLATFORM_ADMIN account in MongoDB (no hardcoded passwords)."""
import getpass
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.core.security import hash_password, utc_now, validate_password_strength
from app.db.init_db import init_database
from app.db.mongo import get_mongo_db, new_id


def main() -> None:
    init_database()
    full_name = input("Full name [Platform Administrator]: ").strip() or "Platform Administrator"
    email = input("Email: ").strip().lower()
    if not email or "@" not in email:
        print("Invalid email address.")
        sys.exit(1)

    password = getpass.getpass("Password (min 8 chars, upper, lower, digit): ")
    confirm = getpass.getpass("Confirm password: ")
    if password != confirm:
        print("Passwords do not match.")
        sys.exit(1)
    err = validate_password_strength(password)
    if err:
        print(err)
        sys.exit(1)

    db = get_mongo_db()
    if db["users"].find_one({"email": email}) is not None:
        print(f"Account already exists for {email}.")
        sys.exit(1)
    now = utc_now()
    doc_id = new_id()
    db["users"].insert_one(
        {
            "_id": doc_id,
            "id": doc_id,
            "full_name": full_name,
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
    print(f"Provisioned PLATFORM_ADMIN account in MongoDB: {email}")


if __name__ == "__main__":
    main()
