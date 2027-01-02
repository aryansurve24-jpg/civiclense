"""
Module 2 — Ward Intelligence Map service.

Generates a deterministic 3×3 spatial grid per authorised ward, places citizen
reports and detected candidates as distinct markers (zero reporter PII), computes
cell-level report density & reporting-gap heatmap values using the canonical
CIVICLENS scoring service (`scoring.calculate_priority`), and preserves duplicate
report evidence trails.
"""

from __future__ import annotations

import hashlib
from collections import defaultdict
from datetime import date

from app.core.overview_config import MIN_OBSERVATION_COVERAGE_PCT, REFERENCE_END_DATE
from app.repositories.operational_repo import OperationalDataRepository
from app.ml.inference import predict_candidate_probabilities
from app.schemas.map import (
    CellSufficiency,
    CitizenWardGridCell,
    CitizenWardMapBoundary,
    CitizenWardMapResponse,
    ConfidenceBand,
    EvidenceSignal,
    FeatureContributionOut,
    MapCandidateMarker,
    MapLayerSummary,
    MapReportMarker,
    MapWardBoundary,
    SeverityLevel,
    SpatialGridCell,
    WardIntelligenceMapResponse,
)
from app.schemas.overview import (
    DatePeriod,
    DetectedCandidate,
    FilterOption,
    FilterOptionsMeta,
    IncidentPriority,
    OperationalWard,
)
from app.services.overview_service import get_period_bounds
from app.services.scoring import calculate_priority

GRID_SIZE = 3
STALE_EVIDENCE_DAYS = 14
HIGH_GAP_THRESHOLD = 0.55

ZONE_LABELS = (
    ("North-West", "North", "North-East"),
    ("West", "Central", "East"),
    ("South-West", "South", "South-East"),
)

CATEGORY_BASE_SEVERITY = {
    "Drainage": 7.5,
    "Waste and sanitation": 6.5,
    "Roads and walkability": 7.0,
    "Streetlights": 6.0,
}

MAP_DISCLAIMER = (
    "Map context, OSM references, and predicted candidates represent inspection "
    "signals, not confirmed civic defects. Human field verification is required."
)


def _deterministic_unit(key: str, salt: str) -> float:
    digest = hashlib.sha256(f"{salt}:{key}".encode("utf-8")).digest()
    return int.from_bytes(digest[:4], "big") / 0xFFFFFFFF


def _ward_bounds(ward: OperationalWard) -> tuple[float, float, float, float]:
    lats = [p[0] for p in ward.boundary]
    lngs = [p[1] for p in ward.boundary]
    return min(lats), max(lats), min(lngs), max(lngs)


def _cell_for_point(ward: OperationalWard, lat: float, lng: float) -> tuple[int, int, str]:
    min_lat, max_lat, min_lng, max_lng = _ward_bounds(ward)
    lat_span = max(max_lat - min_lat, 1e-6)
    lng_span = max(max_lng - min_lng, 1e-6)
    # Row 0 is North (max_lat), Row GRID_SIZE-1 is South (min_lat)
    row_f = ((max_lat - lat) / lat_span) * GRID_SIZE
    col_f = ((lng - min_lng) / lng_span) * GRID_SIZE
    row = max(0, min(GRID_SIZE - 1, int(row_f)))
    col = max(0, min(GRID_SIZE - 1, int(col_f)))
    return row, col, f"{ward.code}-R{row + 1}C{col + 1}"


def _build_grid_geometry(ward: OperationalWard) -> list[dict]:
    min_lat, max_lat, min_lng, max_lng = _ward_bounds(ward)
    d_lat = (max_lat - min_lat) / GRID_SIZE
    d_lng = (max_lng - min_lng) / GRID_SIZE
    cells: list[dict] = []
    for row in range(GRID_SIZE):
        north = max_lat - row * d_lat
        south = north - d_lat
        for col in range(GRID_SIZE):
            west = min_lng + col * d_lng
            east = west + d_lng
            cells.append(
                {
                    "row": row,
                    "col": col,
                    "cell_id": f"{ward.code}-R{row + 1}C{col + 1}",
                    "zone_label": ZONE_LABELS[row][col],
                    "center": (round((north + south) / 2.0, 6), round((west + east) / 2.0, 6)),
                    "boundary": [
                        (round(north, 6), round(west, 6)),
                        (round(north, 6), round(east, 6)),
                        (round(south, 6), round(east, 6)),
                        (round(south, 6), round(west, 6)),
                    ],
                }
            )
    return cells


