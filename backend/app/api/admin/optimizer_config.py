from fastapi import APIRouter, Depends, HTTPException, BackgroundTasks
from pydantic import BaseModel, Field, field_validator, model_validator
from typing import List, Dict, Any, Optional
import json
import os
import shutil
import time
import logging

from app.api.dependencies import require_admin

router = APIRouter(dependencies=[Depends(require_admin)])
logger = logging.getLogger(__name__)

from pathlib import Path

# Paths
FILE_PATH = Path(__file__).resolve()
BACKEND_APP_ROOT = FILE_PATH.parents[2]  # backend/app/
BACKEND_CONFIG_PATH = BACKEND_APP_ROOT / "optimizer" / "layout_config.json"
DEFAULT_PROFILES_PATH = BACKEND_APP_ROOT / "optimizer" / "profiles.json"
PROFILES_PATH = DEFAULT_PROFILES_PATH  # Backward-compatible alias


def get_profiles_path() -> Path:
    """Return persistent profiles path (overridable via OPTIMIZER_PROFILES_PATH env var)."""
    env_override = os.environ.get("OPTIMIZER_PROFILES_PATH")
    return Path(env_override) if env_override else DEFAULT_PROFILES_PATH

# Frontend Path: Try to find project root by looking for .git or frontend folder
def get_project_root(start_path: Path) -> Path:
    curr = start_path
    for _ in range(10):  # Maximum depth search
        if (curr / "frontend").exists() and (curr / "backend").exists():
            return curr
        if curr.parent == curr:
            break
        curr = curr.parent
    # Fallback to 5 levels up if not found
    return FILE_PATH.parents[4]

PROJECT_ROOT = get_project_root(FILE_PATH)
FRONTEND_CONFIG_PATH = PROJECT_ROOT / "frontend" / "src" / "utils" / "layout" / "layout_config.json"

logger.info(f"Optimizer Config Paths: Backend={BACKEND_CONFIG_PATH}, Frontend={FRONTEND_CONFIG_PATH}")

# --- Pydantic Models ---

class MutationStrategies(BaseModel):
    SWAP: float = Field(ge=0.0, le=1.0)
    HEURISTIC: float = Field(ge=0.0, le=1.0)
    COMPACTION: float = Field(ge=0.0, le=1.0)
    EXPLORATION: float = Field(ge=0.0, le=1.0)

    @model_validator(mode='after')
    def check_sum_is_one(self):
        total = self.SWAP + self.HEURISTIC + self.COMPACTION + self.EXPLORATION
        # Allow small float error
        if not (0.99 <= total <= 1.01):
            raise ValueError(f"Mutation strategies must sum to 1.0 (got {total:.2f})")
        return self

class GeneticAlgorithmConfig(BaseModel):
    POP_SIZE: int = Field(gt=0)
    GENERATIONS: int = Field(gt=0)
    MUTATION_RATE: float = Field(ge=0.0, le=1.0)
    TOURNAMENT_SIZE: int = Field(gt=0)
    TIMEOUT_SECONDS: int = Field(gt=0)
    PATIENCE: int = Field(gt=0)

class PassStrategy(BaseModel):
    strategies: List[str]
    iterations: int = Field(gt=0)
    minFamilySize: int = Field(ge=0, alias="min_family_size")
    minLinks: int = Field(ge=0, alias="min_links")
    
    class Config:
        populate_by_name = True  # Allow both camelCase and snake_case

# Live Config: Frontend heuristic settings only
class LiveConfig(BaseModel):
    GROUPWISE: Dict[str, Any]
    SCOREBOARD: Dict[str, Any]
    PASS_SCHEDULE: List[PassStrategy]
    SEARCH_RADIUS: int = Field(gt=0)
    TARGET_RADIUS: int = Field(gt=0)
    WEIGHTS: Dict[str, float]

# Profile Config: Backend GA settings with weights
class ProfileConfig(BaseModel):
    GROUPWISE: Dict[str, Any]
    SCOREBOARD: Dict[str, Any]
    PASS_SCHEDULE: List[PassStrategy]
    SEARCH_RADIUS: int = Field(gt=0)
    TARGET_RADIUS: int = Field(gt=0)
    WEIGHTS: Dict[str, float]
    GENETIC_ALGORITHM: GeneticAlgorithmConfig
    MUTATION_STRATEGIES: MutationStrategies

# Legacy: Full config (for backward compatibility)
class LayoutConfig(BaseModel):
    GROUPWISE: Dict[str, Any]
    SCOREBOARD: Dict[str, Any]
    PASS_SCHEDULE: List[PassStrategy]
    SEARCH_RADIUS: int = Field(gt=0)
    TARGET_RADIUS: int = Field(gt=0)
    WEIGHTS: Dict[str, float]
    GENETIC_ALGORITHM: GeneticAlgorithmConfig
    MUTATION_STRATEGIES: MutationStrategies

class ProfilesContainer(BaseModel):
    active_profile: str
    live: LiveConfig
    profiles: Dict[str, ProfileConfig]

# --- Helpers ---

