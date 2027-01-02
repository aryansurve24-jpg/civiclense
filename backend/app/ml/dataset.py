"""
Shared feature definitions and synthetic training dataset generator for
CIVICLENS SC-4 two-model architecture:

- Model A: P(issue = 1 | evidence, area context)
- Model B: P(report = 1 | issue = 1, area context)   [trained strictly on issue=1 rows,
  with NO direct report-count leakage and NO resident PII/demographics]

Both training (`train.py`) and live serving (`inference.py`) call the exact same
feature-builder helpers below to guarantee zero train/serve skew.
"""

from __future__ import annotations

import math
import numpy as np
import pandas as pd

# Fixed category order for deterministic one-hot encoding
CATEGORIES: tuple[str, ...] = (
    "Drainage",
    "Waste and sanitation",
    "Roads and walkability",
    "Streetlights",
)

# Relative physical visibility prior by category (aggregate/structural only, zero PII)
CATEGORY_VISIBILITY_PRIOR: dict[str, float] = {
    "Waste and sanitation": 0.78,
    "Streetlights": 0.72,
    "Roads and walkability": 0.64,
    "Drainage": 0.42,
}

MODEL_A_FEATURES: list[str] = [
    "priority_signal_norm",
    "freshness_decay",
    "observation_coverage_ratio",
    "has_linked_report",
    "linked_report_count_log",
    "cat_drainage",
    "cat_waste",
    "cat_roads",
    "cat_streetlights",
]

MODEL_A_LABELS: dict[str, str] = {
    "priority_signal_norm": "Detection / triage signal strength",
    "freshness_decay": "Evidence recency (newer = higher)",
    "observation_coverage_ratio": "Ward observation coverage",
    "has_linked_report": "Presence of citizen report",
    "linked_report_count_log": "Volume of linked reports (log)",
    "cat_drainage": "Category: Drainage",
    "cat_waste": "Category: Waste & sanitation",
    "cat_roads": "Category: Roads & walkability",
    "cat_streetlights": "Category: Streetlights",
}

MODEL_B_FEATURES: list[str] = [
    "ward_report_ratio_norm",
    "observation_coverage_ratio",
    "severity_norm",
    "visibility_proxy",
    "exposure_days_norm",
    "cat_drainage",
    "cat_waste",
    "cat_roads",
    "cat_streetlights",
]

MODEL_B_LABELS: dict[str, str] = {
    "ward_report_ratio_norm": "Ward baseline reporting activity",
    "observation_coverage_ratio": "Ward channel / audit coverage",
    "severity_norm": "Issue severity (policy scale)",
    "visibility_proxy": "Structural street visibility proxy",
    "exposure_days_norm": "Days exposed before observation",
    "cat_drainage": "Category: Drainage",
    "cat_waste": "Category: Waste & sanitation",
    "cat_roads": "Category: Roads & walkability",
    "cat_streetlights": "Category: Streetlights",
}


def _category_one_hot(category: str) -> tuple[float, float, float, float]:
    return (
        1.0 if category == "Drainage" else 0.0,
        1.0 if category == "Waste and sanitation" else 0.0,
        1.0 if category == "Roads and walkability" else 0.0,
        1.0 if category == "Streetlights" else 0.0,
    )


def build_model_a_row(
    *,
    priority_signal_0_100: float,
    freshness_days: int,
    observation_coverage_pct: float,
    linked_report_count: int,
    category: str,
) -> dict[str, float]:
    """Single canonical feature vector for Model A (issue likelihood)."""
    c_drain, c_waste, c_road, c_light = _category_one_hot(category)
    return {
        "priority_signal_norm": max(0.0, min(1.0, priority_signal_0_100 / 100.0)),
        "freshness_decay": math.exp(-max(0, freshness_days) / 45.0),
        "observation_coverage_ratio": max(0.0, min(1.0, observation_coverage_pct / 100.0)),
        "has_linked_report": 1.0 if linked_report_count > 0 else 0.0,
        "linked_report_count_log": math.log1p(max(0, linked_report_count)) / math.log1p(6.0),
        "cat_drainage": c_drain,
        "cat_waste": c_waste,
        "cat_roads": c_road,
        "cat_streetlights": c_light,
    }


