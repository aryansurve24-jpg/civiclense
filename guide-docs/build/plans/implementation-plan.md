# Implementation plan — initial scaffold

- Frontend shell: React + Vite + TypeScript, module navigation and synthetic dashboard state.
- Backend shell: FastAPI health, overview and inspection endpoints.
- Service layer: scoring formula as a pure function with validation.
- Data: small synthetic JSON fixture; no real ward claims.
- Tests: scoring unit tests and API smoke tests.
- Future: replace fixture with generated spatial dataset; add GeoPandas/PostGIS and ML only after the baseline pipeline is testable.
