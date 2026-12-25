"""Scraper admin API endpoints."""
import uuid
import logging
import asyncio
import json
from typing import Optional, List
from pathlib import Path
from datetime import datetime
from fastapi import APIRouter, Depends, BackgroundTasks, File, Form, HTTPException, Query, UploadFile
from fastapi.responses import PlainTextResponse, StreamingResponse
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, desc, func
from pydantic import BaseModel, Field

from app.db.base import utc_now
from app.api.dependencies import require_admin as get_current_admin_user, get_db
from app.scraper.checkpoint import CheckpointManager
from app.models.run_log import ScraperRun, ScraperRunStatus
from app.scraper.utils.sse import sse_manager

logger = logging.getLogger(__name__)

# Note: Prefix is handled in main.py
router = APIRouter(tags=["scraper"])

CHECKPOINT_PATH = Path("./scraper_checkpoint.json")
LOG_DIR = Path("logs/scraper")
SYSTEM_USER_ID = uuid.UUID("00000000-0000-0000-0000-000000000001")
ROLLOVER_PHASE = 4


class ScraperStatusResponse(BaseModel):
    """Simplified status response."""
    status: str
    active: bool


class ScraperStartRequest(BaseModel):
    """Legacy request schema (endpoint disabled with 410 Gone)."""
    phase: int = 1
    tier: str = "1"
    resume: bool = False
    dry_run: bool = False
    start_year: int = 2025
    end_year: int = 1990


class SeasonRolloverRequest(BaseModel):
    """Request body for triggering a safe Season Rollover run."""
    target_year: int = Field(..., ge=1900, le=2100)
    dry_run: bool = True
    check_existing_updates: bool = False

class ScraperStartResponse(BaseModel):
    """Response from starting scraper."""
    task_id: str
    message: str

class ScraperRunResponse(BaseModel):
    """Scraper run info."""
    run_id: uuid.UUID
    phase: int
    tier: Optional[str]
    start_year: Optional[int]
    end_year: Optional[int]
    dry_run: bool
    status: ScraperRunStatus
    started_at: datetime
    completed_at: Optional[datetime]
    items_processed: int
    error_message: Optional[str]
    duration_seconds: Optional[float] = None
    
    class Config:
        from_attributes = True

class ScraperRunListResponse(BaseModel):
    items: List[ScraperRunResponse]
    total: int

async def run_scraper_with_logging(run_id: uuid.UUID, request: ScraperStartRequest):
    """Run scraper with file logging and DB updates."""
    # Re-import to avoid circular
    from app.db.database import async_session_maker
    
    # Setup Logger
    LOG_DIR.mkdir(parents=True, exist_ok=True)
    log_file = LOG_DIR / f"run_{run_id}.log"
    file_handler = logging.FileHandler(log_file)
    file_handler.setFormatter(logging.Formatter('%(asctime)s - %(name)s - %(levelname)s - %(message)s'))
    
    # Attach to 'app.scraper' logger to capture all scraper events
    scraper_logger = logging.getLogger("app.scraper")
    scraper_logger.addHandler(file_handler)
    scraper_logger.setLevel(logging.INFO)
    
    # Also log strictly local events
    local_logger = logging.getLogger("scraper_runner")
    local_logger.addHandler(file_handler)
    local_logger.setLevel(logging.INFO)

    try:
        # Update run status to RUNNING
        async with async_session_maker() as session:
             async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.RUNNING

        local_logger.info(f"Starting Scraper Run {run_id}")
        local_logger.info(f"Params: {request.model_dump()}")
        
        # Import CLI logic
        from app.scraper.cli import run_scraper
        
        phases_to_run = []
        if request.phase == 0:
            phases_to_run = [1, 2, 3] # TODO: Implement 2 and 3 fully
            local_logger.info("Running ALL PHASES (Sequential)")
        else:
            phases_to_run = [request.phase]
            
        for i, phase in enumerate(phases_to_run):
            local_logger.info(f"--- Starting Phase {phase} ---")
            
            # For multi-phase runs, only the first phase should respect the initial 'resume' flag.
            # Subsequent phases MUST resume to pick up the data from the previous phase.
            is_first_phase = (i == 0)
            should_resume = request.resume if is_first_phase else True
            
            await run_scraper(
                phase=phase,
                tier=request.tier,
                resume=should_resume,
                dry_run=request.dry_run,
                start_year=request.start_year,
                end_year=request.end_year,
                run_id=run_id
            )
            local_logger.info(f"--- Phase {phase} Completed ---")
            
        # Success
        async with async_session_maker() as session:
             async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.COMPLETED
                    run.completed_at = utc_now()
                    
    except Exception as e:
        local_logger.error(f"Scraper Failed: {e}", exc_info=True)
        async with async_session_maker() as session:
             async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.FAILED
                    run.completed_at = utc_now()
                    run.error_message = str(e)
    finally:
        scraper_logger.removeHandler(file_handler)
        local_logger.removeHandler(file_handler)
        file_handler.close()