def estimate_visibility_proxy(category: str, ward_coverage_pct: float, has_linked_report: bool) -> float:
    """
    Deterministic non-PII structural visibility proxy for Model B.
    Note: does NOT use resident demographics or report counts directly; relies on
    category street visibility and ward audit reach.
    """
    base = CATEGORY_VISIBILITY_PRIOR.get(category, 0.58)
    cov_adj = (max(0.0, min(100.0, ward_coverage_pct)) / 100.0 - 0.7) * 0.18
    # Keep visibility independent of whether this exact candidate already has a report
    _ = has_linked_report
    return max(0.15, min(0.95, base + cov_adj))


def build_model_b_row(
    *,
    ward_report_ratio: float,
    observation_coverage_pct: float,
    severity_weight_1_10: float,
    category: str,
    freshness_days: int,
    visibility_proxy: float | None = None,
) -> dict[str, float]:
    """
    Single canonical feature vector for Model B: P(report | issue, area context).
    Strictly excludes site-level report count labels to prevent target leakage.
    """
    c_drain, c_waste, c_road, c_light = _category_one_hot(category)
    vis = (
        visibility_proxy
        if visibility_proxy is not None
        else estimate_visibility_proxy(category, observation_coverage_pct, False)
    )
    return {
        "ward_report_ratio_norm": max(0.0, min(1.5, ward_report_ratio)) / 1.5,
        "observation_coverage_ratio": max(0.0, min(1.0, observation_coverage_pct / 100.0)),
        "severity_norm": max(0.0, min(1.0, severity_weight_1_10 / 10.0)),
        "visibility_proxy": max(0.0, min(1.0, vis)),
        "exposure_days_norm": min(1.0, max(0, freshness_days) / 60.0),
        "cat_drainage": c_drain,
        "cat_waste": c_waste,
        "cat_roads": c_road,
        "cat_streetlights": c_light,
    }


def _sigmoid(x: np.ndarray) -> np.ndarray:
    return 1.0 / (1.0 + np.exp(-np.clip(x, -20.0, 20.0)))


