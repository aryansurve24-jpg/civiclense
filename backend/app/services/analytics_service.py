"""
Module 5 — Equity & Performance Analytics service.

Compares the Reports-Only Baseline against CIVICLENS on the EXACT SAME
held-out synthetic ward ground-truth table (20 simulated cells/issues across
two aggregate zones: Higher-Reporting Zone vs. Lower-Reporting Zone).

No performance claims are invented: Precision@K, Recall@K, coverage gain,
unreported-issue recall, and zone recall disparity are computed deterministically
via `scoring.calculate_priority` and the baseline report-count/recency sort.
Duplicate workload reduction is measured directly from `SyntheticOperationalRepository`.
Route efficiency is honestly marked as NOT_MEASURED_YET until optional Module 6.
"""

from __future__ import annotations

from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.analytics import (
    AnalyticsEvaluationResponse,
    DuplicateEfficiencyMetrics,
    EvaluationCandidateRow,
    KCurvePoint,
    RankingMethodMetrics,
    ZoneEquityRow,
    ZoneGroup,
)
from app.services.scoring import calculate_priority

AVAILABLE_K: list[int] = [3, 5, 8, 10, 12]

BENCHMARK_NOTICE = (
    "Controlled held-out synthetic ward ground truth (20 evaluation locations across "
    "aggregate reporting zones — zero resident attributes). All Precision@K, Recall@K, "
    "coverage gain, and equity-gap values are measured deterministically on this "
    "simulated benchmark, NOT claimed as real-world municipal accuracy."
)

# Controlled held-out synthetic ground truth:
# (issue_id, title, zone_group, category, is_true_issue, report_count, recency_days, issue_likelihood, reporting_propensity, severity_weight)
_HELDOUT_GROUND_TRUTH: list[tuple[str, str, ZoneGroup, str, bool, int, int, float, float, float]] = [
    # Higher-Reporting Zone (more digital complaints, incl. some noisy/false-positive spikes)
    ("GT-01", "Market bin overflow cluster", "HIGHER_REPORTING_ZONE", "Waste and sanitation", True, 9, 1, 0.92, 0.50, 9.2),
    ("GT-02", "Noisy duplicate complaint — already cleared", "HIGHER_REPORTING_ZONE", "Waste and sanitation", False, 8, 2, 0.28, 0.86, 4.0),
    ("GT-03", "Main road pothole & safety hazard", "HIGHER_REPORTING_ZONE", "Roads and walkability", True, 7, 2, 0.88, 0.52, 9.0),
    ("GT-04", "Routine bin delay (minor, false alarm)", "HIGHER_REPORTING_ZONE", "Waste and sanitation", False, 6, 3, 0.25, 0.84, 3.5),
    ("GT-05", "Plaza streetlight flickering", "HIGHER_REPORTING_ZONE", "Streetlights", True, 5, 4, 0.71, 0.74, 5.5),
    ("GT-06", "Over-reported curb paint complaint", "HIGHER_REPORTING_ZONE", "Roads and walkability", False, 5, 1, 0.22, 0.88, 3.0),
    ("GT-07", "Plaza drain grating silt", "HIGHER_REPORTING_ZONE", "Drainage", True, 4, 5, 0.84, 0.54, 8.8),
    ("GT-08", "False-positive rubble shadow", "HIGHER_REPORTING_ZONE", "Waste and sanitation", False, 4, 2, 0.30, 0.80, 4.0),
    ("GT-09", "Corner footpath slab crack", "HIGHER_REPORTING_ZONE", "Roads and walkability", True, 3, 6, 0.69, 0.70, 6.0),
    ("GT-10", "Repeated park light aesthetic ticket", "HIGHER_REPORTING_ZONE", "Streetlights", False, 3, 4, 0.26, 0.79, 3.5),
    # Lower-Reporting Zone (fewer digital complaints, hidden true civic issues!)
    ("GT-11", "Unreported stormwater culvert blockage", "LOWER_REPORTING_ZONE", "Drainage", True, 0, 12, 0.91, 0.16, 8.8),
    ("GT-12", "Unreported illegal dumping strip", "LOWER_REPORTING_ZONE", "Waste and sanitation", True, 0, 10, 0.86, 0.18, 7.8),
    ("GT-13", "Unreported dark pedestrian alley", "LOWER_REPORTING_ZONE", "Streetlights", True, 0, 9, 0.80, 0.20, 7.2),
    ("GT-14", "Low-report drainage waterlogging risk", "LOWER_REPORTING_ZONE", "Drainage", True, 1, 8, 0.87, 0.22, 8.5),
    ("GT-15", "Unreported kerb collapse near bus bay", "LOWER_REPORTING_ZONE", "Roads and walkability", True, 0, 14, 0.83, 0.19, 8.0),
    ("GT-16", "Low-report missed collection lane", "LOWER_REPORTING_ZONE", "Waste and sanitation", True, 1, 7, 0.74, 0.32, 6.5),
    ("GT-17", "Unreported broken footbridge lamp", "LOWER_REPORTING_ZONE", "Streetlights", True, 0, 15, 0.68, 0.34, 6.0),
    ("GT-18", "Low-report canal edge obstruction", "LOWER_REPORTING_ZONE", "Drainage", True, 2, 11, 0.72, 0.38, 6.4),
    ("GT-19", "Ambiguous shadow (unverified false flag)", "LOWER_REPORTING_ZONE", "Waste and sanitation", False, 0, 16, 0.76, 0.24, 7.2),
    ("GT-20", "Low-priority minor lane crack", "LOWER_REPORTING_ZONE", "Roads and walkability", True, 1, 18, 0.55, 0.34, 4.5),
]

