from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.services.intelligence_service import (
    get_admin_intelligence,
    get_organisation_intelligence,
)
from app.services.map_service import get_organisation_ward_map
from tests.test_module1_overview import _FakeMongoDB


def test_module3_matches_module2_and_separates_outputs():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    m2 = get_organisation_ward_map(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )
    m3 = get_organisation_intelligence(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )

    # Zero divergence between Module 2 and Module 3 candidate scoring
    assert len(m3.items) == len(m2.candidates)
    for it, mc in zip(m3.items, m2.candidates):
        assert it.candidate_id == mc.candidate_id
        assert it.issue_likelihood == mc.issue_likelihood
        assert it.reporting_propensity == mc.reporting_propensity
        assert it.reporting_gap == mc.reporting_gap
        assert abs(it.reporting_gap - (1.0 - it.reporting_propensity)) <= 0.001
        assert it.priority_score == mc.priority_score
        assert it.confidence_score == mc.confidence_score
        assert it.plain_language_reason
        assert it.recommended_action
        assert it.human_review_required is True
        assert len(it.evidence_signals) >= 3

    # Honesty checks: calibration disclaimer present, zero invented accuracy claims
    assert "uncalibrated" in m3.calibration_notice.lower()
    assert "accuracy" in m3.calibration_notice.lower()
    assert "0–10" in m3.scale_note


def test_module3_weak_evidence_and_filters():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    full = get_organisation_intelligence(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )
    # VASHI-04 (CAND-SPIT-07) must be labelled INSUFFICIENT_DATA & weak evidence
    v04 = next(it for it in full.items if it.ward_code == "VASHI-04")
    assert v04.confidence_band == "INSUFFICIENT_DATA"
    assert v04.weak_evidence_flag is True
    assert v04.weak_evidence_label is not None and "insufficient data" in v04.weak_evidence_label.lower()

    # Stale candidates (>14d) flagged clearly
    stale = [it for it in full.items if it.is_stale]
    assert len(stale) > 0
    assert all(it.weak_evidence_flag for it in stale)

    # weak_only filter returns strictly flagged items
    weak_resp = get_organisation_intelligence(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        weak_only=True,
    )
    assert all(it.weak_evidence_flag for it in weak_resp.items)
    assert weak_resp.summary.total_candidates == full.summary.weak_evidence_count

    # confidence_band filter
    insuff_resp = get_organisation_intelligence(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        confidence_band="INSUFFICIENT_DATA",
    )
    assert all(it.confidence_band == "INSUFFICIENT_DATA" for it in insuff_resp.items)


def test_module3_isolation_and_auth_guards():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    unknown = get_organisation_intelligence(
        repo,
        organisation_id="new-org-without-data",
        organisation_name="New Org",
        assigned_wards=[],
    )
    assert unknown.items == []
    assert unknown.data_scope_note is not None

    admin_vashi = get_admin_intelligence(repo, state_city="Maharashtra::Vashi")
    assert all(it.city == "Vashi" for it in admin_vashi.items)
    assert all(it.organisation_id == spit_id for it in admin_vashi.items)

    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()
    cit_id = new_id()
    fake_db["users"].insert_one({
        "_id": cit_id, "id": cit_id, "full_name": "Cit", "email": "citm3@civiclens.org",
        "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": "WARD-01", "last_login_at": None, "created_at": now, "updated_at": now,
    })
    fake_db["organisations"].insert_one({
        "_id": spit_id, "id": spit_id, "name": "spit", "org_type": "NGO",
        "official_email": "spitm3@civiclens.org", "status": "ACTIVE",
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        assert client.get("/api/intelligence/admin").status_code == 401
        assert client.get(f"/api/intelligence/organisation/{spit_id}").status_code == 401

        assert client.post("/api/auth/login/citizen", json={"email": "citm3@civiclens.org", "password": "CitizenPass123"}).status_code == 200
        assert client.get("/api/intelligence/admin").status_code == 403
        assert client.get(f"/api/intelligence/organisation/{spit_id}").status_code == 403
    finally:
        app.dependency_overrides.clear()
