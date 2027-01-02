"""
Citizen Civic Action Service — empowers citizens to BOTH report civic issues
and participate in / log ward cleanup drives, while strictly enforcing:

  1. Per-user privacy isolation (citizens only see their OWN submissions).
  2. Ward scoping (derived from the user's personal `ward_code` only).
  3. Honest Human-in-the-Loop verification (logged cleanups start as
     PENDING_VERIFICATION and do NOT inflate verified waste kg or 3D truck fill
     until verified by an officer/inspector).
  4. Honest storage disclosure (development in-memory store; resets on restart).
"""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from threading import Lock

from app.core.overview_config import REFERENCE_END_DATE
from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.citizen_actions import (
    CitizenActionSummary,
    CitizenCleanupMission,
    CitizenFieldActivityCreate,
    CitizenFieldActivityLog,
    CitizenReportCreate,
    CitizenSubmittedReport,
    CitizenWorkspaceResponse,
)

STORAGE_NOTICE = (
    "Demo session storage: citizen-submitted reports, mission RSVPs, and logged "
    "cleanups are stored in backend memory and reset on server restart (not yet persisted to MongoDB)."
)

VERIFICATION_POLICY = (
    "All new citizen cleanup logs start as PENDING_VERIFICATION. Only verified field "
    "activities count toward verified waste handled (kg) and the 3D truck fill."
)

_lock = Lock()
_reports: list[CitizenSubmittedReport] = []
_activities: list[CitizenFieldActivityLog] = []
_mission_rsvps: dict[str, set[str]] = {}  # mission_id -> set(user_id)
_report_seq = 1
_activity_seq = 1


def reset_citizen_action_store() -> None:
    """Clear in-memory citizen action records (used by automated tests)."""
    global _report_seq, _activity_seq
    with _lock:
        _reports.clear()
        _activities.clear()
        _mission_rsvps.clear()
        _report_seq = 1
        _activity_seq = 1


def _utc_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _seed_missions_for_ward(
    repo: OperationalDataRepository, ward_code: str, user_id: str
) -> list[CitizenCleanupMission]:
    ward = next((w for w in repo.list_wards() if w.code == ward_code), None)
    if ward is None:
        return []

    base_templates = [
        (
            f"DRV-{ward.code}-01",
            "Weekend Neighbourhood Waste & Litter Drive",
            "Waste and sanitation",
            4,
            f"Near {ward.name} Community Junction",
            "Central",
            "Local Civic Volunteers & Ward Team",
            12,
            7,
        ),
        (
            f"DRV-{ward.code}-02",
            "Pre-Monsoon Drain Grate Clearing Check",
            "Drainage",
            8,
            f"{ward.name} Main Culvert Entry",
            "North",
            "Approved Ward NGO Crew",
            10,
            6,
        ),
        (
            f"DRV-{ward.code}-03",
            "Dry/Wet Waste Segregation Awareness Walk",
            "Waste and sanitation",
            11,
            f"{ward.name} Market Lane",
            "East",
            "Citizen Cleanliness Circle",
            15,
            9,
        ),
    ]

    missions: list[CitizenCleanupMission] = []
    for mid, title, cat, days_ahead, landmark, zone, org_label, slots_total, base_taken in base_templates:
        joined_users = _mission_rsvps.get(mid, set())
        taken = min(slots_total, base_taken + len(joined_users))
        joined = user_id in joined_users
        missions.append(
            CitizenCleanupMission(
                id=mid,
                ward_code=ward.code,
                ward_name=ward.name,
                title=title,
                category=cat,  # type: ignore[arg-type]
                scheduled_date=(REFERENCE_END_DATE + timedelta(days=days_ahead)).isoformat(),
                meeting_landmark=landmark,
                target_zone=zone,
                organiser_label=org_label,
                slots_total=slots_total,
                slots_taken=taken,
                joined_by_me=joined,
                status="FULL" if taken >= slots_total and not joined else "OPEN",
            )
        )
    return missions


def get_citizen_workspace(
    repo: OperationalDataRepository,
    *,
    user_id: str,
    ward_code: str | None,
) -> CitizenWorkspaceResponse:
    with _lock:
        my_reports = [r for r in _reports if r.user_id == user_id]
        my_activities = [a for a in _activities if a.user_id == user_id]
        missions = _seed_missions_for_ward(repo, ward_code, user_id) if ward_code else []

    ward = next((w for w in repo.list_wards() if w.code == ward_code), None) if ward_code else None
    pending_kg = round(
        sum(a.waste_weight_kg for a in my_activities if a.verification_status != "VERIFIED"),
        2,
    )
    verified_kg = round(
        sum(a.waste_weight_kg for a in my_activities if a.verification_status == "VERIFIED"),
        2,
    )
    joined_count = sum(1 for m in missions if m.joined_by_me)

    return CitizenWorkspaceResponse(
        ward_associated=bool(ward_code),
        ward_code=ward_code,
        ward_name=ward.name if ward else None,
        storage_notice=STORAGE_NOTICE,
        verification_policy=VERIFICATION_POLICY,
        summary=CitizenActionSummary(
            my_reports_count=len(my_reports),
            my_joined_missions_count=joined_count,
            my_logged_activities_count=len(my_activities),
            my_pending_waste_kg=pending_kg,
            my_verified_waste_kg=verified_kg,
        ),
        my_reports=list(reversed(my_reports)),
        missions=missions,
        my_activities=list(reversed(my_activities)),
    )