def _atomic_write_json(target_path: Path, data: dict) -> None:
    """Write JSON atomically via temp file + os.replace (with direct-write fallback for bind mounts)."""
    import tempfile

    target_path.parent.mkdir(parents=True, exist_ok=True)
    temp_fd, temp_path = tempfile.mkstemp(dir=str(target_path.parent), suffix=".json")
    success = False
    last_error = None
    try:
        with os.fdopen(temp_fd, "w", encoding="utf-8") as f:
            json.dump(data, f, indent=4)

        for _ in range(5):
            try:
                os.replace(temp_path, target_path)
                success = True
                break
            except OSError as e:
                last_error = e
                time.sleep(0.1)

        if not success:
            logger.warning("Atomic rename failed for %s, falling back to direct write: %s", target_path, last_error)
            with open(target_path, "w", encoding="utf-8") as f:
                json.dump(data, f, indent=4)
    finally:
        if os.path.exists(temp_path):
            try:
                os.unlink(temp_path)
            except OSError:
                pass


def load_profiles() -> dict:
    profiles_path = get_profiles_path()
    if not profiles_path.exists():
        if profiles_path != DEFAULT_PROFILES_PATH and DEFAULT_PROFILES_PATH.exists():
            with open(DEFAULT_PROFILES_PATH, "r", encoding="utf-8") as f:
                initial = json.load(f)
            logger.info("Seeding persistent optimizer profiles at %s from bundled default", profiles_path)
        else:
            default_config = load_config()
            initial = {
                "active_profile": "A",
                "profiles": {"A": default_config, "B": default_config, "C": default_config},
            }
        _atomic_write_json(profiles_path, initial)
        return initial
    with open(profiles_path, "r", encoding="utf-8") as f:
        return json.load(f)


def save_profiles(profiles_data: dict):
    profiles_path = get_profiles_path()
    _atomic_write_json(profiles_path, profiles_data)
    logger.info("Profiles saved successfully to %s", profiles_path)


def load_config() -> dict:
    if not os.path.exists(BACKEND_CONFIG_PATH):
        raise HTTPException(status_code=500, detail="Backend config file not found")
    with open(BACKEND_CONFIG_PATH, "r", encoding="utf-8") as f:
        return json.load(f)


def save_config(config: dict):
    """Save config with atomic write and sync to frontend when present (local dev)."""
    try:
        _atomic_write_json(BACKEND_CONFIG_PATH, config)
        logger.info("Configuration saved successfully to %s", BACKEND_CONFIG_PATH)

        if FRONTEND_CONFIG_PATH.parent.exists():
            shutil.copy2(str(BACKEND_CONFIG_PATH), str(FRONTEND_CONFIG_PATH))
            logger.info("Configuration synced to %s", FRONTEND_CONFIG_PATH)
        else:
            logger.info(
                "Frontend config path %s not present in this container; skipping static sync",
                FRONTEND_CONFIG_PATH,
            )
    except Exception as e:
        logger.error("Failed to save config: %s", e)
        raise HTTPException(status_code=500, detail=str(e))

# --- Endpoints ---

@router.get("/config")
def get_config():
    """Get current layout configuration (legacy - returns live config)."""
    profiles_data = load_profiles()
    return profiles_data.get("live", load_config())

@router.put("/config")
def update_config(config: LiveConfig):
    """Update live configuration with validation."""
    # Validate pass schedule logic (optional extra checks)
    for strategy in config.PASS_SCHEDULE:
        if "HYBRID" in strategy.strategies and len(strategy.strategies) > 1:
            raise HTTPException(status_code=422, detail="HYBRID strategy must be exclusive")

    # Update live config in profiles.json
    profiles_data = load_profiles()
    profiles_data["live"] = config.model_dump()
    save_profiles(profiles_data)
    
    # Sync to layout_config.json for frontend
    save_config(config.model_dump())
    return {"status": "success", "message": "Live configuration updated"}

@router.get("/profiles")
def get_profiles():
    """Get all saved profiles and the active profile ID."""
    return load_profiles()

@router.put("/profiles/{profile_id}")
def update_profile(profile_id: str, config: ProfileConfig):
    """Update a specific profile (e.g., A, B, or C)."""
    data = load_profiles()
    if profile_id not in data["profiles"]:
        raise HTTPException(status_code=404, detail=f"Profile {profile_id} not found")
    
    data["profiles"][profile_id] = config.model_dump()
    save_profiles(data)
    
    # Note: We do NOT sync to layout_config.json here anymore
    # layout_config.json is now dedicated to the "live" config
        
    return {"status": "success", "message": f"Profile {profile_id} updated"}

@router.post("/profiles/{profile_id}/activate")
def activate_profile(profile_id: str):
    """Make a specific profile the active one (for backend optimization)."""
    data = load_profiles()
    if profile_id not in data["profiles"]:
        raise HTTPException(status_code=404, detail=f"Profile {profile_id} not found")
    
    # Update active flag
    data["active_profile"] = profile_id
    save_profiles(data)
    
    # Note: We do NOT sync to layout_config.json here anymore
    # layout_config.json is now dedicated to the "live" config
    
    return {"status": "success", "active_profile": profile_id}

@router.post("/config/reset")
def reset_config():
    """Reset configuration to defaults (Not fully implemented yet)."""
    # TODO: Define ALL defaults here or load from a defaults file
    return {"status": "error", "message": "Not implemented"}
