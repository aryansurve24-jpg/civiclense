from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.services.map_service import get_admin_ward_map, get_organisation_ward_map
from tests.test_module1_overview import _FakeMongoDB


def test_module2_spatial_grid_and_point_containment():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    resp = get_organisation_ward_map(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        period="last_12_months",
    )

    assert resp.synthetic is True
    assert resp.grid_size == 3
    assert len(resp.wards) == 5
    # 5 wards × 9 spatial grid cells = 45 cells
    assert len(resp.grid_cells) == 45
    assert resp.summary.total_cells == 45
    assert resp.summary.insufficient_data_cells == 9  # VASHI-04 (41% coverage < 60%)

    # Every candidate & report marker lies strictly inside its own ward boundary & valid cell_id
    ward_bounds = {
        w.code: (
            min(p[0] for p in w.boundary),
            max(p[0] for p in w.boundary),
            min(p[1] for p in w.boundary),
            max(p[1] for p in w.boundary),
        )
        for w in resp.wards
    }
    valid_cells = {c.cell_id for c in resp.grid_cells}
    for cand in resp.candidates:
        mn_la, mx_la, mn_ln, mx_ln = ward_bounds[cand.ward_code]
        assert mn_la <= cand.lat <= mx_la
        assert mn_ln <= cand.lng <= mx_ln
        assert cand.cell_id in valid_cells
        assert cand.organisation_id == spit_id
    for rep in resp.reports:
        mn_la, mx_la, mn_ln, mx_ln = ward_bounds[rep.ward_code]
        assert mn_la <= rep.lat <= mx_la
        assert mn_ln <= rep.lng <= mx_ln
        assert rep.cell_id in valid_cells
        assert rep.organisation_id == spit_id


def test_module2_scoring_formula_separation_and_duplicate_trail():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    resp = get_organisation_ward_map(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )

    assert len(resp.candidates) == 10
    # Verify exact canonical scoring formula & separate confidence
    for c in resp.candidates:
        expected_gap = round(1.0 - c.reporting_propensity, 4)
        expected_prio = round(c.issue_likelihood * expected_gap * c.severity_weight, 4)
        assert abs(c.reporting_gap - expected_gap) <= 0.001
        assert abs(c.priority_score - expected_prio) <= 0.005
        assert 0.0 <= c.confidence_score <= 100.0
        assert c.reason_for_prioritisation
        assert len(c.source_signals) >= 3

    # Duplicate cluster trail preserves all original source report IDs (INC-SPIT-002 has 3 reports)
    clustered = next(c for c in resp.candidates if c.candidate_id == "CAND-SPIT-02")
    assert len(clustered.linked_report_ids) == 3
    assert clustered.duplicate_count == 2

    # Unreported standalone candidate has 0 linked reports and valid gap signal
    standalone = next(c for c in resp.candidates if c.candidate_id == "CAND-SPIT-10")
    assert standalone.linked_report_ids == []

    # Insufficient-data cells (VASHI-04) are never labelled SUFFICIENT_DATA
    v04_cells = [g for g in resp.grid_cells if g.ward_code == "VASHI-04"]
    assert all(g.data_sufficiency == "INSUFFICIENT_DATA" for g in v04_cells)

    # Zero PII on report markers
    for rm in resp.reports:
        dumped = rm.model_dump()
        for forbidden in ("email", "phone", "full_name", "citizen_scope_id"):
            assert forbidden not in dumped


def test_module2_filters_isolation_and_empty_states():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    # Severity + confidence filters
    high_conf = get_organisation_ward_map(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        severity="CRITICAL",
        min_confidence=80.0,
    )
    assert all(c.severity_level == "CRITICAL" and c.confidence_score >= 80.0 for c in high_conf.candidates)

    # Empty match state after strict filter
    none_match = get_organisation_ward_map(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=["VASHI-03"],
        category="Streetlights",
    )
    assert len(none_match.wards) == 1
    assert len(none_match.candidates) == 0
    assert len(none_match.reports) == 0

    # Unknown org ID returns scoped empty state (never borrows another org's map)
    unknown = get_organisation_ward_map(
        repo,
        organisation_id="unknown-org-uuid",
        organisation_name="New Org",
        assigned_wards=[],
    )
    assert len(unknown.wards) == 0
    assert len(unknown.grid_cells) == 0
    assert unknown.data_scope_note is not None

    # Admin region/org filter strictly isolates Vashi
    admin_vashi = get_admin_ward_map(repo, state_city="Maharashtra::Vashi")
    assert {w.city for w in admin_vashi.wards} == {"Vashi"}
    assert all(c.city == "Vashi" for c in admin_vashi.candidates)
    assert all(r.city == "Vashi" for r in admin_vashi.reports)


def test_module2_api_auth_guards():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()

    cit_id = new_id()
    fake_db["users"].insert_one({
        "_id": cit_id, "id": cit_id, "full_name": "Cit", "email": "citm2@civiclens.org",
        "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": "WARD-01", "last_login_at": None, "created_at": now, "updated_at": now,
    })
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    fake_db["organisations"].insert_one({
        "_id": spit_id, "id": spit_id, "name": "spit", "org_type": "NGO",
        "official_email": "spitm2@civiclens.org", "status": "ACTIVE",
    })
    fake_db["organisations"].insert_one({
        "_id": "org-demo-muni", "id": "org-demo-muni", "name": "Demo Muni", "org_type": "MUNICIPAL_AUTHORITY",
        "official_email": "munim2@civiclens.org", "status": "ACTIVE",
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        # Unauthenticated blocked
        assert client.get("/api/map/admin").status_code == 401
        assert client.get(f"/api/map/organisation/{spit_id}").status_code == 401

        # Citizen blocked from operational map endpoints
        assert client.post("/api/auth/login/citizen", json={"email": "citm2@civiclens.org", "password": "CitizenPass123"}).status_code == 200
        assert client.get("/api/map/admin").status_code == 403
        assert client.get(f"/api/map/organisation/{spit_id}").status_code == 403

        # Citizen IS allowed their own privacy-safe aggregate ward map
        cit_map = client.get("/api/map/citizen")
        assert cit_map.status_code == 200
        payload = cit_map.json()
        assert payload["ward_associated"] is True
        assert payload["ward"]["code"] == "WARD-01"
        assert len(payload["cells"]) == 9
        # Privacy guarantee: NO individual reports, NO exact candidate markers, NO org/PII fields
        for forbidden in ("reports", "candidates", "organisation_id", "linked_report_ids"):
            assert forbidden not in payload
        for cell in payload["cells"]:
            for forbidden in ("report_count", "candidate_count", "priority_score", "confidence_score", "reporting_propensity"):
                assert forbidden not in cell
    finally:
        app.dependency_overrides.clear()
