"""TDD tests for the redesigned Next.js JSON team-page parser and LocalFolderScraper."""
from __future__ import annotations

import json
import uuid
from pathlib import Path
from unittest.mock import patch

import pytest

from app.scraper.services.local_folder_scraper import LocalFolderScraper
from app.scraper.sources.cyclingflash import CyclingFlashParser


def _build_nextjs_team_html(
    *,
    name: str = "Alpecin - Premier Tech",
    slug: str = "alpecin-premier-tech-2027",
    code: str = "APT",
    type_name: str = "UCI WorldTeam",
    country_name: str = "Belgium",
    country_code: str = "BE",
    editions: dict[str, str] | None = None,
    materials: dict[str, list[dict]] | None = None,
) -> str:
    payload = [
        "$",
        "$L7b",
        None,
        {
            "data": {
                "team": {
                    "name": name,
                    "slug": slug,
                    "code": code,
                    "type": {"name": type_name, "code": "WTT", "discipline": "ROA", "gender": "M", "order": 1},
                    "country": {"name": country_name, "code": country_code},
                    "active": True,
                },
                "editions": editions
                or {
                    "alpecin-premier-tech-2028": "Alpecin - Premier Tech (2028)",
                    "alpecin-premier-tech-2027": "Alpecin - Premier Tech (2027)",
                    "alpecin-premier-tech-2026": "Alpecin - Premier Tech (2026)",
                    "alpecin-deceuninck-2025": "Alpecin - Deceuninck (2025)",
                },
                "materialsByType": materials
                or {
                    "Bike": [{"name": "Canyon", "website": "www.canyon.com"}],
                    "Clothing": [{"name": "Ekoï", "website": "https://www.ekoi.com"}],
                    "Bike Computer": [{"name": "Wahoo", "website": "https://wahoofitness.com"}],
                    "Hometrainer": [{"name": "Wahoo", "website": None}],
                },
            }
        },
    ]
    # Mimic Next.js RSC script literal: self.__next_f.push([1, "1c:<json>\n"])
    rsc_literal = json.dumps(f"1c:{json.dumps(payload)}\n")
    return (
        "<!DOCTYPE html><html><head><title>Team</title></head><body>"
        f"<h1>{name} <span>2027</span></h1>"
        f"<script>self.__next_f.push([1,{rsc_literal}])</script>"
        "</body></html>"
    )


def test_parser_extracts_nextjs_team_payload_fields_and_equipment() -> None:
    """Redesigned Next.js team page JSON is parsed accurately without legacy table tags."""
    html = _build_nextjs_team_html()
    parser = CyclingFlashParser()

    with patch("datetime.datetime") as mock_dt:
        mock_dt.now.return_value.year = 2027
        data = parser.parse_team_detail(html, "alpecin-premier-tech-2027")

    assert data.name == "Alpecin - Premier Tech"
    assert data.season_year == 2027
    assert data.uci_code == "APT"
    assert data.country_code == "BEL"
    assert data.tier_level == 1
    assert data.dissolution_year is None
    assert data.team_identity_id is not None
    assert "alpecin-premier-tech-2026" in data.editions
    assert "alpecin-deceuninck-2025" in data.editions

    equipment = [s for s in data.sponsors if s.type == "EQUIPMENT"]
    eq_names = [s.brand_name for s in equipment]
    assert eq_names == ["Canyon", "Ekoï", "Wahoo"]  # Wahoo deduped!
    assert equipment[1].source_url == "https://www.ekoi.com"

    title_names = [s.brand_name for s in data.sponsors if s.type == "TITLE"]
    assert "Alpecin" in title_names
    assert "Premier Tech" in title_names


def test_parser_reads_proteam_as_tier_2_from_nextjs_payload() -> None:
    """UCI ProTeam in 2027 Next.js payload maps to Tier 2."""
    html = _build_nextjs_team_html(
        name="Example ProTeam",
        slug="example-proteam-2027",
        code="EXP",
        type_name="UCI ProTeam",
        country_name="France",
        country_code="FR",
        editions={"example-proteam-2027": "Example ProTeam (2027)"},
        materials={},
    )
    parser = CyclingFlashParser()
    data = parser.parse_team_detail(html, "example-proteam-2027")

    assert data.tier_level == 2
    assert data.country_code == "FRA"
    assert data.uci_code == "EXP"


def test_local_folder_scraper_groups_saved_files_by_tier(tmp_path: Path) -> None:
    """LocalFolderScraper indexes saved .htm/.html files by (season_year, tier_level)."""
    wt_file = tmp_path / "alpecin-premier-tech-2027.htm"
    wt_file.write_text(_build_nextjs_team_html(), encoding="utf-8")

    pt_file = tmp_path / "example-proteam-2027.html"
    pt_file.write_text(
        _build_nextjs_team_html(
            name="Example ProTeam",
            slug="example-proteam-2027",
            code="EXP",
            type_name="UCI ProTeam",
            country_name="Spain",
            country_code="ES",
            editions={"example-proteam-2027": "Example ProTeam (2027)"},
            materials={},
        ),
        encoding="utf-8",
    )

    scraper = LocalFolderScraper(tmp_path)
    t1 = scraper.get_team_list_by_tier_sync(2027, 1)
    t2 = scraper.get_team_list_by_tier_sync(2027, 2)
    t3 = scraper.get_team_list_by_tier_sync(2027, 3)

    assert len(t1) == 1
    assert len(t2) == 1
    assert len(t3) == 0


@pytest.mark.asyncio
async def test_local_folder_scraper_async_interface(tmp_path: Path) -> None:
    """LocalFolderScraper matches SeasonRolloverService's async scraper contract."""
    wt_file = tmp_path / "alpecin-premier-tech-2027.htm"
    wt_file.write_text(_build_nextjs_team_html(), encoding="utf-8")

    scraper = LocalFolderScraper(tmp_path)
    urls = await scraper.get_team_list_by_tier(2027, 1)
    assert urls == ["/team/alpecin-premier-tech-2027"]

    data = await scraper.get_team(urls[0], 2027)
    assert data.name == "Alpecin - Premier Tech"
    assert data.uci_code == "APT"

    with pytest.raises(FileNotFoundError):
        await scraper.get_team("/team/missing-edition-2025", 2025)


def test_local_folder_scraper_handles_dotted_slug_without_htm_extension(tmp_path: Path) -> None:
    """Browser saves slugs with dots (e.g. 'q36.5') without appending .htm — still index them."""
    dotted_file = tmp_path / "pinarello-q36.5-pro-cycling-team-2027"
    dotted_file.write_text(
        _build_nextjs_team_html(
            name="Pinarello Q36.5 Pro Cycling Team",
            slug="pinarello-q36.5-pro-cycling-team-2027",
            code="Q36",
            type_name="UCI ProTeam",
            country_name="Switzerland",
            country_code="CH",
            editions={"pinarello-q36.5-pro-cycling-team-2027": "Pinarello Q36.5 (2027)"},
            materials={},
        ),
        encoding="utf-8",
    )

    scraper = LocalFolderScraper(tmp_path)
    t2 = scraper.get_team_list_by_tier_sync(2027, 2)
    assert t2 == ["/team/pinarello-q36.5-pro-cycling-team-2027"]
