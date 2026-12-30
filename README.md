# CIVICLENS — Antigravity Project Starter

**The Silent Ward, Made Visible**  
Evidence-led urban intelligence for identifying potentially unreported civic and sanitation issues.

This is a clean, Antigravity-friendly starter project inspired by the structure and working discipline of the supplied FinnacleDesk project. It is **not a Kiro project**: there are no `.kiro` instructions or Kiro-specific workflows.

## Project structure

```text
CivicLens_Antigravity/
├── .agent/
│   ├── rules/                 # Persistent project rules for Antigravity
│   └── workflows/             # Repeatable development workflow
├── AGENTS.md                  # Main coding-agent instructions
├── frontend/                  # React + Vite + TypeScript
├── backend/                   # FastAPI application
├── checklists/                # Acceptance checklists for 7 modules
├── guide-docs/                # Requirements, plans, decisions and audit trail
├── guide-history/             # Completed module notes (append-only)
└── assets/references/         # Add PPT screenshots and visual references here
```

## Seven website modules

| # | Module | Scope |
|---|---|---|
| 1 | Overview Dashboard | Personal/community contribution, waste truck visual, activity heatmap and ward summary |
| 2 | Ward Intelligence Map | Ward boundary, reports, issue layers and under-reporting heatmap |
| 3 | AI Intelligence Centre | Issue likelihood, reporting propensity, priority and evidence explanation |
| 4 | Inspection Management | Review, assign, schedule and verify inspection candidates |
| 5 | Equity & Performance Analytics | Reports-only comparison, coverage, precision/recall, fairness and workload metrics |
| 6 | Route Planner | Optional; optimise approved inspection visits |
| 7 | Citizen Reporting | Optional; text/voice reporting and multilingual intake |

Modules 6 and 7 are optional. Build and validate Modules 1–5 before implementing them.

## Tech stack

- Frontend: React, Vite, TypeScript, Tailwind CSS (add/configure if desired), React Router, Recharts, Leaflet.
- Backend: Python, FastAPI, Pydantic.
- Spatial/data: Pandas, GeoPandas, Shapely; SQLite initially, PostGIS when needed.
- ML: scikit-learn.
- Optional route optimisation: Google OR-Tools.

Keep the stack lean. Do not add a dependency unless it supports a defined requirement.

## Quick start

### Backend

```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

API docs: http://127.0.0.1:8000/docs

### Frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev
```

Vite normally serves the app at http://localhost:5173.

The starter UI uses synthetic demo data. The backend is available separately at port 8000. Configure `VITE_API_BASE_URL=http://127.0.0.1:8000` in `frontend/.env` when connecting the UI.

## Environment setup

Copy `backend/.env.example` to `backend/.env`. Never commit real API keys or credentials. The initial prototype does not require an AI API key.

## Data and safety principles

- Use synthetic, aggregate or non-identifiable records for the demo.
- Treat OpenStreetMap attributes as geographic context, not proof of a defect.
- Model issue likelihood separately from reporting propensity.
- Show confidence and evidence freshness separately from priority.
- A prediction is an inspection candidate, never a confirmed fact.
- Human inspection is the final verification step.
- Do not infer resident identity, income or other personal attributes.
- Do not automatically dispatch teams or enforce penalties.

## Development approach

Use `AGENTS.md` and `.agent/rules/civiclens.md` as the project constraints. Work module by module:
1. Read the relevant checklist.
2. Confirm requirements and acceptance criteria.
3. Write a short implementation plan.
4. Implement the smallest end-to-end slice.
5. Run tests and report exact results.
6. Update `guide-docs/guide-state.md` and append to `guide-docs/audit.md`.

Do not claim a feature works unless it has been run and verified.
