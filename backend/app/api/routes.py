import json
from pathlib import Path
from fastapi import APIRouter, HTTPException
from app.schemas.models import ScoreRequest, InspectionUpdate
from app.services.scoring import calculate_priority

router = APIRouter()
DATA = Path(__file__).resolve().parents[2] / "data"

def load_demo():
    with (DATA / "demo_ward.json").open(encoding="utf-8") as f:
        return json.load(f)

@router.get("/overview")
def overview():
    data = load_demo()
    return data["overview"]

@router.get("/candidates")
def candidates(issue_type: str | None = None):
    data = load_demo()
    rows = data["candidates"]
    if issue_type:
        rows = [r for r in rows if r["issue_type"] == issue_type]
    return {"items": rows, "synthetic": True}

@router.post("/score")
def score(request: ScoreRequest):
    return calculate_priority(
        issue_likelihood=request.issue_likelihood,
        reporting_propensity=request.reporting_propensity,
        severity_weight=request.severity_weight,
    )

@router.patch("/inspections/{candidate_id}")
def update_inspection(candidate_id: str, update: InspectionUpdate):
    data = load_demo()
    candidate = next((x for x in data["candidates"] if x["id"] == candidate_id), None)
    if candidate is None:
        raise HTTPException(status_code=404, detail="Candidate not found")
    candidate["inspection_status"] = update.status
    candidate["inspection_note"] = update.note
    return {"item": candidate, "synthetic": True}