def _severity_weight_and_level(cand: DetectedCandidate) -> tuple[float, SeverityLevel]:
    base = CATEGORY_BASE_SEVERITY.get(cand.category, 6.0)
    # Blend category policy weight with candidate priority signal on 1–10 scale
    weight = round(max(1.0, min(10.0, base * 0.55 + (cand.priority_score / 100.0) * 4.5)), 2)
    if weight >= 8.2 or cand.priority_score >= 82.0:
        level: SeverityLevel = "CRITICAL"
    elif weight >= 6.8 or cand.priority_score >= 70.0:
        level = "HIGH"
    elif weight >= 5.2 or cand.priority_score >= 45.0:
        level = "MEDIUM"
    else:
        level = "LOW"
    return weight, level


def _confidence_band(conf: float, sufficient_ward: bool) -> ConfidenceBand:
    if not sufficient_ward or conf < 50.0:
        return "INSUFFICIENT_DATA" if not sufficient_ward else "LOW"
    if conf >= 75.0:
        return "HIGH"
    if conf >= 60.0:
        return "MEDIUM"
    return "LOW"


def _priority_band_from_formula(score_0_10: float) -> IncidentPriority:
    if score_0_10 >= 4.0:
        return "HIGH"
    if score_0_10 >= 2.2:
        return "MEDIUM"
    return "LOW"


def _freshness_days(iso: str, ref: date = REFERENCE_END_DATE) -> int:
    try:
        return max(0, (ref - date.fromisoformat(iso[:10])).days)
    except ValueError:
        return 0


