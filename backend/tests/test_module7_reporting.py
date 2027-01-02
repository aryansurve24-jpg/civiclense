"""Module 7 tests — EN/HI/MR speech-draft extraction, zero auto-submit, confirmation & location correction."""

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
def _clean():
    reset_citizen_action_store()
    yield
    reset_citizen_action_store()


def test_module7_multilingual_draft_extraction_and_confirmation_flow():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()
    uid = new_id()
    fake_db["users"].insert_one({
        "_id": uid, "id": uid, "full_name": "Citizen M7", "email": "citm7@civiclens.org",
        "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": "WARD-01", "last_login_at": None, "created_at": now, "updated_at": now,
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        assert client.post(
            "/api/citizen/reports/extract-draft",
            json={"language": "en", "transcript": "Blocked drain near market gate"},
        ).status_code == 401

        login = client.post("/api/auth/login/citizen", json={"email": "citm7@civiclens.org", "password": "CitizenPass123"})
        assert login.status_code == 200
        csrf = login.json()["csrf_token"]

        # 1. English draft extraction — must NEVER auto-submit!
        en = client.post(
            "/api/citizen/reports/extract-draft",
            json={"language": "en", "transcript": "Blocked drain overflowing near Central Market gate since morning", "source": "voice_draft"},
            headers={"X-CSRF-Token": csrf},
        )
        assert en.status_code == 200
        ej = en.json()
        assert ej["auto_submitted"] is False
        assert ej["suggested_category"] == "Drainage"
        assert ej["suggested_severity"] == "HIGH"
        assert ej["suggested_zone_label"] == "Central"
        assert "central market gate" in ej["suggested_landmark"].lower()

        # 2. Hindi draft extraction
        hi = client.post(
            "/api/citizen/reports/extract-draft",
            json={"language": "hi", "transcript": "सुबह से बाजार गेट के पास कचरा पड़ा है और बहुत गंदगी है।"},
            headers={"X-CSRF-Token": csrf},
        )
        assert hi.status_code == 200
        assert hi.json()["suggested_category"] == "Waste and sanitation"
        assert hi.json()["auto_submitted"] is False

        # 3. Marathi draft extraction
        mr = client.post(
            "/api/citizen/reports/extract-draft",
            json={"language": "mr", "transcript": "रात्रीपासून शाळेजवळ पथदिवा बंद आहे त्यामुळे अंधार आहे."},
            headers={"X-CSRF-Token": csrf},
        )
        assert mr.status_code == 200
        assert mr.json()["suggested_category"] == "Streetlights"
        assert mr.json()["auto_submitted"] is False

        # Draft extractions must NOT have created any submitted report!
        assert client.get("/api/citizen/workspace").json()["summary"]["my_reports_count"] == 0

        # 4. Submitting without explicit user confirmation must be rejected
        unconfirmed = client.post(
            "/api/citizen/reports",
            json={
                "category": "Drainage",
                "title": "Blocked drain draft",
                "description": "Blocked drain overflowing near Central Market gate.",
                "severity_impression": "HIGH",
                "landmark": "Central Market gate",
                "language": "en",
                "draft_source": "voice_draft",
                "user_confirmed": False,
            },
            headers={"X-CSRF-Token": csrf},
        )
        assert unconfirmed.status_code == 400

        # 5. Submitting with confirmation & corrected coordinates succeeds
        confirmed = client.post(
            "/api/citizen/reports",
            json={
                "category": "Drainage",
                "title": "Blocked drain near Central Market gate",
                "description": "Verified after editing draft; drain blocked since 8am.",
                "severity_impression": "HIGH",
                "landmark": "Central Market West Gate",
                "zone_label": "West",
                "observed_at": "2027-01-02T08:15",
                "corrected_lat": 12.971912,
                "corrected_lng": 77.594455,
                "language": "en",
                "draft_source": "voice_draft",
                "user_confirmed": True,
            },
            headers={"X-CSRF-Token": csrf},
        )
        assert confirmed.status_code == 201
        cj = confirmed.json()
        assert cj["user_confirmed"] is True
        assert cj["draft_source"] == "voice_draft"
        assert cj["observed_at"] == "2027-01-02T08:15"
        assert cj["corrected_lat"] == 12.971912
        assert cj["corrected_lng"] == 77.594455
    finally:
        app.dependency_overrides.clear()
