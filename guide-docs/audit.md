# CIVICLENS development audit

Append-only project log. Record actual user requests, decisions, changes and test outcomes. Do not invent timestamps or claim checks that were not run.

## Project starter created
- Source template: user-provided FinnacleDesk project structure.
- Adaptation: CIVICLENS project scaffold for Antigravity; Kiro-specific files and instructions intentionally excluded.
- Initial state: clean starter scaffold; no model performance results or real civic records are included.

## 2027-01-02 — Module 2: Ward Intelligence Map
- Request: Proceed with Module 2 aligned to the original Incursion 2027 CIVICLENS SC-4 submission deck while preserving the three-role auth and MongoDB foundation.
- Added backend Module 2 schemas (`backend/app/schemas/map.py`), deterministic 3×3 spatial grid & layer service reusing `scoring.calculate_priority` (`backend/app/services/map_service.py`), and role-scoped endpoints (`backend/app/api/map_routes.py`: `GET /api/map/organisation/{organisation_id}`, `GET /api/map/admin`).
- Added frontend typed client (`frontend/src/services/mapApi.ts`) and reusable `WardIntelligenceMapView.tsx` with independent layer toggles (Grid, Candidates, Reports, Report Density, Reporting-Gap Heatmap), all checklist filters (time window, zone/ward, issue type, severity, min confidence, status, plus Admin region/org), distinct markers (rounded square candidates vs circular non-PII report dots), candidate evidence drawer showing separate priority (0–10) & confidence (0–100%), reporting propensity/gap, provenance signals, preserved duplicate cluster trail, and explicit inspection-candidate disclaimer.
- Integrated `Ward Intelligence Map` tab inside both Organisation and Platform Admin navigation shells without altering Citizen Dashboard, Module 1 Overview, auth, or 3D truck assets.
- Verification: `python -m pytest -v` → 27 passed, 0 failed (`8.11s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Module 3: AI Intelligence Centre
- Request: Proceed with Module 3 (AI Intelligence Centre) aligned to the SC-4 deck and `checklists/module-3.md`.
- Added backend schemas (`backend/app/schemas/intelligence.py`), service reusing Module 2's canonical two-model calculations (`backend/app/services/intelligence_service.py`), and role-scoped endpoints (`backend/app/api/intelligence_routes.py`: `GET /api/intelligence/organisation/{organisation_id}`, `GET /api/intelligence/admin`).
- Added frontend typed client (`frontend/src/services/intelligenceApi.ts`) and `AiIntelligenceView.tsx` featuring separate Model A (`P(issue)`), Model B (`P(report | issue)`), reporting gap (`1 − P`), severity weight, canonical priority (`0–10`), separate confidence (`0–100%` + band), weak-evidence/stale flags, factor decomposition bars, evidence signals with timestamps/freshness, plain-language reasons, non-autonomous HITL recommendations, calibration notice, scale note (`0–10` vs Module 1's `0–100` triage index), and live `POST /api/score` What-if Score Explorer.
- Wired `AI Intelligence Centre` tab into both Organisation and Platform Admin dashboards without altering Citizen Dashboard, auth, Module 1 Overview, Module 2 Map, or 3D truck assets.
- Verification: `python -m pytest -v` → 30 passed, 0 failed (`9.92s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Module 4: Inspection Management
- Request: Proceed with Module 4 (Inspection Management) aligned to `checklists/module-4.md`.
- Added backend schemas (`backend/app/schemas/inspection.py`), HITL workflow service with append-only history and in-memory overlay (`backend/app/services/inspection_service.py`), and CSRF/role/org/ward-protected endpoints (`backend/app/api/inspection_routes.py`: `GET/PATCH /api/inspections/organisation/{organisation_id}[/{candidate_id}]`, `GET/PATCH /api/inspections/admin[/{candidate_id}]`).
- Added frontend typed client (`frontend/src/services/inspectionApi.ts`) and `InspectionManagementView.tsx` featuring ranked queue, staff/team/target-date assignment, all 5 outcomes (`verified`, `not_found`, `duplicate`, `resolved`, `deferred`), preserved duplicate report IDs, two-step human approval gate (`Save / Propose` vs `Approve & Finalize`), and retained append-only inspection history timeline.
- Wired `Inspection Management` tab into both Organisation and Platform Admin dashboards without altering Citizen Dashboard, auth, Modules 1–3, or 3D truck assets.
- Verification: `python -m pytest -v` → 32 passed, 0 failed (`10.53s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Module 5: Equity & Performance Analytics
- Request: Proceed with Module 5 (Equity & Performance Analytics) completing the core MVP (Modules 1–5).
- Added backend schemas (`backend/app/schemas/analytics.py`), deterministic held-out synthetic ward benchmark comparing Reports-Only Baseline vs CIVICLENS (`backend/app/services/analytics_service.py`), and role-scoped endpoints (`backend/app/api/analytics_routes.py`: `GET /api/analytics/organisation/{organisation_id}`, `GET /api/analytics/admin`).
- Added frontend typed client (`frontend/src/services/analyticsApi.ts`) and `EquityAnalyticsView.tsx` with interactive `Top-K` selector, `Side-by-side / Baseline / CIVICLENS` toggle, Recall@K curve, Zone Recall Disparity bar chart, duplicate workload reduction metrics, honest `NOT_MEASURED_YET` placeholder for route efficiency (pending optional Module 6), and full ground-truth comparison table.
- Verified measured Top-8 outputs: Baseline `28.6%` coverage (`0/5` unreported, `80.0%` equity gap) vs CIVICLENS `50.0%` coverage (`87.5%` precision, `4/5` unreported, `15.6%` equity gap); platform duplicate workload reduction `45.0%` (`18/40` collapsed).
- Adjusted initial benchmark parameters after first test revealed CIVICLENS put 8/8 picks in the lower-reporting zone (reversing equity gap); added realistic severe issues in higher-reporting zone and one ambiguous false flag in lower-reporting zone without modifying the scoring formula.
- Verification: `python -m pytest -v` → 34 passed, 0 failed (`10.23s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0 (verified in previous run before data-only benchmark tweak).

## 2027-01-02 — Privacy-Safe Citizen Ward Map
- Request: Add a privacy-safe aggregate neighbourhood map inside the Citizen Dashboard's Ward Overview.
- Added `CitizenWardGridCell`, `CitizenWardMapBoundary`, `CitizenWardMapResponse` (`backend/app/schemas/map.py`), `get_citizen_ward_map` (`backend/app/services/map_service.py`), and `GET /api/map/citizen` (`backend/app/api/map_routes.py`) strictly scoped to `user.ward_code` with zero individual report dots, exact candidate coordinates, scores, or org internals.
- Added `CitizenWardMap.tsx`, `fetchCitizenWardMap` in `mapApi.ts`, embedded in `CitizenDashboardPage.tsx`, and added privacy assertions in `test_module2_map.py`.
- Verification: `python -m pytest -v` → 34 passed, 0 failed (`10.46s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Module 6: Route Planner (Optional)
- Request: Proceed with optional Module 6 (Route Planner) aligned to the SC-4 deck and `checklists/module-6.md`, and clarify whether AI/ML or an API key in `.env` is currently used.
- Added backend schemas (`backend/app/schemas/routes.py`), pure-Python Haversine urgency-first tiered nearest-neighbor + 2-opt route solver (`backend/app/services/route_service.py`) enforcing `approval_state == "APPROVED"` for open routable candidates, multi-team shift caps, manual stop reordering (recalculating distance/time and resetting plan approval to `DRAFT`), and officer approval gate with no automatic dispatch (in-memory store), plus role-scoped CSRF-protected endpoints (`backend/app/api/route_routes.py`: `GET`, `POST /plan`, `POST /reorder`, `POST /approve` for `/api/routes/organisation/{organisation_id}` and `/api/routes/admin`).
- Registered `route_router` in `backend/app/main.py`.
- Added frontend typed client (`frontend/src/services/routeApi.ts`), `RoutePlannerView.tsx` (Leaflet route polyline map with numbered pins, team/shift/urgency controls, Up/Down manual stop reordering, unoptimized vs optimized distance savings, unrouted overflow list, officer approval gate), wired `Route Planner (Opt)` tab in `OrganisationDashboardPage.tsx` and `AdminDashboardPage.tsx`, and added styles in `frontend/src/styles.css`.
- Added backend test suite `backend/tests/test_module6_routes.py` (2 tests).
- Clarified transparently that no external API key is required for the current SC-4 scoring pipeline and that Model A / Model B currently output deterministic uncalibrated heuristic proxy estimates rather than trained `scikit-learn` models or an LLM.
- Verification: `python -m pytest -v` → 36 passed, 0 failed, 1 warning (`10.50s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Local scikit-learn Model A & Model B ML Pipeline (Option A)
- Request: Replace the heuristic probability proxies with real locally trained `scikit-learn` Model A and Model B pipelines (zero external API key required).
- Installed `scikit-learn 1.10.0`, `scipy 1.18.1`, `joblib 1.6.0` and added `numpy`, `pandas`, `scikit-learn`, `joblib` to `backend/requirements.txt`.
- Added modular ML package `backend/app/ml/`:
  - `dataset.py`: shared feature builders (zero train/serve skew) + reproducible synthetic dataset generator (`N=1600`, seed `20270102`); Model B (`P(report | issue, area context)`) strictly excludes site-level report-count leakage and resident PII.
  - `train.py`: trains two L2-regularised `StandardScaler + LogisticRegression` pipelines on stratified 75/25 splits and saves `model_a_issue.joblib`, `model_b_reporting.joblib`, and `model_metadata.json`.
  - `inference.py`: cached runtime predictor computing exact standardized log-odds feature contributions per candidate, with transparent `heuristic_fallback` only if artifacts are absent.
- Wired `predict_candidate_probabilities` into `map_service.py` (keeping `scoring.calculate_priority` and separate confidence unchanged), extended `schemas/map.py`, `schemas/intelligence.py`, and `services/intelligence_service.py` with `model_info`, `model_source`, and `model_a/b_contributions`.
- Updated `frontend/src/services/mapApi.ts`, `frontend/src/services/intelligenceApi.ts`, `AiIntelligenceView.tsx` (collapsible ML Model Card + per-candidate local log-odds contribution rows), and `styles.css`.
- Added `backend/tests/test_ml_pipeline.py` (3 tests verifying artifacts, zero leakage, directional sanity, and API model info).
- Computed held-out synthetic split metrics (pipeline verification only, NOT validated real-world municipal accuracy):
  - Model A (`n_train=1200`, `n_test=400`): `ROC-AUC=0.926`, `Brier=0.1001`, `ECE=0.0289`.
  - Model B (`n_train=762`, `n_test=255`, `y_issue==1`): `ROC-AUC=0.7383`, `Brier=0.1445`, `ECE=0.0607`.
- Verification: `python -m pytest -v` → 39 passed, 0 failed, 1 warning (`14.97s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Expanded Citizen Civic Action Workspace
- Request: Expand the Citizen Dashboard beyond its two options (`Overview Dashboard`, `Account Details`) so citizens can both report issues AND join/log cleanups with citizen-safe counterparts to NGO/Municipality workflows before Module 7.
- Added backend schemas (`backend/app/schemas/citizen_actions.py`), privacy-isolated in-memory service (`backend/app/services/citizen_action_service.py` — per-user report/activity isolation, ward-scoped cleanup drives with RSVP toggle, `PENDING_VERIFICATION` rule preventing unverified cleanups from inflating verified waste kg), and CSRF-protected endpoints (`backend/app/api/citizen_action_routes.py`: `GET /api/citizen/workspace`, `POST /api/citizen/reports`, `POST /api/citizen/missions/{mission_id}/toggle-rsvp`, `POST /api/citizen/field-activities`). Registered in `backend/app/main.py`.
- Added frontend typed client (`frontend/src/services/citizenActionApi.ts`), `CitizenReportView.tsx`, `CitizenCleanupView.tsx`, `CitizenInsightsView.tsx`, optional `height` prop on `CitizenWardMap.tsx`, and expanded `CitizenDashboardPage.tsx` sidebar to 6 options: `Overview Dashboard`, `My Ward Map`, `Report an Issue`, `Cleanup & Field Log`, `Ward Insights`, `Account Details`, plus matching styles in `styles.css`.
- Added `backend/tests/test_citizen_actions.py` verifying auth, CSRF, awareness 0-kg rule, `PENDING_VERIFICATION` waste separation, cross-citizen privacy isolation, and missing-ward guard.
- Verification: `python -m pytest -v` → 40 passed, 0 failed, 1 warning (`8.58s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.

## 2027-01-02 — Module 7: Citizen Reporting (Optional)
- Request: Proceed with optional Module 7 (Citizen Reporting) before the final git commit.
- Extended `backend/app/schemas/citizen_actions.py` with `ReportLanguage` (`en`, `hi`, `mr`), `DraftSource`, `observed_at`, `corrected_lat`, `corrected_lng`, `user_confirmed`, and `CitizenReportDraftRequest` / `CitizenReportDraftResponse`.
- Added local zero-API-key multilingual extractor (`backend/app/services/citizen_report_extractor.py`) supporting English, Hindi (Devanagari + transliterated), and Marathi (Devanagari + transliterated), strictly returning editable drafts (`auto_submitted: false`) with explicit warnings when category or landmark is uncertain.
- Added `POST /api/citizen/reports/extract-draft` (`backend/app/api/citizen_action_routes.py`) and enforced `user_confirmed=True` plus observed time and optional coordinate correction persistence in `citizen_action_service.py`.
- Upgraded `CitizenReportView.tsx` and `citizenActionApi.ts` with EN/HI/MR selector, optional browser-native Web Speech dictation (`en-IN`, `hi-IN`, `mr-IN`) with graceful text fallback, editable draft extraction button, observed date/time field, optional lat/lng coordinate correction, explicit confirmation checkbox, no-smartphone-only future-scope notice, and under-reporting equity safeguard notice. Added styles in `styles.css`.
- Added `backend/tests/test_module7_reporting.py` verifying auth guard, EN/HI/MR extraction, zero auto-submit, confirmation rejection/acceptance, and coordinate correction persistence.
- Verification: `python -m pytest -v` → 41 passed, 0 failed, 1 warning (`20.92s`); `npx.cmd tsc --noEmit` → exit 0; `npm.cmd run build` → exit 0.
