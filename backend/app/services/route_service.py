"""
Module 6 — Route Planner service (OPTIONAL extension).

Uses deterministic Haversine travel distances with urgency-first tiered
nearest-neighbor + 2-opt local improvement (pure Python — zero fragile native
solver dependency).

Strict safeguards:
- ONLY approved inspection candidates (Module 4 `approval_state == "APPROVED"`
  with non-closed outcomes, or unclosed seeded approved-queue items) can be routed.
- Urgency ALWAYS takes precedence over route efficiency (`HIGH` tier before `MEDIUM`
  before `LOW`) when `urgency_first=True`.
- Supports multi-team shift-capacity caps (`max_stops_per_shift`, `shift_window_minutes`).
- Supports manual stop reordering with exact live distance/ETA recalculation.
- Requires explicit officer approval (`OFFICER_APPROVED`); NEVER auto-dispatches crews.
"""

from __future__ import annotations

import math
from typing import Any

from app.core.security import utc_now
from app.repositories.operational_repo import OperationalDataRepository
from app.schemas.routes import (
    EligibleRouteCandidate,
    RoutePlanRequest,
    RoutePlanResponse,
    RouteStop,
    RouteTeamOption,
    TeamRoutePlan,
)
from app.services.inspection_service import get_admin_inspections, get_organisation_inspections

AVG_URBAN_SPEED_KMH = 18.0
MINUTES_PER_STOP = 18

SOLVER_NOTE = (
    "Urgency-first tiered nearest-neighbor + 2-opt route optimizer using Haversine "
    "straight-line distance estimates (18 km/h average urban speed, 18 min/stop). "
    "Demonstration estimate — not live traffic navigation."
)

DISPATCH_NOTICE = (
    "Human approval required: approving a route records officer sign-off only and "
    "does NOT automatically dispatch field crews."
)

# In-memory saved route plans keyed by scope key ("admin" or organisation_id).
_saved_plans: dict[str, dict[str, Any]] = {}


def reset_route_store() -> None:
    _saved_plans.clear()


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    phi1, phi2 = math.radians(lat1), math.radians(lat2)
    dphi = math.radians(lat2 - lat1)
    dlam = math.radians(lng2 - lng1)
    a = math.sin(dphi / 2.0) ** 2 + math.cos(phi1) * math.cos(phi2) * math.sin(dlam / 2.0) ** 2
    return round(2.0 * r * math.asin(min(1.0, math.sqrt(a))), 3)


def _priority_tier(band: str) -> int:
    if band == "HIGH":
        return 0
    if band == "MEDIUM":
        return 1
    return 2


def _eligible_candidates_and_teams(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None,
    organisation_name: str | None,
    assigned_wards: list[str],
) -> tuple[list[EligibleRouteCandidate], list[RouteTeamOption], dict[str, tuple[float, float]]]:
    if scope == "ORGANISATION" and organisation_id:
        q = get_organisation_inspections(
            repo,
            organisation_id=organisation_id,
            organisation_name=organisation_name or organisation_id,
            assigned_wards=assigned_wards,
        )
    else:
        q = get_admin_inspections(repo)

    coords_by_cand: dict[str, tuple[float, float]] = {
        c.id: (c.lat, c.lng) for c in repo.list_candidates()
    }

    # STRICT rule: only APPROVED inspection candidates (never DRAFT or PENDING_APPROVAL!)
    # Exclude closed outcomes (resolved, not_found, duplicate, deferred).
    eligible: list[EligibleRouteCandidate] = []
    for item in q.items:
        is_approved = item.approval_state == "APPROVED"
        is_open = item.outcome in {"pending", "verified"}
        if not is_approved or not is_open:
            continue
        lat, lng = coords_by_cand.get(item.candidate_id, (0.0, 0.0))
        eligible.append(
            EligibleRouteCandidate(
                candidate_id=item.candidate_id,
                title=item.title,
                ward_code=item.ward_code,
                ward_name=item.ward_name,
                category=item.category,
                priority_score=item.priority_score,
                priority_band=item.priority_band,
                severity_level=item.severity_level,
                confidence_score=item.confidence_score,
                approval_state=item.approval_state,
                outcome=item.outcome,
                lat=lat,
                lng=lng,
            )
        )

    teams = [
        RouteTeamOption(
            id=t.id,
            team_name=t.team_name,
            role=t.role,
            assigned_wards=list(t.assigned_wards),
        )
        for t in q.teams
    ]
    return eligible, teams, coords_by_cand


