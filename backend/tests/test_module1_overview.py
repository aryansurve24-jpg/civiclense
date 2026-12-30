import copy
from dataclasses import replace
from datetime import date
from typing import Any

import pytest
from fastapi.testclient import TestClient

from app.api import auth_routes, overview_routes
from app.core import config as config_module
from app.core.overview_config import REFERENCE_END_DATE
from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.schemas.overview import (
    CitizenReport,
    DetectedCandidate,
    FieldActivity,
    Incident,
    Inspection,
    OperationalWard,
    WardHealthThresholds,
)
from app.services.overview_service import (
    calculate_fill_percentage,
    compute_under_reporting_summary,
    count_distinct_detected_candidates,
    count_distinct_reported_cases,
    count_high_priority_unresolved_candidates,
    count_pending_inspections,
    evaluate_ward_overview,
    get_admin_overview,
    get_citizen_overview,
    get_organisation_overview,
)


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
        self[:] = sorted(self, key=lambda d: (d.get(field) is None, d.get(field)), reverse=direction < 0)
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
        return self._cols.setdefault(name, _FakeCollection())


def _make_ward(
    code: str,
    *,
    baseline: int = 100,
    coverage_pct: float = 90.0,
    sufficient: bool = True,
    sweep: bool = True,
) -> OperationalWard:
    return OperationalWard(
        code=code,
        name=f"Test {code}",
        city="Bengaluru",
        state="Karnataka",
        expected_reporting_baseline_annual=baseline,
        observation_coverage_pct=coverage_pct,
        has_sufficient_coverage=sufficient,
        has_verified_inspection_sweep=sweep,
        center=(12.97, 77.59),
        boundary=[(12.98, 77.58), (12.98, 77.60), (12.96, 77.60), (12.96, 77.58)],
        health_thresholds=WardHealthThresholds(
            max_unresolved_incidents=4,
            max_high_priority_unresolved=2,
            max_overdue_inspections=2,
            max_avg_age_days=30.0,
        ),
    )


def test_candidate_vs_report_counting_and_deduplication():
    cands = [
        DetectedCandidate(
            id="C1", ward_code="WARD-01", organisation_id="org-1", state="S", city="C",
            title="A", category="Drainage", priority="HIGH", priority_score=85, confidence_score=80,
            status="pending_inspection", detected_date="2026-12-20", evidence_freshness="7d",
            evidence_summary="x", lat=12.9, lng=77.5, linked_incident_id="INC-1",
        ),
        # Candidate with NO citizen reports linked
        DetectedCandidate(
            id="C2", ward_code="WARD-01", organisation_id="org-1", state="S", city="C",
            title="B", category="Waste and sanitation", priority="HIGH", priority_score=74, confidence_score=65,
            status="pending_inspection", detected_date="2026-12-21", evidence_freshness="6d",
            evidence_summary="y", lat=12.9, lng=77.5, linked_incident_id=None,
        ),
    ]
    # Three reports all pointing to INC-1 => 1 deduplicated reported case (NOT 3, NOT 2 candidates!)
    reports = [
        CitizenReport(id=f"R{i}", date="2026-12-20", incident_id="INC-1", candidate_id="C1",
                      state="S", city="C", ward_code="WARD-01", organisation_id="org-1",
                      citizen_scope_id="c1", category="Drainage", verified=True)
        for i in range(1, 4)
    ]
    assert count_distinct_detected_candidates(cands) == 2
    assert count_distinct_reported_cases(reports) == 1
    assert count_high_priority_unresolved_candidates(cands) == 2


def test_pending_inspection_status_definitions():
    statuses = ["PENDING", "ASSIGNED", "SCHEDULED", "IN_PROGRESS", "COMPLETED", "CANCELLED", "REJECTED"]
    insps = [
        Inspection(
            id=f"I-{s}", incident_id="INC-1", candidate_id="C1", organisation_id="org-1",
            ward_code="WARD-01", state="S", city="C", assigned_team_id="t1",
            status=s, created_date="2026-12-10", due_date="2026-12-15",
        )
        for s in statuses
    ]
    assert count_pending_inspections(insps) == 4


