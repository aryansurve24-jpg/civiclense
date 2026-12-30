"""
Unified Module 1 aggregation service.

All three role-specific overview endpoints (Citizen, Organisation, Platform Admin)
delegate to the same pure aggregation functions in this module so KPIs, maps,
charts, ranked lists, ward health tiers, and truck fill values reconcile everywhere.
"""

from __future__ import annotations

from collections import defaultdict
from datetime import date, timedelta

from app.core.overview_config import (
    CITIZEN_CAPACITY_KG,
    CITIZEN_DAILY_CAPACITY_KG,
    HEALTH_TIER_HEALTHY_MIN,
    HEALTH_TIER_WATCH_MIN,
    HEALTH_WEIGHT_HIGH_PRIORITY_BURDEN,
    HEALTH_WEIGHT_OVERDUE_INSPECTION_BURDEN,
    HEALTH_WEIGHT_UNRESOLVED_AGEING,
    HEALTH_WEIGHT_UNRESOLVED_BURDEN,
    HIGH_PRIORITY_THRESHOLD,
    ISSUE_CATEGORIES,
    MIN_OBSERVATION_COVERAGE_PCT,
    ORGANISATION_CAPACITY_KG,
    ORGANISATION_DAILY_CAPACITY_KG,
    PENDING_INSPECTION_STATUSES,
    PERIOD_DAY_COUNTS,
    REFERENCE_END_DATE,
    UNDER_REPORTING_BASELINE_RATIO,
)
from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.overview import (
    AdminOverviewResponse,
    BusiestDayData,
    CitizenOverviewResponse,
    CitizenParticipationAggregate,
    CitizenReport,
    CitizenWardAggregateOverview,
    ContributionDayData,
    ContributionFilter,
    ContributionSummaryData,
    DatePeriod,
    DetectedCandidate,
    EnvironmentalImpactData,
    FieldActivity,
    FieldTeam,
    FilterOption,
    FilterOptionsMeta,
    GeoParticipationPoint,
    Incident,
    IncidentPriority,
    IncidentStatus,
    Inspection,
    IssueCategory,
    IssueDistributionItem,
    KpiCardData,
    MapItemData,
    MetricThresholdsMeta,
    OperationalOrganisation,
    OperationalWard,
    OrganisationOverviewResponse,
    OrganisationPerformanceItem,
    PriorityDistPoint,
    RankedLocationItem,
    ReportingCoverageStatus,
    SecondaryStatData,
    StreakData,
    TeamPerformanceItem,
    TrendPoint,
    UnderReportingSummary,
    WardHealthComponentBreakdown,
    WardHealthStatus,
    WardOverviewRow,
)

MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def get_thresholds_meta() -> MetricThresholdsMeta:
    return MetricThresholdsMeta(
        high_priority_threshold=HIGH_PRIORITY_THRESHOLD,
        under_reporting_baseline_ratio=UNDER_REPORTING_BASELINE_RATIO,
        min_observation_coverage_pct=MIN_OBSERVATION_COVERAGE_PCT,
        pending_inspection_statuses=sorted(PENDING_INSPECTION_STATUSES),
        health_weights={
            "unresolved_burden": HEALTH_WEIGHT_UNRESOLVED_BURDEN,
            "high_priority_burden": HEALTH_WEIGHT_HIGH_PRIORITY_BURDEN,
            "overdue_inspection_burden": HEALTH_WEIGHT_OVERDUE_INSPECTION_BURDEN,
            "unresolved_ageing": HEALTH_WEIGHT_UNRESOLVED_AGEING,
        },
        health_tier_cutoffs={
            "HEALTHY_MIN": HEALTH_TIER_HEALTHY_MIN,
            "WATCH_MIN": HEALTH_TIER_WATCH_MIN,
        },
        disclaimer=(
            "Initial demonstration thresholds for the synthetic operational dataset; "
            "configurable centrally and not claimed as scientifically validated civic standards."
        ),
    )


def get_period_bounds(period: DatePeriod, end_date: date = REFERENCE_END_DATE) -> tuple[str, str, int]:
    day_count = PERIOD_DAY_COUNTS[period]
    start_date = end_date - timedelta(days=day_count - 1)
    return start_date.isoformat(), end_date.isoformat(), day_count


def _format_short(d: date) -> str:
    return f"{MONTHS[d.month - 1]} {d.day}"


def _format_long(d: date) -> str:
    return f"{MONTHS[d.month - 1]} {d.day}, {d.year}"


def _parse_iso(iso: str) -> date:
    return date.fromisoformat(iso[:10])


def calculate_fill_percentage(verified_waste_kg: float, reference_capacity_kg: float) -> int:
    """Strictly clamps (verified_waste_kg / reference_capacity_kg) * 100 into [0, 100]."""
    if verified_waste_kg <= 0 or reference_capacity_kg <= 0:
        return 0
    return max(0, min(100, round((verified_waste_kg / reference_capacity_kg) * 100)))


def _verified_completed_waste_kg(activities: list[FieldActivity]) -> float:
    return round(
        sum(
            a.waste_handled_kg
            for a in activities
            if a.status == "COMPLETED" and a.verified and a.waste_handled_kg > 0
        ),
        1,
    )


def _completed_activities_count(activities: list[FieldActivity]) -> int:
    return sum(1 for a in activities if a.status == "COMPLETED")


def _intensity_level(count: int, max_count: int) -> int:
    if count <= 0:
        return 0
    if max_count <= 1:
        return 4
    ratio = count / max_count
    if ratio <= 0.25:
        return 1
    if ratio <= 0.50:
        return 2
    if ratio <= 0.75:
        return 3
    return 4


def is_pending_inspection(inspection: Inspection) -> bool:
    return inspection.status in PENDING_INSPECTION_STATUSES


def count_distinct_detected_candidates(candidates: list[DetectedCandidate]) -> int:
    return len({c.id for c in candidates})


def count_distinct_reported_cases(reports: list[CitizenReport]) -> int:
    """
    Counts unique incident IDs referenced by citizen report submissions.
    Multiple reports referencing the same `incident_id` count as ONE reported case.
    Individual reports without a linked `incident_id` are still counted in
    `Reports Submitted` and `Reports Verified`, never inflated into incidents.
    """
    return len({r.incident_id for r in reports if r.incident_id})


