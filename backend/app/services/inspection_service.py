"""
Module 4 — Inspection Management service.

Reuses Module 2's canonical ranked candidate list (`map_service`) and layers an
in-memory human-in-the-loop workflow state + append-only history log on top.

Key guarantees:
- Staff assignment & target date can be recorded per candidate.
- Outcomes strictly cover: pending, verified, not_found, duplicate, resolved, deferred.
- Original citizen report IDs are ALWAYS preserved after duplicate clustering.
- Outcome changes are NOT finalized without explicit `human_approved=True`
  (otherwise saved as `proposed_outcome` with `approval_state="PENDING_APPROVAL"`).
- Full append-only `history[]` is retained per candidate.
- Persistence is honestly labelled as an in-memory development workflow store
  (MongoDB auth audit logs are still written when DB is available).
"""

from __future__ import annotations

from datetime import date
from typing import Any

from app.core.security import utc_now
from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.inspection import (
    ApprovalState,
    InspectionHistoryEntry,
    InspectionOutcome,
    InspectionQueueItem,
    InspectionQueueResponse,
    InspectionQueueSummary,
    InspectionTeamOption,
    InspectionWorkflowUpdateRequest,
)
from app.schemas.map import MapCandidateMarker, WardIntelligenceMapResponse
from app.schemas.overview import DatePeriod
from app.services.map_service import get_admin_ward_map, get_organisation_ward_map

PERSISTENCE_NOTICE = (
    "Synthetic operational candidates with in-memory inspection workflow state & "
    "retained history (not yet persisted to MongoDB operational collections). "
    "Human approval is required to finalize any outcome change."
)

# In-memory workflow overlays keyed by candidate_id (cleared via reset_workflow_store in tests).
_workflow_state: dict[str, dict[str, Any]] = {}


def reset_workflow_store() -> None:
    _workflow_state.clear()


def _initial_outcome(status: str) -> InspectionOutcome:
    if status == "verified":
        return "verified"
    if status == "resolved":
        return "resolved"
    if status == "deferred":
        return "deferred"
    return "pending"


def _validate_target_date(raw: str | None) -> str | None:
    if raw is None or raw.strip() == "":
        return None
    cleaned = raw.strip()[:10]
    try:
        date.fromisoformat(cleaned)
    except ValueError as exc:
        raise ValueError("target_date must be a valid YYYY-MM-DD date.") from exc
    return cleaned


