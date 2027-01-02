from fastapi.testclient import TestClient

from app.core.rate_limit import rate_limiter
from app.core.security import hash_password, utc_now
from app.db.init_db import seed_default_wards
from app.db.mongo import get_mongo_db, new_id
from app.main import app
from app.repositories.operational_repo import get_operational_repository
from app.services.analytics_service import evaluate_equity_and_performance
from tests.test_module1_overview import _FakeMongoDB


def test_module5_same_ground_truth_and_metrics_math():
    repo = get_operational_repository()
    ev = evaluate_equity_and_performance(repo, scope="PLATFORM_ADMIN", k=8)

    assert ev.synthetic is True
    assert ev.baseline.total_true_issues == ev.civiclens.total_true_issues == 14
    assert ev.baseline.total_unreported_true == ev.civiclens.total_unreported_true == 5
    assert len(ev.rows) == 20

    # Exact Precision@K / Recall@K / Coverage / Equity Gap math
    assert ev.baseline.precision_at_k == round(ev.baseline.true_issues_found / 8, 4)
    assert ev.civiclens.precision_at_k == round(ev.civiclens.true_issues_found / 8, 4)
    assert ev.baseline.recall_at_k == round(ev.baseline.true_issues_found / 14, 4)
    assert ev.civiclens.recall_at_k == round(ev.civiclens.true_issues_found / 14, 4)
    assert ev.coverage_gain_pct_pts == round(ev.civiclens.coverage_pct - ev.baseline.coverage_pct, 1)

    # CIVICLENS finds hidden unreported issues that raw report counts miss
    assert ev.civiclens.unreported_true_found > ev.baseline.unreported_true_found
    assert ev.civiclens_equity_gap <= ev.baseline_equity_gap

    # Baseline ranks strictly by (-report_count, recency_days, issue_id)
    base_sorted = sorted(ev.rows, key=lambda r: r.baseline_rank)
    for a, b in zip(base_sorted, base_sorted[1:]):
        assert (-a.report_count, a.recency_days, a.issue_id) <= (-b.report_count, b.recency_days, b.issue_id)

    # CIVICLENS ranks strictly by descending priority score
    cl_sorted = sorted(ev.rows, key=lambda r: r.civiclens_rank)
    scores = [r.civiclens_priority for r in cl_sorted]
    assert scores == sorted(scores, reverse=True)

    # Recall@K curve is monotonically non-decreasing with K
    cl_recalls = [pt.civiclens_recall for pt in ev.k_curve]
    base_recalls = [pt.baseline_recall for pt in ev.k_curve]
    assert cl_recalls == sorted(cl_recalls)
    assert base_recalls == sorted(base_recalls)

    # Duplicate efficiency measured from repo & route efficiency honestly NOT_MEASURED_YET
    assert ev.duplicate_efficiency.total_raw_reports_linked > ev.duplicate_efficiency.unique_clustered_cases
    assert ev.duplicate_efficiency.reduction_pct > 0
    assert ev.duplicate_efficiency.route_efficiency_status == "NOT_MEASURED_YET"
    assert "module 6" in ev.duplicate_efficiency.route_efficiency_note.lower()


def test_module5_org_duplicate_scope_and_auth_guards():
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    spit_ev = evaluate_equity_and_performance(repo, scope="ORGANISATION", organisation_id=spit_id, k=5)
    plat_ev = evaluate_equity_and_performance(repo, scope="PLATFORM_ADMIN", k=5)
    assert spit_ev.duplicate_efficiency.total_raw_reports_linked < plat_ev.duplicate_efficiency.total_raw_reports_linked

    rate_limiter.reset()
    fake_db = _FakeMongoDB()
    seed_default_wards(fake_db)  # type: ignore[arg-type]
    now = utc_now()
    cit_id = new_id()
    fake_db["users"].insert_one({
        "_id": cit_id, "id": cit_id, "full_name": "Cit", "email": "citm5@civiclens.org",
        "phone": "1111111111", "password_hash": hash_password("CitizenPass123"),
        "primary_role": "CITIZEN", "status": "ACTIVE", "has_citizen_profile": True,
        "ward_code": "WARD-01", "last_login_at": None, "created_at": now, "updated_at": now,
    })
    fake_db["organisations"].insert_one({
        "_id": spit_id, "id": spit_id, "name": "spit", "org_type": "NGO",
        "official_email": "spitm5@civiclens.org", "status": "ACTIVE",
    })

    app.dependency_overrides[get_mongo_db] = lambda: fake_db
    try:
        client = TestClient(app)
        assert client.get("/api/analytics/admin").status_code == 401
        assert client.get(f"/api/analytics/organisation/{spit_id}").status_code == 401

        assert client.post("/api/auth/login/citizen", json={"email": "citm5@civiclens.org", "password": "CitizenPass123"}).status_code == 200
        assert client.get("/api/analytics/admin").status_code == 403
        assert client.get(f"/api/analytics/organisation/{spit_id}").status_code == 403
    finally:
        app.dependency_overrides.clear()
