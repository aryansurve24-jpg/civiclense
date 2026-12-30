"""
Unified operational repository interface and deterministic synthetic implementation.

Architecture note:
The repository protocol (`OperationalDataRepository`) isolates data access from
aggregation logic (`overview_service.py`) and FastAPI routes (`overview_routes.py`).
To migrate operational analytics to MongoDB later, implement a Mongo-backed class
conforming to `OperationalDataRepository` and swap it inside `get_operational_repository()`.
"""

from __future__ import annotations

import random
from datetime import timedelta
from functools import lru_cache
from typing import Protocol

from app.core.overview_config import REFERENCE_END_DATE
from app.schemas.overview import (
    AiAuditEntry,
    AiEvidenceItem,
    AiRecommendation,
    CitizenReport,
    DetectedCandidate,
    FieldActivity,
    FieldActivityType,
    FieldTeam,
    Incident,
    IncidentPriority,
    IncidentStatus,
    Inspection,
    InspectionStatus,
    IssueCategory,
    OperationalOrganisation,
    OperationalWard,
    WardHealthThresholds,
)


class OperationalDataRepository(Protocol):
    """Repository interface for unified CIVICLENS operational entities."""

    source_name: str
    synthetic_notice: str
    latest_data_updated_at: str
    registered_citizens_count: int
    active_contributors_count: int

    def list_wards(self) -> list[OperationalWard]: ...
    def list_organisations(self) -> list[OperationalOrganisation]: ...
    def list_teams(self) -> list[FieldTeam]: ...
    def list_candidates(self) -> list[DetectedCandidate]: ...
    def list_reports(self) -> list[CitizenReport]: ...
    def list_incidents(self) -> list[Incident]: ...
    def list_inspections(self) -> list[Inspection]: ...
    def list_field_activities(self) -> list[FieldActivity]: ...
    def list_ai_recommendations(self) -> list[AiRecommendation]: ...


def _priority_from_score(score: float) -> IncidentPriority:
    if score >= 70.0:
        return "HIGH"
    if score >= 45.0:
        return "MEDIUM"
    return "LOW"