_ZONE_LABELS: dict[ZoneGroup, str] = {
    "HIGHER_REPORTING_ZONE": "Higher-Reporting Zone",
    "LOWER_REPORTING_ZONE": "Lower-Reporting Zone",
}


def _compute_method_metrics(
    method: str,
    ranked_rows: list[dict],
    k: int,
) -> RankingMethodMetrics:
    top_k = ranked_rows[:k]
    total_true = sum(1 for r in ranked_rows if r["is_true_issue"])
    total_unrep_true = sum(1 for r in ranked_rows if r["is_true_issue"] and not r["reported_flag"])

    found_true = sum(1 for r in top_k if r["is_true_issue"])
    found_unrep_true = sum(1 for r in top_k if r["is_true_issue"] and not r["reported_flag"])

    precision = round(found_true / k, 4) if k > 0 else 0.0
    recall = round(found_true / total_true, 4) if total_true > 0 else 0.0
    coverage = round(recall * 100.0, 1)

    return RankingMethodMetrics(
        method="REPORTS_ONLY_BASELINE" if method == "baseline" else "CIVICLENS",
        k=k,
        true_issues_found=found_true,
        total_true_issues=total_true,
        precision_at_k=precision,
        recall_at_k=recall,
        coverage_pct=coverage,
        unreported_true_found=found_unrep_true,
        total_unreported_true=total_unrep_true,
    )


def _measure_duplicate_efficiency(
    repo: OperationalDataRepository,
    organisation_id: str | None,
) -> DuplicateEfficiencyMetrics:
    incidents = [
        i
        for i in repo.list_incidents()
        if organisation_id is None or i.organisation_id == organisation_id
    ]
    linked_total = sum(len(i.citizen_report_ids) for i in incidents)
    clustered_cases = sum(1 for i in incidents if len(i.citizen_report_ids) > 0)
    collapsed = max(0, linked_total - clustered_cases)
    reduction_pct = round((collapsed / linked_total) * 100.0, 1) if linked_total > 0 else 0.0
    scope_label = f"Organisation {organisation_id}" if organisation_id else "Platform-wide synthetic repository"

    return DuplicateEfficiencyMetrics(
        source_scope=scope_label,
        total_raw_reports_linked=linked_total,
        unique_clustered_cases=clustered_cases,
        duplicates_collapsed=collapsed,
        reduction_pct=reduction_pct,
        route_efficiency_note=(
            "Route distance/time efficiency is not measured yet — requires optional "
            "Module 6 (Route Planner) with approved stop sequences."
        ),
    )