def test_under_reporting_numerator_denominator_and_zero_eligible():
    w_ok = evaluate_ward_overview(
        _make_ward("W1", baseline=100, coverage_pct=90, sufficient=True),
        [], [],
        [CitizenReport(id=f"R{i}", date="2026-12-20", state="S", city="C", ward_code="W1",
                       organisation_id="o", citizen_scope_id="c", category="Drainage", verified=True) for i in range(60)],
        [], [], period_day_count=364,
    )
    w_under = evaluate_ward_overview(
        _make_ward("W2", baseline=100, coverage_pct=90, sufficient=True),
        [], [],
        [CitizenReport(id=f"RU{i}", date="2026-12-20", state="S", city="C", ward_code="W2",
                       organisation_id="o", citizen_scope_id="c", category="Drainage", verified=True) for i in range(20)],
        [], [], period_day_count=364,
    )
    w_norep = evaluate_ward_overview(
        _make_ward("W3", baseline=100, coverage_pct=90, sufficient=True, sweep=False),
        [], [], [], [], [], period_day_count=364,
    )
    w_insuff = evaluate_ward_overview(
        _make_ward("W4", baseline=100, coverage_pct=40, sufficient=False, sweep=False),
        [], [], [], [], [], period_day_count=364,
    )

    assert w_ok.reporting_coverage == "SUFFICIENT_DATA" and not w_ok.is_under_reporting
    assert w_under.reporting_coverage == "SUFFICIENT_DATA" and w_under.is_under_reporting
    assert w_norep.reporting_coverage == "NO_REPORTS" and not w_norep.is_under_reporting
    assert w_insuff.reporting_coverage == "INSUFFICIENT_DATA" and not w_insuff.is_under_reporting

    # NO_REPORTS without sweep AND INSUFFICIENT_DATA must NEVER be marked HEALTHY
    assert w_norep.health_status == "INSUFFICIENT_DATA" and w_norep.health_score is None
    assert w_insuff.health_status == "INSUFFICIENT_DATA" and w_insuff.health_score is None

    summary = compute_under_reporting_summary([w_ok, w_under, w_norep, w_insuff])
    assert summary.under_reporting_wards == 1
    assert summary.eligible_wards == 2
    assert summary.percentage == 50.0
    assert summary.no_report_wards == 1
    assert summary.insufficient_data_wards == 1

    zero_summary = compute_under_reporting_summary([w_norep, w_insuff])
    assert zero_summary.eligible_wards == 0
    assert zero_summary.percentage is None
    assert zero_summary.display_value == "Insufficient data"


def test_ward_health_tiers_separate_from_coverage():
    # Healthy ward with SUFFICIENT_DATA & zero unresolved issues + verified sweep
    healthy = evaluate_ward_overview(
        _make_ward("WH", baseline=20, coverage_pct=95, sufficient=True, sweep=True),
        [], [],
        [CitizenReport(id=f"H{i}", date="2026-12-20", state="S", city="C", ward_code="WH",
                       organisation_id="o", citizen_scope_id="c", category="Drainage", verified=True) for i in range(15)],
        [], [], period_day_count=364,
    )
    assert healthy.health_status == "HEALTHY"
    assert healthy.health_score == 100.0

    # Critical ward under heavy unresolved, high-priority, overdue & aged load
    old_date = "2026-10-01"
    incs = [
        Incident(id=f"I{k}", title="T", category="Drainage", priority="HIGH", priority_score=85,
                 confidence_score=80, status="pending_inspection", date=old_date, state="S", city="C",
                 ward_code="WC", organisation_id="o", lat=12.9, lng=77.5, data_freshness="80d",
                 evidence_summary="s")
        for k in range(5)
    ]
    cands = [
        DetectedCandidate(id=f"C{k}", ward_code="WC", organisation_id="o", state="S", city="C",
                          title="T", category="Drainage", priority="HIGH", priority_score=85,
                          confidence_score=80, status="pending_inspection", detected_date=old_date,
                          evidence_freshness="80d", evidence_summary="s", lat=12.9, lng=77.5,
                          linked_incident_id=f"I{k}")
        for k in range(3)
    ]
    insps = [
        Inspection(id=f"P{k}", incident_id=f"I{k}", candidate_id=f"C{k}", organisation_id="o",
                   ward_code="WC", state="S", city="C", status="PENDING",
                   created_date=old_date, due_date="2026-10-10", overdue=True)
        for k in range(3)
    ]
    crit = evaluate_ward_overview(
        _make_ward("WC", baseline=20, coverage_pct=95, sufficient=True, sweep=True),
        cands, incs,
        [CitizenReport(id=f"R{i}", date="2026-12-20", state="S", city="C", ward_code="WC",
                       organisation_id="o", citizen_scope_id="c", category="Drainage", verified=True) for i in range(15)],
        insps, [], period_day_count=364, reference_end=REFERENCE_END_DATE,
    )
    assert crit.health_status == "CRITICAL"
    assert crit.health_score is not None and crit.health_score < 60.0


