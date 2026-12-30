from app.services.scoring import calculate_priority

def test_priority_formula():
    result = calculate_priority(0.9, 0.2, 5)
    assert result["priority_score"] == 3.6
    assert result["reporting_gap"] == 0.8
    assert "not confirmation" in result["note"]

def test_zero_issue_likelihood_has_zero_priority():
    assert calculate_priority(0, 0.2, 5)["priority_score"] == 0