def count_high_priority_unresolved_candidates(
    candidates: list[DetectedCandidate],
    threshold: float = HIGH_PRIORITY_THRESHOLD,
) -> int:
    return len(
        {
            c.id
            for c in candidates
            if c.status != "resolved" and c.status != "deferred" and c.priority_score >= threshold
        }
    )


def count_pending_inspections(inspections: list[Inspection]) -> int:
    return len({i.id for i in inspections if is_pending_inspection(i)})


def build_contribution_summary(
    reports: list[CitizenReport],
    activities: list[FieldActivity],
    period: DatePeriod,
    contribution_type: ContributionFilter,
    reference_capacity_kg: float,
    daily_reference_capacity_kg: float,
    end_date: date = REFERENCE_END_DATE,
) -> ContributionSummaryData:
    start_iso, end_iso, day_count = get_period_bounds(period, end_date)
    start_d = _parse_iso(start_iso)

    bucket: dict[str, dict[str, float | int]] = {}
    for i in range(day_count):
        cur = start_d + timedelta(days=i)
        bucket[cur.isoformat()] = {
            "reports_submitted": 0,
            "reports_verified": 0,
            "field_activities_completed": 0,
            "verified_waste_kg": 0.0,
        }

    for r in reports:
        if r.date < start_iso or r.date > end_iso:
            continue
        b = bucket.get(r.date)
        if b is not None:
            b["reports_submitted"] = int(b["reports_submitted"]) + 1
            if r.verified:
                b["reports_verified"] = int(b["reports_verified"]) + 1

    for a in activities:
        if a.date < start_iso or a.date > end_iso or a.status != "COMPLETED":
            continue
        b = bucket.get(a.date)
        if b is not None:
            b["field_activities_completed"] = int(b["field_activities_completed"]) + 1
            if a.verified and a.waste_handled_kg > 0:
                b["verified_waste_kg"] = float(b["verified_waste_kg"]) + a.waste_handled_kg

    raw_rows = []
    max_count = 0
    total_reports = 0
    total_verified_reports = 0
    total_activities = 0
    total_verified_waste = 0.0

    for i in range(day_count):
        d = start_d + timedelta(days=i)
        iso = d.isoformat()
        b = bucket[iso]
        rs = int(b["reports_submitted"])
        rv = int(b["reports_verified"])
        ac = int(b["field_activities_completed"])
        wk = round(float(b["verified_waste_kg"]), 1)

        total_reports += rs
        total_verified_reports += rv
        total_activities += ac
        total_verified_waste += wk

        if contribution_type == "reporting":
            cnt = rs
        elif contribution_type == "field_work":
            cnt = ac
        else:
            cnt = rs + ac
        if cnt > max_count:
            max_count = cnt
        raw_rows.append((d, iso, rs, rv, ac, wk, cnt))

    days: list[ContributionDayData] = []
    for d, iso, rs, rv, ac, wk, cnt in raw_rows:
        if rs > 0 and ac > 0:
            cat = "Reporting & field-work"
        elif ac > 0:
            cat = "Field-work"
        elif rs > 0:
            cat = "Reporting"
        else:
            cat = "No activity"
        # Python weekday: Mon=0..Sun=6; convert to JS Sun=0..Sat=6
        js_dow = (d.weekday() + 1) % 7
        days.append(
            ContributionDayData(
                date=iso,
                label=_format_long(d),
                short_label=_format_short(d),
                month=d.month - 1,
                day_of_week=js_dow,
                reports_submitted=rs,
                reports_verified=rv,
                field_activities_completed=ac,
                verified_waste_kg=wk,
                count=cnt,
                level=_intensity_level(cnt, max_count),
                category=cat,
            )
        )

    total_contribs = sum(day.count for day in days)
    busiest = max(days, key=lambda day: day.count)

    best_len = best_start = best_end = run_len = run_start = 0
    for idx, day in enumerate(days):
        if day.count > 0:
            if run_len == 0:
                run_start = idx
            run_len += 1
            if run_len > best_len:
                best_len = run_len
                best_start = run_start
                best_end = idx
        else:
            run_len = 0

    cur_len = 0
    cur_start = len(days) - 1
    cur_end = len(days) - 1
    for idx in range(len(days) - 1, -1, -1):
        if days[idx].count > 0:
            cur_len += 1
            cur_start = idx
        else:
            break

    total_verified_waste = round(total_verified_waste, 1)
    return ContributionSummaryData(
        total_contributions=total_contribs,
        date_range_label=f"{days[0].label} – {days[-1].label}",
        busiest_day=BusiestDayData(
            count=busiest.count,
            short_label=busiest.short_label if busiest.count > 0 else "—",
            label=busiest.label,
        ),
        longest_streak=StreakData(
            days=best_len,
            start_label=days[best_start].short_label if best_len > 0 else "—",
            end_label=days[best_end].short_label if best_len > 0 else "—",
        ),
        current_streak=StreakData(
            days=cur_len,
            start_label=days[cur_start].short_label if cur_len > 0 else "—",
            end_label=days[cur_end].short_label if cur_len > 0 else "—",
        ),
        days=days,
        reports_submitted=total_reports,
        reports_verified=total_verified_reports,
        field_activities_completed=total_activities,
        verified_waste_kg=total_verified_waste,
        reference_capacity_kg=reference_capacity_kg,
        daily_reference_capacity_kg=daily_reference_capacity_kg,
        fill_percentage=calculate_fill_percentage(total_verified_waste, reference_capacity_kg),
    )


def compute_issue_distribution(
    candidates: list[DetectedCandidate],
    incidents: list[Incident],
    inspections: list[Inspection],
    high_priority_threshold: float = HIGH_PRIORITY_THRESHOLD,
) -> list[IssueDistributionItem]:
    cand_by_id = {c.id: c for c in candidates}
    inc_by_id = {i.id: i for i in incidents}
    total_cands = len(candidates)
    total_incs = len(incidents)

    result: list[IssueDistributionItem] = []
    for cat in ISSUE_CATEGORIES:
        cat_cands = [c for c in candidates if c.category == cat]
        cat_incs = [i for i in incidents if i.category == cat]
        cat_hp = sum(
            1
            for c in cat_cands
            if c.status not in {"resolved", "deferred"} and c.priority_score >= high_priority_threshold
        )
        cat_pending = 0
        for insp in inspections:
            if not is_pending_inspection(insp):
                continue
            insp_cat: IssueCategory | None = None
            if insp.candidate_id and insp.candidate_id in cand_by_id:
                insp_cat = cand_by_id[insp.candidate_id].category
            elif insp.incident_id and insp.incident_id in inc_by_id:
                insp_cat = inc_by_id[insp.incident_id].category
            if insp_cat == cat:
                cat_pending += 1
        result.append(
            IssueDistributionItem(
                category=cat,
                candidates=len(cat_cands),
                incidents=len(cat_incs),
                high_priority=cat_hp,
                pending_inspections=cat_pending,
                incident_percentage=round((len(cat_incs) / total_incs) * 100.0, 1) if total_incs > 0 else 0.0,
                candidate_percentage=round((len(cat_cands) / total_cands) * 100.0, 1) if total_cands > 0 else 0.0,
            )
        )
    return result


