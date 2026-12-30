def calculate_priority(issue_likelihood: float, reporting_propensity: float,
                       severity_weight: float) -> dict:
    """Transparent CIVICLENS priority calculation; confidence is intentionally separate."""
    for name, value in {
        "issue_likelihood": issue_likelihood,
        "reporting_propensity": reporting_propensity,
    }.items():
        if not 0 <= value <= 1:
            raise ValueError(f"{name} must be between 0 and 1")
    if not 0 < severity_weight <= 10:
        raise ValueError("severity_weight must be greater than 0 and at most 10")
    reporting_gap = 1 - reporting_propensity
    priority = issue_likelihood * reporting_gap * severity_weight
    return {
        "issue_likelihood": round(issue_likelihood, 4),
        "reporting_propensity": round(reporting_propensity, 4),
        "reporting_gap": round(reporting_gap, 4),
        "severity_weight": round(severity_weight, 4),
        "priority_score": round(priority, 4),
        "formula": "P(issue) × [1 − P(report | issue)] × severity",
        "note": "Priority is an inspection-ranking score, not confirmation of an issue."
    }