@router.get("/checkpoint")
async def get_checkpoint(current_user = Depends(get_current_admin_user)):
    """Get current checkpoint metadata."""
    manager = CheckpointManager(CHECKPOINT_PATH)
    data = manager.load()
    if not data:
        raise HTTPException(status_code=404, detail="No checkpoint found")
    return data

MAX_UPLOAD_BYTES = 50 * 1024 * 1024  # 50 MB compressed zip limit
MAX_EXTRACTED_BYTES = 150 * 1024 * 1024  # 150 MB uncompressed safety limit


def _extract_zip_safely(zip_bytes: bytes, dest_dir: Path) -> int:
    """Safely extract regular files from a zip archive while blocking path traversal.

    Nested folder layouts (such as right-click -> Send to Compressed folder on Windows)
    are flattened by filename so ``LocalFolderScraper`` can index every saved page.
    """
    import io
    import zipfile

    if len(zip_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Uploaded archive exceeds the 50 MB limit.")

    try:
        zf = zipfile.ZipFile(io.BytesIO(zip_bytes))
    except zipfile.BadZipFile as exc:
        raise HTTPException(status_code=400, detail="Uploaded file is not a valid ZIP archive.") from exc

    dest_root = dest_dir.resolve()
    total_written = 0
    extracted_count = 0

    with zf:
        for info in zf.infolist():
            raw_name = info.filename.replace("\\", "/")
            if info.is_dir() or raw_name.startswith("__MACOSX/"):
                continue

            parts = Path(raw_name).parts
            if raw_name.startswith("/") or ".." in parts:
                raise HTTPException(status_code=400, detail="ZIP archive contains unsafe file paths.")

            safe_filename = Path(raw_name).name
            if not safe_filename or safe_filename.startswith("._"):
                continue

            target_path = (dest_root / safe_filename).resolve()
            if not target_path.is_relative_to(dest_root):
                raise HTTPException(status_code=400, detail="ZIP archive contains unsafe file paths.")

            data = zf.read(info)
            total_written += len(data)
            if total_written > MAX_EXTRACTED_BYTES:
                raise HTTPException(status_code=400, detail="Extracted archive exceeds the 150 MB safety limit.")

            target_path.write_bytes(data)
            extracted_count += 1

    if extracted_count == 0:
        raise HTTPException(status_code=400, detail="ZIP archive contains no files to import.")
    return extracted_count


async def run_rollover_with_logging(
    run_id: uuid.UUID,
    request: SeasonRolloverRequest,
    source_dir: Optional[str] = None,
) -> None:
    """Execute a safe Season Rollover run with file logging and ScraperRun tracking."""
    import os
    import shutil
    from app.db.database import async_session_maker
    from app.scraper.cli import _load_optional_dotenv
    from app.scraper.monitor import ScraperStatusMonitor
    from app.scraper.services.local_folder_scraper import LocalFolderScraper
    from app.scraper.services.season_rollover import SeasonRolloverService
    from app.scraper.services.wikidata import WikidataResolver
    from app.scraper.sources.cyclingflash import CyclingFlashScraper
    from app.scraper.utils.cache import CacheManager

    LOG_DIR.mkdir(parents=True, exist_ok=True)
    log_file = LOG_DIR / f"run_{run_id}.log"
    file_handler = logging.FileHandler(log_file, encoding="utf-8")
    file_handler.setFormatter(logging.Formatter("%(asctime)s - %(levelname)s - %(message)s"))

    rollover_logger = logging.getLogger("app.scraper.services.season_rollover")
    rollover_logger.addHandler(file_handler)
    rollover_logger.setLevel(logging.INFO)

    local_logger = logging.getLogger("rollover_runner")
    local_logger.addHandler(file_handler)
    local_logger.setLevel(logging.INFO)

    try:
        async with async_session_maker() as session:
            async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.RUNNING

        _load_optional_dotenv()

        # Optional LLM layer — missing/invalid keys gracefully fall back to PENDING edits
        llm_prompts = None
        try:
            from app.scraper.llm.deepseek import DeepseekClient
            from app.scraper.llm.gemini import GeminiClient
            from app.scraper.llm.prompts import ScraperPrompts
            from app.scraper.llm.service import LLMService

            clients = {}
            gemini_key = os.getenv("GEMINI_API_KEY")
            deepseek_key = os.getenv("DEEPSEEK_API_KEY")
            if gemini_key:
                clients["gemini-2.5-flash"] = GeminiClient(api_key=gemini_key, model="gemini-2.5-flash")
                clients["gemini-2.5-pro"] = GeminiClient(api_key=gemini_key, model="gemini-2.5-pro")
            if deepseek_key:
                clients["deepseek-chat"] = DeepseekClient(api_key=deepseek_key, model="deepseek-chat")
                clients["deepseek-reasoner"] = DeepseekClient(api_key=deepseek_key, model="deepseek-reasoner")
            if clients:
                llm_prompts = ScraperPrompts(llm_service=LLMService(clients=clients))
        except Exception as exc:
            local_logger.warning("LLM layer unavailable; continuing with deterministic matching only: %s", exc)

        cache = CacheManager()
        if source_dir:
            scraper = LocalFolderScraper(source_dir)
            local_logger.info("Using uploaded saved pages archive (%d team pages indexed)", len(scraper.teams))
        else:
            scraper = CyclingFlashScraper(cache=cache)
        wikidata_resolver = WikidataResolver(cache=cache)
        monitor = ScraperStatusMonitor(run_id)

        local_logger.info(
            "Starting Season Rollover for %d (dry_run=%s, check_existing_updates=%s)",
            request.target_year,
            request.dry_run,
            request.check_existing_updates,
        )

        async with async_session_maker() as session:
            service = SeasonRolloverService(
                session=session,
                scraper=scraper,
                system_user_id=SYSTEM_USER_ID,
                monitor=monitor,
                llm_prompts=llm_prompts,
                wikidata_resolver=wikidata_resolver,
            )
            summary = await service.run(
                target_year=request.target_year,
                dry_run=request.dry_run,
                check_existing_updates=request.check_existing_updates,
            )

        processed = (
            len(summary.approved_creates)
            + len(summary.pending_creates)
            + len(summary.pending_updates)
            + len(summary.skipped_existing)
        )
        local_logger.info("\n%s", summary.format_report())

        async with async_session_maker() as session:
            async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.COMPLETED
                    run.completed_at = utc_now()
                    run.items_processed = processed
    except Exception as exc:
        local_logger.error("Season Rollover failed: %s", exc, exc_info=True)
        async with async_session_maker() as session:
            async with session.begin():
                run = await session.get(ScraperRun, run_id)
                if run:
                    run.status = ScraperRunStatus.FAILED
                    run.completed_at = utc_now()
                    run.error_message = str(exc)
    finally:
        rollover_logger.removeHandler(file_handler)
        local_logger.removeHandler(file_handler)
        file_handler.close()
        if source_dir:
            shutil.rmtree(source_dir, ignore_errors=True)


@router.post("/rollover/upload", response_model=ScraperStartResponse, status_code=202)
async def start_season_rollover_upload(
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    target_year: int = Form(..., ge=1900, le=2100),
    dry_run: bool = Form(True),
    check_existing_updates: bool = Form(False),
    db: AsyncSession = Depends(get_db),
    current_user=Depends(get_current_admin_user),
):
    """Start a safe Season Rollover run from an uploaded ZIP archive of saved HTML pages."""
    import shutil
    import tempfile

    if not file.filename or not file.filename.lower().endswith(".zip"):
        raise HTTPException(status_code=400, detail="Please upload a .zip archive of saved HTML pages.")

    zip_bytes = await file.read()
    temp_dir = Path(tempfile.mkdtemp(prefix="chainlines_rollover_"))
    try:
        file_count = _extract_zip_safely(zip_bytes, temp_dir)
    except Exception:
        shutil.rmtree(temp_dir, ignore_errors=True)
        raise

    request = SeasonRolloverRequest(
        target_year=target_year,
        dry_run=dry_run,
        check_existing_updates=check_existing_updates,
    )
    run_id = uuid.uuid4()
    run = ScraperRun(
        run_id=run_id,
        phase=ROLLOVER_PHASE,
        tier="rollover-upload-updates" if check_existing_updates else "rollover-upload",
        start_year=target_year,
        end_year=target_year,
        dry_run=dry_run,
        status=ScraperRunStatus.PENDING,
    )
    db.add(run)
    await db.commit()

    background_tasks.add_task(run_rollover_with_logging, run_id, request, str(temp_dir))

    mode = "dry run" if dry_run else "apply"
    return ScraperStartResponse(
        task_id=str(run_id),
        message=f"Season rollover import started for {target_year} ({file_count} files, {mode}, run ID: {run_id})",
    )


@router.post("/rollover", response_model=ScraperStartResponse, status_code=202)
async def start_season_rollover(
    request: SeasonRolloverRequest,
    background_tasks: BackgroundTasks,
    db: AsyncSession = Depends(get_db),
    current_user=Depends(get_current_admin_user),
):
    """Start a safe, non-destructive Season Rollover run in the background."""
    run_id = uuid.uuid4()
    run = ScraperRun(
        run_id=run_id,
        phase=ROLLOVER_PHASE,
        tier="rollover-updates" if request.check_existing_updates else "rollover",
        start_year=request.target_year,
        end_year=request.target_year,
        dry_run=request.dry_run,
        status=ScraperRunStatus.PENDING,
    )
    db.add(run)
    await db.commit()

    background_tasks.add_task(run_rollover_with_logging, run_id, request)

    mode = "dry run" if request.dry_run else "apply"
    return ScraperStartResponse(
        task_id=str(run_id),
        message=f"Season rollover started for {request.target_year} ({mode}, run ID: {run_id})",
    )


@router.post("/start", response_model=ScraperStartResponse, status_code=410)
async def start_scraper(
    request: ScraperStartRequest,
    current_user=Depends(get_current_admin_user),
):
    """Disabled legacy endpoint — use POST /api/v1/admin/scraper/rollover instead."""
    raise HTTPException(
        status_code=410,
        detail="Legacy bulk scraper endpoint has been disabled to protect curated data. Use /api/v1/admin/scraper/rollover.",
    )

@router.get("/runs", response_model=ScraperRunListResponse)
async def list_scraper_runs(
    skip: int = Query(0, ge=0),
    limit: int = Query(20, ge=1, le=100),
    db: AsyncSession = Depends(get_db),
    current_user = Depends(get_current_admin_user)
):
    """List past scraper runs."""
    query = select(ScraperRun).order_by(desc(ScraperRun.started_at)).offset(skip).limit(limit)
    result = await db.execute(query)
    items = result.scalars().all()
    
    # Count total
    count_query = select(func.count()).select_from(ScraperRun)
    count_res = await db.execute(count_query)
    total = count_res.scalar_one()
    
    return ScraperRunListResponse(items=items, total=total)

@router.get("/runs/{run_id}/logs")
async def get_run_logs(
    run_id: uuid.UUID,
    current_user = Depends(get_current_admin_user)
):
    """Get logs for a specific run."""
    log_file = LOG_DIR / f"run_{run_id}.log"
    if not log_file.exists():
        raise HTTPException(status_code=404, detail="Log not found")
        
    content = log_file.read_text(encoding="utf-8")
    return PlainTextResponse(content)

@router.post("/pause", status_code=200)
async def pause_scraper(
    db: AsyncSession = Depends(get_db),
    current_user = Depends(get_current_admin_user)
):
    """Pause the currently running scraper."""
    # Find any RUNNING task
    query = select(ScraperRun).where(ScraperRun.status == ScraperRunStatus.RUNNING).order_by(desc(ScraperRun.started_at)).limit(1)
    result = await db.execute(query)
    run = result.scalars().first()
    
    if not run:
        raise HTTPException(status_code=404, detail="No running scraper found")
        
    run.status = ScraperRunStatus.PAUSED
    await db.commit()
    return {"message": "Scraper signaled to pause", "run_id": run.run_id}

@router.post("/resume", status_code=200)
async def resume_scraper(
    db: AsyncSession = Depends(get_db),
    current_user = Depends(get_current_admin_user)
):
    """Resume a paused scraper."""
    # Find latest PAUSED task
    query = select(ScraperRun).where(ScraperRun.status == ScraperRunStatus.PAUSED).order_by(desc(ScraperRun.started_at)).limit(1)
    result = await db.execute(query)
    run = result.scalars().first()
    
    if not run:
        raise HTTPException(status_code=404, detail="No paused scraper found")
        
    run.status = ScraperRunStatus.RUNNING
    await db.commit()
    return {"message": "Scraper signaled to resume", "run_id": run.run_id}

@router.post("/abort", status_code=200)
async def abort_scraper(
    db: AsyncSession = Depends(get_db),
    current_user = Depends(get_current_admin_user)
):
    """Abort the currently running or paused scraper."""
    # Find running or paused
    query = select(ScraperRun).where(
        ScraperRun.status.in_([ScraperRunStatus.RUNNING, ScraperRunStatus.PAUSED])
    ).order_by(desc(ScraperRun.started_at)).limit(1)
    
    result = await db.execute(query)
    run = result.scalars().first()
    
    if not run:
        raise HTTPException(status_code=404, detail="No active scraper found to abort")
        
    run.status = ScraperRunStatus.ABORTED
    run.completed_at = utc_now()
    run.error_message = "Aborted by user"
    await db.commit()
    return {"message": "Scraper signaled to abort", "run_id": run.run_id}

@router.get("/runs/{run_id}/stream")
async def stream_run_events(
    run_id: uuid.UUID,
    current_user = Depends(get_current_admin_user)
):
    """Stream real-time events for a specific scraper run via Server-Sent Events (SSE).
    
    This endpoint provides live updates on scraper progress, logs, and decisions.
    Clients should use EventSource API to consume the stream.
    
    Events include:
    - 'progress': Items processed, current status
    - 'log': Log messages from scraper operations
    - 'decision': LLM arbitration decisions with confidence scores
    """
    async def event_generator():
        """Generate SSE-formatted events from the subscription queue."""
        queue = sse_manager.subscribe(str(run_id))
        try:
            while True:
                event = await queue.get()
                # Format as SSE protocol: event type and JSON data
                yield f"event: {event['event']}\ndata: {json.dumps(event['data'])}\n\n"
        finally:
            # Clean up subscription when client disconnects
            sse_manager.unsubscribe(str(run_id))
    
    return StreamingResponse(
        event_generator(),
        media_type="text/event-stream"
    )
