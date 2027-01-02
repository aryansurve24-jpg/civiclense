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

- **Frontend:** React, Vite, TypeScript, React Router, Recharts, Leaflet, Three.js / React Three Fiber (`GarbageTruck3D.tsx` with optimized GLB assets).
- **Backend:** Python, FastAPI, Pydantic, PyMongo (MongoDB Atlas for auth, onboarding, members, wards, and audit logs), Argon2id, HttpOnly cookies + double-submit CSRF.
- **Local ML (no API key required):** `scikit-learn`, `numpy`, `pandas`, `joblib` — L2-regularised `StandardScaler + LogisticRegression` pipelines for Model A `P(issue | evidence)` and Model B `P(report | issue, area context)` (trained locally via `python -m app.ml.train`).
- **Route planning (Module 6, optional):** Pure-Python Haversine urgency-first nearest-neighbor + 2-opt refinement (no external maps/routing API key required).
- **Multilingual draft intake (Module 7, optional):** Browser-native Web Speech API (`en-IN`, `hi-IN`, `mr-IN`) with graceful text fallback + local EN/HI/MR rule-based draft extractor (no external LLM/STT API key required).

Keep the stack lean. Do not add a dependency unless it supports a defined requirement.

## Quick start

### Backend

```bash
cd backend
pip install -r requirements.txt
# Train local Model A & Model B scikit-learn artifacts (zero API key required):
python -m app.ml.train
# Start API server:
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

API docs: http://127.0.0.1:8000/docs

### Frontend

Open a second terminal:

```bash
cd frontend
npm install
npm run dev -- --port 5173 --strictPort
```

Vite serves the app at http://localhost:5173.

## Verification

```bash
cd backend
python -m pytest -v

cd ../frontend
npx tsc --noEmit
npm run build
```

## Environment setup

Copy `backend/.env.example` to `backend/.env` and `frontend/.env.example` to `frontend/.env`. Never commit real API keys or MongoDB credentials. **No external AI/LLM API key is required** for the local `scikit-learn` ML pipeline, route planner, or Module 7 EN/HI/MR draft extractor.

## Current status & honest disclosures

- **MongoDB Atlas** persists authentication, organisation onboarding, member management, audit logs, supported wards, and citizen `ward_code`.
- **Synthetic demo operational data:** Operational overview metrics, Module 2 map layers, Module 3 ML training data, Module 5 ground-truth benchmark, Module 6 route plans (in-memory), and Citizen Action Workspace submissions/RSVPs/cleanups (in-memory session store) use synthetic demonstration data — clearly labelled in the UI.
- **Citizen Dashboard (6 sections):** `Overview Dashboard` (3D truck + heatmap + aggregate ward overview), `My Ward Map` (privacy-safe aggregate zones), `Report an Issue` (Module 7 EN/HI/MR voice-draft intake with confirmation gate), `Cleanup & Field Log` (volunteer drives + `PENDING_VERIFICATION` logging), `Ward Insights`, and `Account Details`.
- **Held-out ML metrics:** Reported inside the AI Intelligence Centre ML Model Card (`backend/app/ml/artifacts/model_metadata.json`) reflect synthetic held-out splits only — **not** validated real-world municipal accuracy.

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