def evaluate_ward_overview(
    ward: OperationalWard,
    ward_candidates: list[DetectedCandidate],
    ward_incidents: list[Incident],
    ward_reports: list[CitizenReport],
    ward_inspections: list[Inspection],
    ward_activities: list[FieldActivity],
    period_day_count: int,
    high_priority_threshold: float = HIGH_PRIORITY_THRESHOLD,
    under_reporting_ratio: float = UNDER_REPORTING_BASELINE_RATIO,
    min_coverage_pct: float = MIN_OBSERVATION_COVERAGE_PCT,
    reference_end: date = REFERENCE_END_DATE,
) -> WardOverviewRow:
    observed_reports = len(ward_reports)
    expected_baseline = round(ward.expected_reporting_baseline_annual * (period_day_count / 364.0), 1)

    # 1. Reporting Coverage Status (separate from operational health!)
    if not ward.has_sufficient_coverage or ward.observation_coverage_pct < min_coverage_pct:
        coverage: ReportingCoverageStatus = "INSUFFICIENT_DATA"
    elif observed_reports == 0:
        coverage = "NO_REPORTS"
    else:
        coverage = "SUFFICIENT_DATA"

    # Under-reporting ONLY applies to SUFFICIENT_DATA wards!
    is_under_reporting = (
        coverage == "SUFFICIENT_DATA"
        and expected_baseline > 0
        and observed_reports < expected_baseline * under_reporting_ratio
    )

    unresolved_incs = [i for i in ward_incidents if i.status not in {"resolved", "deferred"}]
    hp_unresolved_cands = count_high_priority_unresolved_candidates(
        ward_candidates, threshold=high_priority_threshold
    )
    pending_insp_count = count_pending_inspections(ward_inspections)
    overdue_count = sum(1 for insp in ward_inspections if is_pending_inspection(insp) and insp.overdue)
    resolved_count = sum(1 for i in ward_incidents if i.status == "resolved")
    verified_waste = _verified_completed_waste_kg(ward_activities)
    resolution_rate = round((resolved_count / len(ward_incidents)) * 100) if ward_incidents else 0

    # 2. Operational Health Score (0–100) — NEVER marks missing coverage / unverified no-report wards as HEALTHY.
    health_status: WardHealthStatus
    health_score: float | None = None
    breakdown: WardHealthComponentBreakdown | None = None

    if coverage == "INSUFFICIENT_DATA":
        health_status = "INSUFFICIENT_DATA"
        explanation = (
            f"Observation coverage is {ward.observation_coverage_pct:.0f}% "
            f"(below {min_coverage_pct:.0f}% minimum). Health score withheld."
        )
    elif coverage == "NO_REPORTS" and not ward.has_verified_inspection_sweep:
        health_status = "INSUFFICIENT_DATA"
        explanation = (
            "No citizen reports observed and no verified inspection sweep on record. "
            "Not assumed healthy."
        )
    else:
        th = ward.health_thresholds
        ages = [
            max(0, (reference_end - _parse_iso(i.date)).days)
            for i in unresolved_incs
        ]
        avg_age = round(sum(ages) / len(ages), 1) if ages else 0.0

        p_unres = min(1.0, len(unresolved_incs) / th.max_unresolved_incidents)
        p_hp = min(1.0, hp_unresolved_cands / th.max_high_priority_unresolved)
        p_overdue = min(1.0, overdue_count / th.max_overdue_inspections)
        p_age = min(1.0, avg_age / th.max_avg_age_days)

        weighted_penalty = (
            HEALTH_WEIGHT_UNRESOLVED_BURDEN * p_unres
            + HEALTH_WEIGHT_HIGH_PRIORITY_BURDEN * p_hp
            + HEALTH_WEIGHT_OVERDUE_INSPECTION_BURDEN * p_overdue
            + HEALTH_WEIGHT_UNRESOLVED_AGEING * p_age
        )
        health_score = round(max(0.0, min(100.0, 100.0 * (1.0 - weighted_penalty))), 1)

        if health_score >= HEALTH_TIER_HEALTHY_MIN:
            health_status = "HEALTHY"
        elif health_score >= HEALTH_TIER_WATCH_MIN:
            health_status = "WATCH"
        else:
            health_status = "CRITICAL"

        breakdown = WardHealthComponentBreakdown(
            unresolved_burden_score=round(100.0 * (1.0 - p_unres), 1),
            high_priority_burden_score=round(100.0 * (1.0 - p_hp), 1),
            overdue_inspection_burden_score=round(100.0 * (1.0 - p_overdue), 1),
            unresolved_ageing_score=round(100.0 * (1.0 - p_age), 1),
            unresolved_count=len(unresolved_incs),
            high_priority_unresolved_count=hp_unresolved_cands,
            overdue_inspections_count=overdue_count,
            avg_unresolved_age_days=avg_age,
        )
        explanation = (
            f"Score {health_score:.1f}/100 ({len(unresolved_incs)} unresolved, "
            f"{hp_unresolved_cands} high-priority, {overdue_count} overdue inspections, "
            f"avg age {avg_age:.1f}d)."
        )

    return WardOverviewRow(
        ward_code=ward.code,
        ward_name=ward.name,
        city=ward.city,
        state=ward.state,
        reporting_coverage=coverage,
        is_under_reporting=is_under_reporting,
        observed_reports=observed_reports,
        expected_baseline=expected_baseline,
        observation_coverage_pct=ward.observation_coverage_pct,
        health_status=health_status,
        health_score=health_score,
        health_explanation=explanation,
        health_components=breakdown,
        total_candidates=len(ward_candidates),
        total_incidents=len(ward_incidents),
        high_priority_unresolved=hp_unresolved_cands,
        pending_inspections=pending_insp_count,
        resolved_incidents=resolved_count,
        verified_waste_kg=verified_waste,
        resolution_rate_pct=resolution_rate,
        center=ward.center,
        boundary=ward.boundary,
    )