def test_verified_waste_and_truck_fill_clamping():
    assert calculate_fill_percentage(0, 100) == 0
    assert calculate_fill_percentage(-5, 100) == 0
    assert calculate_fill_percentage(50, 0) == 0
    assert calculate_fill_percentage(45, 100) == 45
    assert calculate_fill_percentage(250, 100) == 100

    repo = get_operational_repository()
    # Org overview counts verified completed field activities only (never reports/unverified)
    org_resp = get_organisation_overview(
        repo,
        organisation_id="org-green-earth",
        organisation_name="Green Earth Civic NGO",
        organisation_type="NGO",
        assigned_wards=[],
        period="last_12_months",
    )
    expected_waste = round(
        sum(
            a.waste_handled_kg
            for a in repo.list_field_activities()
            if a.organisation_id == "org-green-earth"
            and a.ward_code in {"WARD-01", "WARD-02", "WARD-07"}
            and a.status == "COMPLETED"
            and a.verified
            and a.waste_handled_kg > 0
        ),
        1,
    )
    assert org_resp.environmental_impact.verified_waste_kg == expected_waste
    assert 0 <= org_resp.environmental_impact.fill_percentage <= 100


def test_organisation_id_and_assigned_ward_isolation():
    repo = get_operational_repository()
    # Different NGO ID must NOT borrow org-green-earth's data by orgType!
    unknown_ngo = get_organisation_overview(
        repo,
        organisation_id="org-totally-new-uuid",
        organisation_name="Brand New NGO",
        organisation_type="NGO",
        assigned_wards=["WARD-01"],
    )
    assert unknown_ngo.total_detected_candidates == 0
    assert unknown_ngo.total_reported_cases == 0
    assert unknown_ngo.data_scope_note is not None

    # Assigned-ward isolation on org-green-earth
    restricted = get_organisation_overview(
        repo,
        organisation_id="org-green-earth",
        organisation_name="Green Earth Civic NGO",
        organisation_type="NGO",
        assigned_wards=["WARD-01"],
    )
    assert {w.ward_code for w in restricted.wards} == {"WARD-01"}
    assert all(m.ward_code == "WARD-01" for m in restricted.map_items)
    assert sum(t.pending_inspections for t in restricted.team_performance) == restricted.pending_inspections


def test_admin_filter_consistency():
    repo = get_operational_repository()
    pune = get_admin_overview(repo, state_city="Maharashtra::Pune")
    assert all(w.city == "Pune" for w in pune.wards)
    assert all(m.city == "Pune" for m in pune.map_items)
    assert all(o.city == "Pune" for o in pune.organisation_performance)
    assert all("Pune" in g.region for g in pune.citizen_participation.geo_distribution)
    assert sum(item.candidates for item in pune.issue_distribution) == pune.total_detected_candidates

    drain_only = get_admin_overview(repo, category="Drainage")
    assert all(m.category == "Drainage" for m in drain_only.map_items)
    assert sum(item.candidates for item in drain_only.issue_distribution) == drain_only.total_detected_candidates
    assert all(item.candidates == 0 for item in drain_only.issue_distribution if item.category != "Drainage")


