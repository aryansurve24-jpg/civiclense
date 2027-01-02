from fastapi import APIRouter, Depends, HTTPException, status

from app.api.deps import AuthContext, require_citizen
from app.repositories.operational_repo import get_operational_repository
from app.schemas.citizen_actions import (
    CitizenCleanupMission,
    CitizenFieldActivityCreate,
    CitizenFieldActivityLog,
    CitizenReportCreate,
    CitizenReportDraftRequest,
    CitizenReportDraftResponse,
    CitizenSubmittedReport,
    CitizenWorkspaceResponse,
)
from app.services.citizen_action_service import (
    get_citizen_workspace,
    log_citizen_field_activity,
    submit_citizen_report,
    toggle_mission_rsvp,
)
from app.services.citizen_report_extractor import extract_report_draft

router = APIRouter(prefix="/citizen", tags=["citizen-actions"])


@router.post("/reports/extract-draft", response_model=CitizenReportDraftResponse)
def extract_citizen_report_draft(
    payload: CitizenReportDraftRequest,
    _ctx: AuthContext = Depends(require_citizen),
):
    """
    Module 7 — Convert EN/HI/MR speech transcript or free text into an EDITABLE draft.
    Never auto-submits a complaint; requires explicit citizen review and confirmation.
    """
    return extract_report_draft(payload)


@router.get("/workspace", response_model=CitizenWorkspaceResponse)
def citizen_workspace(ctx: AuthContext = Depends(require_citizen)):
    """Personal civic action workspace (strictly scoped to the caller & their ward_code)."""
    repo = get_operational_repository()
    return get_citizen_workspace(
        repo,
        user_id=ctx.user["id"],
        ward_code=ctx.user.get("ward_code"),
    )


@router.post(
    "/reports",
    response_model=CitizenSubmittedReport,
    status_code=status.HTTP_201_CREATED,
)
def create_citizen_report(
    payload: CitizenReportCreate,
    ctx: AuthContext = Depends(require_citizen),
):
    """Submit a civic issue report scoped to the citizen's personal ward (CSRF enforced by auth dependency)."""
    try:
        return submit_citizen_report(
            user_id=ctx.user["id"],
            ward_code=ctx.user.get("ward_code"),
            payload=payload,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/missions/{mission_id}/toggle-rsvp",
    response_model=CitizenCleanupMission,
)
def toggle_mission(
    mission_id: str,
    ctx: AuthContext = Depends(require_citizen),
):
    """Join or leave a ward cleanup drive (CSRF enforced by auth dependency)."""
    repo = get_operational_repository()
    try:
        return toggle_mission_rsvp(
            repo,
            user_id=ctx.user["id"],
            ward_code=ctx.user.get("ward_code"),
            mission_id=mission_id,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post(
    "/field-activities",
    response_model=CitizenFieldActivityLog,
    status_code=status.HTTP_201_CREATED,
)
def create_citizen_field_activity(
    payload: CitizenFieldActivityCreate,
    ctx: AuthContext = Depends(require_citizen),
):
    """Log a completed cleanup, collection, segregation, or awareness activity (PENDING_VERIFICATION)."""
    repo = get_operational_repository()
    try:
        return log_citizen_field_activity(
            repo,
            user_id=ctx.user["id"],
            ward_code=ctx.user.get("ward_code"),
            payload=payload,
        )
    except LookupError as exc:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
