"""
Train local interpretable scikit-learn models for CIVICLENS SC-4:

  - Model A: P(issue = 1 | evidence, area context)
             StandardScaler + LogisticRegression (L2 regularised)
  - Model B: P(report = 1 | issue = 1, area context)
             StandardScaler + LogisticRegression (L2 regularised), trained ONLY on
             positive issue rows with zero direct report-count leakage or resident PII.

Run from `backend/`:
    python -m app.ml.train

Outputs (saved under `backend/app/ml/artifacts/`):
  - model_a_issue.joblib
  - model_b_reporting.joblib
  - model_metadata.json   (exact held-out evaluation metrics computed at train time)
"""

from __future__ import annotations

import json
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, brier_score_loss, log_loss, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from app.ml.dataset import (
    MODEL_A_FEATURES,
    MODEL_A_LABELS,
    MODEL_B_FEATURES,
    MODEL_B_LABELS,
    generate_synthetic_training_frame,
)

ARTIFACTS_DIR = Path(__file__).resolve().parent / "artifacts"
MODEL_A_PATH = ARTIFACTS_DIR / "model_a_issue.joblib"
MODEL_B_PATH = ARTIFACTS_DIR / "model_b_reporting.joblib"
METADATA_PATH = ARTIFACTS_DIR / "model_metadata.json"


def _expected_calibration_error(y_true: np.ndarray, y_prob: np.ndarray, n_bins: int = 10) -> float:
    bins = np.linspace(0.0, 1.0, n_bins + 1)
    ece = 0.0
    n = len(y_true)
    if n == 0:
        return 0.0
    for i in range(n_bins):
        lo, hi = bins[i], bins[i + 1]
        mask = (y_prob >= lo) & (y_prob <= hi if i == n_bins - 1 else y_prob < hi)
        if np.any(mask):
            bin_acc = float(np.mean(y_true[mask]))
            bin_conf = float(np.mean(y_prob[mask]))
            ece += (int(np.sum(mask)) / n) * abs(bin_acc - bin_conf)
    return round(float(ece), 4)


def _evaluate_binary_model(
    pipe: Pipeline,
    x_test: np.ndarray,
    y_test: np.ndarray,
    feature_names: list[str],
    feature_labels: dict[str, str],
) -> dict:
    probs = pipe.predict_proba(x_test)[:, 1]
    preds = (probs >= 0.5).astype(int)
    lr: LogisticRegression = pipe.named_steps["clf"]
    coefs = lr.coef_[0]
    top_weights = sorted(
        [
            {
                "feature": fname,
                "label": feature_labels[fname],
                "standardized_coef": round(float(w), 4),
            }
            for fname, w in zip(feature_names, coefs)
        ],
        key=lambda d: abs(d["standardized_coef"]),
        reverse=True,
    )
    return {
        "roc_auc": round(float(roc_auc_score(y_test, probs)), 4),
        "brier_score": round(float(brier_score_loss(y_test, probs)), 4),
        "log_loss": round(float(log_loss(y_test, probs)), 4),
        "ece_10_bin": _expected_calibration_error(y_test, probs, n_bins=10),
        "accuracy_at_0_5": round(float(accuracy_score(y_test, preds)), 4),
        "positive_rate_test": round(float(np.mean(y_test)), 4),
        "intercept": round(float(lr.intercept_[0]), 4),
        "feature_weights": top_weights,
    }


def train_and_save(n_samples: int = 1600, seed: int = 20270102) -> dict:
    df = generate_synthetic_training_frame(n_samples=n_samples, seed=seed)

    # ── Model A: P(issue = 1 | evidence, area context) ────────────────────
    x_a = df[MODEL_A_FEATURES].to_numpy(dtype=float)
    y_a = df["y_issue"].to_numpy(dtype=int)
    xa_tr, xa_te, ya_tr, ya_te = train_test_split(
        x_a, y_a, test_size=0.25, random_state=seed, stratify=y_a
    )
    pipe_a = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(C=1.0, max_iter=500, random_state=seed)),
        ]
    )
    pipe_a.fit(xa_tr, ya_tr)
    metrics_a = _evaluate_binary_model(pipe_a, xa_te, ya_te, MODEL_A_FEATURES, MODEL_A_LABELS)

    # ── Model B: P(report = 1 | issue = 1, area context) ──────────────────
    # Strictly conditioned on y_issue == 1; zero site report-count leakage or PII.
    df_pos = df[df["y_issue"] == 1].copy()
    x_b = df_pos[MODEL_B_FEATURES].to_numpy(dtype=float)
    y_b = df_pos["y_reported"].to_numpy(dtype=int)
    xb_tr, xb_te, yb_tr, yb_te = train_test_split(
        x_b, y_b, test_size=0.25, random_state=seed, stratify=y_b
    )
    pipe_b = Pipeline(
        [
            ("scaler", StandardScaler()),
            ("clf", LogisticRegression(C=1.0, max_iter=500, random_state=seed)),
        ]
    )
    pipe_b.fit(xb_tr, yb_tr)
    metrics_b = _evaluate_binary_model(pipe_b, xb_te, yb_te, MODEL_B_FEATURES, MODEL_B_LABELS)

    ARTIFACTS_DIR.mkdir(parents=True, exist_ok=True)
    joblib.dump(pipe_a, MODEL_A_PATH)
    joblib.dump(pipe_b, MODEL_B_PATH)

    metadata = {
        "pipeline_version": "sc4-logreg-v1",
        "algorithm": "scikit-learn StandardScaler + LogisticRegression (L2)",
        "api_key_required": False,
        "trained_at": datetime.now(timezone.utc).isoformat(),
        "random_seed": seed,
        "dataset_type": "synthetic_demonstration",
        "dataset_notice": (
            "Trained locally on reproducible synthetic demonstration data (no API key required). "
            "Metrics reflect held-out synthetic splits only — NOT validated real-world municipal accuracy."
        ),
        "model_a": {
            "name": "Model A — Issue Likelihood P(issue | evidence)",
            "train_samples": int(len(xa_tr)),
            "test_samples": int(len(xa_te)),
            "features": MODEL_A_FEATURES,
            "metrics": metrics_a,
        },
        "model_b": {
            "name": "Model B — Reporting Propensity P(report | issue, area context)",
            "train_samples": int(len(xb_tr)),
            "test_samples": int(len(xb_te)),
            "conditioned_on": "y_issue == 1 (no site report-count leakage, zero resident PII)",
            "features": MODEL_B_FEATURES,
            "metrics": metrics_b,
        },
    }
    METADATA_PATH.write_text(json.dumps(metadata, indent=2), encoding="utf-8")
    return metadata


if __name__ == "__main__":
    meta = train_and_save()
    print(f"Saved artifacts to {ARTIFACTS_DIR}")
    print(
        f"Model A (n_train={meta['model_a']['train_samples']}, n_test={meta['model_a']['test_samples']}): "
        f"ROC-AUC={meta['model_a']['metrics']['roc_auc']}, "
        f"Brier={meta['model_a']['metrics']['brier_score']}, "
        f"ECE={meta['model_a']['metrics']['ece_10_bin']}"
    )
    print(
        f"Model B (n_train={meta['model_b']['train_samples']}, n_test={meta['model_b']['test_samples']}): "
        f"ROC-AUC={meta['model_b']['metrics']['roc_auc']}, "
        f"Brier={meta['model_b']['metrics']['brier_score']}, "
        f"ECE={meta['model_b']['metrics']['ece_10_bin']}"
    )
