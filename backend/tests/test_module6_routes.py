import pytest
from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.schemas.inspection import InspectionWorkflowUpdateRequest
from app.schemas.routes import RoutePlanRequest
from app.services.inspection_service import apply_inspection_update, reset_workflow_store
from app.services.map_service import get_organisation_ward_map
from app.services.route_service import (
    approve_route_plan,
    build_route_plan,
    haversine_km,
    reorder_team_route,
    reset_route_store,
)
from tests.test_module1_overview import _FakeMongoDB


@pytest.fixture(autouse=True)
def _clean_stores():
    reset_workflow_store()
    reset_route_store()
    yield
    reset_workflow_store()
    reset_route_store()


def test_module6_only_approved_urgency_first_reorder_and_approve():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    cands = get_organisation_ward_map(
        repo, organisation_id=spit_id, organisation_name="spit", assigned_wards=[]
    ).candidates
    cand_map = {c.candidate_id: c for c in cands}

    # Approve 2 HIGH and 1 MEDIUM candidates; leave 1 PENDING_APPROVAL (must be excluded!)
    for cid in ("CAND-SPIT-01", "CAND-SPIT-02", "CAND-SPIT-04"):
        apply_inspection_update(
            repo,
            candidate=cand_map[cid],
            payload=InspectionWorkflowUpdateRequest(outcome="verified", human_approved=True),
            actor_email="admin@spit.org",
            actor_role="ORGANISATION_ADMIN",
        )
    # Proposed only (NOT approved) => must NOT be routable!
    apply_inspection_update(
        repo,
        candidate=cand_map["CAND-SPIT-03"],
        payload=InspectionWorkflowUpdateRequest(outcome="verified", human_approved=False),
        actor_email="field@spit.org",
        actor_role="FIELD_OFFICER",
    )

    plan = build_route_plan(
        repo,
        scope="ORGANISATION",
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        payload=RoutePlanRequest(
            team_ids=["team-spit-insp"],
            max_stops_per_shift=3,
            shift_window_minutes=180,
            urgency_first=True,
        ),
    )

    eligible_ids = {c.candidate_id for c in plan.eligible_candidates}
    assert "CAND-SPIT-03" not in eligible_ids
    assert {"CAND-SPIT-01", "CAND-SPIT-02", "CAND-SPIT-04"} <= eligible_ids

    stops = plan.team_routes[0].stops
    assert len(stops) == 3
    assert len(plan.unrouted_candidates) >= 1  # max_stops_per_shift=3 enforces cap

    # Urgency tier ordering: HIGH stops come strictly before MEDIUM/LOW
    tier_map = {"HIGH": 0, "MEDIUM": 1, "LOW": 2}
    tiers = [tier_map[s.priority_band] for s in stops]
    assert tiers == sorted(tiers)
    assert plan.total_distance_km >= 0
    assert haversine_km(19.07, 72.99, 19.08, 73.00) > 0

    # Approve route (human sign-off)
    approved = approve_route_plan(
        repo,
        scope="ORGANISATION",
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        actor_email="admin@spit.org",
        note="Morning shift approved",
    )
    assert approved.approval_status == "OFFICER_APPROVED"
    assert approved.approved_by == "admin@spit.org"
    assert all(s.stop_status == "APPROVED" for s in approved.team_routes[0].stops)

    # Manual reorder resets approval back to DRAFT and recalculates distance
    orig_ids = [s.candidate_id for s in approved.team_routes[0].stops]
    rev_ids = list(reversed(orig_ids))
    reordered = reorder_team_route(
        repo,
        scope="ORGANISATION",
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
        team_id=approved.team_routes[0].team_id,
        ordered_candidate_ids=rev_ids,
    )
    assert reordered.approval_status == "DRAFT"
    assert [s.candidate_id for s in reordered.team_routes[0].stops] == rev_ids
    assert all(s.stop_status == "MANUAL_REORDERED" for s in reordered.team_routes[0].stops)


def test_module6_api_auth_guards():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    cit_id = new_id()
    fake_db["users"].insert_one({
        "_id": cit_id, "id": cit_id, "full_name": "Cit", "email": "citm6@civiclens.org",
        "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": "WARD-01", "last_login_at": None, "created_at": now, "updated_at": now,
    })
    fake_db["organisations"].insert_one({
        "_id": spit_id, "id": spit_id, "name": "spit", "org_type": "NGO",
        "official_email": "spitm6@civiclens.org", "status": "ACTIVE",
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        assert client.get("/api/routes/admin").status_code == 401
        assert client.get(f"/api/routes/organisation/{spit_id}").status_code == 401

        assert client.post("/api/auth/login/citizen", json={"email": "citm6@civiclens.org", "password": "CitizenPass123"}).status_code == 200
        assert client.get("/api/routes/admin").status_code == 403
        assert client.get(f"/api/routes/organisation/{spit_id}").status_code == 403
    finally:
        app.dependency_overrides.clear()