def _build_seed_data():
    wards: list[OperationalWard] = [
        OperationalWard(
            code="WARD-01",
            name="Central Market Ward",
            city="Bengaluru",
            state="Karnataka",
            expected_reporting_baseline_annual=110,
            observation_coverage_pct=94.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(12.9718, 77.5942),
            boundary=[
                (12.982, 77.582),
                (12.982, 77.606),
                (12.962, 77.606),
                (12.962, 77.582),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=8,
                max_high_priority_unresolved=4,
                max_overdue_inspections=4,
                max_avg_age_days=60.0,
            ),
        ),
        OperationalWard(
            code="WARD-02",
            name="North Drainage Ward",
            city="Bengaluru",
            state="Karnataka",
            # Deliberately high explicit baseline so observed reports fall < 50% => under-reporting
            expected_reporting_baseline_annual=260,
            observation_coverage_pct=86.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(13.001, 77.588),
            boundary=[
                (13.012, 77.575),
                (13.012, 77.602),
                (12.990, 77.602),
                (12.990, 77.575),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=6,
                max_high_priority_unresolved=3,
                max_overdue_inspections=3,
                max_avg_age_days=40.0,
            ),
        ),
        OperationalWard(
            code="WARD-03",
            name="East Transit Ward",
            city="Bengaluru",
            state="Karnataka",
            expected_reporting_baseline_annual=90,
            observation_coverage_pct=38.0,
            has_sufficient_coverage=False,
            has_verified_inspection_sweep=False,
            center=(12.976, 77.632),
            boundary=[
                (12.988, 77.618),
                (12.988, 77.646),
                (12.964, 77.646),
                (12.964, 77.618),
            ],
        ),
        OperationalWard(
            code="WARD-04",
            name="South Residential Ward",
            city="Bengaluru",
            state="Karnataka",
            expected_reporting_baseline_annual=70,
            observation_coverage_pct=88.0,
            has_sufficient_coverage=True,
            # No citizen reports AND no verified sweep => must NOT be auto-classified HEALTHY
            has_verified_inspection_sweep=False,
            center=(12.936, 77.586),
            boundary=[
                (12.948, 77.572),
                (12.948, 77.601),
                (12.924, 77.601),
                (12.924, 77.572),
            ],
        ),
        OperationalWard(
            code="WARD-07",
            name="Demo Ward 07",
            city="Bengaluru",
            state="Karnataka",
            expected_reporting_baseline_annual=95,
            observation_coverage_pct=96.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(12.952, 77.624),
            boundary=[
                (12.961, 77.610),
                (12.961, 77.638),
                (12.942, 77.638),
                (12.942, 77.610),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=8,
                max_high_priority_unresolved=4,
                max_overdue_inspections=4,
                max_avg_age_days=60.0,
            ),
        ),
        OperationalWard(
            code="WARD-11",
            name="Shivaji Nagar Ward",
            city="Pune",
            state="Maharashtra",
            expected_reporting_baseline_annual=100,
            observation_coverage_pct=42.0,
            has_sufficient_coverage=False,
            has_verified_inspection_sweep=False,
            center=(18.5305, 73.8475),
            boundary=[
                (18.542, 73.834),
                (18.542, 73.861),
                (18.519, 73.861),
                (18.519, 73.834),
            ],
        ),
        OperationalWard(
            code="WARD-12",
            name="Kothrud Green Ward",
            city="Pune",
            state="Maharashtra",
            expected_reporting_baseline_annual=65,
            observation_coverage_pct=92.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(18.5074, 73.8077),
            boundary=[
                (18.518, 73.794),
                (18.518, 73.822),
                (18.496, 73.822),
                (18.496, 73.794),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=10,
                max_high_priority_unresolved=5,
                max_overdue_inspections=5,
                max_avg_age_days=75.0,
            ),
        ),
        # Development-only synthetic geography around Vashi / Navi Mumbai, Maharashtra
        # (kept strictly inside SyntheticOperationalRepository; NOT persisted to MongoDB).
        OperationalWard(
            code="VASHI-01",
            name="Sector 17 Market Ward",
            city="Vashi",
            state="Maharashtra",
            expected_reporting_baseline_annual=95,
            observation_coverage_pct=93.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(19.0760, 72.9985),
            boundary=[
                (19.0825, 72.9915),
                (19.0825, 73.0055),
                (19.0695, 73.0055),
                (19.0695, 72.9915),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=8,
                max_high_priority_unresolved=4,
                max_overdue_inspections=4,
                max_avg_age_days=60.0,
            ),
        ),
        OperationalWard(
            code="VASHI-02",
            name="APMC & Turbhe Edge Ward",
            city="Vashi",
            state="Maharashtra",
            # Deliberately high baseline so observed reports fall < 50% => under-reporting
            expected_reporting_baseline_annual=240,
            observation_coverage_pct=86.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(19.0760, 73.0145),
            boundary=[
                (19.0830, 73.0070),
                (19.0830, 73.0220),
                (19.0690, 73.0220),
                (19.0690, 73.0070),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=6,
                max_high_priority_unresolved=3,
                max_overdue_inspections=3,
                max_avg_age_days=40.0,
            ),
        ),
        OperationalWard(
            code="VASHI-03",
            name="Palm Beach Coastal Ward",
            city="Vashi",
            state="Maharashtra",
            expected_reporting_baseline_annual=70,
            observation_coverage_pct=88.0,
            has_sufficient_coverage=True,
            # NO_REPORTS + no verified inspection sweep => health must NOT be assumed HEALTHY
            has_verified_inspection_sweep=False,
            center=(19.0610, 72.9945),
            boundary=[
                (19.0680, 72.9870),
                (19.0680, 73.0020),
                (19.0540, 73.0020),
                (19.0540, 72.9870),
            ],
        ),
        OperationalWard(
            code="VASHI-04",
            name="Kopar Khairane Link Ward",
            city="Vashi",
            state="Maharashtra",
            expected_reporting_baseline_annual=90,
            observation_coverage_pct=41.0,
            has_sufficient_coverage=False,
            has_verified_inspection_sweep=False,
            center=(19.0915, 73.0040),
            boundary=[
                (19.0985, 72.9965),
                (19.0985, 73.0115),
                (19.0845, 73.0115),
                (19.0845, 72.9965),
            ],
        ),
        OperationalWard(
            code="VASHI-05",
            name="Sagar Vihar Residential Ward",
            city="Vashi",
            state="Maharashtra",
            expected_reporting_baseline_annual=65,
            observation_coverage_pct=94.0,
            has_sufficient_coverage=True,
            has_verified_inspection_sweep=True,
            center=(19.0760, 72.9825),
            boundary=[
                (19.0830, 72.9750),
                (19.0830, 72.9900),
                (19.0690, 72.9900),
                (19.0690, 72.9750),
            ],
            health_thresholds=WardHealthThresholds(
                max_unresolved_incidents=10,
                max_high_priority_unresolved=5,
                max_overdue_inspections=5,
                max_avg_age_days=75.0,
            ),
        ),
    ]
    ward_by_code = {w.code: w for w in wards}

    organisations: list[OperationalOrganisation] = [
        OperationalOrganisation(
            id="org-green-earth",
            name="Green Earth Civic NGO",
            org_type="NGO",
            state="Karnataka",
            city="Bengaluru",
            ward_codes=["WARD-01", "WARD-02", "WARD-07"],
        ),
        OperationalOrganisation(
            id="org-demo-muni",
            name="Demo City Municipal Authority",
            org_type="MUNICIPAL_AUTHORITY",
            state="Karnataka",
            city="Bengaluru",
            ward_codes=["WARD-01", "WARD-02", "WARD-03", "WARD-04", "WARD-07"],
        ),
        OperationalOrganisation(
            id="org-clean-pune",
            name="Clean Streets Foundation",
            org_type="NGO",
            state="Maharashtra",
            city="Pune",
            ward_codes=["WARD-11", "WARD-12"],
        ),
        # Development-only synthetic seed for registered MongoDB org "spit" (NGO).
        # Strictly scoped to its own organisation ID; NOT persisted in MongoDB.
        OperationalOrganisation(
            id="f742e915-06a5-468b-bf80-46f942afeed3",
            name="spit",
            org_type="NGO",
            state="Maharashtra",
            city="Vashi",
            ward_codes=["VASHI-01", "VASHI-02", "VASHI-03", "VASHI-04", "VASHI-05"],
        ),
    ]

    teams: list[FieldTeam] = [
        FieldTeam(
            id="team-ge-alpha",
            organisation_id="org-green-earth",
            team_name="Green Earth Rapid Crew A",
            role="FIELD_OFFICER",
            assigned_wards=["WARD-01", "WARD-07"],
            status="ACTIVE",
        ),
        FieldTeam(
            id="team-ge-insp",
            organisation_id="org-green-earth",
            team_name="Green Earth Inspection Unit",
            role="INSPECTOR",
            assigned_wards=["WARD-02", "WARD-07"],
            status="ACTIVE",
        ),
        FieldTeam(
            id="team-muni-drain",
            organisation_id="org-demo-muni",
            team_name="Municipal Drainage & Roads Unit",
            role="INSPECTOR",
            assigned_wards=["WARD-01", "WARD-02", "WARD-03"],
            status="ACTIVE",
        ),
        FieldTeam(
            id="team-muni-san",
            organisation_id="org-demo-muni",
            team_name="Municipal Sanitation Crew B",
            role="FIELD_OFFICER",
            assigned_wards=["WARD-04", "WARD-07"],
            status="AVAILABLE",
        ),
        FieldTeam(
            id="team-pune-1",
            organisation_id="org-clean-pune",
            team_name="Pune Ward Verification Team",
            role="INSPECTOR",
            assigned_wards=["WARD-11", "WARD-12"],
            status="ACTIVE",
        ),
        FieldTeam(
            id="team-spit-alpha",
            organisation_id="f742e915-06a5-468b-bf80-46f942afeed3",
            team_name="Spit Rapid Field Crew A",
            role="FIELD_OFFICER",
            assigned_wards=["VASHI-01", "VASHI-03", "VASHI-05"],
            status="ACTIVE",
        ),
        FieldTeam(
            id="team-spit-insp",
            organisation_id="f742e915-06a5-468b-bf80-46f942afeed3",
            team_name="Spit Drainage & Inspection Unit",
            role="INSPECTOR",
            assigned_wards=["VASHI-01", "VASHI-02", "VASHI-04"],
            status="ACTIVE",
        ),
    ]

    categories: list[IssueCategory] = [
        "Waste and sanitation",
        "Drainage",
        "Roads and walkability",
        "Streetlights",
    ]
    act_types: list[FieldActivityType] = ["cleanup", "collection", "segregation", "awareness"]

    # Curated canonical incidents & candidates ensuring exact status/category/edge-case diversity.
    curated_specs: list[tuple] = [
        # (cand_id, inc_id, ward, org, team, title, cat, prio_score, conf, inc_status, insp_status, days_ago, overdue, dlat, dlng, summary, num_reports)
        ("CAND-001", "INC-0001", "WARD-02", "org-green-earth", "team-ge-insp", "Stormwater drain obstruction near overpass", "Drainage", 88.0, 84.0, "pending_inspection", "PENDING", 14, True, 0.002, -0.003, "Low-lying runoff indicator + delayed citizen reporting signal.", 0),
        ("CAND-002", "INC-0002", "WARD-02", "org-demo-muni", "team-muni-drain", "Repeated missed bin pickup cluster", "Waste and sanitation", 84.0, 81.0, "pending_inspection", "ASSIGNED", 19, True, -0.003, 0.004, "Multi-day collection gap corroborated by route audit.", 3),
        ("CAND-003", "INC-0003", "WARD-02", "org-green-earth", "team-ge-insp", "Sub-surface kerb collapse risk", "Roads and walkability", 79.0, 74.0, "in_progress", "IN_PROGRESS", 28, True, 0.004, 0.002, "Repeated waterlogging adjacent to bus-stop pavement.", 2),
        ("CAND-004", "INC-0004", "WARD-02", "org-demo-muni", "team-muni-drain", "Dark pedestrian alley near rail gate", "Streetlights", 73.0, 69.0, "pending_inspection", "SCHEDULED", 9, False, -0.004, -0.005, "Low illumination proxy without recent maintenance ticket.", 0),
        ("CAND-005", "INC-0005", "WARD-01", "org-green-earth", "team-ge-alpha", "Market rear-alley waste overflow", "Waste and sanitation", 82.0, 88.0, "in_progress", "IN_PROGRESS", 11, False, 0.003, 0.003, "Evening vendor waste accumulation verified by field crew.", 4),
        ("CAND-006", "INC-0006", "WARD-01", "org-demo-muni", "team-muni-drain", "Blocked culvert grating west entry", "Drainage", 76.0, 78.0, "pending_inspection", "PENDING", 7, False, -0.002, 0.005, "Partial silt accumulation noted during pre-monsoon sweep.", 2),
        ("CAND-007", "INC-0007", "WARD-01", "org-green-earth", "team-ge-alpha", "Broken footpath slab outside clinic", "Roads and walkability", 61.0, 72.0, "verified", "COMPLETED", 24, False, 0.004, -0.004, "Confirmed pedestrian trip hazard; queued for repair.", 2),
        ("CAND-008", "INC-0008", "WARD-01", "org-demo-muni", "team-muni-drain", "Intermittent LED pole flicker", "Streetlights", 38.0, 62.0, "resolved", "COMPLETED", 46, False, -0.005, -0.002, "Driver unit replaced and lighting restored.", 1),
        ("CAND-009", "INC-0009", "WARD-07", "org-green-earth", "team-ge-alpha", "Dumping hotspot behind transit shed", "Waste and sanitation", 74.0, 80.0, "pending_inspection", "ASSIGNED", 12, False, 0.002, 0.004, "Satellite + field imagery indicate recurring illegal dumping.", 0),
        ("CAND-010", "INC-0010", "WARD-07", "org-demo-muni", "team-muni-san", "Cleared corner bin & restored pickup", "Waste and sanitation", 42.0, 91.0, "resolved", "COMPLETED", 16, False, -0.003, -0.003, "Field crew cleared accumulated waste and verified weight.", 3),
        ("CAND-011", "INC-0011", "WARD-07", "org-green-earth", "team-ge-insp", "Crosswalk surface cracking east gate", "Roads and walkability", 58.0, 67.0, "resolved", "COMPLETED", 34, False, 0.004, -0.002, "Temporary patch completed; monitoring next cycle.", 1),
        ("CAND-012", "INC-0012", "WARD-07", "org-demo-muni", "team-muni-san", "Park perimeter streetlight outage", "Streetlights", 52.0, 64.0, "deferred", "CANCELLED", 22, False, -0.002, 0.006, "Duplicate utility ticket cancelled after review.", 1),
        ("CAND-013", "INC-0013", "WARD-03", "org-demo-muni", "team-muni-drain", "Bus terminal side-drain pooling", "Drainage", 71.0, 56.0, "pending_inspection", "PENDING", 21, True, 0.003, 0.003, "Low telemetry coverage; requires direct field check.", 0),
        ("CAND-014", "INC-0014", "WARD-03", "org-demo-muni", "team-muni-drain", "Unverified rubble pile east lane", "Waste and sanitation", 48.0, 51.0, "deferred", "REJECTED", 41, False, -0.004, -0.002, "False-positive flag rejected on desk imagery check.", 1),
        ("CAND-015", "INC-0015", "WARD-11", "org-clean-pune", "team-pune-1", "Junction storm-drain overflow flag", "Drainage", 77.0, 59.0, "pending_inspection", "SCHEDULED", 15, True, 0.003, 0.002, "Partial observation coverage; scheduled for inspector sweep.", 1),
        ("CAND-016", "INC-0016", "WARD-12", "org-clean-pune", "team-pune-1", "Residential lane compost overflow", "Waste and sanitation", 44.0, 86.0, "resolved", "COMPLETED", 10, False, 0.002, -0.003, "Compost pit cleared and segregated waste weighed.", 2),
        ("CAND-017", "INC-0017", "WARD-12", "org-clean-pune", "team-pune-1", "Footpath curb ramp resurfacing", "Roads and walkability", 51.0, 75.0, "resolved", "COMPLETED", 32, False, -0.003, 0.004, "Resolved by municipal contractor and closed.", 1),
        ("CAND-018", "INC-0018", "WARD-12", "org-clean-pune", "team-pune-1", "LED fixture misalignment park road", "Streetlights", 39.0, 70.0, "resolved", "COMPLETED", 55, False, 0.004, 0.001, "Alignment corrected during evening round.", 1),
        # Development-only synthetic records strictly scoped to registered org "spit" (Vashi / Navi Mumbai)
        ("CAND-SPIT-01", "INC-SPIT-001", "VASHI-02", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Stormwater culvert blockage near APMC gate", "Drainage", 86.0, 82.0, "pending_inspection", "PENDING", 13, True, 0.001, 0.003, "Synthetic dev record: silt accumulation + low reporting coverage.", 0),
        ("CAND-SPIT-02", "INC-SPIT-002", "VASHI-02", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Recurring uncollected waste strip west edge", "Waste and sanitation", 78.0, 76.0, "in_progress", "IN_PROGRESS", 21, True, -0.002, -0.002, "Synthetic dev record: multiple citizen reports merged into one incident.", 3),
        ("CAND-SPIT-03", "INC-SPIT-003", "VASHI-02", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Cracked shoulder pavement near Turbhe link", "Roads and walkability", 74.0, 71.0, "pending_inspection", "ASSIGNED", 17, True, 0.003, -0.003, "Synthetic dev record: edge subsidence near pedestrian crossing.", 1),
        ("CAND-SPIT-04", "INC-SPIT-004", "VASHI-01", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-alpha", "Evening Sector 17 market overflow bin", "Waste and sanitation", 81.0, 87.0, "pending_inspection", "SCHEDULED", 6, False, 0.002, -0.001, "Synthetic dev record: vendor-hour surge requires inspection verification.", 4),
        ("CAND-SPIT-05", "INC-SPIT-005", "VASHI-01", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Low-output streetlamp cluster east lane", "Streetlights", 59.0, 68.0, "verified", "COMPLETED", 18, False, -0.003, 0.002, "Synthetic dev record: verified luminance dip handed to maintenance.", 2),
        ("CAND-SPIT-06", "INC-SPIT-006", "VASHI-01", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-alpha", "Sidewalk tactile tile gap clinic road", "Roads and walkability", 36.0, 79.0, "resolved", "COMPLETED", 39, False, 0.001, 0.003, "Synthetic dev record: patched and closed by field team.", 1),
        ("CAND-SPIT-07", "INC-SPIT-007", "VASHI-04", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Drain grate inspection flag near link road", "Drainage", 72.0, 58.0, "pending_inspection", "PENDING", 11, False, -0.002, 0.003, "Synthetic dev record: partial observation coverage in VASHI-04.", 1),
        ("CAND-SPIT-08", "INC-SPIT-008", "VASHI-05", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-alpha", "Segregated compost bin overflow cleared", "Waste and sanitation", 42.0, 90.0, "resolved", "COMPLETED", 9, False, 0.001, -0.002, "Synthetic dev record: cleared and weighed at collection hub.", 2),
        ("CAND-SPIT-09", "INC-SPIT-009", "VASHI-05", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-alpha", "Sagar Vihar walkway LED pole replacement", "Streetlights", 34.0, 74.0, "resolved", "COMPLETED", 29, False, -0.002, 0.002, "Synthetic dev record: fixture restored and verified.", 1),
    ]

    candidates: list[DetectedCandidate] = []
    incidents: list[Incident] = []
    inspections: list[Inspection] = []
    reports: list[CitizenReport] = []
    field_activities: list[FieldActivity] = []

    rep_seq = 1
    insp_seq = 1

    for (
        cand_id,
        inc_id,
        ward_code,
        org_id,
        team_id,
        title,
        cat,
        prio_score,
        conf,
        inc_status,
        insp_status,
        days_ago,
        overdue,
        dlat,
        dlng,
        summary,
        num_reports,
    ) in curated_specs:
        w = ward_by_code[ward_code]
        dt = REFERENCE_END_DATE - timedelta(days=days_ago)
        iso = dt.isoformat()
        due_dt = REFERENCE_END_DATE - timedelta(days=3) if overdue else REFERENCE_END_DATE + timedelta(days=7)
        completed_iso = (dt + timedelta(days=4)).isoformat() if insp_status == "COMPLETED" else None
        lat = round(w.center[0] + dlat, 5)
        lng = round(w.center[1] + dlng, 5)
        prio = _priority_from_score(prio_score)

        candidates.append(
            DetectedCandidate(
                id=cand_id,
                ward_code=ward_code,
                organisation_id=org_id,
                state=w.state,
                city=w.city,
                title=title,
                category=cat,
                priority=prio,
                priority_score=prio_score,
                confidence_score=conf,
                status=inc_status,
                detected_date=iso,
                evidence_freshness=f"{days_ago} days ago",
                evidence_summary=summary,
                lat=lat,
                lng=lng,
                linked_incident_id=inc_id,
            )
        )

        linked_rep_ids: list[str] = []
        for r_idx in range(num_reports):
            rid = f"REP-{rep_seq:04d}"
            rep_seq += 1
            linked_rep_ids.append(rid)
            r_date = (dt + timedelta(days=min(r_idx, 2))).isoformat()
            if r_date > REFERENCE_END_DATE.isoformat():
                r_date = iso
            reports.append(
                CitizenReport(
                    id=rid,
                    date=r_date,
                    incident_id=inc_id,
                    candidate_id=cand_id,
                    state=w.state,
                    city=w.city,
                    ward_code=ward_code,
                    organisation_id=org_id,
                    citizen_scope_id="citizen-self" if (rep_seq % 4 == 0) else "citizen-community",
                    category=cat,
                    verified=(inc_status in {"verified", "resolved"} or r_idx == 0),
                )
            )

        incidents.append(
            Incident(
                id=inc_id,
                title=title,
                category=cat,
                priority=prio,
                priority_score=prio_score,
                confidence_score=conf,
                status=inc_status,
                date=iso,
                state=w.state,
                city=w.city,
                ward_code=ward_code,
                organisation_id=org_id,
                lat=lat,
                lng=lng,
                data_freshness=f"{days_ago} days ago",
                evidence_summary=summary,
                assigned_team_id=team_id,
                candidate_ids=[cand_id],
                citizen_report_ids=linked_rep_ids,
            )
        )

        inspections.append(
            Inspection(
                id=f"INSP-{insp_seq:04d}",
                incident_id=inc_id,
                candidate_id=cand_id,
                organisation_id=org_id,
                ward_code=ward_code,
                state=w.state,
                city=w.city,
                assigned_team_id=team_id,
                status=insp_status,
                created_date=iso,
                due_date=due_dt.isoformat(),
                completed_date=completed_iso,
                overdue=overdue,
            )
        )
        insp_seq += 1

    # Add 2 standalone DetectedCandidates with NO incident & NO citizen report yet
    # (Demonstrates candidate ≠ report and candidate can exist independently.)
    standalone_candidates = [
        ("CAND-019", "WARD-02", "org-green-earth", "team-ge-insp", "Unreported roadside debris strip", "Waste and sanitation", 72.0, 66.0, "pending_inspection", 6, 0.005, 0.001, "No citizen submissions yet; detected via change-detection proxy."),
        ("CAND-020", "WARD-07", "org-demo-muni", "team-muni-san", "Unreported sunken drain cover", "Drainage", 68.0, 71.0, "pending_inspection", 5, -0.004, 0.002, "Imagery elevation dip flagged ahead of citizen complaints."),
        ("CAND-SPIT-10", "VASHI-02", "f742e915-06a5-468b-bf80-46f942afeed3", "team-spit-insp", "Unreported APMC alley dumping candidate", "Waste and sanitation", 75.0, 63.0, "pending_inspection", 4, -0.004, 0.002, "Synthetic dev record: detected ahead of citizen reporting."),
    ]
    for cand_id, ward_code, org_id, team_id, title, cat, prio_score, conf, st, days_ago, dlat, dlng, summary in standalone_candidates:
        w = ward_by_code[ward_code]
        dt = REFERENCE_END_DATE - timedelta(days=days_ago)
        iso = dt.isoformat()
        candidates.append(
            DetectedCandidate(
                id=cand_id,
                ward_code=ward_code,
                organisation_id=org_id,
                state=w.state,
                city=w.city,
                title=title,
                category=cat,
                priority=_priority_from_score(prio_score),
                priority_score=prio_score,
                confidence_score=conf,
                status=st,
                detected_date=iso,
                evidence_freshness=f"{days_ago} days ago",
                evidence_summary=summary,
                lat=round(w.center[0] + dlat, 5),
                lng=round(w.center[1] + dlng, 5),
                linked_incident_id=None,
            )
        )
        inspections.append(
            Inspection(
                id=f"INSP-{insp_seq:04d}",
                incident_id=None,
                candidate_id=cand_id,
                organisation_id=org_id,
                ward_code=ward_code,
                state=w.state,
                city=w.city,
                assigned_team_id=team_id,
                status="PENDING",
                created_date=iso,
                due_date=(REFERENCE_END_DATE + timedelta(days=5)).isoformat(),
                completed_date=None,
                overdue=False,
            )
        )
        insp_seq += 1

    # Add deterministic annual citizen reports + field activities across 364 days
    # Keep WARD-04 strictly at 0 reports (NO_REPORTS) and WARD-02 strictly < 50% of 260 (< 130).
    rng = random.Random(20261230)
    start_date = REFERENCE_END_DATE - timedelta(days=363)
    act_seq = 1
    org_team_map = {
        "org-green-earth": "team-ge-alpha",
        "org-demo-muni": "team-muni-drain",
        "org-clean-pune": "team-pune-1",
    }

    weighted_report_wards = [
        ("WARD-01", "org-green-earth"),
        ("WARD-01", "org-demo-muni"),
        ("WARD-07", "org-green-earth"),
        ("WARD-07", "org-demo-muni"),
        ("WARD-12", "org-clean-pune"),
    ]
    # Include a modest number of WARD-02 reports (far below 130 = 50% of 260 baseline)
    ward02_slots = 0

    for i in range(364):
        d = start_date + timedelta(days=i)
        iso = d.isoformat()
        is_streak = "2026-02-01" <= iso <= "2026-02-16"
        is_peak = iso == "2026-03-27"
        is_today = iso == REFERENCE_END_DATE.isoformat()
        is_yesterday = iso == (REFERENCE_END_DATE - timedelta(days=1)).isoformat()

        active = is_streak or is_peak or is_today or (not is_yesterday and rng.random() > 0.36)
        if not active:
            continue

        n_rep = 5 if is_peak else 2 if is_today else (1 + (i % 2)) if is_streak else (1 if rng.random() > 0.45 else 0)
        n_act = 4 if is_peak else 1 if is_today else 1 if is_streak else (1 if rng.random() > 0.42 else 0)
        if n_rep == 0 and n_act == 0:
            n_rep = 1

        for r_i in range(n_rep):
            if ward02_slots < 18 and rng.random() < 0.08:
                wcode, oid = ("WARD-02", "org-green-earth" if ward02_slots % 2 == 0 else "org-demo-muni")
                ward02_slots += 1
            else:
                wcode, oid = rng.choice(weighted_report_wards)
            w = ward_by_code[wcode]
            scope = "citizen-self" if (is_streak or is_peak or is_today or rng.random() < 0.28) else "citizen-community"
            reports.append(
                CitizenReport(
                    id=f"REP-{rep_seq:04d}",
                    date=iso,
                    incident_id=None,
                    candidate_id=None,
                    state=w.state,
                    city=w.city,
                    ward_code=w.code,
                    organisation_id=oid,
                    citizen_scope_id=scope,
                    category=rng.choice(categories),
                    verified=rng.random() > 0.24,
                )
            )
            rep_seq += 1

        for _ in range(n_act):
            wcode, oid = rng.choice(weighted_report_wards)
            w = ward_by_code[wcode]
            atype = rng.choice(act_types)
            is_completed = rng.random() > 0.08
            is_verified = is_completed and rng.random() > 0.14
            waste_kg = 0.0 if atype == "awareness" else round(2.4 + rng.random() * 7.8, 1)
            scope = "citizen-self" if (is_streak or is_peak or is_today or rng.random() < 0.30) else "citizen-community"
            field_activities.append(
                FieldActivity(
                    id=f"ACT-{act_seq:04d}",
                    date=iso,
                    activity_type=atype,
                    status="COMPLETED" if is_completed else "PENDING",
                    state=w.state,
                    city=w.city,
                    ward_code=w.code,
                    organisation_id=oid,
                    citizen_scope_id=scope,
                    assigned_team_id=org_team_map[oid],
                    verified=is_verified,
                    waste_handled_kg=waste_kg,
                )
            )
            act_seq += 1

    # Add explicit verified cleanup activities tied to WARD-02 & WARD-12 for crisp team/org totals
    field_activities.extend(
        [
            FieldActivity(
                id=f"ACT-{act_seq:04d}",
                date=(REFERENCE_END_DATE - timedelta(days=5)).isoformat(),
                activity_type="cleanup",
                status="COMPLETED",
                state="Karnataka",
                city="Bengaluru",
                ward_code="WARD-02",
                organisation_id="org-green-earth",
                citizen_scope_id="citizen-community",
                assigned_team_id="team-ge-insp",
                verified=True,
                waste_handled_kg=36.5,
                linked_incident_id="INC-0001",
            ),
            FieldActivity(
                id=f"ACT-{act_seq + 1:04d}",
                date=(REFERENCE_END_DATE - timedelta(days=4)).isoformat(),
                activity_type="collection",
                status="COMPLETED",
                state="Maharashtra",
                city="Pune",
                ward_code="WARD-12",
                organisation_id="org-clean-pune",
                citizen_scope_id="citizen-community",
                assigned_team_id="team-pune-1",
                verified=True,
                waste_handled_kg=42.0,
                linked_incident_id="INC-0016",
            ),
        ]
    )

    # Add deterministic synthetic annual reports & field activities strictly for "spit"
    # Kept separate from the main RNG loop so Citizen personal heatmap/streaks stay unchanged.
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"
    spit_rng = random.Random(20269901)
    spit_act_seq = act_seq + 100
    spit_rep_wards = [
        ("VASHI-01", "team-spit-alpha"),
        ("VASHI-05", "team-spit-alpha"),
    ]
    spit_w02_added = 0
    for i in range(0, 364, 3):
        d = start_date + timedelta(days=i)
        iso = d.isoformat()
        if spit_w02_added < 10 and spit_rng.random() < 0.14:
            wcode, t_id = "VASHI-02", "team-spit-insp"
            spit_w02_added += 1
        else:
            wcode, t_id = spit_rng.choice(spit_rep_wards)
        w = ward_by_code[wcode]
        reports.append(
            CitizenReport(
                id=f"REP-{rep_seq:04d}",
                date=iso,
                incident_id=None,
                candidate_id=None,
                state=w.state,
                city=w.city,
                ward_code=w.code,
                organisation_id=spit_id,
                citizen_scope_id="citizen-community",
                category=spit_rng.choice(categories),
                verified=spit_rng.random() > 0.25,
            )
        )
        rep_seq += 1

        if i % 6 == 0:
            atype = spit_rng.choice(act_types)
            is_comp = spit_rng.random() > 0.12
            is_ver = is_comp and spit_rng.random() > 0.22
            w_kg = 0.0 if atype == "awareness" else round(6.5 + spit_rng.random() * 14.0, 1)
            field_activities.append(
                FieldActivity(
                    id=f"ACT-{spit_act_seq:04d}",
                    date=iso,
                    activity_type=atype,
                    status="COMPLETED" if is_comp else "PENDING",
                    state=w.state,
                    city=w.city,
                    ward_code=w.code,
                    organisation_id=spit_id,
                    citizen_scope_id="citizen-community",
                    assigned_team_id=t_id,
                    verified=is_ver,
                    waste_handled_kg=w_kg,
                )
            )
            spit_act_seq += 1

    # Explicit verified vs unverified vs awareness activities for spit so truck fill math is auditable
    field_activities.extend(
        [
            FieldActivity(
                id=f"ACT-{spit_act_seq:04d}",
                date=(REFERENCE_END_DATE - timedelta(days=3)).isoformat(),
                activity_type="cleanup",
                status="COMPLETED",
                state="Maharashtra",
                city="Vashi",
                ward_code="VASHI-05",
                organisation_id=spit_id,
                citizen_scope_id="citizen-community",
                assigned_team_id="team-spit-alpha",
                verified=True,
                waste_handled_kg=48.5,
                linked_incident_id="INC-SPIT-008",
            ),
            FieldActivity(
                id=f"ACT-{spit_act_seq + 1:04d}",
                date=(REFERENCE_END_DATE - timedelta(days=2)).isoformat(),
                activity_type="collection",
                status="COMPLETED",
                state="Maharashtra",
                city="Vashi",
                ward_code="VASHI-02",
                organisation_id=spit_id,
                citizen_scope_id="citizen-community",
                assigned_team_id="team-spit-insp",
                verified=False,  # Must NOT count toward truck fill!
                waste_handled_kg=95.0,
                linked_incident_id="INC-SPIT-002",
            ),
            FieldActivity(
                id=f"ACT-{spit_act_seq + 2:04d}",
                date=(REFERENCE_END_DATE - timedelta(days=1)).isoformat(),
                activity_type="awareness",
                status="COMPLETED",
                state="Maharashtra",
                city="Vashi",
                ward_code="VASHI-01",
                organisation_id=spit_id,
                citizen_scope_id="citizen-community",
                assigned_team_id="team-spit-alpha",
                verified=True,
                waste_handled_kg=0.0,
            ),
        ]
    )

    ai_recommendations: list[AiRecommendation] = [
        AiRecommendation(
            id="REC-001",
            target_ref_id="CAND-001",
            target_ref_type="candidate",
            recommendation_type="inspection_priority",
            title="Prioritise drainage sweep near North overpass",
            suggested_action="Assign inspector unit within 48 hours to verify culvert obstruction.",
            priority_score=88.0,
            confidence_score=84.0,
            supporting_evidence=[
                AiEvidenceItem(id="ev-1", source_type="openstreetmap", summary="Low-lying intersection drainage node", freshness="3 days ago"),
                AiEvidenceItem(id="ev-2", source_type="coverage_audit", summary="Ward reporting activity below 50% baseline", freshness="1 day ago"),
            ],
            explanation="High structural severity combined with under-reporting raises missed-defect risk.",
            ward_code="WARD-02",
            city="Bengaluru",
            state="Karnataka",
            organisation_id="org-green-earth",
            review_status="pending_human_review",
            audit_history=[
                AiAuditEntry(timestamp="2026-12-27T08:00:00Z", actor="system:hitl-schema", action="recommendation_queued", note="Awaiting human review — autonomous execution disabled."),
            ],
        ),
        AiRecommendation(
            id="REC-002",
            target_ref_id="WARD-03",
            target_ref_type="ward",
            recommendation_type="coverage_gap_flag",
            title="Expand baseline observation coverage in East Transit Ward",
            suggested_action="Schedule field verification sweep before evaluating ward health tier.",
            priority_score=71.0,
            confidence_score=56.0,
            supporting_evidence=[
                AiEvidenceItem(id="ev-3", source_type="coverage_audit", summary="Observation coverage at 38% (below 60% minimum)", freshness="2 days ago"),
            ],
            explanation="Insufficient operational telemetry prevents reliable health or under-reporting scoring.",
            ward_code="WARD-03",
            city="Bengaluru",
            state="Karnataka",
            organisation_id="org-demo-muni",
            review_status="pending_human_review",
            audit_history=[
                AiAuditEntry(timestamp="2026-12-26T15:30:00Z", actor="system:hitl-schema", action="recommendation_queued", note="Requires administrator review."),
            ],
        ),
    ]

    return wards, organisations, teams, candidates, reports, incidents, inspections, field_activities, ai_recommendations


class SyntheticOperationalRepository:
    """In-memory deterministic repository backing Module 1 APIs during development."""

    source_name = "synthetic_operational_repository"
    synthetic_notice = (
        "Synthetic demonstration operational data served via unified backend APIs — "
        "not yet persisted in MongoDB. Authentication and citizen ward association are live in MongoDB."
    )
    latest_data_updated_at = "2026-12-27T18:30:00Z"
    registered_citizens_count = 1284
    active_contributors_count = 418

    def __init__(self) -> None:
        (
            self._wards,
            self._organisations,
            self._teams,
            self._candidates,
            self._reports,
            self._incidents,
            self._inspections,
            self._field_activities,
            self._ai_recommendations,
        ) = _build_seed_data()

    def list_wards(self) -> list[OperationalWard]:
        return list(self._wards)

    def list_organisations(self) -> list[OperationalOrganisation]:
        return list(self._organisations)

    def list_teams(self) -> list[FieldTeam]:
        return list(self._teams)

    def list_candidates(self) -> list[DetectedCandidate]:
        return list(self._candidates)

    def list_reports(self) -> list[CitizenReport]:
        return list(self._reports)

    def list_incidents(self) -> list[Incident]:
        return list(self._incidents)

    def list_inspections(self) -> list[Inspection]:
        return list(self._inspections)

    def list_field_activities(self) -> list[FieldActivity]:
        return list(self._field_activities)

    def list_ai_recommendations(self) -> list[AiRecommendation]:
        return list(self._ai_recommendations)


@lru_cache(maxsize=1)
def get_operational_repository() -> OperationalDataRepository:
    return SyntheticOperationalRepository()
