import logging
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from app.api.admin_routes import router as admin_router
from app.api.analytics_routes import router as analytics_router
from app.api.auth_routes import router as auth_router
from app.api.citizen_action_routes import router as citizen_action_router
from app.api.inspection_routes import router as inspection_router
from app.api.intelligence_routes import router as intelligence_router
from app.api.map_routes import router as map_router
from app.api.org_routes import router as org_router
from app.api.overview_routes import router as overview_router
from app.api.route_routes import router as route_router
from app.api.routes import router as core_router
from app.core.config import settings
from app.db.init_db import init_database
from app.db.mongo import close_mongo_client, get_mongo_client

logger = logging.getLogger("civiclens.main")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        init_database()
        logger.info("Connected to MongoDB database '%s'.", settings.database_name)
    except Exception as exc:
        logger.error("MongoDB initialization failed on startup: %s", exc)
    yield
    close_mongo_client()


app = FastAPI(
    title="CIVICLENS API",
    version="0.3.0",
    description="Evidence-led civic inspection decision support backed by MongoDB.",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.cors_origins),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "X-CSRF-Token"],
)

app.include_router(core_router, prefix="/api")
app.include_router(auth_router, prefix="/api")
app.include_router(org_router, prefix="/api")
app.include_router(admin_router, prefix="/api")
app.include_router(overview_router, prefix="/api")
app.include_router(citizen_action_router, prefix="/api")
app.include_router(map_router, prefix="/api")
app.include_router(intelligence_router, prefix="/api")
app.include_router(inspection_router, prefix="/api")
app.include_router(analytics_router, prefix="/api")
app.include_router(route_router, prefix="/api")


@app.get("/health")
def health():
    db_status = "disconnected"
    try:
        if settings.mongodb_uri:
            get_mongo_client().admin.command("ping")
            db_status = "connected"
    except Exception:
        db_status = "error"
    return {
        "status": "ok",
        "service": "civiclens-api",
        "database": "mongodb",
        "database_name": settings.database_name,
        "database_status": db_status,
        "demo_mode": settings.demo_mode,
        "smtp_configured": settings.smtp_configured,
    }
