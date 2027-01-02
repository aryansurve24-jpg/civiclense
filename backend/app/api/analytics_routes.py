from fastapi import APIRouter, Depends, Query
from pymongo.database import Database

from app.api.deps import (
    AuthContext,
    require_approved_org_member,
    require_platform_admin,
)
from app.db.mongo import get_mongo_db
from app.repositories.operational_repo import get_operational_repository
from app.schemas.analytics import AnalyticsEvaluationResponse
from app.services.analytics_service import evaluate_equity_and_performance

router = APIRouter(prefix="/analytics", tags=["equity-analytics"])


@router.get(
    "/organisation/{organisation_id}",
    response_model=AnalyticsEvaluationResponse,
)
def organisation_analytics(
    organisation_id: str,
    k: int = Query(default=8, ge=1, le=20),
    ctx: AuthContext = Depends(require_approved_org_member),
    db: Database = Depends(get_mongo_db),
):
    """Module 5 Equity & Performance evaluation scoped to exact approved organisation."""
    verified = require_approved_org_member(
        organisation_id=organisation_id, ctx=ctx, db=db
    )
    assert verified.active_organisation is not None
    repo = get_operational_repository()
    return evaluate_equity_and_performance(
        repo,
        scope="ORGANISATION",
        organisation_id=verified.active_organisation["id"],
        k=k,
    )


@router.get("/admin", response_model=AnalyticsEvaluationResponse)
def admin_analytics(
    k: int = Query(default=8, ge=1, le=20),
    _ctx: AuthContext = Depends(require_platform_admin),
):
    """Module 5 platform-wide Equity & Performance evaluation for PLATFORM_ADMIN."""
    repo = get_operational_repository()
    return evaluate_equity_and_performance(
        repo,
        scope="PLATFORM_ADMIN",
        organisation_id=None,
        k=k,
    )