def test_citizen_ward_association_api_and_privacy_isolation():
    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]

    now = utc_now()
    # Create an active citizen with NO personal ward_code, AND an org membership in WARD-02
    # Citizen Ward Overview MUST ignore org membership wards!
    cit_id = new_id()
    fake_db["users"].insert_one({
        "_id": cit_id, "id": cit_id, "full_name": "Test Citizen", "email": "cit@civiclens.org",
        "phone": "9999999999", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": None, "last_login_at": None, "created_at": now, "updated_at": now,
    })
    org_id = "org-green-earth"
    fake_db["organisations"].insert_one({
        "_id": org_id, "id": org_id, "name": "Green Earth Civic NGO", "org_type": "NGO",
        "official_email": "ge@civiclens.org", "status": "ACTIVE",
    })
    fake_db["organisations"].insert_one({
        "_id": "org-demo-muni", "id": "org-demo-muni", "name": "Demo City Municipal Authority",
        "org_type": "MUNICIPAL_AUTHORITY", "official_email": "muni@civiclens.org", "status": "ACTIVE",
    })
    fake_db["organisation_members"].insert_one({
        "_id": new_id(), "id": new_id(), "organisation_id": org_id, "user_id": cit_id,
        "member_role": "ANALYST", "status": "ACTIVE", "ward_ids": ["WARD-02"], "permissions": ["org:read"],
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        login_resp = client.post("/api/auth/login/citizen", json={"email": "cit@civiclens.org", "password": "CitizenPass123"})
        assert login_resp.status_code == 200
        csrf = login_resp.json()["csrf_token"]
        assert login_resp.json()["user"]["ward_code"] is None

        # Without personal ward_code => ward_overview must be None (ignores org membership WARD-02!)
        ov_empty = client.get("/api/overview/citizen")
        assert ov_empty.status_code == 200
        assert ov_empty.json()["ward_associated"] is False
        assert ov_empty.json()["ward_overview"] is None

        # Arbitrary ward code must be rejected with 400
        bad = client.patch("/api/auth/me/ward", json={"ward_code": "FAKE-999"}, headers={"X-CSRF-Token": csrf})
        assert bad.status_code == 400

        # Valid ward code persists to MongoDB
        ok = client.patch("/api/auth/me/ward", json={"ward_code": "WARD-01"}, headers={"X-CSRF-Token": csrf})
        assert ok.status_code == 200
        assert ok.json()["user"]["ward_code"] == "WARD-01"

        ov = client.get("/api/overview/citizen")
        assert ov.status_code == 200
        body = ov.json()
        assert body["ward_associated"] is True
        ward_agg = body["ward_overview"]
        assert ward_agg["ward_code"] == "WARD-01"
        # Ensure privacy: no evidence, no emails, no reporter lists, no internal org fields
        for forbidden in ("evidence_summary", "email", "phone", "organisation_id", "citizen_reports"):
            assert forbidden not in ward_agg

        # Clearing ward works
        clr = client.patch("/api/auth/me/ward", json={"ward_code": None}, headers={"X-CSRF-Token": csrf})
        assert clr.status_code == 200
        assert clr.json()["user"]["ward_code"] is None

        # Cross-role and cross-organisation access blocked
        assert client.get("/api/overview/admin").status_code == 403
        assert client.get("/api/overview/organisation/org-demo-muni").status_code == 403
        assert client.get("/api/overview/organisation/does-not-exist").status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_spit_seeded_demo_data_and_strict_cross_org_isolation():
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    repo = get_operational_repository()

    spit = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=[],
        period="last_12_months",
    )
    assert spit.data_scope_note is None
    assert spit.total_detected_candidates == 10
    # Total Reported Cases strictly counts unique incident IDs linked to reports (8),
    # distinct from individual Reports Submitted and Detected Candidates (10)
    assert spit.total_reported_cases == 8
    assert spit.contribution.reports_submitted > spit.total_reported_cases
    assert spit.contribution.reports_verified <= spit.contribution.reports_submitted
    assert spit.high_priority_unresolved > 0
    assert spit.pending_inspections > 0
    assert spit.under_reporting.eligible_wards == 3
    assert spit.under_reporting.under_reporting_wards == 1
    assert spit.under_reporting.percentage == 33.3

    # Geographic consistency: all spit wards are in Vashi, Maharashtra (no Bengaluru/Pune mix)
    assert {w.ward_code for w in spit.wards} == {"VASHI-01", "VASHI-02", "VASHI-03", "VASHI-04", "VASHI-05"}
    assert all(w.city == "Vashi" and w.state == "Maharashtra" for w in spit.wards)
    ward_bounds = {
        w.ward_code: (
            min(p[0] for p in w.boundary),
            max(p[0] for p in w.boundary),
            min(p[1] for p in w.boundary),
            max(p[1] for p in w.boundary),
        )
        for w in spit.wards
    }
    for m in spit.map_items:
        assert m.city == "Vashi" and m.state == "Maharashtra"
        min_lat, max_lat, min_lng, max_lng = ward_bounds[m.ward_code]
        assert min_lat <= m.lat <= max_lat, f"{m.id} lat {m.lat} outside {m.ward_code}"
        assert min_lng <= m.lng <= max_lng, f"{m.id} lng {m.lng} outside {m.ward_code}"

    # Mix of priorities, categories, coverage, and health tiers
    assert {m.priority for m in spit.map_items} == {"HIGH", "MEDIUM", "LOW"}
    assert {m.category for m in spit.map_items} == {
        "Waste and sanitation",
        "Drainage",
        "Roads and walkability",
        "Streetlights",
    }
    assert {w.reporting_coverage for w in spit.wards} == {
        "SUFFICIENT_DATA",
        "NO_REPORTS",
        "INSUFFICIENT_DATA",
    }
    assert {w.health_status for w in spit.wards} >= {
        "HEALTHY",
        "CRITICAL",
        "INSUFFICIENT_DATA",
    }

    # All map items & team totals strictly belong to spit and reconcile
    assert all(m.organisation_id == spit_id for m in spit.map_items)
    assert len(spit.team_performance) == 2
    assert sum(t.pending_inspections for t in spit.team_performance) == spit.pending_inspections

    # Truck fill strictly excludes the explicit unverified 95.0 kg activity & awareness 0 kg
    expected_waste = round(
        sum(
            a.waste_handled_kg
            for a in repo.list_field_activities()
            if a.organisation_id == spit_id
            and a.status == "COMPLETED"
            and a.verified
            and a.waste_handled_kg > 0
        ),
        1,
    )
    assert spit.environmental_impact.verified_waste_kg == expected_waste

    # Assigned-ward restriction works cleanly on spit (VASHI-05)
    spit_v05 = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=["VASHI-05"],
    )
    assert {w.ward_code for w in spit_v05.wards} == {"VASHI-05"}
    assert all(m.ward_code == "VASHI-05" for m in spit_v05.map_items)

    # Other organisations NEVER receive spit's records
    for other_id in ("org-green-earth", "org-demo-muni", "org-clean-pune"):
        other = get_organisation_overview(
            repo,
            organisation_id=other_id,
            organisation_name=other_id,
            organisation_type="NGO",
            assigned_wards=[],
        )
        assert all(m.organisation_id == other_id for m in other.map_items)
        assert all("SPIT" not in m.id for m in other.map_items)

    # Platform Admin sees spit in platform-wide aggregates
    admin = get_admin_overview(repo)
    admin_org_ids = {o.organisation_id for o in admin.organisation_performance}
    assert spit_id in admin_org_ids
    assert admin.total_detected_candidates == 30