def _build_map_response(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None,
    organisation_name: str | None,
    allowed_wards: list[OperationalWard],
    allowed_org_ids: set[str] | None,
    data_scope_note: str | None,
    period: DatePeriod,
    ward_code: str,
    category: str,
    severity: str,
    min_confidence: float,
    status_filter: str,
    filter_options: FilterOptionsMeta,
) -> WardIntelligenceMapResponse:
    start_iso, end_iso, day_count = get_period_bounds(period)
    ward_by_code = {w.code: w for w in allowed_wards}

    scoped_wards = [w for w in allowed_wards if ward_code == "all" or w.code == ward_code]
    scoped_ward_codes = {w.code for w in scoped_wards}

    def _org_ok(oid: str) -> bool:
        return allowed_org_ids is None or oid in allowed_org_ids

    # Period-scoped reports & candidates within authorised wards/orgs
    all_period_reports = [
        r
        for r in repo.list_reports()
        if r.ward_code in scoped_ward_codes
        and _org_ok(r.organisation_id)
        and start_iso <= r.date <= end_iso
    ]
    base_candidates = [
        c
        for c in repo.list_candidates()
        if c.ward_code in scoped_ward_codes
        and _org_ok(c.organisation_id)
        and start_iso <= c.detected_date <= end_iso
    ]
    incidents_by_id = {
        i.id: i
        for i in repo.list_incidents()
        if i.ward_code in scoped_ward_codes and _org_ok(i.organisation_id)
    }
    insp_by_cand = {}
    insp_by_inc = {}
    for insp in repo.list_inspections():
        if insp.ward_code not in scoped_ward_codes or not _org_ok(insp.organisation_id):
            continue
        if insp.candidate_id:
            insp_by_cand[insp.candidate_id] = insp
        if insp.incident_id:
            insp_by_inc[insp.incident_id] = insp

    # Build citizen report markers (non-identifiable, placed strictly inside their ward bounds)
    cand_by_id = {c.id: c for c in base_candidates}
    report_markers: list[MapReportMarker] = []
    reports_by_inc_id: dict[str, list[str]] = defaultdict(list)

    for r in all_period_reports:
        if r.incident_id:
            reports_by_inc_id[r.incident_id].append(r.id)
        if category != "all" and r.category != category:
            continue
        w = ward_by_code.get(r.ward_code)
        if not w:
            continue
        min_lat, max_lat, min_lng, max_lng = _ward_bounds(w)
        # If linked to a candidate, place near it with slight deterministic jitter so duplicates cluster visibly
        linked_cand = cand_by_id.get(r.candidate_id) if r.candidate_id else None
        if linked_cand:
            j_lat = (_deterministic_unit(r.id, "jlat") - 0.5) * 0.0018
            j_lng = (_deterministic_unit(r.id, "jlng") - 0.5) * 0.0018
            lat = max(min_lat + 0.0005, min(max_lat - 0.0005, linked_cand.lat + j_lat))
            lng = max(min_lng + 0.0005, min(max_lng - 0.0005, linked_cand.lng + j_lng))
        else:
            pad_lat = (max_lat - min_lat) * 0.08
            pad_lng = (max_lng - min_lng) * 0.08
            lat = min_lat + pad_lat + _deterministic_unit(r.id, "lat") * max(max_lat - min_lat - 2 * pad_lat, 1e-5)
            lng = min_lng + pad_lng + _deterministic_unit(r.id, "lng") * max(max_lng - min_lng - 2 * pad_lng, 1e-5)
        _, _, cid = _cell_for_point(w, lat, lng)
        f_days = _freshness_days(r.date)
        report_markers.append(
            MapReportMarker(
                id=r.id,
                cell_id=cid,
                ward_code=w.code,
                city=w.city,
                state=w.state,
                organisation_id=r.organisation_id,
                category=r.category,
                date=r.date,
                freshness_days=f_days,
                verified=r.verified,
                linked_incident_id=r.incident_id,
                linked_candidate_id=r.candidate_id,
                duplicate_cluster_id=r.incident_id if (r.incident_id and len(reports_by_inc_id.get(r.incident_id, [])) > 1) else None,
                lat=round(lat, 6),
                lng=round(lng, 6),
            )
        )

    # Mark duplicate clusters cleanly now that reports_by_inc_id is completely populated
    dup_cluster_ids = {iid for iid, rids in reports_by_inc_id.items() if len(rids) > 1}
    for rm in report_markers:
        if rm.linked_incident_id in dup_cluster_ids:
            rm.duplicate_cluster_id = rm.linked_incident_id

    # Compute ward baseline ratio for aggregate reporting propensity (never resident attributes!)
    ward_report_counts: dict[str, int] = defaultdict(int)
    for r in all_period_reports:
        ward_report_counts[r.ward_code] += 1

    ward_propensity_base: dict[str, float] = {}
    ward_report_ratio_by_code: dict[str, float] = {}
    for w in scoped_wards:
        expected = max(1.0, w.expected_reporting_baseline_annual * (day_count / 364.0))
        ratio = ward_report_counts[w.code] / expected
        ward_report_ratio_by_code[w.code] = ratio
        # Bounded reporting propensity in [0.12, 0.90] (used for grid fallback / smoothing)
        ward_propensity_base[w.code] = round(max(0.12, min(0.90, 0.12 + min(1.0, ratio) * 0.78)), 3)

    # Build candidate markers using canonical scoring.calculate_priority(...)
    candidate_markers: list[MapCandidateMarker] = []
    for c in base_candidates:
        w = ward_by_code.get(c.ward_code)
        if not w:
            continue
        if category != "all" and c.category != category:
            continue
        if status_filter != "all" and c.status != status_filter:
            continue
        if c.confidence_score < min_confidence:
            continue

        sev_weight, sev_level = _severity_weight_and_level(c)
        if severity != "all" and sev_level != severity:
            continue

        _, _, cid = _cell_for_point(w, c.lat, c.lng)
        inc = incidents_by_id.get(c.linked_incident_id) if c.linked_incident_id else None
        insp = insp_by_cand.get(c.id) or (insp_by_inc.get(inc.id) if inc else None)
        linked_rep_ids = list(inc.citizen_report_ids) if inc else []
        f_days = _freshness_days(c.detected_date)
        is_stale = f_days > STALE_EVIDENCE_DAYS

        # Separate Model A (issue likelihood) and Model B (reporting propensity)
        # Powered by local scikit-learn LogisticRegression pipelines (no API key required)
        ml_pred = predict_candidate_probabilities(
            priority_signal_0_100=c.priority_score,
            freshness_days=f_days,
            observation_coverage_pct=w.observation_coverage_pct,
            linked_report_count=len(linked_rep_ids),
            category=c.category,
            ward_report_ratio=ward_report_ratio_by_code[w.code],
            severity_weight_1_10=sev_weight,
        )
        issue_likelihood = ml_pred.issue_likelihood
        reporting_propensity = ml_pred.reporting_propensity
        scored = calculate_priority(
            issue_likelihood=issue_likelihood,
            reporting_propensity=reporting_propensity,
            severity_weight=sev_weight,
        )
        priority_formula_score = scored["priority_score"]
        reporting_gap = scored["reporting_gap"]
        sufficient_ward = w.has_sufficient_coverage and w.observation_coverage_pct >= MIN_OBSERVATION_COVERAGE_PCT
        conf_band = _confidence_band(c.confidence_score, sufficient_ward)

        gap_desc = (
            "elevated reporting-gap signal (likely under-reported)"
            if reporting_gap >= HIGH_GAP_THRESHOLD
            else "moderate reporting-gap signal"
        )
        stale_note = f" Evidence is {f_days} days old (stale decay flagged)." if is_stale else ""
        reason = (
            f"Prioritised for inspection due to {issue_likelihood:.2f} issue-likelihood signal, "
            f"{reporting_gap:.2f} {gap_desc}, and severity weight {sev_weight:.1f}/10."
            f"{stale_note}"
        )

        signals = [
            EvidenceSignal(
                source="Evidence proxy / detection pipeline",
                summary=c.evidence_summary,
                observed_date=c.detected_date,
                freshness=c.evidence_freshness,
            ),
            EvidenceSignal(
                source="OpenStreetMap context",
                summary=f"Spatial cell {cid} mapped road/amenity context (proxy only, not proof of defect).",
                observed_date=REFERENCE_END_DATE.isoformat(),
                freshness="Baseline layer",
            ),
        ]
        if linked_rep_ids:
            signals.append(
                EvidenceSignal(
                    source="Clustered citizen reports",
                    summary=f"{len(linked_rep_ids)} original report record(s) linked and preserved: {', '.join(linked_rep_ids[:4])}{'…' if len(linked_rep_ids) > 4 else ''}.",
                    observed_date=c.detected_date,
                    freshness=c.evidence_freshness,
                )
            )
        else:
            signals.append(
                EvidenceSignal(
                    source="Citizen reporting channel",
                    summary="0 citizen reports linked — flagged from non-complaint evidence and reporting-gap signal.",
                    observed_date=c.detected_date,
                    freshness=c.evidence_freshness,
                )
            )

        candidate_markers.append(
            MapCandidateMarker(
                id=inc.id if inc else c.id,
                candidate_id=c.id,
                incident_id=inc.id if inc else None,
                cell_id=cid,
                ward_code=w.code,
                ward_name=w.name,
                city=w.city,
                state=w.state,
                organisation_id=c.organisation_id,
                title=c.title,
                category=c.category,
                severity_weight=sev_weight,
                severity_level=sev_level,
                issue_likelihood=issue_likelihood,
                reporting_propensity=reporting_propensity,
                reporting_gap=reporting_gap,
                priority_score=priority_formula_score,
                priority_band=_priority_band_from_formula(priority_formula_score),
                confidence_score=c.confidence_score,
                confidence_band=conf_band,
                status=c.status,
                inspection_status=insp.status if insp else None,
                detected_date=c.detected_date,
                evidence_freshness=c.evidence_freshness,
                freshness_days=f_days,
                is_stale=is_stale,
                evidence_summary=c.evidence_summary,
                reason_for_prioritisation=reason,
                source_signals=signals,
                linked_report_ids=linked_rep_ids,
                duplicate_count=max(0, len(linked_rep_ids) - 1),
                model_source=ml_pred.model_source,
                model_a_contributions=[
                    FeatureContributionOut(feature=x.feature, label=x.label, contribution=x.contribution)
                    for x in ml_pred.model_a_contributions
                ],
                model_b_contributions=[
                    FeatureContributionOut(feature=x.feature, label=x.label, contribution=x.contribution)
                    for x in ml_pred.model_b_contributions
                ],
                lat=c.lat,
                lng=c.lng,
            )
        )

    candidate_markers.sort(key=lambda m: (-m.priority_score, -m.confidence_score, m.candidate_id))

    # Aggregate 3×3 spatial grid cells from the filtered candidate & report markers
    cell_reps: dict[str, list[MapReportMarker]] = defaultdict(list)
    cell_cands: dict[str, list[MapCandidateMarker]] = defaultdict(list)
    for rm in report_markers:
        cell_reps[rm.cell_id].append(rm)
    for cm in candidate_markers:
        cell_cands[cm.cell_id].append(cm)

    max_cell_reports = max((len(v) for v in cell_reps.values()), default=0)
    grid_cells: list[SpatialGridCell] = []

    for w in scoped_wards:
        sufficient_ward = w.has_sufficient_coverage and w.observation_coverage_pct >= MIN_OBSERVATION_COVERAGE_PCT
        base_prop = ward_propensity_base[w.code]
        for geom in _build_grid_geometry(w):
            cid = geom["cell_id"]
            c_reps = cell_reps[cid]
            c_cands = cell_cands[cid]
            density_norm = round(len(c_reps) / max_cell_reports, 3) if max_cell_reports > 0 else 0.0

            # Smooth local propensity gently with cell report share (bounded & aggregate-only)
            cell_prop = round(max(0.10, min(0.92, base_prop * 0.75 + density_norm * 0.25)), 3)
            cell_gap = round(1.0 - cell_prop, 3)
            cell_likelihood = (
                round(max(cm.issue_likelihood for cm in c_cands), 3)
                if c_cands
                else round(min(0.45, density_norm * 0.4 + 0.08), 3)
            )
            sufficiency: CellSufficiency = "SUFFICIENT_DATA" if sufficient_ward else "INSUFFICIENT_DATA"
            dates = [rm.date for rm in c_reps] + [cm.detected_date for cm in c_cands]
            latest_obs = max(dates) if dates else None

            grid_cells.append(
                SpatialGridCell(
                    cell_id=cid,
                    ward_code=w.code,
                    ward_name=w.name,
                    city=w.city,
                    state=w.state,
                    zone_label=geom["zone_label"],
                    center=geom["center"],
                    boundary=geom["boundary"],
                    report_count=len(c_reps),
                    candidate_count=len(c_cands),
                    report_density_norm=density_norm,
                    issue_likelihood=cell_likelihood,
                    reporting_propensity=cell_prop,
                    reporting_gap=cell_gap,
                    data_sufficiency=sufficiency,
                    latest_observation_date=latest_obs,
                )
            )

    summary = MapLayerSummary(
        total_wards=len(scoped_wards),
        total_cells=len(grid_cells),
        insufficient_data_cells=sum(1 for g in grid_cells if g.data_sufficiency == "INSUFFICIENT_DATA"),
        high_gap_cells=sum(
            1
            for g in grid_cells
            if g.data_sufficiency == "SUFFICIENT_DATA" and g.reporting_gap >= HIGH_GAP_THRESHOLD
        ),
        total_candidates=len(candidate_markers),
        total_reports=len(report_markers),
        duplicate_report_links=sum(1 for rm in report_markers if rm.duplicate_cluster_id is not None),
        stale_candidates=sum(1 for cm in candidate_markers if cm.is_stale),
    )

    return WardIntelligenceMapResponse(
        scope="ORGANISATION" if scope == "ORGANISATION" else "PLATFORM_ADMIN",
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        data_scope_note=data_scope_note,
        synthetic=True,
        synthetic_notice=repo.synthetic_notice,
        disclaimer=MAP_DISCLAIMER,
        formula="P(issue) × [1 − P(report | issue)] × severity_weight",
        period=period,
        grid_size=GRID_SIZE,
        wards=[
            MapWardBoundary(
                code=w.code,
                name=w.name,
                city=w.city,
                state=w.state,
                observation_coverage_pct=w.observation_coverage_pct,
                has_sufficient_coverage=w.has_sufficient_coverage,
                center=w.center,
                boundary=w.boundary,
            )
            for w in scoped_wards
        ],
        grid_cells=grid_cells,
        candidates=candidate_markers,
        reports=report_markers,
        summary=summary,
        filter_options=filter_options,
    )


