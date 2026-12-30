import copy
import io
import re
import tempfile
from dataclasses import replace
from pathlib import Path
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import admin_routes, auth_routes, org_routes
from app.core import config as config_module
from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.services import email as email_module


def _matches(doc: dict[str, Any], query: dict[str, Any]) -> bool:
    for k, v in query.items():
        val = doc.get(k)
        if isinstance(v, dict):
            if "$ne" in v and val == v["$ne"]:
                return False
        else:
            if val != v:
                return False
    return True


class _FakeCursor(list):
    def sort(self, field: str, direction: int = 1):
        rev = direction < 0
        self[:] = sorted(self, key=lambda d: (d.get(field) is None, d.get(field)), reverse=rev)
        return self

    def limit(self, n: int):
        self[:] = self[:n]
        return self


class _FakeCollection:
    def __init__(self) -> None:
        self._docs: list[dict[str, Any]] = []

    def create_index(self, *_args, **_kwargs):
        return None

    def find_one(self, query: dict[str, Any]):
        for d in self._docs:
            if _matches(d, query):
                return copy.deepcopy(d)
        return None

    def find(self, query: dict[str, Any] | None = None):
        q = query or {}
        return _FakeCursor(copy.deepcopy(d) for d in self._docs if _matches(d, q))

    def count_documents(self, query: dict[str, Any]):
        return sum(1 for d in self._docs if _matches(d, query))

    def insert_one(self, doc: dict[str, Any]):
        self._docs.append(copy.deepcopy(doc))

    def update_one(self, query: dict[str, Any], update: dict[str, Any]):
        for d in self._docs:
            if _matches(d, query):
                for k, v in update.get("$set", {}).items():
                    d[k] = copy.deepcopy(v)
                return

    def update_many(self, query: dict[str, Any], update: dict[str, Any]):
        for d in self._docs:
            if _matches(d, query):
                for k, v in update.get("$set", {}).items():
                    d[k] = copy.deepcopy(v)


class _FakeMongoDB:
    def __init__(self) -> None:
        self._cols: dict[str, _FakeCollection] = {}

    def __getitem__(self, name: str) -> _FakeCollection:
        if name not in self._cols:
            self._cols[name] = _FakeCollection()
        return self._cols[name]


@pytest.fixture(autouse=True)
def _reset_limiter():
    rate_limiter.reset()


@pytest.fixture(scope="module")
def client():
    tmp = tempfile.TemporaryDirectory()
    upload_dir = Path(tmp.name) / "uploads"
    upload_dir.mkdir(parents=True, exist_ok=True)

    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()
    admin_id = new_id()
    fake_db["users"].insert_one(
        {
            "_id": admin_id,
            "id": admin_id,
            "full_name": "Root Admin",
            "email": "admin@civiclens.org",
            "phone": None,
            "password_hash": hash_password("AdminPass123"),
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

    test_settings = replace(
        config_module.settings,
        app_env="development",
        cookie_secure=False,
        expose_dev_email_links=True,
        smtp_host="",
        smtp_from="",
        upload_dir=upload_dir.resolve(),
    )

    old_settings = (
        auth_routes.settings,
        org_routes.settings,
        admin_routes.settings,
        email_module.settings,
    )
    auth_routes.settings = test_settings
    org_routes.settings = test_settings
    admin_routes.settings = test_settings
    email_module.settings = test_settings
    app.dependency_overrides[get_mongo_db] = lambda: fake_db

    try:
        with TestClient(app) as c:
            yield c
    finally:
        app.dependency_overrides.clear()
        (
            auth_routes.settings,
            org_routes.settings,
            admin_routes.settings,
            email_module.settings,
        ) = old_settings
        tmp.cleanup()


def _csrf_headers(c: TestClient) -> dict[str, str]:
    token = c.cookies.get("civiclens_csrf", "")
    return {"X-CSRF-Token": token}


def _extract_token(url: str) -> str:
    m = re.search(r"token=([^&\s]+)", url)
    assert m, f"No token found in URL: {url}"
    return m.group(1)


def test_01_citizen_registration_and_server_role_assignment(client: TestClient):
    res = client.post(
        "/api/auth/register/citizen",
        json={
            "full_name": "Asha Citizen",
            "email": "asha@example.com",
            "phone": "+919800011122",
            "password": "UserPass123",
            "confirm_password": "UserPass123",
            "accept_terms": True,
            "primary_role": "PLATFORM_ADMIN",
        },
    )
    assert res.status_code == 201, res.text
    assert res.json()["user"]["primary_role"] == "CITIZEN"
    assert res.json()["redirect_to"] == "/dashboard/citizen"
    assert "civiclens_session" in client.cookies
    assert "civiclens_csrf" in client.cookies

    assert client.post("/api/auth/logout").status_code == 403
    assert client.post("/api/auth/logout", headers=_csrf_headers(client)).status_code == 200
    assert client.get("/api/auth/me").status_code == 401


def test_02_citizen_login_and_invalid_credentials(client: TestClient):
    bad = client.post(
        "/api/auth/login/citizen",
        json={"email": "asha@example.com", "password": "WrongPassword1"},
    )
    assert bad.status_code == 401

    ok = client.post(
        "/api/auth/login/citizen",
        json={"email": "asha@example.com", "password": "UserPass123", "remember_me": True},
    )
    assert ok.status_code == 200
    assert client.get("/api/admin/applications").status_code == 403
    client.post("/api/auth/logout", headers=_csrf_headers(client))


def test_03_password_reset_revokes_existing_sessions(client: TestClient):
    login = client.post(
        "/api/auth/login/citizen",
        json={"email": "asha@example.com", "password": "UserPass123"},
    )
    assert login.status_code == 200
    old_cookie = client.cookies.get("civiclens_session")

    forgot = client.post("/api/auth/forgot-password", json={"email": "asha@example.com"})
    assert forgot.status_code == 200
    assert forgot.json()["email_sent"] is False
    raw_token = _extract_token(forgot.json()["dev_reset_link"])

    reset = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "password": "NewUserPass123", "confirm_password": "NewUserPass123"},
    )
    assert reset.status_code == 200

    reuse = client.post(
        "/api/auth/reset-password",
        json={"token": raw_token, "password": "AnotherPass123", "confirm_password": "AnotherPass123"},
    )
    assert reuse.status_code == 400

    client.cookies.clear()
    client.cookies.set("civiclens_session", old_cookie)
    assert client.get("/api/auth/me").status_code == 401
    client.cookies.clear()

    relogin = client.post(
        "/api/auth/login/citizen",
        json={"email": "asha@example.com", "password": "NewUserPass123"},
    )
    assert relogin.status_code == 200
    client.post("/api/auth/logout", headers=_csrf_headers(client))