def generate_synthetic_training_frame(n_samples: int = 1600, seed: int = 20270102) -> pd.DataFrame:
    """
    Generate a reproducible synthetic civic dataset simulating:
      - Hidden/under-reported wards (low ward_report_ratio, low coverage)
      - Corroborated high-signal detections vs noisy false-positive flags
      - Category-specific reporting visibility differences (drainage vs waste)
      - Realistic stochastic noise so models cannot achieve artificial 100% accuracy

    NOTE: Purely synthetic demonstration data — NEVER real municipal records.
    """
    rng = np.random.default_rng(seed)

    categories = rng.choice(CATEGORIES, size=n_samples, p=[0.28, 0.34, 0.22, 0.16])
    priority_signal = np.clip(rng.normal(62.0, 20.0, size=n_samples), 12.0, 98.0)
    freshness_days = rng.integers(1, 75, size=n_samples)
    ward_obs_cov = np.clip(rng.beta(4.2, 1.8, size=n_samples) * 100.0, 25.0, 99.0)
    # Mix of under-reporting wards (ratio ~ 0.15-0.45) and active wards (~0.6-1.25)
    under_rep_mask = rng.random(size=n_samples) < 0.38
    ward_report_ratio = np.where(
        under_rep_mask,
        rng.uniform(0.05, 0.48, size=n_samples),
        rng.uniform(0.55, 1.35, size=n_samples),
    )

    cat_sev_base = np.array(
        [
            {"Drainage": 7.5, "Waste and sanitation": 6.5, "Roads and walkability": 7.0, "Streetlights": 6.0}[c]
            for c in categories
        ]
    )
    severity_weight = np.clip(cat_sev_base * 0.55 + (priority_signal / 100.0) * 4.5, 1.0, 10.0)
    vis_base = np.array([CATEGORY_VISIBILITY_PRIOR[c] for c in categories])
    visibility = np.clip(
        vis_base + (ward_obs_cov / 100.0 - 0.7) * 0.18 + rng.normal(0.0, 0.08, size=n_samples),
        0.15,
        0.95,
    )

    # First draw latent issue probability & ground-truth outcome y_issue
    freshness_decay = np.exp(-freshness_days / 45.0)
    cov_ratio = ward_obs_cov / 100.0
    cat_issue_effect = np.array(
        [
            {"Drainage": 0.35, "Waste and sanitation": 0.25, "Roads and walkability": 0.05, "Streetlights": -0.20}[c]
            for c in categories
        ]
    )

    # Latent report count generated only conditionally on true issue & area context
    # (so citizens still mostly report real issues in high-reporting areas, and rarely in silent areas)
    cat_rep_effect = np.array(
        [
            {"Drainage": -0.65, "Waste and sanitation": 0.55, "Roads and walkability": 0.10, "Streetlights": 0.25}[c]
            for c in categories
        ]
    )
    exposure_norm = np.minimum(1.0, freshness_days / 60.0)
    logit_report_given_issue = (
        -2.25
        + 2.65 * (np.clip(ward_report_ratio, 0.0, 1.5) / 1.5)
        + 1.10 * cov_ratio
        + 0.90 * (severity_weight / 10.0)
        + 1.45 * visibility
        + 0.55 * exposure_norm
        + cat_rep_effect
        + rng.normal(0.0, 0.45, size=n_samples)
    )
    p_report_true = _sigmoid(logit_report_given_issue)

    # Initial latent issue score BEFORE linked report corroboration
    logit_issue_base = (
        -3.15
        + 4.45 * (priority_signal / 100.0)
        + 0.75 * freshness_decay
        + 0.65 * cov_ratio
        + cat_issue_effect
        + rng.normal(0.0, 0.55, size=n_samples)
    )
    y_issue = (rng.random(size=n_samples) < _sigmoid(logit_issue_base)).astype(int)

    # Citizens generate reports with p_report_true if issue exists, or small false-alarm rate if not
    y_reported = np.where(
        y_issue == 1,
        (rng.random(size=n_samples) < p_report_true).astype(int),
        (rng.random(size=n_samples) < 0.06).astype(int),
    )
    linked_report_count = np.where(
        y_reported == 1,
        1 + rng.poisson(np.clip(ward_report_ratio * 1.4, 0.2, 3.0), size=n_samples),
        0,
    )

    rows: list[dict[str, float | int | str]] = []
    for i in range(n_samples):
        a = build_model_a_row(
            priority_signal_0_100=float(priority_signal[i]),
            freshness_days=int(freshness_days[i]),
            observation_coverage_pct=float(ward_obs_cov[i]),
            linked_report_count=int(linked_report_count[i]),
            category=str(categories[i]),
        )
        b = build_model_b_row(
            ward_report_ratio=float(ward_report_ratio[i]),
            observation_coverage_pct=float(ward_obs_cov[i]),
            severity_weight_1_10=float(severity_weight[i]),
            category=str(categories[i]),
            freshness_days=int(freshness_days[i]),
            visibility_proxy=float(visibility[i]),
        )
        row: dict[str, float | int | str] = {
            "category": str(categories[i]),
            "y_issue": int(y_issue[i]),
            "y_reported": int(y_reported[i]),
        }
        row.update(a)
        # Keep non-overlapping Model B columns cleanly stored
        for k, v in b.items():
            row[k] = v
        rows.append(row)

    return pd.DataFrame(rows)
