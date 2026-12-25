"""Local folder adapter for running SeasonRolloverService on user-saved HTML files.

Reads ``.htm`` / ``.html`` team pages saved manually from a browser without making
any outbound HTTP requests. Implements the same async interface expected by
``SeasonRolloverService``.
"""
from __future__ import annotations

import logging
from pathlib import Path
from typing import Dict, List, Tuple

from app.scraper.sources.cyclingflash import CyclingFlashParser, ScrapedTeamData

logger = logging.getLogger(__name__)


class LocalFolderScraper:
    """Adapter serving parsed ``ScrapedTeamData`` from a local folder of saved HTML pages."""

    def __init__(self, folder: str | Path) -> None:
        self._folder = Path(folder)
        if not self._folder.is_dir():
            raise FileNotFoundError(f"Saved HTML folder not found: {self._folder}")
        self._parser = CyclingFlashParser()
        self._by_path: Dict[str, ScrapedTeamData] = {}
        self._by_year_tier: Dict[Tuple[int, int], List[str]] = {}
        self._index_folder()

    @staticmethod
    def _is_saved_html_file(file_path: Path) -> bool:
        """Accept .htm/.html files as well as browser-saved slugs with dots (e.g. 'q36.5') that omit .htm."""
        if file_path.suffix.lower() in {".html", ".htm"}:
            return True
        try:
            with file_path.open("rb") as fh:
                head = fh.read(256).lstrip().lower()
            return head.startswith(b"<!doctype html") or head.startswith(b"<html")
        except OSError:
            return False

    def _index_folder(self) -> None:
        files = sorted(
            p for p in self._folder.iterdir()
            if p.is_file() and self._is_saved_html_file(p)
        )
        for file_path in files:
            html = file_path.read_text(encoding="utf-8", errors="replace")
            is_html_ext = file_path.suffix.lower() in {".html", ".htm"}
            slug_hint = file_path.stem if is_html_ext else file_path.name
            try:
                parsed = self._parser.parse_team_detail(html, team_id_slug=slug_hint)
            except Exception as exc:
                logger.warning("Skipping %s (could not parse): %s", file_path.name, exc)
                continue

            canonical_key = f"/team/{slug_hint}"
            self._by_path[canonical_key] = parsed
            if parsed.tier_level is not None:
                bucket = (parsed.season_year, parsed.tier_level)
                self._by_year_tier.setdefault(bucket, []).append(canonical_key)

        logger.info(
            "Indexed %d saved team page(s) from %s",
            len(self._by_path),
            self._folder,
        )

    @property
    def teams(self) -> List[ScrapedTeamData]:
        """Return all parsed team records from the indexed folder."""
        return list(self._by_path.values())

    def get_team_list_by_tier_sync(self, year: int, tier: int) -> List[str]:
        """Return virtual ``/team/<slug>`` paths for the given ``(year, tier)``."""
        return list(self._by_year_tier.get((year, tier), []))

    async def get_team_list_by_tier(self, year: int, tier: int) -> List[str]:
        """Async wrapper matching ``SeasonRolloverService``'s scraper contract."""
        return self.get_team_list_by_tier_sync(year, tier)

    async def get_team(self, path: str, season_year: int) -> ScrapedTeamData:
        """Return parsed team data for ``path``, or raise ``FileNotFoundError`` if absent."""
        normalized = path if path.startswith("/team/") else f"/team/{path.lstrip('/')}"
        if normalized in self._by_path:
            return self._by_path[normalized]
        raise FileNotFoundError(
            f"Saved HTML page not found for {normalized} ({season_year}) in {self._folder}"
        )
