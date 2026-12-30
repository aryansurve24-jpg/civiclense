# Setup and troubleshooting

## Requirements
- Python 3.11+
- Node.js 20+
- npm

## Start the backend
```bash
cd backend
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

## Start the frontend
```bash
cd frontend
npm install
npm run dev
```

## Run backend tests
```bash
cd backend
pytest -q
```

## Notes
- Frontend starter is intentionally self-contained and displays synthetic values.
- API endpoints are under `/api`; health check is `/health`.
- The current SVG truck is a structural placeholder. Replace it with a proper 3D asset / Three.js implementation when the approved truck model is ready.
- The initial map module is a placeholder; add Leaflet and actual generated ward geometry during Module 2.
