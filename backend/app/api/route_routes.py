from fastapi import APIRouter, Depends, HTTPException, Request, status
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    get_client_ip,
    require_approved_org_member,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.routes import (
    RouteApproveRequest,
    RoutePlanRequest,
    RoutePlanResponse,
    RouteReorderRequest,
)
from app.services.audit import record_audit
from app.services.route_service import (
    approve_route_plan,
    build_route_plan,
    get_route_state,
    reorder_team_route,
)

router = APIRouter(prefix="/routes", tags=["route-planner"])


@router.get("/organisation/{organisation_id}", response_model=RoutePlanResponse)
def get_org_route(
    organisation_id: str,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    assert verified.active_organisation is not None and verified.active_membership is not None
    return get_route_state(
        get_operational_repository(),
        scope="ORGANISATION",
        organisation_id=verified.active_organisation["id"],
        organisation_name=verified.active_organisation["name"],
        assigned_wards=list(verified.active_membership.get("ward_ids") or []),
    )


@router.post("/organisation/{organisation_id}/plan", response_model=RoutePlanResponse)
def plan_org_route(
    organisation_id: str,
    payload: RoutePlanRequest,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    assert verified.active_organisation is not None and verified.active_membership is not None
    return build_route_plan(
        get_operational_repository(),
        scope="ORGANISATION",
        organisation_id=verified.active_organisation["id"],
        organisation_name=verified.active_organisation["name"],
        assigned_wards=list(verified.active_membership.get("ward_ids") or []),
        payload=payload,
    )


@router.post("/organisation/{organisation_id}/reorder", response_model=RoutePlanResponse)
def reorder_org_route(
    organisation_id: str,
    payload: RouteReorderRequest,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    assert verified.active_organisation is not None and verified.active_membership is not None
    try:
        return reorder_team_route(
            get_operational_repository(),
            scope="ORGANISATION",
            organisation_id=verified.active_organisation["id"],
            organisation_name=verified.active_organisation["name"],
            assigned_wards=list(verified.active_membership.get("ward_ids") or []),
            team_id=payload.team_id,
            ordered_candidate_ids=payload.ordered_candidate_ids,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/organisation/{organisation_id}/approve", response_model=RoutePlanResponse)
def approve_org_route(
    organisation_id: str,
    payload: RouteApproveRequest,
    request: Request,
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    verified = require_approved_org_member(organisation_id=organisation_id, ctx=ctx, db=db)
    assert verified.active_organisation is not None and verified.active_membership is not None
    try:
        res = approve_route_plan(
            get_operational_repository(),
            scope="ORGANISATION",
            organisation_id=verified.active_organisation["id"],
            organisation_name=verified.active_organisation["name"],
            assigned_wards=list(verified.active_membership.get("ward_ids") or []),
            actor_email=ctx.user["email"],
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    record_audit(
        db,
        action="route.officer_approved",
        target_type="route_plan",
        target_id=verified.active_organisation["id"],
        actor=ctx.user,
        organisation_id=verified.active_organisation["id"],
        details={"total_distance_km": res.total_distance_km, "teams": len(res.team_routes)},
        ip_address=get_client_ip(request),
    )
    return res


@router.get("/admin", response_model=RoutePlanResponse)
def get_admin_route(_ctx: AuthContext = Depends(require_platform_admin)):
    return get_route_state(get_operational_repository(), scope="PLATFORM_ADMIN")


@router.post("/admin/plan", response_model=RoutePlanResponse)
def plan_admin_route(
    payload: RoutePlanRequest,
    _ctx: AuthContext = Depends(require_platform_admin),
):
    return build_route_plan(
        get_operational_repository(),
        scope="PLATFORM_ADMIN",
        organisation_id=None,
        organisation_name=None,
        assigned_wards=[],
        payload=payload,
    )


@router.post("/admin/reorder", response_model=RoutePlanResponse)
def reorder_admin_route(
    payload: RouteReorderRequest,
    _ctx: AuthContext = Depends(require_platform_admin),
):
    try:
        return reorder_team_route(
            get_operational_repository(),
            scope="PLATFORM_ADMIN",
            organisation_id=None,
            organisation_name=None,
            assigned_wards=[],
            team_id=payload.team_id,
            ordered_candidate_ids=payload.ordered_candidate_ids,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc


@router.post("/admin/approve", response_model=RoutePlanResponse)
def approve_admin_route(
    payload: RouteApproveRequest,
    request: Request,
    ctx: AuthContext = Depends(require_platform_admin),
    db: Database = Depends(get_mongo_db),
):
    try:
        res = approve_route_plan(
            get_operational_repository(),
            scope="PLATFORM_ADMIN",
            organisation_id=None,
            organisation_name=None,
            assigned_wards=[],
            actor_email=ctx.user["email"],
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    record_audit(
        db,
        action="route.officer_approved",
        target_type="route_plan",
        target_id="platform",
        actor=ctx.user,
        details={"total_distance_km": res.total_distance_km, "teams": len(res.team_routes)},
        ip_address=get_client_ip(request),
    )
    return res