def _route_distance(depot: tuple[float, float], stops: list[EligibleRouteCandidate]) -> float:
    if not stops:
        return 0.0
    total = 0.0
    cur = depot
    for s in stops:
        total += haversine_km(cur[0], cur[1], s.lat, s.lng)
        cur = (s.lat, s.lng)
    return round(total, 3)


def _nearest_neighbor_2opt(
    depot: tuple[float, float],
    items: list[EligibleRouteCandidate],
) -> list[EligibleRouteCandidate]:
    if len(items) <= 1:
        return list(items)
    remaining = list(items)
    ordered: list[EligibleRouteCandidate] = []
    cur = depot
    while remaining:
        nxt = min(
            remaining,
            key=lambda s: (haversine_km(cur[0], cur[1], s.lat, s.lng), -s.priority_score, s.candidate_id),
        )
        ordered.append(nxt)
        remaining.remove(nxt)
        cur = (nxt.lat, nxt.lng)

    # Lightweight 2-opt pass within tier to remove crossing segments
    improved = True
    while improved and len(ordered) >= 3:
        improved = False
        best_dist = _route_distance(depot, ordered)
        for i in range(len(ordered) - 1):
            for j in range(i + 1, len(ordered)):
                cand_order = ordered[:i] + list(reversed(ordered[i : j + 1])) + ordered[j + 1 :]
                cand_dist = _route_distance(depot, cand_order)
                if cand_dist + 1e-6 < best_dist:
                    ordered = cand_order
                    best_dist = cand_dist
                    improved = True
                    break
            if improved:
                break
    return ordered


def _optimize_stops(
    depot: tuple[float, float],
    items: list[EligibleRouteCandidate],
    urgency_first: bool,
) -> list[EligibleRouteCandidate]:
    if not urgency_first:
        return _nearest_neighbor_2opt(depot, items)

    # Urgency strictly precedes route efficiency: optimise inside each priority tier
    result: list[EligibleRouteCandidate] = []
    cur = depot
    for tier in (0, 1, 2):
        tier_items = [it for it in items if _priority_tier(it.priority_band) == tier]
        if not tier_items:
            continue
        opt_tier = _nearest_neighbor_2opt(cur, tier_items)
        result.extend(opt_tier)
        cur = (opt_tier[-1].lat, opt_tier[-1].lng)
    return result


def _materialize_team_route(
    team: RouteTeamOption,
    depot: tuple[float, float],
    ordered: list[EligibleRouteCandidate],
    unoptimized_order: list[EligibleRouteCandidate],
    stop_status: str = "PLANNED",
) -> TeamRoutePlan:
    stops: list[RouteStop] = []
    cur = depot
    cum_km = 0.0
    for idx, s in enumerate(ordered, start=1):
        leg_km = haversine_km(cur[0], cur[1], s.lat, s.lng)
        cum_km = round(cum_km + leg_km, 3)
        travel_min = (cum_km / AVG_URBAN_SPEED_KMH) * 60.0
        eta = round(travel_min + idx * MINUTES_PER_STOP)
        stops.append(
            RouteStop(
                order=idx,
                candidate_id=s.candidate_id,
                title=s.title,
                ward_code=s.ward_code,
                category=s.category,
                priority_score=s.priority_score,
                priority_band=s.priority_band,
                severity_level=s.severity_level,
                lat=s.lat,
                lng=s.lng,
                leg_distance_km=leg_km,
                cumulative_distance_km=cum_km,
                eta_minutes=eta,
                stop_status=stop_status,  # type: ignore[arg-type]
            )
        )
        cur = (s.lat, s.lng)

    unopt_km = _route_distance(depot, unoptimized_order)
    saved = round(unopt_km - cum_km, 3)
    duration = stops[-1].eta_minutes if stops else 0
    return TeamRoutePlan(
        team_id=team.id,
        team_name=team.team_name,
        depot_lat=depot[0],
        depot_lng=depot[1],
        stops=stops,
        total_distance_km=cum_km,
        estimated_duration_minutes=duration,
        unoptimized_distance_km=unopt_km,
        distance_saved_km=saved,
    )


def _scope_key(scope: str, organisation_id: str | None) -> str:
    return f"org:{organisation_id}" if (scope == "ORGANISATION" and organisation_id) else "admin"


