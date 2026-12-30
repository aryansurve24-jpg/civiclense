# CIVICLENS persistent project rules

## Product truth
CIVICLENS estimates where civic issues may be hidden by uneven digital reporting. It helps ward staff decide where to inspect; it does not certify defects.

## Core model
Priority = P(issue) × [1 − P(report | issue)] × severity_weight

- `issue_likelihood`: estimated probability an issue exists given available evidence.
- `reporting_propensity`: estimated probability an existing issue is reported digitally.
- `reporting_gap`: `1 - reporting_propensity`.
- `severity_weight`: configurable policy weight.
- `confidence`: separate estimate/indicator; never bury uncertainty inside priority.

Use bounded values and validate inputs. Do not label the score as a probability unless it is calibrated as one.

## Data sources
- Citizen reports: category, description, coordinates, timestamp, status and source identifier.
- OpenStreetMap: roads, paths, public places and mapped infrastructure; map completeness varies.
- Synthetic ground truth: known simulated issue locations for controlled evaluation.
- Field observations/public civic datasets: only where available and provenance is recorded.

## Initial issue taxonomy
- Waste and sanitation
- Roads and walkability
- Drainage
- Streetlights

The MVP may use three issue classes initially, as long as the choice is documented.

## User experience
- Ward map is the primary geospatial surface.
- Inspection candidates show issue type, priority, confidence, evidence, data freshness and reason for prioritisation.
- Filters: issue type, time window, severity, confidence and zone.
- Inspection outcomes: verified, not found, duplicate, resolved, deferred.
- Keep an evidence trail and original source records when clustering duplicates.

## Fairness and privacy
- Audit aggregate ward-zone coverage and recall, not resident attributes.
- If evidence is insufficient, show “insufficient data”, not “low risk”.
- Do not infer household income, identity or personal characteristics.
- Do not expose exact personal reporter details in analytics.

## Engineering
- Frontend: React + TypeScript; API calls isolated in a service layer.
- Backend: FastAPI + Pydantic; keep route handlers thin.
- Keep scoring and data-quality logic in pure, testable service functions.
- All dates/times should be timezone-aware at API boundaries.
- All demo data must be clearly labelled synthetic.