def _build_item(
    cand: MapCandidateMarker,
    repo: OperationalDataRepository,
) -> InspectionQueueItem:
    insp = next(
        (i for i in repo.list_inspections() if i.candidate_id == cand.candidate_id),
        None,
    )
    ov = _workflow_state.get(cand.candidate_id)
    base_outcome = _initial_outcome(cand.status)
    base_approval: ApprovalState = "APPROVED" if base_outcome in {"verified", "resolved", "deferred"} else "DRAFT"

    if ov is None:
        initial_history: list[InspectionHistoryEntry] = [
            InspectionHistoryEntry(
                timestamp=f"{cand.detected_date}T09:00:00+00:00",
                actor_email="system:civiclens-seed",
                actor_role="SYSTEM",
                action="candidate_queued",
                previous_outcome="pending",
                new_outcome=base_outcome,
                assigned_staff=None,
                target_date=insp.due_date if insp else None,
                human_approved=base_approval == "APPROVED",
                note="Initial synthetic candidate loaded into inspection queue.",
            )
        ]
        return InspectionQueueItem(
            candidate_id=cand.candidate_id,
            incident_id=cand.incident_id,
            inspection_id=insp.id if insp else None,
            cell_id=cand.cell_id,
            ward_code=cand.ward_code,
            ward_name=cand.ward_name,
            city=cand.city,
            state=cand.state,
            organisation_id=cand.organisation_id,
            title=cand.title,
            category=cand.category,
            priority_score=cand.priority_score,
            priority_band=cand.priority_band,
            severity_level=cand.severity_level,
            confidence_score=cand.confidence_score,
            confidence_band=cand.confidence_band,
            evidence_freshness=cand.evidence_freshness,
            freshness_days=cand.freshness_days,
            is_stale=cand.is_stale,
            evidence_summary=cand.evidence_summary,
            plain_language_reason=cand.reason_for_prioritisation,
            source_signals=cand.source_signals,
            linked_report_ids=cand.linked_report_ids,
            duplicate_count=cand.duplicate_count,
            outcome=base_outcome,
            proposed_outcome=None,
            approval_state=base_approval,
            assigned_team_id=insp.assigned_team_id if insp else None,
            assigned_staff=None,
            target_date=insp.due_date if insp else None,
            last_updated_at=f"{cand.detected_date}T09:00:00+00:00",
            last_updated_by="system:civiclens-seed",
            latest_note=None,
            history=initial_history,
        )

    return InspectionQueueItem(
        candidate_id=cand.candidate_id,
        incident_id=cand.incident_id,
        inspection_id=insp.id if insp else None,
        cell_id=cand.cell_id,
        ward_code=cand.ward_code,
        ward_name=cand.ward_name,
        city=cand.city,
        state=cand.state,
        organisation_id=cand.organisation_id,
        title=cand.title,
        category=cand.category,
        priority_score=cand.priority_score,
        priority_band=cand.priority_band,
        severity_level=cand.severity_level,
        confidence_score=cand.confidence_score,
        confidence_band=cand.confidence_band,
        evidence_freshness=cand.evidence_freshness,
        freshness_days=cand.freshness_days,
        is_stale=cand.is_stale,
        evidence_summary=cand.evidence_summary,
        plain_language_reason=cand.reason_for_prioritisation,
        source_signals=cand.source_signals,
        linked_report_ids=cand.linked_report_ids,
        duplicate_count=cand.duplicate_count,
        outcome=ov["outcome"],
        proposed_outcome=ov.get("proposed_outcome"),
        approval_state=ov["approval_state"],
        assigned_team_id=ov.get("assigned_team_id"),
        assigned_staff=ov.get("assigned_staff"),
        target_date=ov.get("target_date"),
        last_updated_at=ov.get("last_updated_at"),
        last_updated_by=ov.get("last_updated_by"),
        latest_note=ov.get("latest_note"),
        history=list(ov["history"]),
    )


def _from_map_response(
    map_resp: WardIntelligenceMapResponse,
    repo: OperationalDataRepository,
    *,
    team_filter_org_id: str | None,
    outcome_filter: str = "all",
    approval_filter: str = "all",
) -> InspectionQueueResponse:
    items = [_build_item(c, repo) for c in map_resp.candidates]

    if outcome_filter != "all":
        items = [it for it in items if it.outcome == outcome_filter or it.proposed_outcome == outcome_filter]
    if approval_filter != "all":
        items = [it for it in items if it.approval_state == approval_filter]

    summary = InspectionQueueSummary(
        total_candidates=len(items),
        pending_count=sum(1 for it in items if it.outcome == "pending"),
        pending_approval_count=sum(1 for it in items if it.approval_state == "PENDING_APPROVAL"),
        verified_count=sum(1 for it in items if it.outcome == "verified"),
        not_found_count=sum(1 for it in items if it.outcome == "not_found"),
        duplicate_count=sum(1 for it in items if it.outcome == "duplicate"),
        resolved_count=sum(1 for it in items if it.outcome == "resolved"),
        deferred_count=sum(1 for it in items if it.outcome == "deferred"),
    )

    teams = [
        InspectionTeamOption(
            id=t.id,
            team_name=t.team_name,
            role=t.role,
            assigned_wards=list(t.assigned_wards),
        )
        for t in repo.list_teams()
        if team_filter_org_id is None or t.organisation_id == team_filter_org_id
    ]

    return InspectionQueueResponse(
        scope=map_resp.scope,
        organisation_id=map_resp.organisation_id,
        organisation_name=map_resp.organisation_name,
        data_scope_note=map_resp.data_scope_note,
        synthetic=True,
        persistence_notice=PERSISTENCE_NOTICE,
        period=map_resp.period,
        summary=summary,
        items=items,
        teams=teams,
        filter_options=map_resp.filter_options,
    )