def get_organisation_ward_map(
    repo: OperationalDataRepository,
    *,
    organisation_id: str,
    organisation_name: str,
    assigned_wards: list[str],
    period: DatePeriod = "last_12_months",
    ward_code: str = "all",
    category: str = "all",
    severity: str = "all",
    min_confidence: float = 0.0,
    status_filter: str = "all",
) -> WardIntelligenceMapResponse:
    all_wards = repo.list_wards()
    orgs_by_id = {o.id: o for o in repo.list_organisations()}
    repo_org = orgs_by_id.get(organisation_id)

    org_ward_codes = set(repo_org.ward_codes) if repo_org else set(assigned_wards)
    allowed_ward_codes = (
        (org_ward_codes & set(assigned_wards)) if (assigned_wards and repo_org) else set(assigned_wards) if assigned_wards else org_ward_codes
    )
    allowed_wards = [w for w in all_wards if w.code in allowed_ward_codes]

    data_scope_note: str | None = None
    if repo_org is None:
        data_scope_note = (
            f"No synthetic spatial records are seeded for organisation ID '{organisation_id}'. "
            "Showing scoped empty state instead of borrowing another organisation's map."
        )

    filter_options = FilterOptionsMeta(
        state_cities=[],
        wards=[FilterOption(value=w.code, label=f"{w.code} — {w.name}") for w in allowed_wards],
        organisations=[],
    )

    return _build_map_response(
        repo,
        scope="ORGANISATION",
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        allowed_wards=allowed_wards,
        allowed_org_ids={organisation_id},
        data_scope_note=data_scope_note,
        period=period,
        ward_code=ward_code,
        category=category,
        severity=severity,
        min_confidence=min_confidence,
        status_filter=status_filter,
        filter_options=filter_options,
    )


