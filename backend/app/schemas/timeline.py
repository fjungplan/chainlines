from typing import List, Optional
from pydantic import BaseModel, Field


class SponsorComposition(BaseModel):
    brand: str
    brand_id: Optional[str] = None
    master_id: Optional[str] = None
    color: str = Field(pattern=r"^#([A-Fa-f0-9]{6})$")
    prominence: int = Field(ge=0, le=100)


class TimelineEra(BaseModel):
    era_id: str
    year: int
    name: str
    tier: Optional[int] = None
    uci_code: Optional[str] = None
    country_code: Optional[str] = None
    sponsors: List[SponsorComposition] = []


class TimelineNode(BaseModel):
    id: str
    display_name: Optional[str] = None
    legal_name: Optional[str] = None
    founding_year: int
    dissolution_year: Optional[int] = None
    eras: List[TimelineEra] = []


class TimelineLink(BaseModel):
    source: str
    target: str
    year: int
    type: str


class TimelineChain(BaseModel):
    id: str
    node_ids: List[str]
    start_year: int
    end_year: int
    family_id: str
    y_index: int


class TimelineFamily(BaseModel):
    id: str
    chain_ids: List[str]
    min_start: int
    max_end: int
    lane_count: int


class TimelineMeta(BaseModel):
    year_range: List[int]
    node_count: int
    link_count: int


class TimelineResponse(BaseModel):
    nodes: List[TimelineNode]
    links: List[TimelineLink]
    meta: TimelineMeta
    chains: Optional[List[TimelineChain]] = None
    families: Optional[List[TimelineFamily]] = None