def get_route_state(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None = None,
    organisation_name: str | None = None,
    assigned_wards: list[str] | None = None,
) -> RoutePlanResponse:
    eligible, teams, _ = _eligible_candidates_and_teams(
        repo,
        scope=scope,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards or [],
    )
    key = _scope_key(scope, organisation_id)
    saved = _saved_plans.get(key)
    if saved is None:
        return RoutePlanResponse(
            scope="ORGANISATION" if scope == "ORGANISATION" else "PLATFORM_ADMIN",
            organisation_id=organisation_id,
            solver_note=SOLVER_NOTE,
            dispatch_notice=DISPATCH_NOTICE,
            eligible_candidates=eligible,
            teams=teams,
        )
    return RoutePlanResponse(
        **{
            **saved,
            "eligible_candidates": eligible,
            "teams": teams,
        }
    )


def build_route_plan(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None,
    organisation_name: str | None,
    assigned_wards: list[str],
    payload: RoutePlanRequest,
) -> RoutePlanResponse:
    eligible, all_teams, _ = _eligible_candidates_and_teams(
        repo,
        scope=scope,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards,
    )

    if payload.include_candidate_ids:
        inc_set = set(payload.include_candidate_ids)
        pool = [c for c in eligible if c.candidate_id in inc_set]
    else:
        pool = list(eligible)

    # Sort pool by priority descending so urgency gets first allocation across teams/caps
    pool.sort(key=lambda c: (-c.priority_score, c.candidate_id))

    selected_teams = (
        [t for t in all_teams if t.id in set(payload.team_ids)]
        if payload.team_ids
        else all_teams[:1]
    )
    if not selected_teams and all_teams:
        selected_teams = all_teams[:1]

    if not selected_teams or not pool:
        plan_dict = {
            "scope": "ORGANISATION" if scope == "ORGANISATION" else "PLATFORM_ADMIN",
            "organisation_id": organisation_id,
            "synthetic": True,
            "solver_note": SOLVER_NOTE,
            "dispatch_notice": DISPATCH_NOTICE,
            "approval_status": "DRAFT",
            "approved_by": None,
            "approved_at": None,
            "approval_note": None,
            "urgency_first": payload.urgency_first,
            "max_stops_per_shift": payload.max_stops_per_shift,
            "shift_window_minutes": payload.shift_window_minutes,
            "total_distance_km": 0.0,
            "unoptimized_distance_km": 0.0,
            "distance_saved_km": 0.0,
            "estimated_duration_minutes": 0,
            "team_routes": [],
            "unrouted_candidates": pool,
        }
        _saved_plans[_scope_key(scope, organisation_id)] = plan_dict
        return RoutePlanResponse(**plan_dict, eligible_candidates=eligible, teams=all_teams)

    # Allocate candidates across selected teams respecting max_stops_per_shift & shift_window_minutes
    team_buckets: dict[str, list[EligibleRouteCandidate]] = {t.id: [] for t in selected_teams}
    unrouted: list[EligibleRouteCandidate] = []
    max_by_time = max(1, payload.shift_window_minutes // MINUTES_PER_STOP)
    cap_per_team = min(payload.max_stops_per_shift, max_by_time)

    for cand in pool:
        # Prefer a team assigned to this ward with remaining capacity; else any team with capacity
        preferred = [
            t for t in selected_teams
            if cand.ward_code in t.assigned_wards and len(team_buckets[t.id]) < cap_per_team
        ]
        fallback = [t for t in selected_teams if len(team_buckets[t.id]) < cap_per_team]
        choices = preferred or fallback
        if not choices:
            unrouted.append(cand)
            continue
        chosen = min(choices, key=lambda t: len(team_buckets[t.id]))
        team_buckets[chosen.id].append(cand)

    team_routes: list[TeamRoutePlan] = []
    for t in selected_teams:
        assigned = team_buckets[t.id]
        if not assigned:
            continue
        depot = (
            round(sum(c.lat for c in assigned) / len(assigned), 6),
            round(sum(c.lng for c in assigned) / len(assigned), 6),
        )
        unopt = sorted(assigned, key=lambda c: c.candidate_id)
        opt = _optimize_stops(depot, assigned, payload.urgency_first)
        team_routes.append(_materialize_team_route(t, depot, opt, unopt, stop_status="PLANNED"))

    total_km = round(sum(tr.total_distance_km for tr in team_routes), 3)
    unopt_km = round(sum(tr.unoptimized_distance_km for tr in team_routes), 3)
    saved_km = round(unopt_km - total_km, 3)
    max_dur = max((tr.estimated_duration_minutes for tr in team_routes), default=0)

    plan_dict = {
        "scope": "ORGANISATION" if scope == "ORGANISATION" else "PLATFORM_ADMIN",
        "organisation_id": organisation_id,
        "synthetic": True,
        "solver_note": SOLVER_NOTE,
        "dispatch_notice": DISPATCH_NOTICE,
        "approval_status": "DRAFT",
        "approved_by": None,
        "approved_at": None,
        "approval_note": None,
        "urgency_first": payload.urgency_first,
        "max_stops_per_shift": payload.max_stops_per_shift,
        "shift_window_minutes": payload.shift_window_minutes,
        "total_distance_km": total_km,
        "unoptimized_distance_km": unopt_km,
        "distance_saved_km": saved_km,
        "estimated_duration_minutes": max_dur,
        "team_routes": team_routes,
        "unrouted_candidates": unrouted,
    }
    _saved_plans[_scope_key(scope, organisation_id)] = plan_dict
    return RoutePlanResponse(**plan_dict, eligible_candidates=eligible, teams=all_teams)


def reorder_team_route(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None,
    organisation_name: str | None,
    assigned_wards: list[str],
    team_id: str,
    ordered_candidate_ids: list[str],
) -> RoutePlanResponse:
    key = _scope_key(scope, organisation_id)
    saved = _saved_plans.get(key)
    if saved is None:
        raise ValueError("No active route plan found. Generate a route first.")

    eligible, all_teams, _ = _eligible_candidates_and_teams(
        repo,
        scope=scope,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards,
    )
    elig_by_id = {c.candidate_id: c for c in eligible}
    team_by_id = {t.id: t for t in all_teams}

    new_routes: list[TeamRoutePlan] = []
    found = False
    for tr in saved["team_routes"]:
        if tr.team_id != team_id:
            new_routes.append(tr)
            continue
        found = True
        existing_ids = {s.candidate_id for s in tr.stops}
        if set(ordered_candidate_ids) != existing_ids:
            raise ValueError("Reordered candidate IDs must match the team's existing stops.")
        ordered = [elig_by_id[cid] for cid in ordered_candidate_ids if cid in elig_by_id]
        unopt = sorted(ordered, key=lambda c: c.candidate_id)
        depot = (tr.depot_lat, tr.depot_lng)
        new_routes.append(
            _materialize_team_route(
                team_by_id[team_id],
                depot,
                ordered,
                unopt,
                stop_status="MANUAL_REORDERED",
            )
        )
    if not found:
        raise ValueError(f"Team route '{team_id}' not found in current plan.")

    saved["team_routes"] = new_routes
    saved["total_distance_km"] = round(sum(tr.total_distance_km for tr in new_routes), 3)
    saved["unoptimized_distance_km"] = round(sum(tr.unoptimized_distance_km for tr in new_routes), 3)
    saved["distance_saved_km"] = round(saved["unoptimized_distance_km"] - saved["total_distance_km"], 3)
    saved["estimated_duration_minutes"] = max((tr.estimated_duration_minutes for tr in new_routes), default=0)
    saved["approval_status"] = "DRAFT"  # Reordering resets approval until officer signs off again
    saved["approved_by"] = None
    saved["approved_at"] = None

    return RoutePlanResponse(**saved, eligible_candidates=eligible, teams=all_teams)


def approve_route_plan(
    repo: OperationalDataRepository,
    *,
    scope: str,
    organisation_id: str | None,
    organisation_name: str | None,
    assigned_wards: list[str],
    actor_email: str,
    note: str | None,
) -> RoutePlanResponse:
    key = _scope_key(scope, organisation_id)
    saved = _saved_plans.get(key)
    if saved is None or not saved["team_routes"]:
        raise ValueError("Generate a non-empty route plan before approving.")

    eligible, all_teams, _ = _eligible_candidates_and_teams(
        repo,
        scope=scope,
        organisation_id=organisation_id,
        organisation_name=organisation_name,
        assigned_wards=assigned_wards,
    )
    now_iso = utc_now().isoformat()
    approved_routes: list[TeamRoutePlan] = []
    for tr in saved["team_routes"]:
        approved_stops = [s.model_copy(update={"stop_status": "APPROVED"}) for s in tr.stops]
        approved_routes.append(tr.model_copy(update={"stops": approved_stops}))

    saved["team_routes"] = approved_routes
    saved["approval_status"] = "OFFICER_APPROVED"
    saved["approved_by"] = actor_email
    saved["approved_at"] = now_iso
    saved["approval_note"] = note.strip() if note else None

    return RoutePlanResponse(**saved, eligible_candidates=eligible, teams=all_teams)
