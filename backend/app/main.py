from contextlib import asynccontextmanager
from pathlib import Path
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

from app.api import (
    ai,
    auth,
    career,
    habits,
    integrations,
    notifications,
    planner,
    projects,
    reminders,
    reports,
    settings as settings_router,
    side_business,
    tasks,
)
from app.core.config import get_settings
from app.core.database import Base, engine
from app.services.scheduler_engine import start_scheduler, stop_scheduler

settings = get_settings()


@asynccontextmanager
async def lifespan(_app: FastAPI):
    get_settings().validate_production_safety()
    Base.metadata.create_all(bind=engine)
    start_scheduler()
    yield
    stop_scheduler()


app = FastAPI(
    title="My Life OS API",
    description="AI-powered Personal Executive Assistant backend with persistent smart reminders, daily planning, habits, projects, and reports.",
    version="1.0.0",
    lifespan=lifespan,
)


@app.middleware("http")
async def add_security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
    response.headers.setdefault("Permissions-Policy", "geolocation=(), camera=(), microphone=(self)")
    return response

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origins_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(tasks.router)
app.include_router(reminders.router)
app.include_router(habits.router)
app.include_router(projects.router)
app.include_router(career.router)
app.include_router(ai.router)
app.include_router(planner.router)
app.include_router(reports.router)
app.include_router(notifications.router)
app.include_router(integrations.router)
app.include_router(settings_router.router)
app.include_router(side_business.router)


@app.get("/api/health")
def health_check():
    return {
        "status": "ok",
        "app": settings.APP_NAME,
        "environment": settings.ENVIRONMENT,
        "auth_enabled": settings.ENABLE_AUTH,
    }


# Serve built React SPA when frontend/dist exists (enables single-service cloud & mobile HTTPS deployment)
FRONTEND_DIST = Path(__file__).resolve().parents[2] / "frontend" / "dist"
if FRONTEND_DIST.exists():
    assets_dir = FRONTEND_DIST / "assets"
    if assets_dir.exists():
        app.mount("/assets", StaticFiles(directory=str(assets_dir)), name="frontend_assets")

    @app.get("/sw.js")
    def serve_service_worker():
        sw_file = FRONTEND_DIST / "sw.js"
        if not sw_file.exists():
            raise HTTPException(status_code=404, detail="sw.js not found")
        return FileResponse(str(sw_file), media_type="application/javascript", headers={"Cache-Control": "no-cache"})

    @app.get("/manifest.webmanifest")
    def serve_manifest():
        manifest_file = FRONTEND_DIST / "manifest.webmanifest"
        if not manifest_file.exists():
            raise HTTPException(status_code=404, detail="manifest not found")
        return FileResponse(str(manifest_file), media_type="application/manifest+json")

    @app.get("/icon.svg")
    def serve_icon():
        icon_file = FRONTEND_DIST / "icon.svg"
        if not icon_file.exists():
            raise HTTPException(status_code=404, detail="icon not found")
        return FileResponse(str(icon_file), media_type="image/svg+xml")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "api":
            raise HTTPException(status_code=404, detail="Not Found")
        candidate = (FRONTEND_DIST / full_path).resolve()
        if full_path and candidate.is_file() and FRONTEND_DIST.resolve() in candidate.parents:
            return FileResponse(str(candidate))
        return FileResponse(str(FRONTEND_DIST / "index.html"))