def get_admin_ward_map(
    repo: OperationalDataRepository,
    *,
    period: DatePeriod = "last_12_months",
    state_city: str = "all",
    ward_code: str = "all",
    organisation_id: str = "all",
    category: str = "all",
    severity: str = "all",
    min_confidence: float = 0.0,
    status_filter: str = "all",
) -> WardIntelligenceMapResponse:
    all_wards = repo.list_wards()
    all_orgs = repo.list_organisations()

    state_filter: str | None = None
    city_filter: str | None = None
    if state_city != "all" and "::" in state_city:
        state_filter, city_filter = state_city.split("::", 1)

    allowed_wards = [
        w
        for w in all_wards
        if (not state_filter or w.state == state_filter)
        and (not city_filter or w.city == city_filter)
        and (
            organisation_id == "all"
            or any(o.id == organisation_id and w.code in o.ward_codes for o in all_orgs)
        )
    ]
    allowed_org_ids = None if organisation_id == "all" else {organisation_id}

    filter_options = FilterOptionsMeta(
        state_cities=[
            FilterOption(value=f"{st}::{ct}", label=f"{ct}, {st}")
            for st, ct in sorted({(w.state, w.city) for w in all_wards})
        ],
        wards=[FilterOption(value=w.code, label=f"{w.code} — {w.name}") for w in all_wards],
        organisations=[FilterOption(value=o.id, label=f"{o.name} ({o.org_type})") for o in all_orgs],
    )

    return _build_map_response(
        repo,
        scope="PLATFORM_ADMIN",
        organisation_id=None if organisation_id == "all" else organisation_id,
        organisation_name=None,
        allowed_wards=allowed_wards,
        allowed_org_ids=allowed_org_ids,
        data_scope_note=None,
        period=period,
        ward_code=ward_code,
        category=category,
        severity=severity,
        min_confidence=min_confidence,
        status_filter=status_filter,
        filter_options=filter_options,
    )


