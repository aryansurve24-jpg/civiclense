"""Tests for the Citizen Civic Action Workspace (reporting, cleanups, privacy & CSRF)."""

import pytest
from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.services.citizen_action_service import reset_citizen_action_store
from tests.test_module1_overview import _FakeMongoDB


@pytest.fixture(autouse=True)
def _clean_citizen_store():
    reset_citizen_action_store()
    yield
    reset_citizen_action_store()


def test_citizen_report_cleanup_privacy_and_verification_rules():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()

    cit_a_id = new_id()
    cit_b_id = new_id()
    noward_id = new_id()

    for uid, email, wcode in (
        (cit_a_id, "cita@civiclens.org", "WARD-01"),
        (cit_b_id, "citb@civiclens.org", "WARD-01"),
        (noward_id, "noward@civiclens.org", None),
    ):
        fake_db["users"].insert_one({
            "_id": uid, "id": uid, "full_name": email.split("@")[0], "email": email,
            "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
            "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
            "ward_code": wcode, "last_login_at": None, "created_at": now, "updated_at": now,
        })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        assert client.get("/api/citizen/workspace").status_code == 401

        # Citizen A logs in
        login_a = client.post("/api/auth/login/citizen", json={"email": "cita@civiclens.org", "password": "CitizenPass123"})
        assert login_a.status_code == 200
        csrf_a = login_a.json()["csrf_token"]

        ws = client.get("/api/citizen/workspace")
        assert ws.status_code == 200
        ws_json = ws.json()
        assert ws_json["ward_associated"] is True
        assert ws_json["ward_code"] == "WARD-01"
        assert len(ws_json["missions"]) == 3

        # CSRF enforced on report creation
        rep_payload = {
            "category": "Waste and sanitation",
            "title": "Overflowing corner bin",
            "description": "Large waste pile obstructing pedestrian footpath since morning.",
            "severity_impression": "HIGH",
            "landmark": "Near Central Market Gate",
            "zone_label": "Central",
        }
        assert client.post("/api/citizen/reports", json=rep_payload).status_code == 403

        rep_res = client.post("/api/citizen/reports", json=rep_payload, headers={"X-CSRF-Token": csrf_a})
        assert rep_res.status_code == 201
        assert rep_res.json()["status"] == "SUBMITTED"

        # Join a cleanup drive
        mid = ws_json["missions"][0]["id"]
        rsvp = client.post(f"/api/citizen/missions/{mid}/toggle-rsvp", headers={"X-CSRF-Token": csrf_a})
        assert rsvp.status_code == 200
        assert rsvp.json()["joined_by_me"] is True

        # Awareness activity cannot record waste weight
        bad_act = client.post(
            "/api/citizen/field-activities",
            json={
                "activity_type": "awareness",
                "category": "Waste and sanitation",
                "waste_weight_kg": 4.0,
                "location_note": "Market lane",
                "summary": "Distributed dry/wet segregation flyers.",
            },
            headers={"X-CSRF-Token": csrf_a},
        )
        assert bad_act.status_code == 400

        # Valid cleanup log starts strictly PENDING_VERIFICATION (NOT verified waste!)
        good_act = client.post(
            "/api/citizen/field-activities",
            json={
                "activity_type": "cleanup",
                "category": "Waste and sanitation",
                "mission_id": mid,
                "waste_weight_kg": 6.5,
                "location_note": "Market gate alley",
                "summary": "Collected and handed over 3 segregated waste sacks.",
            },
            headers={"X-CSRF-Token": csrf_a},
        )
        assert good_act.status_code == 201
        assert good_act.json()["verification_status"] == "PENDING_VERIFICATION"

        ws_after = client.get("/api/citizen/workspace").json()
        assert ws_after["summary"]["my_reports_count"] == 1
        assert ws_after["summary"]["my_joined_missions_count"] == 1
        assert ws_after["summary"]["my_pending_waste_kg"] == 6.5
        assert ws_after["summary"]["my_verified_waste_kg"] == 0.0

        # Citizen B must NOT see Citizen A's private report or activity log
        client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf_a})
        login_b = client.post("/api/auth/login/citizen", json={"email": "citb@civiclens.org", "password": "CitizenPass123"})
        assert login_b.status_code == 200
        csrf_b = login_b.json()["csrf_token"]
        ws_b = client.get("/api/citizen/workspace").json()
        assert ws_b["my_reports"] == []
        assert ws_b["my_activities"] == []

        # Citizen without ward gets clear empty state and cannot submit ward-scoped report
        client.post("/api/auth/logout", headers={"X-CSRF-Token": csrf_b})
        login_nw = client.post("/api/auth/login/citizen", json={"email": "noward@civiclens.org", "password": "CitizenPass123"})
        assert login_nw.status_code == 200
        csrf_nw = login_nw.json()["csrf_token"]
        ws_nw = client.get("/api/citizen/workspace").json()
        assert ws_nw["ward_associated"] is False
        assert ws_nw["missions"] == []
        assert client.post("/api/citizen/reports", json=rep_payload, headers={"X-CSRF-Token": csrf_nw}).status_code == 400
    finally:
        app.dependency_overrides.clear()
