"""
Central configuration for CIVICLENS Module 1 Overview metrics and demo thresholds.

IMPORTANT:
These are initial, configurable demonstration thresholds for the seeded synthetic
operational dataset. They are NOT claimed to be scientifically validated civic
standards and can be calibrated centrally without touching UI components.
"""

from datetime import date

# Reference end date aligned with the 364-day synthetic contribution calendar.
REFERENCE_END_DATE = date(2026, 12, 27)

# High-priority inspection threshold on a 0–100 priority scale.
HIGH_PRIORITY_THRESHOLD: float = 70.0

# Reporting activity below this fraction of the ward's explicit expected baseline
# is flagged as under-reporting (only among wards with SUFFICIENT_DATA coverage).
UNDER_REPORTING_BASELINE_RATIO: float = 0.50

# Minimum observation/telemetry coverage % required for a ward to be eligible
# for under-reporting evaluation and operational health scoring.
MIN_OBSERVATION_COVERAGE_PCT: float = 60.0

# Canonical pending-inspection statuses (KPIs, maps, tables, summaries).
PENDING_INSPECTION_STATUSES: frozenset[str] = frozenset(
    {"PENDING", "ASSIGNED", "SCHEDULED", "IN_PROGRESS"}
)
EXCLUDED_INSPECTION_STATUSES: frozenset[str] = frozenset(
    {"COMPLETED", "CANCELLED", "REJECTED"}
)

# Operational Health Score (0–100) component weights (must sum to 1.0).
HEALTH_WEIGHT_UNRESOLVED_BURDEN: float = 0.40
HEALTH_WEIGHT_HIGH_PRIORITY_BURDEN: float = 0.30
HEALTH_WEIGHT_OVERDUE_INSPECTION_BURDEN: float = 0.20
HEALTH_WEIGHT_UNRESOLVED_AGEING: float = 0.10

# Operational Health Score tier cutoffs.
HEALTH_TIER_HEALTHY_MIN: float = 80.0
HEALTH_TIER_WATCH_MIN: float = 60.0

# Period window lengths in days.
PERIOD_DAY_COUNTS: dict[str, int] = {
    "last_30_days": 30,
    "last_90_days": 90,
    "last_12_months": 364,
}

# Verified physical waste truck reference capacities (kg) per role & period.
CITIZEN_CAPACITY_KG: dict[str, float] = {
    "last_30_days": 45.0,
    "last_90_days": 120.0,
    "last_12_months": 420.0,
}
CITIZEN_DAILY_CAPACITY_KG: float = 14.0

ORGANISATION_CAPACITY_KG: dict[str, float] = {
    "last_30_days": 150.0,
    "last_90_days": 420.0,
    "last_12_months": 1500.0,
}
ORGANISATION_DAILY_CAPACITY_KG: float = 30.0

# Canonical issue categories in display order.
ISSUE_CATEGORIES: tuple[str, ...] = (
    "Waste and sanitation",
    "Drainage",
    "Roads and walkability",
    "Streetlights",
)