def get_organisation_inspections(
    repo: OperationalDataRepository,
    *,
    organisation_id: str,
    organisation_name: str,
    assigned_wards: list[str],
    period: DatePeriod = "last_12_months",
    ward_code: str = "all",
    category: str = "all",
    outcome_filter: str = "all",
    approval_filter: str = "all",
) -> InspectionQueueResponse:
    map_resp = get_organisation_ward_map(
        repo,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards,
        period=period,
        ward_code=ward_code,
        category=category,
    )
    return _from_map_response(
        map_resp,
        repo,
        team_filter_org_id=organisation_id,
        outcome_filter=outcome_filter,
        approval_filter=approval_filter,
    )


def get_admin_inspections(
    repo: OperationalDataRepository,
    *,
    period: DatePeriod = "last_12_months",
    state_city: str = "all",
    ward_code: str = "all",
    organisation_id: str = "all",
    category: str = "all",
    outcome_filter: str = "all",
    approval_filter: str = "all",
) -> InspectionQueueResponse:
    map_resp = get_admin_ward_map(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
    )
    return _from_map_response(
        map_resp,
        repo,
        team_filter_org_id=None if organisation_id == "all" else organisation_id,
        outcome_filter=outcome_filter,
        approval_filter=approval_filter,
    )


def apply_inspection_update(
    repo: OperationalDataRepository,
    *,
    candidate: MapCandidateMarker,
    payload: InspectionWorkflowUpdateRequest,
    actor_email: str,
    actor_role: str,
) -> InspectionQueueItem:
    """
    Applies a human-in-the-loop assignment / outcome update while preserving
    all original report IDs and appending to immutable history.
    """
    target_date = _validate_target_date(payload.target_date)
    current = _build_item(candidate, repo)
    now_iso = utc_now().isoformat()

    next_team = payload.assigned_team_id if payload.assigned_team_id is not None else current.assigned_team_id
    next_staff = payload.assigned_staff.strip() if payload.assigned_staff is not None else current.assigned_staff
    if next_staff == "":
        next_staff = None
    next_target = target_date if payload.target_date is not None else current.target_date
    clean_note = payload.note.strip() if payload.note else None

    prev_outcome = current.outcome
    next_outcome = current.outcome
    proposed_outcome = current.proposed_outcome
    approval_state: ApprovalState = current.approval_state
    action = "assignment_updated"

    if payload.outcome is not None:
        if payload.human_approved:
            next_outcome = payload.outcome
            proposed_outcome = None
            approval_state = "APPROVED"
            action = "outcome_approved"
        else:
            # Never finalize an outcome without explicit human approval
            proposed_outcome = payload.outcome
            approval_state = "PENDING_APPROVAL"
            action = "outcome_proposed"
    elif payload.human_approved and current.proposed_outcome is not None:
        next_outcome = current.proposed_outcome
        proposed_outcome = None
        approval_state = "APPROVED"
        action = "proposed_outcome_approved"

    entry = InspectionHistoryEntry(
        timestamp=now_iso,
        actor_email=actor_email,
        actor_role=actor_role,
        action=action,
        previous_outcome=prev_outcome,
        new_outcome=next_outcome if payload.human_approved else (payload.outcome or prev_outcome),
        assigned_staff=next_staff,
        target_date=next_target,
        human_approved=payload.human_approved,
        note=clean_note,
    )

    new_history = list(current.history) + [entry]
    _workflow_state[candidate.candidate_id] = {
        "outcome": next_outcome,
        "proposed_outcome": proposed_outcome,
        "approval_state": approval_state,
        "assigned_team_id": next_team,
        "assigned_staff": next_staff,
        "target_date": next_target,
        "last_updated_at": now_iso,
        "last_updated_by": actor_email,
        "latest_note": clean_note or current.latest_note,
        "history": new_history,
    }

    return _build_item(candidate, repo)