def test_04_org_self_registration_pending_block_and_admin_approval(client: TestClient):
    reg = client.post(
        "/api/auth/register/organisation",
        data={
            "organisation_name": "Green Earth NGO",
            "org_type": "NGO",
            "official_email": "contact@greenearth.org",
            "contact_number": "+919900011223",
            "registration_identifier": "NGO/2026/001",
            "state": "Karnataka",
            "city": "Bengaluru",
            "address": "12 MG Road, Bengaluru",
            "description": "Community waste segregation and ward awareness NGO.",
            "admin_full_name": "Maya NGO Admin",
            "admin_email": "maya@greenearth.org",
            "password": "OrgPass123",
            "confirm_password": "OrgPass123",
        },
        files={"supporting_document": ("registration.pdf", io.BytesIO(b"%PDF-1.4 demo"), "application/pdf")},
    )
    assert reg.status_code == 201, reg.text
    app_id = reg.json()["application_id"]
    org_id = reg.json()["organisation_id"]
    assert reg.json()["organisation_status"] == "PENDING_APPROVAL"
    assert reg.json()["email_sent"] is False

    blocked = client.post(
        "/api/auth/login/organisation",
        json={"email": "maya@greenearth.org", "password": "OrgPass123"},
    )
    assert blocked.status_code == 403
    assert "pending approval" in blocked.json()["detail"].lower()

    admin_login = client.post(
        "/api/auth/login/admin",
        json={"email": "admin@civiclens.org", "password": "AdminPass123"},
    )
    assert admin_login.status_code == 200, admin_login.text
    admin_headers = _csrf_headers(client)

    apps = client.get("/api/admin/applications")
    assert apps.status_code == 200
    assert any(a["id"] == app_id and a["has_document"] for a in apps.json()["items"])
    assert client.get(f"/api/admin/applications/{app_id}/document").status_code == 200

    approve = client.post(f"/api/admin/applications/{app_id}/approve", headers=admin_headers)
    assert approve.status_code == 200
    assert approve.json()["organisation_status"] == "ACTIVE"
    client.post("/api/auth/logout", headers=admin_headers)

    org_login = client.post(
        "/api/auth/login/organisation",
        json={"email": "maya@greenearth.org", "password": "OrgPass123"},
    )
    assert org_login.status_code == 200
    org_headers = _csrf_headers(client)
    assert client.get(f"/api/organisations/{org_id}/dashboard").status_code == 200

    inv1 = client.post(
        f"/api/organisations/{org_id}/invitations",
        json={"email": "officer@greenearth.org", "member_role": "FIELD_OFFICER", "ward_ids": ["WARD-07"]},
        headers=org_headers,
    )
    assert inv1.status_code == 201
    dup = client.post(
        f"/api/organisations/{org_id}/invitations",
        json={"email": "officer@greenearth.org", "member_role": "FIELD_OFFICER", "ward_ids": ["WARD-07"]},
        headers=org_headers,
    )
    assert dup.status_code == 409

    member_token = _extract_token(inv1.json()["dev_invite_link"])
    client.post("/api/auth/logout", headers=org_headers)

    acc = client.post(
        "/api/auth/invitations/accept",
        json={
            "token": member_token,
            "full_name": "Rohan Officer",
            "password": "OfficerPass123",
            "confirm_password": "OfficerPass123",
            "accept_terms": True,
        },
    )
    assert acc.status_code == 200
    assert acc.json()["redirect_to"] == "/dashboard/organisation"
    assert client.get(f"/api/organisations/{org_id}/members").status_code == 403
    client.post("/api/auth/logout", headers=_csrf_headers(client))


