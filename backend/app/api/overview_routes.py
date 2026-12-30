from fastapi import APIRouter, Depends, Query
from pymongo import ASCENDING
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    require_approved_org_member,
    require_citizen,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.overview import (
    AdminOverviewResponse,
    CitizenOverviewResponse,
    ContributionFilter,
    DatePeriod,
    OrganisationOverviewResponse,
)
from app.services.overview_service import (
    get_admin_overview,
    get_citizen_overview,
    get_organisation_overview,
)

router = APIRouter(tags=["overview"])


@router.get("/wards")
def list_supported_wards(db: Database = Depends(get_mongo_db)):
    """Returns supported wards from MongoDB so citizens can choose a validated ward code."""
    rows = list(db["wards"].find().sort("code", ASCENDING))
    return {
        "items": [
            {
                "id": w["id"],
                "code": w["code"],
                "name": w["name"],
                "city": w.get("city"),
                "state": w.get("state"),
            }
            for w in rows
        ]
    }


@router.get("/overview/citizen", response_model=CitizenOverviewResponse)
def citizen_overview(
    period: DatePeriod = Query(default="last_12_months"),
    contribution_type: ContributionFilter = Query(default="all"),
    ctx: AuthContext = Depends(require_citizen),
):
    """
    Personal civic participation + read-only aggregate overview for the citizen's
    personal `ward_code` ONLY (never substitutes an organisation membership's wards).
    """
    repo = get_operational_repository()
    return get_citizen_overview(
        repo,
        period=period,
        contribution_type=contribution_type,
        associated_ward_code=ctx.user.get("ward_code"),
    )


@router.get(
    "/overview/organisation/{organisation_id}",
    response_model=OrganisationOverviewResponse,
)
def organisation_overview(
    organisation_id: str,
    period: DatePeriod = Query(default="last_12_months"),
    contribution_type: ContributionFilter = Query(default="all"),
    ward_code: str = Query(default="all"),
    category: str = Query(default="all"),
    priority: str = Query(default="all"),
    status: str = Query(default="all"),
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """
    Scoped operational overview for an approved NGO or Municipal Authority member.
    Enforces exact organisation_id membership and assigned ward_ids on the server.
    """
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    assert verified.active_membership is not None
    org = verified.active_organisation
    mem = verified.active_membership
    repo = get_operational_repository()
    return get_organisation_overview(
        repo,
        organisation_id=org["id"],
        organisation_name=org["name"],
        organisation_type=org["org_type"],
        assigned_wards=list(mem.get("ward_ids") or []),
        period=period,
        contribution_type=contribution_type,
        ward_code=ward_code,
        category=category,
        priority=priority,
        status_filter=status,
    )


@router.get("/overview/admin", response_model=AdminOverviewResponse)
def admin_overview(
    period: DatePeriod = Query(default="last_12_months"),
    state_city: str = Query(default="all"),
    ward_code: str = Query(default="all"),
    organisation_id: str = Query(default="all"),
    category: str = Query(default="all"),
    priority: str = Query(default="all"),
    status: str = Query(default="all"),
    _ctx: AuthContext = Depends(require_platform_admin),
):
    """Platform-wide intelligence overview restricted to PLATFORM_ADMIN."""
    repo = get_operational_repository()
    return get_admin_overview(
        repo,
        period=period,
        state_city=state_city,
        ward_code=ward_code,
        organisation_id=organisation_id,
        category=category,
        priority=priority,
        status_filter=status,
    )