def compute_under_reporting_summary(
    ward_rows: list[WardOverviewRow],
    threshold_ratio: float = UNDER_REPORTING_BASELINE_RATIO,
) -> UnderReportingSummary:
    eligible = [w for w in ward_rows if w.reporting_coverage == "SUFFICIENT_DATA"]
    flagged = [w for w in eligible if w.is_under_reporting]
    no_rep = sum(1 for w in ward_rows if w.reporting_coverage == "NO_REPORTS")
    insuff = sum(1 for w in ward_rows if w.reporting_coverage == "INSUFFICIENT_DATA")

    if len(eligible) == 0:
        return UnderReportingSummary(
            percentage=None,
            under_reporting_wards=0,
            eligible_wards=0,
            no_report_wards=no_rep,
            insufficient_data_wards=insuff,
            threshold_ratio=threshold_ratio,
            display_value="Insufficient data",
            display_sublabel="0 eligible wards with sufficient coverage",
        )

    pct = round((len(flagged) / len(eligible)) * 100.0, 1)
    pct_str = f"{int(pct)}%" if pct.is_integer() else f"{pct:.1f}%"
    return UnderReportingSummary(
        percentage=pct,
        under_reporting_wards=len(flagged),
        eligible_wards=len(eligible),
        no_report_wards=no_rep,
        insufficient_data_wards=insuff,
        threshold_ratio=threshold_ratio,
        display_value=pct_str,
        display_sublabel=f"{len(flagged)} of {len(eligible)} eligible wards (< {int(threshold_ratio * 100)}% baseline)",
    )


def _latest_inspection_by_ref(
    inspections: list[Inspection],
) -> tuple[dict[str, Inspection], dict[str, Inspection]]:
    by_cand: dict[str, Inspection] = {}
    by_inc: dict[str, Inspection] = {}
    for insp in inspections:
        if insp.candidate_id:
            by_cand[insp.candidate_id] = insp
        if insp.incident_id:
            by_inc[insp.incident_id] = insp
    return by_cand, by_inc


def build_ranked_high_priority_locations(
    candidates: list[DetectedCandidate],
    wards_by_code: dict[str, OperationalWard],
    inspections: list[Inspection],
    threshold: float = HIGH_PRIORITY_THRESHOLD,
) -> list[RankedLocationItem]:
    by_cand, by_inc = _latest_inspection_by_ref(inspections)
    eligible = [
        c
        for c in candidates
        if c.status not in {"resolved", "deferred"} and c.priority_score >= threshold
    ]
    eligible.sort(key=lambda c: (-c.priority_score, -c.confidence_score, c.id))
    items: list[RankedLocationItem] = []
    for idx, c in enumerate(eligible, start=1):
        w = wards_by_code.get(c.ward_code)
        insp = by_cand.get(c.id) or (by_inc.get(c.linked_incident_id) if c.linked_incident_id else None)
        items.append(
            RankedLocationItem(
                rank=idx,
                id=c.linked_incident_id or c.id,
                candidate_id=c.id,
                incident_id=c.linked_incident_id,
                title=c.title,
                ward_code=c.ward_code,
                ward_name=w.name if w else c.ward_code,
                city=c.city,
                state=c.state,
                organisation_id=c.organisation_id,
                category=c.category,
                priority=c.priority,
                priority_score=c.priority_score,
                confidence_score=c.confidence_score,
                evidence_freshness=c.evidence_freshness,
                status=c.status,
                inspection_status=insp.status if insp else None,
                lat=c.lat,
                lng=c.lng,
            )
        )
    return items


def build_map_items(
    candidates: list[DetectedCandidate],
    incidents: list[Incident],
    inspections: list[Inspection],
    teams_by_id: dict[str, FieldTeam],
) -> list[MapItemData]:
    by_cand, by_inc = _latest_inspection_by_ref(inspections)
    inc_by_id = {i.id: i for i in incidents}
    items: list[MapItemData] = []
    represented_inc_ids: set[str] = set()

    for c in candidates:
        inc = inc_by_id.get(c.linked_incident_id) if c.linked_incident_id else None
        if inc:
            represented_inc_ids.add(inc.id)
        insp = by_cand.get(c.id) or (by_inc.get(inc.id) if inc else None)
        team_name = teams_by_id[inc.assigned_team_id].team_name if (inc and inc.assigned_team_id in teams_by_id) else None
        items.append(
            MapItemData(
                id=inc.id if inc else c.id,
                candidate_id=c.id,
                title=inc.title if inc else c.title,
                category=c.category,
                priority=c.priority,
                priority_score=c.priority_score,
                confidence_score=c.confidence_score,
                status=c.status,
                inspection_status=insp.status if insp else None,
                date=c.detected_date,
                state=c.state,
                city=c.city,
                ward_code=c.ward_code,
                organisation_id=c.organisation_id,
                lat=c.lat,
                lng=c.lng,
                report_count=len(inc.citizen_report_ids) if inc else 0,
                data_freshness=c.evidence_freshness,
                evidence_summary=c.evidence_summary,
                assigned_team=team_name,
            )
        )

    for inc in incidents:
        if inc.id in represented_inc_ids:
            continue
        insp = by_inc.get(inc.id)
        team_name = teams_by_id[inc.assigned_team_id].team_name if (inc.assigned_team_id and inc.assigned_team_id in teams_by_id) else None
        items.append(
            MapItemData(
                id=inc.id,
                candidate_id=inc.candidate_ids[0] if inc.candidate_ids else None,
                title=inc.title,
                category=inc.category,
                priority=inc.priority,
                priority_score=inc.priority_score,
                confidence_score=inc.confidence_score,
                status=inc.status,
                inspection_status=insp.status if insp else None,
                date=inc.date,
                state=inc.state,
                city=inc.city,
                ward_code=inc.ward_code,
                organisation_id=inc.organisation_id,
                lat=inc.lat,
                lng=inc.lng,
                report_count=len(inc.citizen_report_ids),
                data_freshness=inc.data_freshness,
                evidence_summary=inc.evidence_summary,
                assigned_team=team_name,
            )
        )
    return items


