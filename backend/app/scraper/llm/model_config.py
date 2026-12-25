"""Model configuration for prompt-specific LLM routing.

This module defines which LLM models should be used for each prompt type,
enabling cost optimization by using cheaper models for simpler tasks.
"""
from dataclasses import dataclass
from enum import Enum
from typing import Any, Dict, Optional


class PromptType(Enum):
    """Enum for different prompt types used in the scraper."""
    EXTRACT_TEAM_DATA = "extract_team_data"
    DECIDE_LINEAGE = "decide_lineage"
    SPONSOR_EXTRACTION = "sponsor_extraction"
    CONFLICT_ARBITRATION = "conflict_arbitration"


@dataclass(frozen=True)
class ModelPair:
    """Configuration for a primary/fallback model pair."""
    primary_model: str
    fallback_model: str


# Current explicit model IDs (avoiding deprecated aliases).
GEMINI_LITE_MODEL = "gemini-3.1-flash-lite"
GEMINI_LITE_REASONING_MODEL = "gemini-3.5-flash-lite"
DEEPSEEK_FLASH_MODEL = "deepseek-flash"
DEEPSEEK_PRO_MODEL = "deepseek-v4-pro"


# Prompt-to-model routing configuration
# Optimized for cost: simpler prompts use DeepSeek V4.1 Flash with Gemini 3.1 Flash-Lite fallback;
# reasoning-heavy lineage/conflict prompts use DeepSeek V4 Pro with Gemini 3.5 Flash-Lite fallback.
MODEL_ROUTING: Dict[PromptType, ModelPair] = {
    PromptType.EXTRACT_TEAM_DATA: ModelPair(
        primary_model=DEEPSEEK_FLASH_MODEL,
        fallback_model=GEMINI_LITE_MODEL,
    ),
    PromptType.DECIDE_LINEAGE: ModelPair(
        primary_model=DEEPSEEK_PRO_MODEL,
        fallback_model=GEMINI_LITE_REASONING_MODEL,
    ),
    PromptType.SPONSOR_EXTRACTION: ModelPair(
        primary_model=DEEPSEEK_FLASH_MODEL,
        fallback_model=GEMINI_LITE_MODEL,
    ),
    PromptType.CONFLICT_ARBITRATION: ModelPair(
        primary_model=DEEPSEEK_PRO_MODEL,
        fallback_model=GEMINI_LITE_REASONING_MODEL,
    ),
}


def build_llm_clients(
    gemini_key: Optional[str] = None,
    deepseek_key: Optional[str] = None,
) -> Dict[str, Any]:
    """Instantiate LLM clients for whichever provider API keys are configured."""
    clients: Dict[str, Any] = {}

    if deepseek_key:
        from app.scraper.llm.deepseek import DeepseekClient

        clients[DEEPSEEK_FLASH_MODEL] = DeepseekClient(
            api_key=deepseek_key,
            model=DEEPSEEK_FLASH_MODEL,
        )
        clients[DEEPSEEK_PRO_MODEL] = DeepseekClient(
            api_key=deepseek_key,
            model=DEEPSEEK_PRO_MODEL,
        )

    if gemini_key:
        from app.scraper.llm.gemini import GeminiClient

        clients[GEMINI_LITE_MODEL] = GeminiClient(
            api_key=gemini_key,
            model=GEMINI_LITE_MODEL,
        )
        clients[GEMINI_LITE_REASONING_MODEL] = GeminiClient(
            api_key=gemini_key,
            model=GEMINI_LITE_REASONING_MODEL,
        )

    return clients
