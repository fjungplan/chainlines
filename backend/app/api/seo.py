"""Dynamic sitemap.xml and crawler-friendly HTML snapshots with JSON-LD."""
from html import escape as html_escape
import json
from typing import Any, Dict, List
from uuid import UUID
from xml.sax.saxutils import escape as xml_escape

from fastapi import APIRouter, Depends, Response
from fastapi.responses import HTMLResponse
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.db.database import get_db
from app.models.sponsor import SponsorMaster
from app.models.team import TeamNode
from app.services.sponsor_detail_service import SponsorDetailService
from app.services.team_detail_service import TeamDetailService

router = APIRouter(tags=["seo"])

_STATIC_PATHS: List[str] = ["/", "/about", "/changelog", "/imprint"]


def _base_url() -> str:
    return settings.PUBLIC_BASE_URL.rstrip("/")


def _format_year_span(start_year: int | None, end_year: int | None) -> str:
    if start_year is None:
        return ""
    if end_year is None:
        return f"{start_year}–present"
    if start_year == end_year:
        return f"{start_year}"
    return f"{start_year}–{end_year}"


def _safe_json_ld(payload: Dict[str, Any]) -> str:
    """Serialize JSON-LD while preventing embedded `</script>` breakout."""
    return json.dumps(payload, ensure_ascii=False).replace("<", "\\u003c").replace(">", "\\u003e")


def _render_html_shell(
    *,
    title: str,
    description: str,
    canonical_url: str,
    json_ld: Dict[str, Any],
    body_html: str,
) -> str:
    esc_title = html_escape(title, quote=True)
    esc_desc = html_escape(description, quote=True)
    esc_url = html_escape(canonical_url, quote=True)
    ld_json = _safe_json_ld(json_ld)

    return f"""<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{esc_title}</title>
  <meta name="description" content="{esc_desc}">
  <link rel="canonical" href="{esc_url}">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="ChainLines">
  <meta property="og:title" content="{esc_title}">
  <meta property="og:description" content="{esc_desc}">
  <meta property="og:url" content="{esc_url}">
  <script type="application/ld+json">{ld_json}</script>
</head>
<body>
  <main>
    <p><a href="/">ChainLines</a></p>
    {body_html}
  </main>
</body>
</html>"""


@router.head("/sitemap.xml")
async def head_sitemap() -> Response:
    """Respond to HEAD probes on /sitemap.xml without querying the database."""
    return Response(
        content=b"",
        status_code=200,
        media_type="application/xml",
        headers={"Cache-Control": "max-age=3600"},
    )


@router.get("/sitemap.xml")
async def get_sitemap(session: AsyncSession = Depends(get_db)) -> Response:
    """Generate dynamic XML sitemap for all public static, team, and sponsor pages."""
    base = _base_url()

    team_ids = (await session.execute(select(TeamNode.node_id))).scalars().all()
    master_ids = (await session.execute(select(SponsorMaster.master_id))).scalars().all()

    urls: List[str] = [f"{base}{path}" for path in _STATIC_PATHS]
    urls.extend(f"{base}/team/{node_id}" for node_id in sorted(team_ids, key=str))
    urls.extend(f"{base}/sponsor/{master_id}" for master_id in sorted(master_ids, key=str))

    entries = "".join(
        f"<url><loc>{xml_escape(url)}</loc></url>"
        for url in urls
    )
    xml_body = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
        f"{entries}"
        "</urlset>"
    )

    return Response(
        content=xml_body,
        media_type="application/xml",
        headers={"Cache-Control": "max-age=3600"},
    )


