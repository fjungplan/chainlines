"""Schemas for public sponsor master detail/history responses."""
from typing import List, Optional
from uuid import UUID
from pydantic import BaseModel, Field


class SponsorHistoryBrand(BaseModel):
    """Child brand identity owned by a sponsor master."""
    brand_id: UUID = Field(..., description="Unique identifier for the brand")
    brand_name: str = Field(..., description="Official brand name")
    display_name: Optional[str] = Field(None, description="Optional shorter display name")
    default_hex_color: str = Field(..., description="Default jersey hex color")


class SponsorHistoryEntry(BaseModel):
    """Single sponsorship link between a sponsor brand and a team era."""
    link_id: UUID = Field(..., description="Unique identifier for the sponsor link")
    brand_id: UUID = Field(..., description="Sponsor brand ID")
    brand_name: str = Field(..., description="Sponsor brand name")
    color: str = Field(..., description="Effective jersey color (override or brand default)")
    rank_order: int = Field(..., description="Sponsor hierarchy rank for this era (1 = primary)")
    prominence_percent: int = Field(..., description="Jersey prominence percentage")
    era_id: UUID = Field(..., description="Sponsored team era ID")
    year: int = Field(..., description="Season year")
    team_node_id: UUID = Field(..., description="Parent team node ID for navigation")
    team_name: str = Field(..., description="Registered team name in that season")
    team_display_name: Optional[str] = Field(None, description="Optional team node display name")
    tier: Optional[int] = Field(None, description="UCI tier level (1, 2, 3)")
    uci_code: Optional[str] = Field(None, description="3-letter UCI code")
    country_code: Optional[str] = Field(None, description="Alpha-3 country code")


class SponsorHistorySummary(BaseModel):
    """High-level summary metrics for a sponsor master."""
    first_year: Optional[int] = Field(None, description="Earliest sponsored season year")
    last_year: Optional[int] = Field(None, description="Latest sponsored season year")
    team_count: int = Field(0, description="Number of distinct team nodes sponsored")
    era_count: int = Field(0, description="Number of distinct team eras sponsored")
    brand_count: int = Field(0, description="Number of child brands owned by this master")


class SponsorHistoryResponse(BaseModel):
    """Public chronological sponsorship history for a sponsor master."""
    master_id: UUID = Field(..., description="UUID of the sponsor master")
    legal_name: str = Field(..., description="Official legal name of the parent company")
    display_name: Optional[str] = Field(None, description="Common display name")
    industry_sector: Optional[str] = Field(None, description="Optional industry sector")
    source_url: Optional[str] = Field(None, description="Optional reference URL")
    brands: List[SponsorHistoryBrand] = Field(default_factory=list, description="Child brands")
    summary: SponsorHistorySummary = Field(..., description="Aggregate sponsorship summary")
    history: List[SponsorHistoryEntry] = Field(
        default_factory=list,
        description="Chronological sponsorship entries (year DESC, prominence DESC, tier ASC)",
    )