def test_issue_distribution_percentages_zero_categories_and_empty_dataset():
    from app.services.overview_service import compute_issue_distribution

    # Empty dataset: returns all 4 canonical categories with 0 counts and 0.0%
    empty = compute_issue_distribution([], [], [])
    assert len(empty) == 4
    assert [i.category for i in empty] == [
        "Waste and sanitation",
        "Drainage",
        "Roads and walkability",
        "Streetlights",
    ]
    assert all(i.incidents == 0 and i.candidates == 0 for i in empty)
    assert all(i.incident_percentage == 0.0 and i.candidate_percentage == 0.0 for i in empty)

    # Partial dataset with zero-count categories: percentages reconcile to ~100%
    repo = get_operational_repository()
    drain_admin = get_admin_overview(repo, category="Drainage")
    assert len(drain_admin.issue_distribution) == 4
    drain_row = next(r for r in drain_admin.issue_distribution if r.category == "Drainage")
    assert drain_row.candidates == drain_admin.total_detected_candidates
    assert drain_row.candidate_percentage == 100.0
    assert drain_row.incident_percentage == 100.0
    for other in drain_admin.issue_distribution:
        if other.category != "Drainage":
            assert other.candidates == 0 and other.incidents == 0
            assert other.candidate_percentage == 0.0 and other.incident_percentage == 0.0

    # Org-scoped distribution reconciles with spit's candidates and incidents
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    spit = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=[],
    )
    assert len(spit.issue_distribution) == 4
    assert sum(i.candidates for i in spit.issue_distribution) == spit.total_detected_candidates
    assert abs(sum(i.candidate_percentage for i in spit.issue_distribution) - 100.0) <= 0.2
    assert abs(sum(i.incident_percentage for i in spit.issue_distribution) - 100.0) <= 0.2

    # Citizen ward-level aggregate issue distribution (no PII, exact ward scope)
    cit_ov = get_citizen_overview(repo, associated_ward_code="WARD-01")
    assert cit_ov.ward_overview is not None
    assert len(cit_ov.ward_overview.issue_distribution) == 4
    assert sum(i.candidates for i in cit_ov.ward_overview.issue_distribution) == cit_ov.ward_overview.total_detected_candidates


