"""Tests for prompt-specific model routing."""
import pytest
from unittest.mock import AsyncMock, MagicMock, patch
from pydantic import BaseModel

from app.scraper.llm.model_config import PromptType, MODEL_ROUTING, build_llm_clients
from app.scraper.llm.service import LLMService


class DummyResponse(BaseModel):
    """Dummy response model for testing."""
    value: str


class TestModelConfig:
    """Tests for model configuration."""

    def test_extract_team_data_uses_deepseek_flash_primary(self):
        """EXTRACT_TEAM_DATA should use deepseek-flash as primary."""
        config = MODEL_ROUTING[PromptType.EXTRACT_TEAM_DATA]
        assert config.primary_model == "deepseek-flash"
        assert config.fallback_model == "gemini-3.1-flash-lite"

    def test_decide_lineage_uses_deepseek_v4_pro_primary(self):
        """DECIDE_LINEAGE should use deepseek-v4-pro as primary."""
        config = MODEL_ROUTING[PromptType.DECIDE_LINEAGE]
        assert config.primary_model == "deepseek-v4-pro"
        assert config.fallback_model == "gemini-3.5-flash-lite"

    def test_sponsor_extraction_uses_deepseek_flash_primary(self):
        """SPONSOR_EXTRACTION should use deepseek-flash as primary."""
        config = MODEL_ROUTING[PromptType.SPONSOR_EXTRACTION]
        assert config.primary_model == "deepseek-flash"
        assert config.fallback_model == "gemini-3.1-flash-lite"

    def test_conflict_arbitration_uses_deepseek_v4_pro_primary(self):
        """CONFLICT_ARBITRATION should use deepseek-v4-pro as primary."""
        config = MODEL_ROUTING[PromptType.CONFLICT_ARBITRATION]
        assert config.primary_model == "deepseek-v4-pro"
        assert config.fallback_model == "gemini-3.5-flash-lite"

    def test_build_llm_clients_single_and_both_providers(self):
        """build_llm_clients should register available models cleanly."""
        with patch("app.scraper.llm.gemini.GeminiClient") as mock_gemini, \
             patch("app.scraper.llm.deepseek.DeepseekClient") as mock_deepseek:
            ds_only = build_llm_clients(gemini_key=None, deepseek_key="ds-key")
            assert set(ds_only.keys()) == {"deepseek-flash", "deepseek-v4-pro"}
            assert mock_gemini.call_count == 0
            assert mock_deepseek.call_count == 2

            mock_deepseek.reset_mock()
            gm_only = build_llm_clients(gemini_key="gm-key", deepseek_key=None)
            assert set(gm_only.keys()) == {"gemini-3.1-flash-lite", "gemini-3.5-flash-lite"}
            assert mock_gemini.call_count == 2
            assert mock_deepseek.call_count == 0

            both = build_llm_clients(gemini_key="gm-key", deepseek_key="ds-key")
            assert set(both.keys()) == {
                "deepseek-flash",
                "deepseek-v4-pro",
                "gemini-3.1-flash-lite",
                "gemini-3.5-flash-lite",
            }

            none_registered = build_llm_clients(gemini_key=None, deepseek_key=None)
            assert none_registered == {}


