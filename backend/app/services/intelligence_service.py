"""
Module 3 — AI Intelligence Centre service.

Reuses Module 2's canonical two-model candidate calculations (`map_service` +
`scoring.calculate_priority`) so Module 2 Map and Module 3 AI Intelligence Centre
never diverge. All outputs are labelled as uncalibrated heuristic demonstration
estimates — zero invented model accuracy or automated enforcement.
"""

from __future__ import annotations

from app.ml.inference import get_model_metadata
from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.intelligence import (
    AiIntelligenceResponse,
    IntelligenceItem,
    IntelligenceSummary,
    ModelPipelineInfo,
)
from app.schemas.map import MapCandidateMarker, WardIntelligenceMapResponse
from app.schemas.overview import DatePeriod
from app.services.map_service import (
    HIGH_GAP_THRESHOLD,
    get_admin_ward_map,
    get_organisation_ward_map,
)

CALIBRATION_NOTICE = (
    "Model A & Model B are locally trained scikit-learn LogisticRegression pipelines "
    "(zero API key required) fitted on synthetic demonstration data. They remain "
    "uncalibrated for real-world deployment — held-out synthetic split metrics verify "
    "pipeline behaviour only and are NOT claimed as verified municipal accuracy."
)

SCALE_NOTE = (
    "Priority Score here uses the canonical SC-4 formula scale (0–10): "
    "P(issue) × [1 − P(report | issue)] × severity_weight. "
    "Module 1 Overview uses a separate 0–100 initial triage index."
)

CANDIDATE_DISCLAIMER = (
    "This recommendation is an inspection candidate signal, not proof of a defect. "
    "Human verification is required before action or escalation."
)


def _to_intelligence_item(c: MapCandidateMarker) -> IntelligenceItem:
    weak_flag = False
    weak_label: str | None = None

    if c.confidence_band == "INSUFFICIENT_DATA":
        weak_flag = True
        weak_label = "Insufficient data — route for verification"
    elif c.confidence_band == "LOW":
        weak_flag = True
        weak_label = "Low confidence — do not escalate automatically"
    elif c.is_stale:
        weak_flag = True
        weak_label = f"Stale evidence ({c.freshness_days}d old) — refresh check"

    if c.confidence_band == "INSUFFICIENT_DATA":
        rec_action = "Schedule exploratory field check to gather baseline observations; do not mark low risk."
    elif c.confidence_band == "LOW":
        rec_action = "Hold from automatic escalation; request human desk review or corroborating observation."
    elif c.priority_band == "HIGH" and c.reporting_gap >= HIGH_GAP_THRESHOLD:
        rec_action = "Queue for priority human inspection in Module 4 (elevated under-reporting risk)."
    elif c.priority_band == "HIGH":
        rec_action = "Assign standard high-priority inspection review in Module 4."
    else:
        rec_action = "Keep in monitored inspection queue; revisit if fresh signals arrive."

    return IntelligenceItem(
        candidate_id=c.candidate_id,
        incident_id=c.incident_id,
        cell_id=c.cell_id,
        ward_code=c.ward_code,
        ward_name=c.ward_name,
        city=c.city,
        state=c.state,
        organisation_id=c.organisation_id,
        title=c.title,
        category=c.category,
        issue_likelihood=c.issue_likelihood,
        reporting_propensity=c.reporting_propensity,
        reporting_gap=c.reporting_gap,
        severity_weight=c.severity_weight,
        severity_level=c.severity_level,
        priority_score=c.priority_score,
        priority_band=c.priority_band,
        confidence_score=c.confidence_score,
        confidence_band=c.confidence_band,
        weak_evidence_flag=weak_flag,
        weak_evidence_label=weak_label,
        detected_date=c.detected_date,
        evidence_freshness=c.evidence_freshness,
        freshness_days=c.freshness_days,
        is_stale=c.is_stale,
        plain_language_reason=c.reason_for_prioritisation,
        recommended_action=rec_action,
        evidence_signals=c.source_signals,
        linked_report_ids=c.linked_report_ids,
        duplicate_count=c.duplicate_count,
        model_source=c.model_source,
        model_a_contributions=c.model_a_contributions,
        model_b_contributions=c.model_b_contributions,
        status=c.status,
        inspection_status=c.inspection_status,
        human_review_required=True,
        disclaimer=CANDIDATE_DISCLAIMER,
    )


def _from_map_response(
    map_resp: WardIntelligenceMapResponse,
    *,
    confidence_band: str = "all",
    weak_only: bool = False,
) -> AiIntelligenceResponse:
    items = [_to_intelligence_item(c) for c in map_resp.candidates]

    if confidence_band != "all":
        items = [it for it in items if it.confidence_band == confidence_band]
    if weak_only:
        items = [it for it in items if it.weak_evidence_flag]

    summary = IntelligenceSummary(
        total_candidates=len(items),
        high_priority_count=sum(1 for it in items if it.priority_band == "HIGH"),
        high_gap_count=sum(1 for it in items if it.reporting_gap >= HIGH_GAP_THRESHOLD),
        insufficient_data_count=sum(1 for it in items if it.confidence_band == "INSUFFICIENT_DATA"),
        low_confidence_count=sum(1 for it in items if it.confidence_band == "LOW"),
        weak_evidence_count=sum(1 for it in items if it.weak_evidence_flag),
        stale_evidence_count=sum(1 for it in items if it.is_stale),
    )

    raw_meta = get_model_metadata()
    model_info = ModelPipelineInfo.model_validate(raw_meta) if raw_meta else None

    return AiIntelligenceResponse(
        scope=map_resp.scope,
        organisation_id=map_resp.organisation_id,
        organisation_name=map_resp.organisation_name,
        data_scope_note=map_resp.data_scope_note,
        synthetic=True,
        synthetic_notice=map_resp.synthetic_notice,
        calibration_notice=CALIBRATION_NOTICE,
        scale_note=SCALE_NOTE,
        formula=map_resp.formula,
        period=map_resp.period,
        summary=summary,
        items=items,
        model_info=model_info,
        filter_options=map_resp.filter_options,
    )


def get_organisation_intelligence(
    repo: OperationalDataRepository,
    *,
    organisation_id: str,
    organisation_name: str,
    assigned_wards: list[str],
    period: DatePeriod = "last_12_months",
    ward_code: str = "all",
    category: str = "all",
    severity: str = "all",
    confidence_band: str = "all",
    weak_only: bool = False,
) -> AiIntelligenceResponse:
    map_resp = get_organisation_ward_map(
        repo,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards,
        period=period,
        ward_code=ward_code,
        category=category,
        severity=severity,
    )
    return _from_map_response(map_resp, confidence_band=confidence_band, weak_only=weak_only)


def get_admin_intelligence(
    repo: OperationalDataRepository,
    *,
    period: DatePeriod = "last_12_months",
    state_city: str = "all",
    ward_code: str = "all",
    organisation_id: str = "all",
    category: str = "all",
    severity: str = "all",
    confidence_band: str = "all",
    weak_only: bool = False,
) -> AiIntelligenceResponse:
    map_resp = get_admin_ward_map(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
        severity=severity,
    )
    return _from_map_response(map_resp, confidence_band=confidence_band, weak_only=weak_only)
