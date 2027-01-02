from fastapi import APIRouter, Depends, Query
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    require_approved_org_member,
    require_citizen,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.map import CitizenWardMapResponse, WardIntelligenceMapResponse
from app.schemas.overview import DatePeriod
from app.services.map_service import (
    get_admin_ward_map,
    get_citizen_ward_map,
    get_organisation_ward_map,
)

router = APIRouter(prefix="/map", tags=["ward-map"])


@router.get(
    "/organisation/{organisation_id}",
    response_model=WardIntelligenceMapResponse,
)
def organisation_ward_map(
    organisation_id: str,
    period: DatePeriod = Query(default="last_12_months"),
    ward_code: str = Query(default="all"),
    category: str = Query(default="all"),
    severity: str = Query(default="all"),
    min_confidence: float = Query(default=0.0, ge=0.0, le=100.0),
    status: str = Query(default="all"),
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """
    Module 2 Ward Intelligence Map scoped strictly to the authenticated
    organisation ID and assigned ward_ids.
    """
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    repo = get_operational_repository()
    return get_organisation_ward_map(
        repo,
        organisation_id=org["id"],
        organisation_name=org["name"],
        assigned_wards=list(mem.get("ward_ids") or []),
        period=period,
        ward_code=ward_code,
        category=category,
        severity=severity,
        min_confidence=min_confidence,
        status_filter=status,
    )


@router.get("/citizen", response_model=CitizenWardMapResponse)
def citizen_ward_map(
    period: DatePeriod = Query(default="last_12_months"),
    ctx: AuthContext = Depends(require_citizen),
):
    """
    Privacy-safe aggregate neighbourhood map strictly for the citizen's personal
    `ward_code` (never substitutes organisation membership wards; omits all
    individual report dots, exact candidate locations, and internal org details).
    """
    repo = get_operational_repository()
    return get_citizen_ward_map(
        repo,
        associated_ward_code=ctx.user.get("ward_code"),
        period=period,
    )


@router.get("/admin", response_model=WardIntelligenceMapResponse)
def admin_ward_map(
    period: DatePeriod = Query(default="last_12_months"),
    state_city: str = Query(default="all"),
    ward_code: str = Query(default="all"),
    organisation_id: str = Query(default="all"),
    category: str = Query(default="all"),
    severity: str = Query(default="all"),
    min_confidence: float = Query(default=0.0, ge=0.0, le=100.0),
    status: str = Query(default="all"),
    _ctx: AuthContext = Depends(require_platform_admin),
):
    """Module 2 platform-wide Ward Intelligence Map restricted to PLATFORM_ADMIN."""
    repo = get_operational_repository()
    return get_admin_ward_map(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
        severity=severity,
        min_confidence=min_confidence,
        status_filter=status,
    )


@router.get("/citizen", response_model=CitizenWardMapResponse)
def citizen_ward_map(
    period: DatePeriod = Query(default="last_12_months"),
    ctx: AuthContext = Depends(require_citizen),
):
    """
    Privacy-safe aggregate neighbourhood map strictly for the citizen's personal
    `ward_code` (never substitutes organisation membership wards; omits all
    individual report dots, exact candidate locations, and internal org details).
    """
    repo = get_operational_repository()
    return get_citizen_ward_map(
        repo,
        associated_ward_code=ctx.user.get("ward_code"),
        period=period,
    )
