"""CyclingFlash scraper implementation."""
import re
import hashlib
from typing import Optional, List, Dict
from bs4 import BeautifulSoup
from pydantic import BaseModel, Field
from app.scraper.base import BaseScraper
from app.scraper.llm.models import SponsorInfo


class ScrapedTeamData(BaseModel):
    """Data scraped from a team's detail page."""
    name: str
    uci_code: Optional[str] = None
    tier_level: Optional[int] = None
    country_code: Optional[str] = Field(default=None, description="3-letter IOC/UCI code")
    sponsors: list[SponsorInfo] = Field(default_factory=list)
    previous_season_url: Optional[str] = None
    season_year: int
    extraction_confidence: Optional[float] = Field(
        default=None,
        description="Confidence of sponsor extraction (if LLM was used)"
    )
    available_years: List[int] = Field(
        default_factory=list,
        description="Years available in team history dropdown (for identity matching)"
    )
    dissolution_year: Optional[int] = Field(
        default=None,
        description="Year the team dissolved (derived from max year in identity group)"
    )
    team_identity_id: Optional[str] = Field(
        default=None,
        description="Stable identity hash derived from team history dropdown"
    )
    editions: Dict[str, str] = Field(
        default_factory=dict,
        description="Full map of edition slugs to names (e.g. {'slug-2024': 'Name (2024)'})"
    )

