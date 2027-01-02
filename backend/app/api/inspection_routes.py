from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    get_client_ip,
    require_approved_org_member,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.inspection import (
    InspectionQueueItem,
    InspectionQueueResponse,
    InspectionWorkflowUpdateRequest,
)
from app.schemas.overview import DatePeriod
from app.services.audit import record_audit
from app.services.inspection_service import (
    apply_inspection_update,
    get_admin_inspections,
    get_organisation_inspections,
)
from app.services.map_service import get_admin_ward_map, get_organisation_ward_map

router = APIRouter(prefix="/inspections", tags=["inspections"])


@router.get(
    "/organisation/{organisation_id}",
    response_model=InspectionQueueResponse,
)
def organisation_inspections(
    organisation_id: str,
    period: DatePeriod = Query(default="last_12_months"),
    ward_code: str = Query(default="all"),
    category: str = Query(default="all"),
    outcome: str = Query(default="all"),
    approval_state: str = Query(default="all"),
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """Module 4 Inspection Queue scoped strictly to exact organisation_id & assigned wards."""
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    repo = get_operational_repository()
    return get_organisation_inspections(
        repo,
        organisation_id=org["id"],
        organisation_name=org["name"],
        assigned_wards=list(mem.get("ward_ids") or []),
        period=period,
        ward_code=ward_code,
        category=category,
        outcome_filter=outcome,
        approval_filter=approval_state,
    )


@router.patch(
    "/organisation/{organisation_id}/{candidate_id}",
    response_model=InspectionQueueItem,
)
def update_organisation_inspection(
    organisation_id: str,
    candidate_id: str,
    payload: InspectionWorkflowUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """Assign staff/target date or propose/approve an inspection outcome within org scope."""
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    repo = get_operational_repository()

    scoped_map = get_organisation_ward_map(
        repo,
        organisation_id=org["id"],
        organisation_name=org["name"],
        assigned_wards=list(mem.get("ward_ids") or []),
    )
    candidate = next((c for c in scoped_map.candidates if c.candidate_id == candidate_id), None)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate not found within your organisation's authorised ward scope.",
        )

    try:
        updated = apply_inspection_update(
            repo,
            candidate=candidate,
            payload=payload,
            actor_email=ctx.user["email"],
            actor_role=mem["member_role"],
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    record_audit(
        db,
        action="inspection.workflow_updated",
        target_type="inspection_candidate",
        target_id=candidate_id,
        actor=ctx.user,
        organisation_id=org["id"],
        details={
            "outcome": updated.outcome,
            "proposed_outcome": updated.proposed_outcome,
            "approval_state": updated.approval_state,
            "assigned_staff": updated.assigned_staff,
            "target_date": updated.target_date,
        },
        ip_address=get_client_ip(request),
    )
    return updated


@router.get("/admin", response_model=InspectionQueueResponse)
def admin_inspections(
    period: DatePeriod = Query(default="last_12_months"),
    state_city: str = Query(default="all"),
    ward_code: str = Query(default="all"),
    organisation_id: str = Query(default="all"),
    category: str = Query(default="all"),
    outcome: str = Query(default="all"),
    approval_state: str = Query(default="all"),
    _ctx: AuthContext = Depends(require_platform_admin),
):
    """Module 4 platform-wide Inspection Management queue restricted to PLATFORM_ADMIN."""
    repo = get_operational_repository()
    return get_admin_inspections(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
        outcome_filter=outcome,
        approval_filter=approval_state,
    )


@router.patch("/admin/{candidate_id}", response_model=InspectionQueueItem)
def update_admin_inspection(
    candidate_id: str,
    payload: InspectionWorkflowUpdateRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    repo = get_operational_repository()
    full_map = get_admin_ward_map(repo)
    candidate = next((c for c in full_map.candidates if c.candidate_id == candidate_id), None)
    if candidate is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Candidate not found.",
        )

    try:
        updated = apply_inspection_update(
            repo,
            candidate=candidate,
            payload=payload,
            actor_email=ctx.user["email"],
            actor_role="PLATFORM_ADMIN",
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    record_audit(
        db,
        action="inspection.workflow_updated",
        target_type="inspection_candidate",
        target_id=candidate_id,
        actor=ctx.user,
        organisation_id=candidate.organisation_id,
        details={
            "outcome": updated.outcome,
            "proposed_outcome": updated.proposed_outcome,
            "approval_state": updated.approval_state,
            "assigned_staff": updated.assigned_staff,
            "target_date": updated.target_date,
        },
        ip_address=get_client_ip(request),
    )
    return updated