def submit_citizen_report(
    *,
    user_id: str,
    ward_code: str | None,
    payload: CitizenReportCreate,
) -> CitizenSubmittedReport:
    if not ward_code:
        raise ValueError(
            "Please associate your personal ward in Account Details before submitting a report."
        )
    if not payload.user_confirmed:
        raise ValueError(
            "Please confirm the issue type, landmark, observed time, and description before submitting."
        )

    observed_at = (payload.observed_at or "").strip() or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M")

    global _report_seq
    with _lock:
        rec = CitizenSubmittedReport(
            id=f"CREP-{_report_seq:04d}",
            user_id=user_id,
            ward_code=ward_code,
            category=payload.category,
            title=payload.title.strip(),
            description=payload.description.strip(),
            severity_impression=payload.severity_impression,
            landmark=payload.landmark.strip(),
            zone_label=payload.zone_label.strip() if payload.zone_label else None,
            observed_at=observed_at,
            corrected_lat=round(payload.corrected_lat, 6) if payload.corrected_lat is not None else None,
            corrected_lng=round(payload.corrected_lng, 6) if payload.corrected_lng is not None else None,
            language=payload.language,
            draft_source=payload.draft_source,
            user_confirmed=payload.user_confirmed,
            photo_filename=payload.photo_filename.strip() if payload.photo_filename else None,
            status="SUBMITTED",
            created_at=_utc_iso(),
            status_note=(
                "Received into demo triage queue. Duplicate reports at the same site "
                "are merged into one incident without reducing your contribution credit."
            ),
        )
        _report_seq += 1
        _reports.append(rec)
        return rec


def toggle_mission_rsvp(
    repo: OperationalDataRepository,
    *,
    user_id: str,
    ward_code: str | None,
    mission_id: str,
) -> CitizenCleanupMission:
    if not ward_code:
        raise ValueError(
            "Please associate your personal ward in Account Details before joining a cleanup drive."
        )

    with _lock:
        missions = _seed_missions_for_ward(repo, ward_code, user_id)
        target = next((m for m in missions if m.id == mission_id), None)
        if target is None:
            raise LookupError("Cleanup drive not found for your associated ward.")

        users = _mission_rsvps.setdefault(mission_id, set())
        if user_id in users:
            users.remove(user_id)
        else:
            if target.status == "FULL":
                raise ValueError("This cleanup drive is currently full.")
            users.add(user_id)

        updated = next(m for m in _seed_missions_for_ward(repo, ward_code, user_id) if m.id == mission_id)
        return updated


def log_citizen_field_activity(
    repo: OperationalDataRepository,
    *,
    user_id: str,
    ward_code: str | None,
    payload: CitizenFieldActivityCreate,
) -> CitizenFieldActivityLog:
    if not ward_code:
        raise ValueError(
            "Please associate your personal ward in Account Details before logging field work."
        )
    if payload.activity_type == "awareness" and payload.waste_weight_kg > 0:
        raise ValueError("Awareness activities cannot record physical waste weight (set kg to 0).")

    if payload.mission_id:
        valid_ids = {m.id for m in _seed_missions_for_ward(repo, ward_code, user_id)}
        if payload.mission_id not in valid_ids:
            raise LookupError("Referenced cleanup drive was not found in your ward.")

    global _activity_seq
    with _lock:
        rec = CitizenFieldActivityLog(
            id=f"CACT-{_activity_seq:04d}",
            user_id=user_id,
            ward_code=ward_code,
            mission_id=payload.mission_id,
            activity_type=payload.activity_type,
            category=payload.category,
            waste_weight_kg=round(float(payload.waste_weight_kg), 2),
            location_note=payload.location_note.strip(),
            summary=payload.summary.strip(),
            verification_status="PENDING_VERIFICATION",
            created_at=_utc_iso(),
            verification_note=(
                "Awaiting officer/inspector verification before adding to verified waste kg "
                "or the 3D truck fill."
            ),
        )
        _activity_seq += 1
        _activities.append(rec)
        return rec