class TestLLMServiceRouting:
    """Tests for LLM service prompt-based routing."""

    @pytest.fixture
    def mock_gemini_lite(self):
        """Mock Gemini 3.1 Flash-Lite client."""
        client = MagicMock()
        client.generate_structured = AsyncMock(
            return_value=DummyResponse(value="gemini-3.1-flash-lite")
        )
        client.model_id = "gemini-3.1-flash-lite"
        return client

    @pytest.fixture
    def mock_gemini_35_lite(self):
        """Mock Gemini 3.5 Flash-Lite client."""
        client = MagicMock()
        client.generate_structured = AsyncMock(
            return_value=DummyResponse(value="gemini-3.5-flash-lite")
        )
        client.model_id = "gemini-3.5-flash-lite"
        return client

    @pytest.fixture
    def mock_deepseek_flash(self):
        """Mock DeepSeek V4.1 Flash client."""
        client = MagicMock()
        client.generate_structured = AsyncMock(
            return_value=DummyResponse(value="deepseek-flash")
        )
        client.model_id = "deepseek-flash"
        return client

    @pytest.fixture
    def mock_deepseek_pro(self):
        """Mock DeepSeek V4 Pro client."""
        client = MagicMock()
        client.generate_structured = AsyncMock(
            return_value=DummyResponse(value="deepseek-v4-pro")
        )
        client.model_id = "deepseek-v4-pro"
        return client

    @pytest.mark.asyncio
    async def test_extract_team_data_routes_to_deepseek_flash(
        self, mock_deepseek_flash, mock_gemini_lite
    ):
        """EXTRACT_TEAM_DATA should route to deepseek-flash."""
        service = LLMService(clients={
            "deepseek-flash": mock_deepseek_flash,
            "gemini-3.1-flash-lite": mock_gemini_lite,
        })

        result = await service.generate_structured(
            prompt="test",
            response_model=DummyResponse,
            prompt_type=PromptType.EXTRACT_TEAM_DATA,
        )

        assert result.value == "deepseek-flash"
        mock_deepseek_flash.generate_structured.assert_awaited_once()
        mock_gemini_lite.generate_structured.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_decide_lineage_routes_to_deepseek_pro(
        self, mock_deepseek_pro, mock_gemini_35_lite
    ):
        """DECIDE_LINEAGE should route to deepseek-v4-pro."""
        service = LLMService(clients={
            "deepseek-v4-pro": mock_deepseek_pro,
            "gemini-3.5-flash-lite": mock_gemini_35_lite,
        })

        result = await service.generate_structured(
            prompt="test",
            response_model=DummyResponse,
            prompt_type=PromptType.DECIDE_LINEAGE,
        )

        assert result.value == "deepseek-v4-pro"
        mock_deepseek_pro.generate_structured.assert_awaited_once()
        mock_gemini_35_lite.generate_structured.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_sponsor_extraction_routes_to_deepseek_flash(
        self, mock_deepseek_flash, mock_gemini_lite
    ):
        """SPONSOR_EXTRACTION should route to deepseek-flash."""
        service = LLMService(clients={
            "deepseek-flash": mock_deepseek_flash,
            "gemini-3.1-flash-lite": mock_gemini_lite,
        })

        result = await service.generate_structured(
            prompt="test",
            response_model=DummyResponse,
            prompt_type=PromptType.SPONSOR_EXTRACTION,
        )

        assert result.value == "deepseek-flash"
        mock_deepseek_flash.generate_structured.assert_awaited_once()
        mock_gemini_lite.generate_structured.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_fallback_on_primary_failure(
        self, mock_deepseek_flash, mock_gemini_lite
    ):
        """Should fallback to secondary model on primary failure."""
        mock_deepseek_flash.generate_structured = AsyncMock(
            side_effect=Exception("Primary failed")
        )

        service = LLMService(clients={
            "deepseek-flash": mock_deepseek_flash,
            "gemini-3.1-flash-lite": mock_gemini_lite,
        })

        result = await service.generate_structured(
            prompt="test",
            response_model=DummyResponse,
            prompt_type=PromptType.EXTRACT_TEAM_DATA,
        )

        assert result.value == "gemini-3.1-flash-lite"
        mock_deepseek_flash.generate_structured.assert_awaited_once()
        mock_gemini_lite.generate_structured.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_uses_fallback_when_primary_client_missing(
        self, mock_gemini_lite
    ):
        """Single-provider setup should use registered fallback when primary is absent."""
        service = LLMService(clients={
            "gemini-3.1-flash-lite": mock_gemini_lite,
        })

        result = await service.generate_structured(
            prompt="test",
            response_model=DummyResponse,
            prompt_type=PromptType.SPONSOR_EXTRACTION,
        )

        assert result.value == "gemini-3.1-flash-lite"
        mock_gemini_lite.generate_structured.assert_awaited_once()

    @pytest.mark.asyncio
    async def test_raises_when_neither_client_registered(self):
        """Should raise ValueError if neither primary nor fallback client is registered."""
        service = LLMService(clients={"unrelated-model": MagicMock()})

        with pytest.raises(ValueError, match="No client registered"):
            await service.generate_structured(
                prompt="test",
                response_model=DummyResponse,
                prompt_type=PromptType.EXTRACT_TEAM_DATA,
            )

    @pytest.mark.asyncio
    async def test_raises_if_both_fail(
        self, mock_deepseek_flash, mock_gemini_lite
    ):
        """Should raise if both primary and fallback fail."""
        mock_deepseek_flash.generate_structured = AsyncMock(
            side_effect=Exception("Primary failed")
        )
        mock_gemini_lite.generate_structured = AsyncMock(
            side_effect=Exception("Fallback failed")
        )

        service = LLMService(clients={
            "deepseek-flash": mock_deepseek_flash,
            "gemini-3.1-flash-lite": mock_gemini_lite,
        })

        with pytest.raises(Exception, match="Fallback failed"):
            await service.generate_structured(
                prompt="test",
                response_model=DummyResponse,
                prompt_type=PromptType.EXTRACT_TEAM_DATA,
            )