def compute_team_performance(
    teams: list[FieldTeam],
    inspections: list[Inspection],
    activities: list[FieldActivity],
) -> list[TeamPerformanceItem]:
    rows: list[TeamPerformanceItem] = []
    for team in teams:
        t_insp = [i for i in inspections if i.assigned_team_id == team.id]
        t_acts = [a for a in activities if a.assigned_team_id == team.id]
        rows.append(
            TeamPerformanceItem(
                id=team.id,
                team_name=team.team_name,
                role=team.role,
                assigned_wards=list(team.assigned_wards),
                completed_inspections=sum(1 for i in t_insp if i.status == "COMPLETED"),
                pending_inspections=sum(1 for i in t_insp if is_pending_inspection(i)),
                overdue_inspections=sum(1 for i in t_insp if is_pending_inspection(i) and i.overdue),
                verified_waste_kg=_verified_completed_waste_kg(t_acts),
                status=team.status,
            )
        )
    return rows


def _period_label(period: DatePeriod) -> str:
    if period == "last_30_days":
        return "Last 30 days"
    if period == "last_90_days":
        return "Last 90 days"
    return "Last 12 months"


# ── Role-Specific Entry Points ───────────────────────────────────────────────


def get_citizen_overview(
    repo: OperationalDataRepository,
    *,
    period: DatePeriod = "last_12_months",
    contribution_type: ContributionFilter = "all",
    associated_ward_code: str | None = None,
) -> CitizenOverviewResponse:
    my_reports = [r for r in repo.list_reports() if r.citizen_scope_id == "citizen-self"]
    my_activities = [a for a in repo.list_field_activities() if a.citizen_scope_id == "citizen-self"]

    contribution = build_contribution_summary(
        reports=my_reports,
        activities=my_activities,
        period=period,
        contribution_type=contribution_type,
        reference_capacity_kg=CITIZEN_CAPACITY_KG[period],
        daily_reference_capacity_kg=CITIZEN_DAILY_CAPACITY_KG,
    )

    secondary_stats = [
        SecondaryStatData(id="reports-submitted", label="Reports submitted", value=f"{contribution.reports_submitted:,}"),
        SecondaryStatData(id="reports-verified", label="Reports verified", value=f"{contribution.reports_verified:,}"),
        SecondaryStatData(id="field-completed", label="Field activities completed", value=f"{contribution.field_activities_completed:,}"),
        SecondaryStatData(
            id="waste-handled",
            label="Verified waste handled",
            value=f"{contribution.verified_waste_kg:.1f} kg",
            helper="Verified completed field-work only",
        ),
    ]

    ward_overview: CitizenWardAggregateOverview | None = None
    ward_empty_message: str | None = None
    wards_by_code = {w.code: w for w in repo.list_wards()}

    if not associated_ward_code:
        ward_empty_message = (
            "No ward is associated with your account yet. Select your ward in Account Details "
            "to view read-only aggregate intelligence for your neighbourhood."
        )
    else:
        ward = wards_by_code.get(associated_ward_code)
        if ward is None:
            ward_empty_message = (
                f"Ward '{associated_ward_code}' does not yet have aggregate intelligence data "
                "in the current operational dataset."
            )
        else:
            start_iso, end_iso, day_count = get_period_bounds(period)
            w_cands = [
                c
                for c in repo.list_candidates()
                if c.ward_code == ward.code and start_iso <= c.detected_date <= end_iso
            ]
            w_incs = [
                i
                for i in repo.list_incidents()
                if i.ward_code == ward.code and start_iso <= i.date <= end_iso
            ]
            w_reps = [
                r
                for r in repo.list_reports()
                if r.ward_code == ward.code and start_iso <= r.date <= end_iso
            ]
            w_insps = [
                insp
                for insp in repo.list_inspections()
                if insp.ward_code == ward.code and start_iso <= insp.created_date <= end_iso
            ]
            w_acts = [
                a
                for a in repo.list_field_activities()
                if a.ward_code == ward.code and start_iso <= a.date <= end_iso
            ]
            w_row = evaluate_ward_overview(
                ward=ward,
                ward_candidates=w_cands,
                ward_incidents=w_incs,
                ward_reports=w_reps,
                ward_inspections=w_insps,
                ward_activities=w_acts,
                period_day_count=day_count,
            )
            # Strict privacy projection: aggregates only — zero PII, zero evidence, zero org internals.
            ward_overview = CitizenWardAggregateOverview(
                ward_code=w_row.ward_code,
                ward_name=w_row.ward_name,
                city=w_row.city,
                state=w_row.state,
                total_detected_candidates=w_row.total_candidates,
                high_priority_inspection_locations=w_row.high_priority_unresolved,
                pending_inspections=w_row.pending_inspections,
                issue_distribution=compute_issue_distribution(w_cands, w_incs, w_insps),
                health_status=w_row.health_status,
                health_score=w_row.health_score,
                health_explanation=w_row.health_explanation,
                reporting_coverage=w_row.reporting_coverage,
                is_under_reporting=w_row.is_under_reporting,
                latest_data_updated_at=repo.latest_data_updated_at,
            )

    return CitizenOverviewResponse(
        synthetic_notice=repo.synthetic_notice,
        period=period,
        contribution_type=contribution_type,
        secondary_stats=secondary_stats,
        contribution=contribution,
        ward_associated=bool(associated_ward_code),
        associated_ward_code=associated_ward_code,
        ward_overview=ward_overview,
        ward_empty_message=ward_empty_message,
        thresholds=get_thresholds_meta(),
    )