def test_ranked_high_priority_locations_order_separation_and_map_sync():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    spit = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=[],
    )
    ranked = spit.ranked_high_priority_locations
    assert len(ranked) == spit.high_priority_unresolved
    # Ranks are sequential 1..N and sorted strictly descending by priority_score
    assert [r.rank for r in ranked] == list(range(1, len(ranked) + 1))
    scores = [r.priority_score for r in ranked]
    assert scores == sorted(scores, reverse=True)
    # Priority and confidence are independent numeric fields in 0..100
    assert any(r.priority_score != r.confidence_score for r in ranked)
    assert all(0 <= r.priority_score <= 100 and 0 <= r.confidence_score <= 100 for r in ranked)
    # Every ranked location has an exact matching entry in map_items for drawer focus
    map_cands = {m.candidate_id for m in spit.map_items}
    map_ids = {m.id for m in spit.map_items}
    for r in ranked:
        assert r.candidate_id in map_cands or r.id in map_ids
        assert r.organisation_id == spit_id

    # Filtering by ward removes out-of-ward items from BOTH ranked list and map_items
    v05 = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=["VASHI-05"],
    )
    assert len(v05.ranked_high_priority_locations) == 0
    assert all(m.ward_code == "VASHI-05" for m in v05.map_items)

    # Admin ranked locations respect active category filter
    admin_drain = get_admin_overview(repo, category="Drainage")
    assert all(r.category == "Drainage" for r in admin_drain.ranked_high_priority_locations)
    admin_map_cands = {m.candidate_id for m in admin_drain.map_items}
    assert all(r.candidate_id in admin_map_cands for r in admin_drain.ranked_high_priority_locations)