class CyclingFlashParser:
    """Parser for CyclingFlash HTML."""
    
    # Tier section headers as they appear on CyclingFlash
    TIER_HEADERS = {
        1: ["trade team 1", "uci worldteam"],
        2: ["trade team 2", "uci professional continental team", "uci proteam"],
        3: ["trade team 3", "uci continental team"],
    }
    
    def parse_team_list(self, html: str, target_tier: int = None) -> list[str]:
        """Extract team URLs from list page.
        
        Args:
            html: Raw HTML of team list page
            target_tier: If provided, only return teams from this tier section
            
        Returns:
            List of team URLs (paths)
        """
        soup = BeautifulSoup(html, 'html.parser')
        urls = []
        
        # Simple extraction: all team links
        for link in soup.find_all('a', href=True):
            # Filter out sidebar/nav links (li parents)
            if link.find_parent('li'):
                continue
            href = link.get('href')
            if href and '/team/' in href and not href.endswith('/teams'):
                if href not in urls:
                    urls.append(href)
        
        return urls
    
    def parse_team_list_by_tier(self, html: str) -> dict[int, list[str]]:
        """Parse team list and group URLs by tier section.
        
        This is an optimization for when only specific tiers are needed.
        
        Returns:
            Dict mapping tier level (1, 2, 3) to list of team URLs
        """
        soup = BeautifulSoup(html, 'html.parser')
        
        # Try to find tier sections by headers
        result = {1: [], 2: [], 3: []}
        current_tier = None
        
        # Look for section headers (h2, h3, or div with tier keywords)
        for element in soup.find_all(['h2', 'h3', 'div', 'section', 'a']):
            text = element.get_text(strip=True).lower()
            
            # Check if this is a tier header
            for tier, keywords in self.TIER_HEADERS.items():
                if any(kw in text for kw in keywords):
                    current_tier = tier
                    break
            
            # If it's a team link and we know the tier, add it
            if element.name == 'a':
                # Filter out sidebar/nav links (li parents)
                if element.find_parent('li'):
                    continue
                href = element.get('href', '')
                if '/team/' in href and not href.endswith('/teams'):
                    if current_tier and href not in result[current_tier]:
                        result[current_tier].append(href)
        
        return result


    def _extract_nextjs_team_payload(self, soup: BeautifulSoup) -> Optional[dict]:
        """Extract the structured ``data`` object from a redesigned Next.js team page.

        Newer pages embed ``team``, ``editions``, and ``materialsByType`` directly
        inside a ``self.__next_f.push([1, "..."])`` script chunk. Parsing that JSON
        is far more reliable than scraping CSS classes or legacy ``<table>`` tags.
        """
        import json

        for script in soup.find_all("script"):
            script_text = script.string
            if not script_text or '"materialsByType"' not in script_text and '\\"materialsByType\\"' not in script_text:
                continue

            push_match = re.search(
                r'self\.__next_f\.push\(\[1,\s*("(?:\\.|[^"\\])*")\s*\]\)',
                script_text,
                re.DOTALL,
            )
            if not push_match:
                continue
            try:
                decoded_chunk = json.loads(push_match.group(1))
            except json.JSONDecodeError:
                continue

            # Find the JSON object containing `"data": {"team": {` (whitespace-tolerant)
            data_match = re.search(r'"data"\s*:\s*\{\s*"team"\s*:\s*\{', decoded_chunk)
            if not data_match:
                continue
            brace_start = decoded_chunk.find("{", data_match.start() + len('"data"'))
            if brace_start == -1:
                continue

            depth = 0
            in_str = False
            escaped = False
            end_pos = -1
            for pos in range(brace_start, len(decoded_chunk)):
                ch = decoded_chunk[pos]
                if escaped:
                    escaped = False
                    continue
                if ch == "\\":
                    escaped = True
                    continue
                if ch == '"':
                    in_str = not in_str
                    continue
                if not in_str:
                    if ch == "{":
                        depth += 1
                    elif ch == "}":
                        depth -= 1
                        if depth == 0:
                            end_pos = pos + 1
                            break

            if end_pos == -1:
                continue
            try:
                data_obj = json.loads(decoded_chunk[brace_start:end_pos])
            except json.JSONDecodeError:
                continue
            if isinstance(data_obj, dict) and isinstance(data_obj.get("team"), dict):
                return data_obj
        return None

    def _build_from_nextjs_payload(
        self,
        payload: dict,
        team_id_slug: str,
        fallback_year: Optional[int],
    ) -> ScrapedTeamData:
        """Build ``ScrapedTeamData`` from the decoded Next.js team ``data`` payload."""
        from app.scraper.utils.country_mapper import map_country_to_code
        from app.scraper.utils.sponsor_extractor import extract_title_sponsors
        from app.scraper.utils.tier_mapper import map_tier_label_to_level
        import datetime

        team = payload.get("team") or {}
        slug = team.get("slug") or team_id_slug
        match = re.search(r"-(\d{4})(?:-[^/]+)?$", slug)
        if match:
            season_year = int(match.group(1))
        elif fallback_year:
            season_year = fallback_year
        else:
            raise ValueError(f"Could not extract season year from team_id_slug: {slug}")

        name = (team.get("name") or "").strip() or "Unknown"
        raw_uci = (team.get("code") or "").strip().upper() or None
        uci_code = raw_uci if raw_uci and re.match(r"^[A-Z0-9]{3}$", raw_uci) else None

        team_type = team.get("type") or {}
        raw_tier = team_type.get("name") if isinstance(team_type, dict) else None
        tier_level = map_tier_label_to_level(raw_tier, season_year)

        country_obj = team.get("country") or {}
        raw_country = (
            country_obj.get("code") or country_obj.get("name")
            if isinstance(country_obj, dict)
            else None
        )
        country_code = map_country_to_code(raw_country)

        # Title sponsors from team name + deduped equipment sponsors from materialsByType
        sponsors: List[SponsorInfo] = []
        seen_lower: set[str] = set()
        for t_name in extract_title_sponsors(name):
            clean = t_name.strip()
            if clean and clean.lower() not in seen_lower:
                sponsors.append(SponsorInfo(brand_name=clean, type="TITLE"))
                seen_lower.add(clean.lower())

        materials = payload.get("materialsByType") or {}
        if isinstance(materials, dict):
            for entries in materials.values():
                if not isinstance(entries, list):
                    continue
                for entry in entries:
                    if not isinstance(entry, dict):
                        continue
                    eq_name = (entry.get("name") or entry.get("brandName") or "").strip()
                    if not eq_name or eq_name.lower() in seen_lower:
                        continue
                    brand_obj = entry.get("brand") if isinstance(entry.get("brand"), dict) else {}
                    website = entry.get("website") or brand_obj.get("website")
                    sponsors.append(
                        SponsorInfo(
                            brand_name=eq_name,
                            type="EQUIPMENT",
                            source_url=website or None,
                        )
                    )
                    seen_lower.add(eq_name.lower())

        editions_raw = payload.get("editions") or {}
        editions_data_dict = editions_raw if isinstance(editions_raw, dict) else {}
        team_identity_id = None
        dissolution_year = None
        if editions_data_dict:
            sorted_slugs = sorted(editions_data_dict.keys())
            team_identity_id = hashlib.md5(":".join(sorted_slugs).encode()).hexdigest()[:16]
            years = [
                int(m.group(1))
                for s in sorted_slugs
                if (m := re.search(r"-(\d{4})$", s))
            ]
            if years:
                max_year = max(years)
                current_year = datetime.datetime.now().year
                if max_year < current_year:
                    dissolution_year = max_year

        return ScrapedTeamData(
            name=name,
            uci_code=uci_code,
            tier_level=tier_level,
            country_code=country_code,
            sponsors=sponsors,
            previous_season_url=None,
            season_year=season_year,
            available_years=[],
            dissolution_year=dissolution_year,
            team_identity_id=team_identity_id,
            editions=editions_data_dict,
        )

    def parse_team_detail(self, html_content: str, team_id_slug: str, fallback_year: Optional[int] = None) -> ScrapedTeamData:
        """
        Parse team detail page to extract:
        - Team name
        - UCI code
        - Tier level
        - Country code
        - Sponsors (title and equipment)
        - Previous season URL
        - Season year (derived from team_id_slug)
        - Team identity ID (stable hash across seasons)
        - Dissolution year (if applicable)
        - All available editions (for identity matching)
        
        Args:
            html_content: Raw HTML of the team detail page.
            team_id_slug: The slug used to identify the team and season (e.g., "team-name-2024").
                          This is used to derive the season_year.
            fallback_year: Optional year to use if extraction from slug fails.
        
        Returns:
            A ScrapedTeamData object containing the extracted information.
        """
        soup = BeautifulSoup(html_content, 'html.parser')

        # Prefer structured Next.js JSON payload (redesigned team pages)
        nextjs_payload = self._extract_nextjs_team_payload(soup)
        if nextjs_payload is not None:
            return self._build_from_nextjs_payload(nextjs_payload, team_id_slug, fallback_year)
        
        # Extract season_year from team_id_slug
        # Handle slugs with suffixes like "team-name-2026-2" (duplicate handling)
        match = re.search(r'-(\d{4})(?:-[^/]+)?$', team_id_slug)
        
        if match:
            season_year = int(match.group(1))
        elif fallback_year:
            # Fallback to provided year (e.g. from the list page context)
            season_year = fallback_year
        else:
            raise ValueError(f"Could not extract season year from team_id_slug: {team_id_slug}")
        
        # Extract name from H1 (remove year suffix)
        header = soup.select_one('h1')
        raw_name = header.get_text(strip=True) if header else "Unknown"
        name = re.sub(r'\s*\(\d{4}\)\s*$', '', raw_name)
        
        # Metadata table parsing
        uci_code = None
        raw_tier = None
        country_code = None
        
        table = soup.find('table')
        if table:
            for tr in table.find_all('tr'):
                cells = tr.find_all(['td', 'th'])
                if len(cells) >= 2:
                    label = cells[0].get_text(strip=True).lower()
                    value = cells[1].get_text(strip=True)
                    if 'code' in label:
                        uci_code = value
                    elif 'category' in label:
                        raw_tier = value
                    elif 'country' in label:
                        country_code = value

        # Map tier level
        from app.scraper.utils.tier_mapper import map_tier_label_to_level
        tier_level = map_tier_label_to_level(raw_tier, season_year)
        
        # Map country code
        from app.scraper.utils.country_mapper import map_country_to_code
        country_code = map_country_to_code(country_code)
        
        # Extract TITLE sponsors from team name (most prominent)
        from app.scraper.utils.sponsor_extractor import extract_title_sponsors
        title_sponsors = extract_title_sponsors(name)
        
        # Extract EQUIPMENT sponsors from brand links
        equipment_sponsors = []
        for link in soup.select('a[href*="/brands/"]'):
            sponsor_name = link.get_text(strip=True)
            if sponsor_name and sponsor_name not in equipment_sponsors:
                equipment_sponsors.append(sponsor_name)
        
        # Combine: Title sponsors first (primary), then equipment sponsors
        combined_sponsors = title_sponsors.copy()
        for s in equipment_sponsors:
            if s not in combined_sponsors:  # Avoid duplicates
                combined_sponsors.append(s)
        
        # Convert to SponsorInfo (without parent company at parse time)
        sponsors = [SponsorInfo(brand_name=s) for s in combined_sponsors]
        
        # Extract previous season link (if any)
        # Search for links containing "Season" or similar patterns
        prev_url = None
        prev_link = soup.find('a', string=re.compile(r"Previous Season", re.I))
        if prev_link:
            prev_url = prev_link.get('href')
        
        
        # Extract team identity from Next.js streaming data (editions object)
        # CyclingFlash embeds team lineage in __next_f.push script tags
        # Format: self.__next_f.push([...,"editions":{"slug-2026":"Name (2026)",...},...])
        team_identity_id = None
        editions_data_dict = {}
        
        # Find all script tags containing __next_f.push
        scripts = soup.find_all('script')
        editions_slugs = []

        import json

        for script in scripts:
            script_text = script.string
            if not script_text:
                continue

            # Robust Parsing Strategy: Find "editions" key then find nearest {
            # This handles both escaped \"editions\":{ and unescaped "editions":{
            
            if "editions" in script_text:
                key_idx = script_text.find("editions")
                
                # Find the opening brace after the key
                brace_start = script_text.find("{", key_idx)
                
                if brace_start != -1:
                    # Verify it looks like a key-value pair (must contain colon)
                    segment = script_text[key_idx:brace_start]
                    if ":" in segment and len(segment) < 20:
                        # Proceed
                        pass
                    else:
                        continue
                        
                    # Extract the JSON object by bracket counting
                    nesting = 0
                    json_str = ""
                    found_end = False
                    
                    for i in range(brace_start, len(script_text)):
                        char = script_text[i]
                        json_str += char
                        
                        if char == '{':
                            nesting += 1
                        elif char == '}':
                            nesting -= 1
                        
                        if nesting == 0:
                            found_end = True
                            break
                    
                    if found_end:
                        # Unescape the JSON string found inside the JS string
                        # It usually has escaped quotes: \"key\": \"value\"
                        clean_json = json_str.replace('\\"', '"')
                        clean_json = clean_json.replace('\\\\', '\\') # Handle escaped backslashes too if any

                        # print(f"DEBUG: Extracted JSON: {clean_json[:50]}...")

                        try:
                            parsed_editions = json.loads(clean_json)
                            # Verify content looks like editions map
                            # Keys should satisfy regex or just be checked later
                            editions_slugs = list(parsed_editions.keys())
                            if editions_slugs:
                                # Found it!
                                # print(f"DEBUG: Successfully parsed {len(editions_slugs)} editions")
                                
                                # Convert simple name values to the dict format expected
                                # Or just store them as is if they match ScrapedTeamData expectation
                                # ScrapedTeamData.editions is Dict[str, str]
                                
                                editions_data_dict = parsed_editions
                                break
                        except json.JSONDecodeError:
                            continue

        
        # Generate identity from the sorted list of edition slugs
        dissolution_year = None
        
        if editions_slugs:
            # Sort slugs to ensure consistent identity across all pages
            sorted_slugs = sorted(editions_slugs)
            # Create hash from all slugs combined
            identity_source = ':'.join(sorted_slugs)
            team_identity_id = hashlib.md5(identity_source.encode()).hexdigest()[:16]
            
            # Calculate dissolution year
            # If the current season_year is the last year in the editions list,
            # then this team identity effectively dissolves/ends this year.
            years = []
            for slug in sorted_slugs:
                # Typical format: team-name-2023
                # We look for 4 digits at the end of the slug
                m = re.search(r'-(\d{4})$', slug)
                if m:
                    years.append(int(m.group(1)))
            
            if years:
                max_year = max(years)
                # If the max year in the dropdown is LESS than the current real-world year,
                # then the team definitely dissolved/ended in the past.
                # We avoid using <= season_year because for current/future seasons, 
                # max_year equals season_year but the team is active.
                import datetime
                current_year = datetime.datetime.now().year
                
                if max_year < current_year:
                    dissolution_year = max_year
        
        
        return ScrapedTeamData(
            name=name,
            uci_code=uci_code,
            tier_level=tier_level,
            country_code=country_code,
            sponsors=sponsors,
            previous_season_url=prev_url,
            season_year=season_year,
            available_years=[],  # Not using dropdown anymore
            dissolution_year=dissolution_year,
            team_identity_id=team_identity_id,
            editions=editions_data_dict # Store full editions
        )


    def _get_text(self, soup: BeautifulSoup, selector: str) -> Optional[str]:
        """Safely extract text from selector."""
        elem = soup.select_one(selector)
        return elem.get_text(strip=True) if elem else None