def get_citizen_ward_map(
    repo: OperationalDataRepository,
    *,
    associated_ward_code: str | None,
    period: DatePeriod = "last_12_months",
) -> CitizenWardMapResponse:
    """
    Privacy-safe aggregate neighbourhood map strictly for a citizen's personal
    `ward_code` (never substitutes organisation membership wards).
    Returns ZERO individual report dots, ZERO exact candidate coordinates,
    ZERO priority/confidence scores, and ZERO internal organisation details.
    """
    disclaimer = (
        "Aggregate neighbourhood context only (synthetic demo data) — not confirmed "
        "defects. Individual reports and exact candidate locations remain private."
    )
    if not associated_ward_code:
        return CitizenWardMapResponse(
            ward_associated=False,
            associated_ward_code=None,
            disclaimer=disclaimer,
            empty_message=(
                "No ward is associated with your account yet. Select your ward in "
                "Account Details to view your neighbourhood overview map."
            ),
        )

    ward = next((w for w in repo.list_wards() if w.code == associated_ward_code), None)
    if ward is None:
        return CitizenWardMapResponse(
            ward_associated=True,
            associated_ward_code=associated_ward_code,
            disclaimer=disclaimer,
            empty_message=(
                f"No aggregate map data is available yet for ward '{associated_ward_code}'."
            ),
        )

    full = _build_map_response(
        repo,
        scope="PLATFORM_ADMIN",
        organisation_id=None,
        organisation_name=None,
        allowed_wards=[ward],
        allowed_org_ids=None,
        data_scope_note=None,
        period=period,
        ward_code=ward.code,
        category="all",
        severity="all",
        min_confidence=0.0,
        status_filter="all",
        filter_options=FilterOptionsMeta(state_cities=[], wards=[], organisations=[]),
    )

    # Project cell contents down to strictly coarse aggregate categories/buckets
    cat_by_cell: dict[str, dict[str, int]] = defaultdict(lambda: defaultdict(int))
    hp_cells: set[str] = set()
    for c in full.candidates:
        cat_by_cell[c.cell_id][c.category] += 1
        if c.priority_band == "HIGH" and c.status not in {"resolved", "deferred"}:
            hp_cells.add(c.cell_id)
    for r in full.reports:
        cat_by_cell[r.cell_id][r.category] += 1

    cells: list[CitizenWardGridCell] = []
    for g in full.grid_cells:
        is_insuff = g.data_sufficiency == "INSUFFICIENT_DATA"
        total_obs = g.report_count + g.candidate_count
        if is_insuff:
            cov_label = "Insufficient data"
            act_level = "NONE"
            top_cat = None
        elif total_obs == 0:
            cov_label = "No reports observed"
            act_level = "NONE"
            top_cat = None
        else:
            cov_label = "Active reporting"
            if g.report_density_norm >= 0.65:
                act_level = "HIGH"
            elif g.report_density_norm >= 0.30:
                act_level = "MODERATE"
            else:
                act_level = "LOW"
            counts = cat_by_cell.get(g.cell_id, {})
            top_cat = max(counts, key=counts.get) if counts else None  # type: ignore[arg-type]

        cells.append(
            CitizenWardGridCell(
                cell_id=g.cell_id,
                zone_label=g.zone_label,
                center=g.center,
                boundary=g.boundary,
                data_sufficiency=g.data_sufficiency,
                coverage_label=cov_label,  # type: ignore[arg-type]
                activity_level=act_level,  # type: ignore[arg-type]
                top_category=top_cat,  # type: ignore[arg-type]
                needs_attention=(not is_insuff and g.cell_id in hp_cells),
            )
        )

    return CitizenWardMapResponse(
        ward_associated=True,
        associated_ward_code=ward.code,
        disclaimer=disclaimer,
        ward=CitizenWardMapBoundary(
            code=ward.code,
            name=ward.name,
            city=ward.city,
            state=ward.state,
            center=ward.center,
            boundary=ward.boundary,
        ),
        cells=cells,
    )
