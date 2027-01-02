from fastapi import APIRouter, Depends, Query
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    require_approved_org_member,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.intelligence import AiIntelligenceResponse
from app.schemas.overview import DatePeriod
from app.services.intelligence_service import (
    get_admin_intelligence,
    get_organisation_intelligence,
)

router = APIRouter(prefix="/intelligence", tags=["ai-intelligence"])


@router.get(
    "/organisation/{organisation_id}",
    response_model=AiIntelligenceResponse,
)
def organisation_intelligence(
    organisation_id: str,
    period: DatePeriod = Query(default="last_12_months"),
    ward_code: str = Query(default="all"),
    category: str = Query(default="all"),
    severity: str = Query(default="all"),
    confidence_band: str = Query(default="all"),
    weak_only: bool = Query(default=False),
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """Module 3 AI Intelligence Centre scoped to exact organisation_id and assigned wards."""
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    repo = get_operational_repository()
    return get_organisation_intelligence(
        repo,
        organisation_id=org["id"],
        organisation_name=org["name"],
        assigned_wards=list(mem.get("ward_ids") or []),
        period=period,
        ward_code=ward_code,
        category=category,
        severity=severity,
        confidence_band=confidence_band,
        weak_only=weak_only,
    )


@router.get("/admin", response_model=AiIntelligenceResponse)
def admin_intelligence(
    period: DatePeriod = Query(default="last_12_months"),
    state_city: str = Query(default="all"),
    ward_code: str = Query(default="all"),
    organisation_id: str = Query(default="all"),
    category: str = Query(default="all"),
    severity: str = Query(default="all"),
    confidence_band: str = Query(default="all"),
    weak_only: bool = Query(default=False),
    _ctx: AuthContext = Depends(require_platform_admin),
):
    """Module 3 platform-wide AI Intelligence Centre restricted to PLATFORM_ADMIN."""
    repo = get_operational_repository()
    return get_admin_intelligence(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
        severity=severity,
        confidence_band=confidence_band,
        weak_only=weak_only,
    )
