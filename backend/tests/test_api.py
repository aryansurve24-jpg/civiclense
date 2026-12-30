from fastapi.testclient import TestClient
from app.main import app

client = TestClient(app)

def test_health():
    response = client.get("/health")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"

def test_overview_is_marked_synthetic():
    response = client.get("/api/overview")
    assert response.status_code == 200
    assert response.json()["synthetic"] is True

def test_score_endpoint():
    response = client.post("/api/score", json={
        "issue_likelihood": 0.9,
        "reporting_propensity": 0.2,
        "severity_weight": 5
    })
    assert response.status_code == 200
    assert response.json()["priority_score"] == 3.6