def test_audit_reconciliation_and_no_double_counting():
    """
    Final consistency regression test ensuring:
    1. Incident category totals sum strictly to total scoped incidents (no double counting).
    2. Total Reported Cases (8) vs total incidents (9) vs candidates (10) reconcile exactly.
    3. Strict Vashi isolation for spit and cross-region filtering for Admin.
    4. Contribution totals, streaks, busiest day, verified waste, and fill % stay consistent.
    5. Citizen payload never exposes operational ranked locations.
    """
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    s_incs = [i for i in repo.list_incidents() if i.organisation_id == spit_id]
    s_cands = [c for c in repo.list_candidates() if c.organisation_id == spit_id]
    s_reps = [p for p in repo.list_reports() if p.organisation_id == spit_id]
    s_insps = [x for x in repo.list_inspections() if x.organisation_id == spit_id]
    s_acts = [a for a in repo.list_field_activities() if a.organisation_id == spit_id]

    spit = get_organisation_overview(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        organisation_type="NGO",
        assigned_wards=[],
    )

    # 1. Exact incident reconciliation (each incident has 1 category; no double-counting)
    assert len(s_incs) == 9
    assert sum(row.incidents for row in spit.issue_distribution) == len(s_incs)
    reported_inc_ids = {p.incident_id for p in s_reps if p.incident_id}
    unreported_inc_ids = {i.id for i in s_incs} - reported_inc_ids
    assert unreported_inc_ids == {"INC-SPIT-001"}
    assert spit.total_reported_cases == len(reported_inc_ids) == 8
    assert sum(row.candidates for row in spit.issue_distribution) == len(s_cands) == 10
    assert {c.id for c in s_cands if not c.linked_incident_id} == {"CAND-SPIT-10"}
    assert "1 with 0 citizen reports" in spit.kpis[0].sublabel

    # 2. Geographic isolation
    assert {w.ward_code for w in spit.wards} == {"VASHI-01", "VASHI-02", "VASHI-03", "VASHI-04", "VASHI-05"}
    assert all(x.city == "Vashi" and x.state == "Maharashtra" for x in s_cands)
    assert all(x.city == "Vashi" and x.state == "Maharashtra" for x in s_incs)
    assert all(x.city == "Vashi" and x.state == "Maharashtra" for x in s_insps)
    assert all(x.city == "Vashi" and x.state == "Maharashtra" for x in s_reps)
    assert all(x.city == "Vashi" and x.state == "Maharashtra" for x in s_acts)

    admin_all = get_admin_overview(repo)
    assert {w.city for w in admin_all.wards} == {"Bengaluru", "Pune", "Vashi"}
    admin_spit = get_admin_overview(repo, organisation_id=spit_id)
    assert {w.city for w in admin_spit.wards} == {"Vashi"}
    assert {m.city for m in admin_spit.map_items} == {"Vashi"}
    assert [o.organisation_id for o in admin_spit.organisation_performance] == [spit_id]
    assert [g.region for g in admin_spit.citizen_participation.geo_distribution] == ["Vashi, Maharashtra"]

    # 3. Contribution & waste invariants across all periods and filters
    for period in ("last_30_days", "last_90_days", "last_12_months"):
        for ctype in ("all", "reporting", "field_work"):
            cit = get_citizen_overview(repo, period=period, contribution_type=ctype)
            cc = cit.contribution
            expected = (
                cc.reports_submitted
                if ctype == "reporting"
                else cc.field_activities_completed
                if ctype == "field_work"
                else cc.reports_submitted + cc.field_activities_completed
            )
            assert cc.total_contributions == expected
            assert sum(d.count for d in cc.days) == cc.total_contributions
            assert max(d.count for d in cc.days) == cc.busiest_day.count
            assert abs(round(sum(d.verified_waste_kg for d in cc.days), 1) - cc.verified_waste_kg) <= 0.1
            assert cc.fill_percentage == calculate_fill_percentage(cc.verified_waste_kg, cc.reference_capacity_kg)

    assert spit.contribution.verified_waste_kg == spit.environmental_impact.verified_waste_kg
    assert spit.contribution.fill_percentage == spit.environmental_impact.fill_percentage

    # 4. Citizen payload excludes ranked operational list
    cit_dump = get_citizen_overview(repo, associated_ward_code="VASHI-01").model_dump()
    assert "ranked_high_priority_locations" not in cit_dump
