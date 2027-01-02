"""Tests for the local scikit-learn Model A & Model B pipelines (zero API key required)."""

from app.ml.dataset import MODEL_A_FEATURES, MODEL_B_FEATURES
from app.ml.inference import (
    clear_model_cache,
    get_model_metadata,
    predict_candidate_probabilities,
)
from app.ml.train import ARTIFACTS_DIR, METADATA_PATH, MODEL_A_PATH, MODEL_B_PATH, train_and_save
from app.repositories.operational_repo import get_operational_repository
from app.services.intelligence_service import get_organisation_intelligence


def test_ml_artifacts_trained_and_leak_free():
    if not (MODEL_A_PATH.is_file() and MODEL_B_PATH.is_file() and METADATA_PATH.is_file()):
        train_and_save()
    clear_model_cache()

    meta = get_model_metadata()
    assert meta is not None
    assert meta["api_key_required"] is False
    assert meta["dataset_type"] == "synthetic_demonstration"
    assert "not validated real-world municipal accuracy" in meta["dataset_notice"].lower()

    # Model B must NEVER include direct site-level report-count leakage features
    assert "has_linked_report" not in MODEL_B_FEATURES
    assert "linked_report_count_log" not in MODEL_B_FEATURES
    assert MODEL_A_FEATURES == meta["model_a"]["features"]
    assert MODEL_B_FEATURES == meta["model_b"]["features"]

    # Held-out synthetic validation performance should clearly beat random guessing (0.50 AUC)
    assert meta["model_a"]["metrics"]["roc_auc"] >= 0.75
    assert meta["model_b"]["metrics"]["roc_auc"] >= 0.70
    assert 0.0 <= meta["model_a"]["metrics"]["brier_score"] <= 0.25
    assert 0.0 <= meta["model_b"]["metrics"]["brier_score"] <= 0.25
    assert ARTIFACTS_DIR.is_dir()


def test_ml_predictions_directional_sanity_and_explainability():
    clear_model_cache()

    # High-signal corroborated issue in an active ward
    hi_active = predict_candidate_probabilities(
        priority_signal_0_100=88.0,
        freshness_days=4,
        observation_coverage_pct=92.0,
        linked_report_count=3,
        category="Waste and sanitation",
        ward_report_ratio=1.05,
        severity_weight_1_10=8.0,
    )
    # Weak stale signal in a silent / under-reporting ward
    lo_silent = predict_candidate_probabilities(
        priority_signal_0_100=25.0,
        freshness_days=55,
        observation_coverage_pct=45.0,
        linked_report_count=0,
        category="Drainage",
        ward_report_ratio=0.18,
        severity_weight_1_10=6.5,
    )

    assert hi_active.model_source == "sklearn_logreg"
    assert lo_silent.model_source == "sklearn_logreg"
    assert 0.02 <= hi_active.issue_likelihood <= 0.98
    assert 0.02 <= lo_silent.issue_likelihood <= 0.98
    assert hi_active.issue_likelihood > lo_silent.issue_likelihood
    # Active visible waste ward must have higher reporting propensity than silent drainage ward
    assert hi_active.reporting_propensity > lo_silent.reporting_propensity
    assert len(hi_active.model_a_contributions) == 4
    assert len(hi_active.model_b_contributions) == 4


def test_intelligence_service_exposes_sklearn_model_info_and_contributions():
    clear_model_cache()
    repo = get_operational_repository()
    spit_id = "f742e915-06a5-468b-bf80-46f942afeed3"

    resp = get_organisation_intelligence(
        repo,
        organisation_id=spit_id,
        organisation_name="spit",
        assigned_wards=[],
    )
    assert resp.model_info is not None
    assert resp.model_info.api_key_required is False
    assert resp.model_info.pipeline_version == "sc4-logreg-v1"
    assert len(resp.items) > 0
    assert all(it.model_source == "sklearn_logreg" for it in resp.items)
    assert all(len(it.model_a_contributions) == 4 for it in resp.items)
    assert all(len(it.model_b_contributions) == 4 for it in resp.items)