def evaluate_equity_and_performance(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None = None,
    k: int = 8,
) -> AnalyticsEvaluationResponse:
    clamped_k = max(1, min(len(_HELDOUT_GROUND_TRUTH), k))

    enriched: list[dict] = []
    for (
        issue_id,
        title,
        zone_group,
        category,
        is_true_issue,
        report_count,
        recency_days,
        issue_likelihood,
        reporting_propensity,
        severity_weight,
    ) in _HELDOUT_GROUND_TRUTH:
        scored = calculate_priority(
            issue_likelihood=issue_likelihood,
            reporting_propensity=reporting_propensity,
            severity_weight=severity_weight,
        )
        enriched.append(
            {
                "issue_id": issue_id,
                "title": title,
                "zone_group": zone_group,
                "zone_label": _ZONE_LABELS[zone_group],
                "category": category,
                "is_true_issue": is_true_issue,
                "reported_flag": report_count > 0,
                "report_count": report_count,
                "recency_days": recency_days,
                "issue_likelihood": issue_likelihood,
                "reporting_propensity": reporting_propensity,
                "reporting_gap": scored["reporting_gap"],
                "severity_weight": severity_weight,
                "civiclens_priority": scored["priority_score"],
            }
        )

    # Reports-Only Baseline: sort by raw complaint count descending, then recency ascending
    baseline_sorted = sorted(
        enriched, key=lambda r: (-r["report_count"], r["recency_days"], r["issue_id"])
    )
    baseline_ranks = {r["issue_id"]: idx for idx, r in enumerate(baseline_sorted, start=1)}

    # CIVICLENS: sort by canonical priority score descending
    civiclens_sorted = sorted(
        enriched, key=lambda r: (-r["civiclens_priority"], r["issue_id"])
    )
    civiclens_ranks = {r["issue_id"]: idx for idx, r in enumerate(civiclens_sorted, start=1)}

    baseline_metrics = _compute_method_metrics("baseline", baseline_sorted, clamped_k)
    civiclens_metrics = _compute_method_metrics("civiclens", civiclens_sorted, clamped_k)

    # Zone equity disparity (aggregate zones only — never resident attributes!)
    zone_equity: list[ZoneEquityRow] = []
    for zg in ("HIGHER_REPORTING_ZONE", "LOWER_REPORTING_ZONE"):
        z_true = [r for r in enriched if r["zone_group"] == zg and r["is_true_issue"]]
        b_found = sum(1 for r in z_true if baseline_ranks[r["issue_id"]] <= clamped_k)
        c_found = sum(1 for r in z_true if civiclens_ranks[r["issue_id"]] <= clamped_k)
        b_rec = round(b_found / len(z_true), 4) if z_true else 0.0
        c_rec = round(c_found / len(z_true), 4) if z_true else 0.0
        zone_equity.append(
            ZoneEquityRow(
                zone_group=zg,
                zone_label=_ZONE_LABELS[zg],
                total_true_issues=len(z_true),
                baseline_found=b_found,
                civiclens_found=c_found,
                baseline_recall_at_k=b_rec,
                civiclens_recall_at_k=c_rec,
                recall_gain=round(c_rec - b_rec, 4),
            )
        )

    b_gap = round(
        max(z.baseline_recall_at_k for z in zone_equity)
        - min(z.baseline_recall_at_k for z in zone_equity),
        4,
    )
    c_gap = round(
        max(z.civiclens_recall_at_k for z in zone_equity)
        - min(z.civiclens_recall_at_k for z in zone_equity),
        4,
    )

    k_curve: list[KCurvePoint] = []
    for kv in AVAILABLE_K:
        bm = _compute_method_metrics("baseline", baseline_sorted, kv)
        cm = _compute_method_metrics("civiclens", civiclens_sorted, kv)
        k_curve.append(
            KCurvePoint(
                k=kv,
                baseline_recall=round(bm.recall_at_k * 100.0, 1),
                civiclens_recall=round(cm.recall_at_k * 100.0, 1),
                baseline_precision=round(bm.precision_at_k * 100.0, 1),
                civiclens_precision=round(cm.precision_at_k * 100.0, 1),
            )
        )

    rows = [
        EvaluationCandidateRow(
            issue_id=r["issue_id"],
            title=r["title"],
            zone_group=r["zone_group"],
            zone_label=r["zone_label"],
            category=r["category"],
            is_true_issue=r["is_true_issue"],
            reported_flag=r["reported_flag"],
            report_count=r["report_count"],
            recency_days=r["recency_days"],
            issue_likelihood=r["issue_likelihood"],
            reporting_propensity=r["reporting_propensity"],
            reporting_gap=r["reporting_gap"],
            severity_weight=r["severity_weight"],
            civiclens_priority=r["civiclens_priority"],
            baseline_rank=baseline_ranks[r["issue_id"]],
            civiclens_rank=civiclens_ranks[r["issue_id"]],
            in_baseline_top_k=baseline_ranks[r["issue_id"]] <= clamped_k,
            in_civiclens_top_k=civiclens_ranks[r["issue_id"]] <= clamped_k,
        )
        for r in civiclens_sorted
    ]

    return AnalyticsEvaluationResponse(
        scope="ORGANISATION" if scope == "ORGANISATION" else "PLATFORM_ADMIN",
        organisation_id=organisation_id,
        k=clamped_k,
        available_k=list(AVAILABLE_K),
        synthetic=True,
        benchmark_notice=BENCHMARK_NOTICE,
        baseline=baseline_metrics,
        civiclens=civiclens_metrics,
        coverage_gain_pct_pts=round(civiclens_metrics.coverage_pct - baseline_metrics.coverage_pct, 1),
        precision_delta=round(civiclens_metrics.precision_at_k - baseline_metrics.precision_at_k, 4),
        recall_delta=round(civiclens_metrics.recall_at_k - baseline_metrics.recall_at_k, 4),
        baseline_equity_gap=b_gap,
        civiclens_equity_gap=c_gap,
        equity_gap_reduction=round(b_gap - c_gap, 4),
        zone_equity=zone_equity,
        k_curve=k_curve,
        duplicate_efficiency=_measure_duplicate_efficiency(repo, organisation_id),
        rows=rows,
    )
