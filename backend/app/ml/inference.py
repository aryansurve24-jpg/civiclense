"""
Runtime inference wrapper for the locally trained scikit-learn Model A & Model B
pipelines. Computes exact standardized log-odds feature contributions per candidate
and falls back transparently to deterministic heuristics only if artifacts are absent.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path
from typing import Literal

import joblib
import numpy as np

from app.ml.dataset import (
    MODEL_A_FEATURES,
    MODEL_A_LABELS,
    MODEL_B_FEATURES,
    MODEL_B_LABELS,
    build_model_a_row,
    build_model_b_row,
)

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
MODEL_A_PATH = ARTIFACTS_DIR / "model_a_issue.joblib"
MODEL_B_PATH = ARTIFACTS_DIR / "model_b_reporting.joblib"
METADATA_PATH = ARTIFACTS_DIR / "model_metadata.json"

ModelSource = Literal["sklearn_logreg", "heuristic_fallback"]


@dataclass(frozen=True)
class FeatureContribution:
    feature: str
    label: str
    contribution: float  # exact log-odds delta: coef_i * z_i


@dataclass(frozen=True)
class TwoModelPrediction:
    model_source: ModelSource
    issue_likelihood: float
    reporting_propensity: float
    model_a_contributions: list[FeatureContribution]
    model_b_contributions: list[FeatureContribution]


class _LoadedArtifacts:
    def __init__(self, pipe_a, pipe_b, metadata: dict):
        self.pipe_a = pipe_a
        self.pipe_b = pipe_b
        self.metadata = metadata


@lru_cache(maxsize=1)
def _load_artifacts() -> _LoadedArtifacts | None:
    if not (MODEL_A_PATH.is_file() and MODEL_B_PATH.is_file() and METADATA_PATH.is_file()):
        return None
    try:
        pipe_a = joblib.load(MODEL_A_PATH)
        pipe_b = joblib.load(MODEL_B_PATH)
        meta = json.loads(METADATA_PATH.read_text(encoding="utf-8"))
        return _LoadedArtifacts(pipe_a=pipe_a, pipe_b=pipe_b, metadata=meta)
    except Exception:
        return None


def clear_model_cache() -> None:
    """Reset cached artifacts (useful in tests or immediately after retraining)."""
    _load_artifacts.cache_clear()


def get_model_metadata() -> dict | None:
    loaded = _load_artifacts()
    return loaded.metadata if loaded is not None else None


def _local_contributions(
    pipe,
    x_row: np.ndarray,
    feature_names: list[str],
    feature_labels: dict[str, str],
    top_k: int = 4,
) -> list[FeatureContribution]:
    scaler = pipe.named_steps["scaler"]
    clf = pipe.named_steps["clf"]
    z = (x_row[0] - scaler.mean_) / np.where(scaler.scale_ == 0, 1.0, scaler.scale_)
    deltas = z * clf.coef_[0]
    items = [
        FeatureContribution(
            feature=fname,
            label=feature_labels[fname],
            contribution=round(float(val), 3),
        )
        for fname, val in zip(feature_names, deltas)
    ]
    items.sort(key=lambda c: abs(c.contribution), reverse=True)
    return items[:top_k]


def predict_candidate_probabilities(
    *,
    priority_signal_0_100: float,
    freshness_days: int,
    observation_coverage_pct: float,
    linked_report_count: int,
    category: str,
    ward_report_ratio: float,
    severity_weight_1_10: float,
) -> TwoModelPrediction:
    """
    Predict separate Model A P(issue) and Model B P(report | issue, area context)
    using the persisted scikit-learn pipelines (or explicit heuristic fallback).
    """
    loaded = _load_artifacts()
    if loaded is None:
        # Honest fallback if artifacts have not been trained yet
        issue_p = round(max(0.15, min(0.98, priority_signal_0_100 / 100.0)), 3)
        base_prop = max(0.12, min(0.90, 0.12 + min(1.0, ward_report_ratio) * 0.78))
        rep_p = round(max(0.10, min(0.92, base_prop + min(0.22, linked_report_count * 0.06))), 3)
        return TwoModelPrediction(
            model_source="heuristic_fallback",
            issue_likelihood=issue_p,
            reporting_propensity=rep_p,
            model_a_contributions=[],
            model_b_contributions=[],
        )

    row_a = build_model_a_row(
        priority_signal_0_100=priority_signal_0_100,
        freshness_days=freshness_days,
        observation_coverage_pct=observation_coverage_pct,
        linked_report_count=linked_report_count,
        category=category,
    )
    xa = np.array([[row_a[f] for f in MODEL_A_FEATURES]], dtype=float)
    prob_a = float(loaded.pipe_a.predict_proba(xa)[0, 1])

    row_b = build_model_b_row(
        ward_report_ratio=ward_report_ratio,
        observation_coverage_pct=observation_coverage_pct,
        severity_weight_1_10=severity_weight_1_10,
        category=category,
        freshness_days=freshness_days,
    )
    xb = np.array([[row_b[f] for f in MODEL_B_FEATURES]], dtype=float)
    prob_b = float(loaded.pipe_b.predict_proba(xb)[0, 1])

    return TwoModelPrediction(
        model_source="sklearn_logreg",
        issue_likelihood=round(max(0.02, min(0.98, prob_a)), 3),
        reporting_propensity=round(max(0.02, min(0.98, prob_b)), 3),
        model_a_contributions=_local_contributions(
            loaded.pipe_a, xa, MODEL_A_FEATURES, MODEL_A_LABELS, top_k=4
        ),
        model_b_contributions=_local_contributions(
            loaded.pipe_b, xb, MODEL_B_FEATURES, MODEL_B_LABELS, top_k=4
        ),
    )