def get_organisation_overview(
    repo: OperationalDataRepository,
    *,
    organisation_id: str,
    organisation_name: str,
    organisation_type: str,
    assigned_wards: list[str],
    period: DatePeriod = "last_12_months",
    contribution_type: ContributionFilter = "all",
    ward_code: str = "all",
    category: str = "all",
    priority: str = "all",
    status_filter: str = "all",
) -> OrganisationOverviewResponse:
    """
    Strictly scoped by exact `organisation_id` + membership `assigned_wards`.
    Never matches another organisation by `org_type`.
    """
    start_iso, end_iso, day_count = get_period_bounds(period)
    all_wards = repo.list_wards()
    wards_by_code = {w.code: w for w in all_wards}
    teams_by_id = {t.id: t for t in repo.list_teams()}
    orgs_by_id = {o.id: o for o in repo.list_organisations()}

    # Authorise strictly by exact organisation_id & optional assigned ward list
    repo_org = orgs_by_id.get(organisation_id)
    org_ward_codes = set(repo_org.ward_codes) if repo_org else set(assigned_wards)
    if assigned_wards:
        allowed_ward_codes = org_ward_codes & set(assigned_wards) if repo_org else set(assigned_wards)
    else:
        allowed_ward_codes = org_ward_codes

    data_scope_note: str | None = None
    if repo_org is None:
        data_scope_note = (
            f"No synthetic operational records are seeded for organisation ID '{organisation_id}'. "
            "Showing scoped empty state instead of borrowing another organisation's data."
        )

    if ward_code != "all":
        effective_ward_codes = allowed_ward_codes & {ward_code}
    else:
        effective_ward_codes = allowed_ward_codes

    scoped_wards = [w for w in all_wards if w.code in effective_ward_codes]

    def _org_and_ward_ok(oid: str, wc: str) -> bool:
        return oid == organisation_id and wc in effective_ward_codes

    base_cands = [
        c for c in repo.list_candidates()
        if _org_and_ward_ok(c.organisation_id, c.ward_code) and start_iso <= c.detected_date <= end_iso
    ]
    base_incs = [
        i for i in repo.list_incidents()
        if _org_and_ward_ok(i.organisation_id, i.ward_code) and start_iso <= i.date <= end_iso
    ]
    base_reps = [
        r for r in repo.list_reports()
        if _org_and_ward_ok(r.organisation_id, r.ward_code)
    ]
    period_reps = [r for r in base_reps if start_iso <= r.date <= end_iso]
    base_insps = [
        insp for insp in repo.list_inspections()
        if _org_and_ward_ok(insp.organisation_id, insp.ward_code) and start_iso <= insp.created_date <= end_iso
    ]
    base_acts = [
        a for a in repo.list_field_activities()
        if _org_and_ward_ok(a.organisation_id, a.ward_code)
    ]
    period_acts = [a for a in base_acts if start_iso <= a.date <= end_iso]

    # Map/category/priority/status filtered view
    filt_cands = [
        c for c in base_cands
        if (category == "all" or c.category == category)
        and (priority == "all" or c.priority == priority)
        and (status_filter == "all" or c.status == status_filter)
    ]
    filt_incs = [
        i for i in base_incs
        if (category == "all" or i.category == category)
        and (priority == "all" or i.priority == priority)
        and (status_filter == "all" or i.status == status_filter)
    ]
    filt_cand_ids = {c.id for c in filt_cands}
    filt_inc_ids = {i.id for i in filt_incs}
    filt_insps = [
        insp for insp in base_insps
        if (
            (category == "all" and priority == "all" and status_filter == "all")
            or (insp.candidate_id in filt_cand_ids)
            or (insp.incident_id in filt_inc_ids)
        )
    ]

    # Ward overview rows use period-scoped, org-scoped base records (consistent baseline denominator)
    ward_rows = [
        evaluate_ward_overview(
            ward=w,
            ward_candidates=[c for c in base_cands if c.ward_code == w.code],
            ward_incidents=[i for i in base_incs if i.ward_code == w.code],
            ward_reports=[r for r in period_reps if r.ward_code == w.code],
            ward_inspections=[insp for insp in base_insps if insp.ward_code == w.code],
            ward_activities=[a for a in period_acts if a.ward_code == w.code],
            period_day_count=day_count,
        )
        for w in scoped_wards
    ]

    total_cands = count_distinct_detected_candidates(filt_cands)
    total_reported_cases = count_distinct_reported_cases(
        [r for r in period_reps if category == "all" or r.category == category]
    )
    high_prio_unres = count_high_priority_unresolved_candidates(filt_cands)
    pending_insp_count = count_pending_inspections(filt_insps)
    under_rep = compute_under_reporting_summary(ward_rows)

    contribution = build_contribution_summary(
        reports=base_reps,
        activities=base_acts,
        period=period,
        contribution_type=contribution_type,
        reference_capacity_kg=ORGANISATION_CAPACITY_KG[period],
        daily_reference_capacity_kg=ORGANISATION_DAILY_CAPACITY_KG,
    )

    verified_waste = _verified_completed_waste_kg(period_acts)
    completed_acts = _completed_activities_count(period_acts)
    cap_kg = ORGANISATION_CAPACITY_KG[period]

    env_impact = EnvironmentalImpactData(
        verified_waste_kg=verified_waste,
        completed_field_activities=completed_acts,
        reference_capacity_kg=cap_kg,
        daily_reference_capacity_kg=ORGANISATION_DAILY_CAPACITY_KG,
        fill_percentage=calculate_fill_percentage(verified_waste, cap_kg),
        period_label=_period_label(period),
        scope_label=(
            f"Ward {ward_code}" if ward_code != "all" else f"{len(scoped_wards)} authorised ward(s)"
        ),
    )

    org_teams = [
        t for t in repo.list_teams()
        if t.organisation_id == organisation_id
        and (not assigned_wards or any(wc in effective_ward_codes for wc in t.assigned_wards))
    ]
    team_perf = compute_team_performance(org_teams, filt_insps, period_acts)

    verified_period_reps = sum(1 for r in period_reps if r.verified)
    period_inc_ids = {i.id for i in filt_incs}
    reported_inc_ids = {r.incident_id for r in period_reps if r.incident_id} & period_inc_ids
    unreported_inc_count = len(period_inc_ids - reported_inc_ids)
    kpis = [
        KpiCardData(
            id="reported-cases",
            label="TOTAL REPORTED CASES",
            value=f"{total_reported_cases:,}",
            sublabel=(
                f"Unique reported incident IDs · {len(filt_incs)} total incidents "
                f"({unreported_inc_count} with 0 citizen reports) · "
                f"{len(period_reps)} reports submitted ({verified_period_reps} verified) · "
                f"{total_cands} candidates"
            ),
            tone="green",
        ),
        KpiCardData(
            id="high-priority",
            label="HIGH-PRIORITY UNRESOLVED",
            value=f"{high_prio_unres:,}",
            sublabel=f"Score ≥ {int(HIGH_PRIORITY_THRESHOLD)}/100 requiring inspection",
            tone="amber",
        ),
        KpiCardData(
            id="pending-inspections",
            label="PENDING INSPECTIONS",
            value=f"{pending_insp_count:,}",
            sublabel="PENDING · ASSIGNED · SCHEDULED · IN_PROGRESS",
            tone="blue",
        ),
        KpiCardData(
            id="under-reporting",
            label="UNDER-REPORTING %",
            value=under_rep.display_value,
            sublabel=under_rep.display_sublabel,
            tone="violet",
        ),
    ]

    secondary_stats = [
        SecondaryStatData(id="detected-candidates", label="Detected candidates", value=f"{total_cands:,}", helper="Distinct candidate IDs"),
        SecondaryStatData(id="reports-submitted", label="Reports submitted", value=f"{contribution.reports_submitted:,}", helper="Individual citizen reports"),
        SecondaryStatData(id="reports-verified", label="Reports verified", value=f"{contribution.reports_verified:,}", helper="Verified individual reports"),
        SecondaryStatData(id="field-completed", label="Completed field activities", value=f"{completed_acts:,}", helper="Separate from inspections"),
        SecondaryStatData(id="waste-handled", label="Verified waste handled", value=f"{verified_waste:.1f} kg", helper="Verified completed field-work only"),
    ]

    return OrganisationOverviewResponse(
        synthetic_notice=repo.synthetic_notice,
        data_scope_note=data_scope_note,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        organisation_type="MUNICIPAL_AUTHORITY" if organisation_type == "MUNICIPAL_AUTHORITY" else "NGO",
        assigned_ward_filter=sorted(effective_ward_codes),
        period=period,
        kpis=kpis,
        total_detected_candidates=total_cands,
        total_reported_cases=total_reported_cases,
        high_priority_unresolved=high_prio_unres,
        pending_inspections=pending_insp_count,
        under_reporting=under_rep,
        environmental_impact=env_impact,
        issue_distribution=compute_issue_distribution(filt_cands, filt_incs, filt_insps),
        ranked_high_priority_locations=build_ranked_high_priority_locations(filt_cands, wards_by_code, filt_insps),
        map_items=build_map_items(filt_cands, filt_incs, filt_insps, teams_by_id),
        wards=ward_rows,
        team_performance=team_perf,
        secondary_stats=secondary_stats,
        contribution=contribution,
        thresholds=get_thresholds_meta(),
    )