class CyclingFlashScraper(BaseScraper):
    """Scraper for CyclingFlash website."""
    
    BASE_URL = "https://cyclingflash.com"
    
    def __init__(self, **kwargs):
        super().__init__(**kwargs)
        self._parser = CyclingFlashParser()
    
    async def get_team_list(self, year: int) -> list[str]:
        """Get list of team URLs for a given year."""
        url = f"{self.BASE_URL}/teams/{year}"
        html = await self.fetch(url)
        return self._parser.parse_team_list(html)
    
    async def get_team_list_by_tier(self, year: int, tier: int) -> list[str]:
        """Get list of team URLs for a specific tier in a given year.
        
        This is an optimization - if the site groups teams by tier,
        we can skip fetching details for teams outside the target tier.
        
        Falls back to full list if tier detection fails.
        """
        url = f"{self.BASE_URL}/teams/{year}"
        html = await self.fetch(url)
        
        tier_results = self._parser.parse_team_list_by_tier(html)
        
        if tier_results.get(tier):
            return tier_results[tier]
        
        # Fallback: return all teams if tier parsing didn't work
        return self._parser.parse_team_list(html)
    
    async def get_team(self, path: str, season_year: int) -> ScrapedTeamData:
        """Get team details from a team page."""
        url = f"{self.BASE_URL}{path}" if not path.startswith("http") else path
        html = await self.fetch(url)
        return self._parser.parse_team_detail(html, team_id_slug=path.rsplit('/', 1)[-1], fallback_year=season_year)
