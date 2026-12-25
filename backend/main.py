from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from contextlib import asynccontextmanager
from app.core.config import settings
from app.api.health import router as health_router
from app.api.seo import router as seo_router
from app.api.v1.teams import router as teams_router
from app.api.v1.timeline import router as timeline_router
from app.api.v1.admin import router as admin_router
from app.api.v1.auth import router as auth_router
from app.api.v1.edits import router as edits_router
from app.api.v1.sponsors import router as sponsors_router
from app.api.v1.lineage import router as lineage_router
from app.api.v1.moderation import router as moderation_router
from app.api.v1.audit_log import router as audit_log_router
from app.api.v1.my_edits import router as my_edits_router
from app.api.v1.account import router as account_account_router # Renaming to verify uniqueness or just account_router
from app.api.admin.scraper import router as scraper_router

from app.core.exceptions import (
    NodeNotFoundException,
    DuplicateEraException,
    ValidationException as DomainValidationException,
)
from app.db.database import create_tables
import logging

# Register invalidation hooks (import activates SQLAlchemy event listeners)
import app.optimizer.invalidation_hooks  # noqa: F401

# Configure logging
logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Lifespan context manager for startup and shutdown events.
    """
    # Startup
    logger.info("Starting up application...")
    
    # Ensure system user exists for audit logging
    from app.db.database import async_session_maker
    from app.db.seed_smart_scraper_user import seed_smart_scraper_user
    
    try:
        async with async_session_maker() as session:
             async with session.begin():
                user = await seed_smart_scraper_user(session)
                logger.info(f"System user verified/seeded: {user.display_name} ({user.user_id})")
    except Exception as e:
        logger.error(f"Failed to seed system user: {e}")
        # We don't raise here to allow app to start, though scraper might fail later
    
    # Run initial family discovery in background (non-blocking)
    import asyncio
    from app.services.family_discovery import FamilyDiscoveryService
    
    async def run_initial_discovery():
        try:
            logger.info("Starting background family discovery...")
            async with async_session_maker() as session:
                service = FamilyDiscoveryService(session, complexity_threshold=1)
                results = await service.discover_all_families()
                if results:
                    logger.info(f"Background discovery complete. Registered {len(results)} new complex families.")
                else:
                    logger.info("Background discovery complete. No new complex families found.")
        except Exception as e:
            logger.error(f"Background family discovery failed: {e}")

    # Launch task
    asyncio.create_task(run_initial_discovery())

    logger.info("Application startup complete")
    
    yield
    
    # Shutdown (if needed in future)
    logger.info("Shutting down application...")


APP_VERSION = "1.1.2"

app = FastAPI(
    title="ChainLines API",
    description="API for tracking professional cycling team history and lineage",
    version=APP_VERSION,
    lifespan=lifespan
)

# CORS middleware
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type", "If-None-Match"],
    expose_headers=["ETag"],
)

# Compress JSON/text responses over 1KB
app.add_middleware(GZipMiddleware, minimum_size=1000)


# Exception handlers
@app.exception_handler(RequestValidationError)
async def validation_exception_handler(request: Request, exc: RequestValidationError):
    """Handle validation errors"""
    # Convert errors to be JSON serializable
    errors = []
    for error in exc.errors():
        error_dict = {
            "type": error.get("type"),
            "loc": error.get("loc"),
            "msg": error.get("msg"),
            "input": error.get("input"),
        }
        # Convert context values to strings if present
        if "ctx" in error and error["ctx"]:
            error_dict["ctx"] = {k: str(v) for k, v in error["ctx"].items()}
        errors.append(error_dict)
    
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={
            "detail": errors,
            "body": exc.body,
        },
    )


@app.exception_handler(Exception)
async def general_exception_handler(request: Request, exc: Exception):
    """Handle general exceptions"""
    logger.error(f"Unhandled exception: {exc}", exc_info=True)
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "detail": "Internal server error",
            "message": str(exc) if settings.DEBUG else "An error occurred",
        },
    )


# Domain-specific exception handlers
@app.exception_handler(NodeNotFoundException)
async def node_not_found_handler(request: Request, exc: NodeNotFoundException):
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


@app.exception_handler(DuplicateEraException)
async def duplicate_era_handler(request: Request, exc: DuplicateEraException):
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


@app.exception_handler(DomainValidationException)
async def domain_validation_handler(request: Request, exc: DomainValidationException):
    return JSONResponse(status_code=exc.status_code, content=exc.to_dict())


# Include routers
app.include_router(health_router, tags=["health"])
app.include_router(seo_router)
app.include_router(auth_router)
app.include_router(teams_router)
app.include_router(timeline_router)
app.include_router(admin_router)
app.include_router(edits_router)
app.include_router(sponsors_router)
app.include_router(lineage_router)
app.include_router(moderation_router)
app.include_router(audit_log_router)
app.include_router(my_edits_router)
app.include_router(account_account_router, prefix="/api/v1", tags=["account"])
app.include_router(scraper_router, prefix="/api/v1/admin/scraper")

from app.api.admin import optimizer
from app.api.admin import optimizer_config
from app.api import precomputed_layouts

app.include_router(optimizer.router, prefix="/api/v1/admin/optimizer", tags=["admin"])
app.include_router(optimizer_config.router, prefix="/api/v1/admin/optimizer", tags=["admin"])
app.include_router(precomputed_layouts.router, prefix="/api/v1", tags=["public"])



@app.get("/")
async def root():
    """Root endpoint"""
    return {
        "status": "ok",
        "message": "ChainLines API",
        "version": APP_VERSION
    }