@router.get("/seo/team/{node_id}", response_class=HTMLResponse)
async def get_team_seo_snapshot(
    node_id: UUID,
    session: AsyncSession = Depends(get_db),
) -> HTMLResponse:
    """Semantic HTML snapshot + SportsOrganization JSON-LD for a team node."""
    history = await TeamDetailService.get_team_history(session, str(node_id))
    if not history:
        return HTMLResponse(
            content="<!doctype html><html lang='en'><head><title>Team not found — ChainLines</title></head><body><h1>Team not found</h1></body></html>",
            status_code=404,
        )

    base = _base_url()
    canonical_url = f"{base}/team/{history.node_id}"
    team_title = history.current_name or history.display_name or history.legal_name
    span = _format_year_span(history.founding_year, history.dissolution_year)
    title = f"{team_title} ({span}) — ChainLines" if span else f"{team_title} — ChainLines"
    era_count = len(history.timeline)
    description = (
        f"Historical timeline of {team_title} ({span}): {era_count} recorded season"
        f"{'s' if era_count != 1 else ''}, sponsors, and lineage events on ChainLines."
    )

    era_items: List[str] = []
    for era in sorted(history.timeline, key=lambda e: e.year, reverse=True):
        meta_parts = [p for p in [era.uci_code, era.country_code, f"Tier {era.tier}" if era.tier else None] if p]
        meta_text = f" ({html_escape(', '.join(meta_parts))})" if meta_parts else ""
        sponsor_links = ", ".join(
            f'<a href="/sponsor/{html_escape(str(s.master_id), quote=True)}">{html_escape(s.brand_name)}</a>'
            if s.master_id
            else html_escape(s.brand_name)
            for s in era.sponsors
        )
        sponsors_html = f" — Sponsors: {sponsor_links}" if sponsor_links else ""
        era_items.append(
            f"<li><strong>{era.year}</strong>: {html_escape(era.name)}{meta_text}{sponsors_html}</li>"
        )

    event_items: List[str] = []
    for ev in sorted(history.events, key=lambda e: e.year, reverse=True):
        rel_html = (
            f'<a href="/team/{html_escape(str(ev.related_team_id), quote=True)}">{html_escape(ev.related_team_name)}</a>'
            if ev.related_team_id
            else html_escape(ev.related_team_name)
        )
        direction = "from" if ev.direction == "INCOMING" else "to"
        event_items.append(
            f"<li><strong>{ev.year}</strong>: {html_escape(ev.event_type)} ({direction} {rel_html})</li>"
        )

    body_parts = [
        f"<h1>{html_escape(team_title)}</h1>",
        f"<p>Legal name: {html_escape(history.legal_name)}</p>",
        f"<p>Active span: {html_escape(span)}</p>",
        f'<section><h2>Seasons</h2><ul>{"".join(era_items)}</ul></section>' if era_items else "",
        f'<section><h2>Lineage Events</h2><ul>{"".join(event_items)}</ul></section>' if event_items else "",
    ]

    json_ld: Dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "SportsOrganization",
        "sport": "Cycling",
        "name": team_title,
        "legalName": history.legal_name,
        "url": canonical_url,
        "foundingDate": str(history.founding_year),
    }
    if history.dissolution_year is not None:
        json_ld["dissolutionDate"] = str(history.dissolution_year)

    return HTMLResponse(
        content=_render_html_shell(
            title=title,
            description=description,
            canonical_url=canonical_url,
            json_ld=json_ld,
            body_html="".join(body_parts),
        ),
        headers={"Cache-Control": "max-age=300"},
    )


@router.get("/seo/sponsor/{master_id}", response_class=HTMLResponse)
async def get_sponsor_seo_snapshot(
    master_id: UUID,
    session: AsyncSession = Depends(get_db),
) -> HTMLResponse:
    """Semantic HTML snapshot + Organization JSON-LD for a sponsor master."""
    history = await SponsorDetailService.get_sponsor_history(session, master_id)
    if not history:
        return HTMLResponse(
            content="<!doctype html><html lang='en'><head><title>Sponsor not found — ChainLines</title></head><body><h1>Sponsor not found</h1></body></html>",
            status_code=404,
        )

    base = _base_url()
    canonical_url = f"{base}/sponsor/{history.master_id}"
    sponsor_title = history.display_name or history.legal_name
    span = _format_year_span(history.summary.first_year, history.summary.last_year)
    title = f"{sponsor_title} Sponsorship History — ChainLines"
    description = (
        f"Cycling sponsorship history of {sponsor_title}"
        f"{f' ({span})' if span else ''}: {history.summary.team_count} team"
        f"{'s' if history.summary.team_count != 1 else ''} across "
        f"{history.summary.brand_count} brand{'s' if history.summary.brand_count != 1 else ''}."
    )

    brand_names = ", ".join(html_escape(b.brand_name) for b in history.brands)
    history_items = [
        (
            f"<li><strong>{entry.year}</strong>: "
            f'<a href="/team/{html_escape(str(entry.team_node_id), quote=True)}">{html_escape(entry.team_name)}</a>'
            f" — {html_escape(entry.brand_name)} (#{entry.rank_order}, {entry.prominence_percent}%)</li>"
        )
        for entry in history.history
    ]

    body_parts = [
        f"<h1>{html_escape(sponsor_title)}</h1>",
        f"<p>Legal name: {html_escape(history.legal_name)}</p>",
        f"<p>Sector: {html_escape(history.industry_sector)}</p>" if history.industry_sector else "",
        f"<p>Active span: {html_escape(span)}</p>" if span else "",
        f"<p>Brands: {brand_names}</p>" if brand_names else "",
        f'<section><h2>Sponsorship History</h2><ul>{"".join(history_items)}</ul></section>' if history_items else "",
    ]

    json_ld: Dict[str, Any] = {
        "@context": "https://schema.org",
        "@type": "Organization",
        "name": sponsor_title,
        "legalName": history.legal_name,
        "url": canonical_url,
    }
    if history.brands:
        json_ld["brand"] = [{"@type": "Brand", "name": b.brand_name} for b in history.brands]

    return HTMLResponse(
        content=_render_html_shell(
            title=title,
            description=description,
            canonical_url=canonical_url,
            json_ld=json_ld,
            body_html="".join(body_parts),
        ),
        headers={"Cache-Control": "max-age=300"},
    )
