from typing import Literal
from pydantic import BaseModel, Field

class ScoreRequest(BaseModel):
    issue_likelihood: float = Field(ge=0, le=1)
    reporting_propensity: float = Field(ge=0, le=1)
    severity_weight: float = Field(gt=0, le=10)

class InspectionUpdate(BaseModel):
    status: Literal["pending", "verified", "not_found", "duplicate", "resolved", "deferred"]
    note: str | None = Field(default=None, max_length=1000)