def get_admin_overview(
    repo: OperationalDataRepository,
    *,
    period: DatePeriod = "last_12_months",
    state_city: str = "all",
    ward_code: str = "all",
    organisation_id: str = "all",
    category: str = "all",
    priority: str = "all",
    status_filter: str = "all",
) -> AdminOverviewResponse:
    """
    Platform-wide overview with consistent filter application across KPIs, map,
    charts, ranked locations, ward health, org performance, and participation aggregates.
    """
    start_iso, end_iso, day_count = get_period_bounds(period)
    all_wards = repo.list_wards()
    all_orgs = repo.list_organisations()
    wards_by_code = {w.code: w for w in all_wards}
    teams_by_id = {t.id: t for t in repo.list_teams()}

    state_filter: str | None = None
    city_filter: str | None = None
    if state_city != "all" and "::" in state_city:
        state_filter, city_filter = state_city.split("::", 1)

    def _geo_match(st: str, ct: str, wc: str, oid: str | None = None) -> bool:
        if state_filter and st != state_filter:
            return False
        if city_filter and ct != city_filter:
            return False
        if ward_code != "all" and wc != ward_code:
            return False
        if oid is not None and organisation_id != "all" and oid != organisation_id:
            return False
        return True

    scoped_wards = [
        w for w in all_wards
        if _geo_match(w.state, w.city, w.code)
        and (
            organisation_id == "all"
            or any(o.id == organisation_id and w.code in o.ward_codes for o in all_orgs)
        )
    ]

    base_cands = [
        c for c in repo.list_candidates()
        if _geo_match(c.state, c.city, c.ward_code, c.organisation_id) and start_iso <= c.detected_date <= end_iso
    ]
    base_incs = [
        i for i in repo.list_incidents()
        if _geo_match(i.state, i.city, i.ward_code, i.organisation_id) and start_iso <= i.date <= end_iso
    ]
    base_reps = [
        r for r in repo.list_reports()
        if _geo_match(r.state, r.city, r.ward_code, r.organisation_id) and start_iso <= r.date <= end_iso
    ]
    base_insps = [
        insp for insp in repo.list_inspections()
        if _geo_match(insp.state, insp.city, insp.ward_code, insp.organisation_id) and start_iso <= insp.created_date <= end_iso
    ]
    base_acts = [
        a for a in repo.list_field_activities()
        if _geo_match(a.state, a.city, a.ward_code, a.organisation_id) and start_iso <= a.date <= end_iso
    ]

    # Apply category / priority / status filters consistently across KPIs, map, charts, and ranked list
    filt_cands = [
        c for c in base_cands
        if (category == "all" or c.category == category)
        and (priority == "all" or c.priority == priority)
        and (status_filter == "all" or c.status == status_filter)
    ]
    filt_incs = [
        i for i in base_incs
        if (category == "all" or i.category == category)
        and (priority == "all" or i.priority == priority)
        and (status_filter == "all" or i.status == status_filter)
    ]
    filt_cand_ids = {c.id for c in filt_cands}
    filt_inc_ids = {i.id for i in filt_incs}
    filt_insps = [
        insp for insp in base_insps
        if (
            (category == "all" and priority == "all" and status_filter == "all")
            or (insp.candidate_id in filt_cand_ids)
            or (insp.incident_id in filt_inc_ids)
        )
    ]
    filt_reps = [r for r in base_reps if category == "all" or r.category == category]

    ward_rows = [
        evaluate_ward_overview(
            ward=w,
            ward_candidates=[c for c in base_cands if c.ward_code == w.code],
            ward_incidents=[i for i in base_incs if i.ward_code == w.code],
            ward_reports=[r for r in base_reps if r.ward_code == w.code],
            ward_inspections=[insp for insp in base_insps if insp.ward_code == w.code],
            ward_activities=[a for a in base_acts if a.ward_code == w.code],
            period_day_count=day_count,
        )
        for w in scoped_wards
    ]

    total_cands = count_distinct_detected_candidates(filt_cands)
    high_prio_unres = count_high_priority_unresolved_candidates(filt_cands)
    pending_insp_count = count_pending_inspections(filt_insps)
    under_rep = compute_under_reporting_summary(ward_rows)

    scoped_orgs = [
        o for o in all_orgs
        if (organisation_id == "all" or o.id == organisation_id)
        and (not state_filter or o.state == state_filter)
        and (not city_filter or o.city == city_filter)
    ]

    org_perf: list[OrganisationPerformanceItem] = []
    for org in scoped_orgs:
        o_cands = [c for c in filt_cands if c.organisation_id == org.id]
        o_incs = [i for i in filt_incs if i.organisation_id == org.id]
        o_reps = [r for r in filt_reps if r.organisation_id == org.id]
        o_insps = [insp for insp in filt_insps if insp.organisation_id == org.id]
        o_acts = [a for a in base_acts if a.organisation_id == org.id]
        resolved = sum(1 for i in o_incs if i.status == "resolved")
        pending_cases = len(o_incs) - resolved
        completed_insp = sum(1 for insp in o_insps if insp.status == "COMPLETED")
        pending_insp_o = count_pending_inspections(o_insps)
        insp_denom = completed_insp + pending_insp_o
        verified_acts = sum(1 for a in o_acts if a.status == "COMPLETED" and a.verified)
        org_perf.append(
            OrganisationPerformanceItem(
                organisation_id=org.id,
                name=org.name,
                org_type=org.org_type,
                city=org.city,
                state=org.state,
                total_candidates=len(o_cands),
                total_incidents=len(o_incs),
                reports_received=len(o_reps),
                cases_resolved=resolved,
                pending_cases=pending_cases,
                resolution_rate_pct=round((resolved / len(o_incs)) * 100) if o_incs else 0,
                completed_inspections=completed_insp,
                pending_inspections=pending_insp_o,
                inspection_completion_rate_pct=round((completed_insp / insp_denom) * 100) if insp_denom else 0,
                verified_field_activities=verified_acts,
                verified_waste_kg=_verified_completed_waste_kg(o_acts),
                total_contributions=len(o_reps) + _completed_activities_count(o_acts),
            )
        )

    # Trend across filtered incidents
    month_buckets: dict[str, dict[str, int]] = defaultdict(lambda: {"unresolved": 0, "resolved": 0})
    for inc in filt_incs:
        m = inc.date[:7]
        if inc.status == "resolved":
            month_buckets[m]["resolved"] += 1
        else:
            month_buckets[m]["unresolved"] += 1
    unresolved_trend = [
        TrendPoint(month=m, unresolved=vals["unresolved"], resolved=vals["resolved"])
        for m, vals in sorted(month_buckets.items())
    ]

    priority_dist = [
        PriorityDistPoint(name="High", value=sum(1 for c in filt_cands if c.priority == "HIGH"), fill="#B42318"),
        PriorityDistPoint(name="Medium", value=sum(1 for c in filt_cands if c.priority == "MEDIUM"), fill="#B54708"),
        PriorityDistPoint(name="Low", value=sum(1 for c in filt_cands if c.priority == "LOW"), fill="#216E39"),
    ]

    # Geo participation distribution respects active filters
    regions = sorted({(w.state, w.city) for w in scoped_wards})
    geo_dist = [
        GeoParticipationPoint(
            region=f"{ct}, {st}",
            reporting=sum(1 for r in filt_reps if r.state == st and r.city == ct),
            field_work=sum(1 for a in base_acts if a.status == "COMPLETED" and a.state == st and a.city == ct),
            verified_waste_kg=_verified_completed_waste_kg([a for a in base_acts if a.state == st and a.city == ct]),
        )
        for st, ct in regions
    ]

    citizen_participation = CitizenParticipationAggregate(
        registered_citizens=repo.registered_citizens_count,
        active_contributors=repo.active_contributors_count,
        reports_submitted=len(filt_reps),
        reports_verified=sum(1 for r in filt_reps if r.verified),
        field_activities_completed=_completed_activities_count(base_acts),
        verified_waste_kg=_verified_completed_waste_kg(base_acts),
        geo_distribution=geo_dist,
    )

    kpis = [
        KpiCardData(
            id="citizens",
            label="REGISTERED CITIZENS",
            value=f"{repo.registered_citizens_count:,}",
            sublabel=f"{repo.active_contributors_count:,} active contributors (demo)",
            tone="green",
        ),
        KpiCardData(
            id="orgs",
            label="REGISTERED ORGANISATIONS",
            value=str(len(scoped_orgs)),
            sublabel="NGOs & Municipal Authorities in scope",
            tone="violet",
        ),
        KpiCardData(
            id="candidates",
            label="TOTAL DETECTED CANDIDATES",
            value=f"{total_cands:,}",
            sublabel="Distinct candidate IDs (not report counts)",
            tone="green",
        ),
        KpiCardData(
            id="high-priority",
            label="HIGH-PRIORITY UNRESOLVED",
            value=f"{high_prio_unres:,}",
            sublabel=f"Score ≥ {int(HIGH_PRIORITY_THRESHOLD)}/100 requiring inspection",
            tone="amber",
        ),
        KpiCardData(
            id="pending-inspections",
            label="PENDING INSPECTIONS",
            value=f"{pending_insp_count:,}",
            sublabel="PENDING · ASSIGNED · SCHEDULED · IN_PROGRESS",
            tone="blue",
        ),
        KpiCardData(
            id="under-reporting",
            label="UNDER-REPORTING %",
            value=under_rep.display_value,
            sublabel=under_rep.display_sublabel,
            tone="violet",
        ),
    ]

    filter_options = FilterOptionsMeta(
        state_cities=[
            FilterOption(value=f"{st}::{ct}", label=f"{ct}, {st}")
            for st, ct in sorted({(w.state, w.city) for w in all_wards})
        ],
        wards=[FilterOption(value=w.code, label=f"{w.code} — {w.name}") for w in all_wards],
        organisations=[FilterOption(value=o.id, label=f"{o.name} ({o.org_type})") for o in all_orgs],
    )

    ai_queue = [
        rec for rec in repo.list_ai_recommendations()
        if _geo_match(rec.state, rec.city, rec.ward_code, rec.organisation_id)
    ]

    return AdminOverviewResponse(
        synthetic_notice=repo.synthetic_notice,
        period=period,
        kpis=kpis,
        total_detected_candidates=total_cands,
        high_priority_unresolved=high_prio_unres,
        pending_inspections=pending_insp_count,
        under_reporting=under_rep,
        issue_distribution=compute_issue_distribution(filt_cands, filt_incs, filt_insps),
        ranked_high_priority_locations=build_ranked_high_priority_locations(filt_cands, wards_by_code, filt_insps),
        map_items=build_map_items(filt_cands, filt_incs, filt_insps, teams_by_id),
        wards=ward_rows,
        organisation_performance=org_perf,
        citizen_participation=citizen_participation,
        unresolved_trend=unresolved_trend,
        priority_distribution=priority_dist,
        ai_review_queue=ai_queue,
        filter_options=filter_options,
        thresholds=get_thresholds_meta(),
    )