def test_05_admin_direct_org_creation_cross_org_and_dual_identity(client: TestClient):
    assert client.post(
        "/api/auth/login/admin",
        json={"email": "admin@civiclens.org", "password": "AdminPass123"},
    ).status_code == 200
    admin_headers = _csrf_headers(client)

    green_org = next(
        o for o in client.get("/api/admin/organisations").json()["items"] if o["name"] == "Green Earth NGO"
    )

    created = client.post(
        "/api/admin/organisations",
        json={
            "name": "Demo City Municipal Corp",
            "org_type": "MUNICIPAL_AUTHORITY",
            "official_email": "ward@democity.gov",
            "admin_email": "asha@example.com",
            "initial_status": "ACTIVE",
        },
        headers=admin_headers,
    )
    assert created.status_code == 201
    muni_org_id = created.json()["organisation"]["id"]
    muni_token = _extract_token(created.json()["dev_invite_link"])

    logs = client.get("/api/admin/audit-logs")
    assert logs.status_code == 200
    assert any(l["action"] == "admin.organisation_created" for l in logs.json()["items"])
    client.post("/api/auth/logout", headers=admin_headers)

    acc = client.post(
        "/api/auth/invitations/accept",
        json={
            "token": muni_token,
            "full_name": "Asha Citizen",
            "password": "NewUserPass123",
            "confirm_password": "NewUserPass123",
            "accept_terms": True,
        },
    )
    assert acc.status_code == 200
    assert acc.json()["user"]["has_citizen_profile"] is True
    assert len(acc.json()["user"]["memberships"]) == 1

    assert client.get(f"/api/organisations/{muni_org_id}/dashboard").status_code == 200
    assert client.get(f"/api/organisations/{green_org['id']}/dashboard").status_code == 403
    assert client.get(f"/api/organisations/{green_org['id']}/members").status_code == 403
    client.post("/api/auth/logout", headers=_csrf_headers(client))


def test_06_suspended_account_and_rejection_reason_enforcement(client: TestClient):
    reg = client.post(
        "/api/auth/register/organisation",
        data={
            "organisation_name": "Incomplete Org",
            "org_type": "NGO",
            "official_email": "info@incomplete.org",
            "contact_number": "+919911223344",
            "state": "State",
            "city": "City",
            "address": "1 Main Street",
            "description": "Short test application description for rejection flow.",
            "admin_full_name": "Test Applicant",
            "admin_email": "applicant@incomplete.org",
            "password": "ApplicantPass123",
            "confirm_password": "ApplicantPass123",
        },
    )
    assert reg.status_code == 201
    app_id = reg.json()["application_id"]

    client.post(
        "/api/auth/login/admin",
        json={"email": "admin@civiclens.org", "password": "AdminPass123"},
    )
    admin_headers = _csrf_headers(client)

    assert client.post(f"/api/admin/applications/{app_id}/reject", json={"reason": ""}, headers=admin_headers).status_code == 422

    ok_rej = client.post(
        f"/api/admin/applications/{app_id}/reject",
        json={"reason": "Missing valid registration documentation."},
        headers=admin_headers,
    )
    assert ok_rej.status_code == 200
    assert ok_rej.json()["organisation_status"] == "REJECTED"

    users = client.get("/api/admin/users").json()["items"]
    officer = next(u for u in users if u["email"] == "officer@greenearth.org")
    assert client.patch(f"/api/admin/users/{officer['id']}", json={"status": "SUSPENDED"}, headers=admin_headers).status_code == 200
    client.post("/api/auth/logout", headers=admin_headers)

    blocked = client.post(
        "/api/auth/login/organisation",
        json={"email": "officer@greenearth.org", "password": "OfficerPass123"},
    )
    assert blocked.status_code == 403
    assert "suspended" in blocked.json()["detail"].lower()
