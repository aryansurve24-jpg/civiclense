import pytest
from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.schemas.inspection import InspectionWorkflowUpdateRequest
from app.services.inspection_service import (
    apply_inspection_update,
    get_organisation_inspections,
    reset_workflow_store,
)
from app.services.map_service import get_organisation_ward_map
from tests.test_module1_overview import _FakeMongoDB


@pytest.fixture(autouse=True)
def _clean_workflow():
    reset_workflow_store()
    yield
    reset_workflow_store()


def test_module4_human_approval_gate_history_and_duplicate_traceability():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    q = get_organisation_inspections(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )
    assert q.summary.total_candidates == 10
    # Clustered candidate CAND-SPIT-02 preserves all 3 original report IDs
    item = next(i for i in q.items if i.candidate_id == "CAND-SPIT-02")
    original_reports = list(item.linked_report_ids)
    assert len(original_reports) == 3

    cand = next(
        c
        for c in get_organisation_ward_map(
            repo, organisation_id=spit_id, organisation_name="spit", assigned_wards=[]
        ).candidates
        if c.candidate_id == "CAND-SPIT-02"
    )

    # 1. Assign staff & target date + PROPOSE duplicate outcome (human_approved=False)
    proposed = apply_inspection_update(
        repo,
        candidate=cand,
        payload=InspectionWorkflowUpdateRequest(
            assigned_team_id="team-spit-insp",
            assigned_staff="Inspector Deshmukh",
            target_date="2027-01-10",
            outcome="duplicate",
            note="Possible duplicate of existing market sweep",
            human_approved=False,
        ),
        actor_email="officer@spit.org",
        actor_role="FIELD_OFFICER",
    )
    # Outcome MUST NOT finalize without explicit human approval
    assert proposed.outcome == "pending"
    assert proposed.proposed_outcome == "duplicate"
    assert proposed.approval_state == "PENDING_APPROVAL"
    assert proposed.assigned_staff == "Inspector Deshmukh"
    assert proposed.target_date == "2027-01-10"
    assert proposed.linked_report_ids == original_reports
    assert len(proposed.history) == 2

    # 2. Explicit human approval finalizes the proposed outcome & retains history
    approved = apply_inspection_update(
        repo,
        candidate=cand,
        payload=InspectionWorkflowUpdateRequest(
            note="Approved after checking linked report IDs",
            human_approved=True,
        ),
        actor_email="admin@spit.org",
        actor_role="ORGANISATION_ADMIN",
    )
    assert approved.outcome == "duplicate"
    assert approved.proposed_outcome is None
    assert approved.approval_state == "APPROVED"
    assert approved.linked_report_ids == original_reports
    assert len(approved.history) == 3
    assert approved.history[-1].action == "proposed_outcome_approved"
    assert approved.history[-1].human_approved is True

    # 3. Verify all 5 outcomes accepted with human approval
    for out_val in ("verified", "not_found", "duplicate", "resolved", "deferred"):
        res = apply_inspection_update(
            repo,
            candidate=cand,
            payload=InspectionWorkflowUpdateRequest(outcome=out_val, human_approved=True),
            actor_email="admin@spit.org",
            actor_role="ORGANISATION_ADMIN",
        )
        assert res.outcome == out_val

    # 4. Invalid target date rejected
    with pytest.raises(ValueError):
        apply_inspection_update(
            repo,
            candidate=cand,
            payload=InspectionWorkflowUpdateRequest(target_date="not-a-date"),
            actor_email="admin@spit.org",
            actor_role="ORGANISATION_ADMIN",
        )


def test_module4_api_workflow_csrf_and_isolation():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()

    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    other_org_id = "org-demo-muni"
    fake_db["organisations"].insert_one({
        "_id": spit_id, "id": spit_id, "name": "spit", "org_type": "NGO",
        "official_email": "spit@civiclens.org", "status": "ACTIVE",
    })
    fake_db["organisations"].insert_one({
        "_id": other_org_id, "id": other_org_id, "name": "Demo Muni", "org_type": "MUNICIPAL_AUTHORITY",
        "official_email": "muni@civiclens.org", "status": "ACTIVE",
    })

    org_user_id = new_id()
    fake_db["users"].insert_one({
        "_id": org_user_id, "id": org_user_id, "full_name": "Spit Admin", "email": "spitadmin@civiclens.org",
        "phone": "2222222222", "password_hash": hash_password("OrgPass123"),
        "primary_role": "ORGANISATION", "status": "ACTIVE", "has_citizen_profile": False,
        "ward_code": None, "last_login_at": None, "created_at": now, "updated_at": now,
    })
    fake_db["organisation_members"].insert_one({
        "_id": new_id(), "id": new_id(), "organisation_id": spit_id, "user_id": org_user_id,
        "member_role": "ORGANISATION_ADMIN", "status": "ACTIVE", "ward_ids": [], "permissions": ["org:read"],
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        # Unauthenticated blocked
        assert client.get(f"/api/inspections/organisation/{spit_id}").status_code == 401
        assert client.get("/api/inspections/admin").status_code == 401

        login = client.post("/api/auth/login/organisation", json={"email": "spitadmin@civiclens.org", "password": "OrgPass123"})
        assert login.status_code == 200
        csrf = login.json()["csrf_token"]

        # Own org queue succeeds
        q = client.get(f"/api/inspections/organisation/{spit_id}")
        assert q.status_code == 200
        assert q.json()["summary"]["total_candidates"] == 10

        # Cross-org read & admin read blocked
        assert client.get(f"/api/inspections/organisation/{other_org_id}").status_code == 403
        assert client.get("/api/inspections/admin").status_code == 403

        # PATCH without CSRF rejected
        assert client.patch(
            f"/api/inspections/organisation/{spit_id}/CAND-SPIT-01",
            json={"outcome": "verified", "human_approved": True},
        ).status_code == 403

        # PATCH with CSRF succeeds & persists in workflow history
        upd = client.patch(
            f"/api/inspections/organisation/{spit_id}/CAND-SPIT-01",
            json={"assigned_staff": "Team Lead", "target_date": "2027-01-12", "outcome": "verified", "note": "Field confirmed", "human_approved": True},
            headers={"X-CSRF-Token": csrf},
        )
        assert upd.status_code == 200
        assert upd.json()["outcome"] == "verified"
        assert upd.json()["approval_state"] == "APPROVED"

        # PATCH for another org's candidate ID returns 404 (not reachable in spit scope)
        assert client.patch(
            f"/api/inspections/organisation/{spit_id}/CAND-001",
            json={"outcome": "verified", "human_approved": True},
            headers={"X-CSRF-Token": csrf},
        ).status_code == 404
    finally:
        app.dependency_overrides.clear()
