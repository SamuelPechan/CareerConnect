from typing import Literal
from uuid import UUID

from pydantic import AnyHttpUrl, BaseModel, Field


class RecommendationRequest(BaseModel):
    opportunity_id: UUID
    find_more: bool = Field(
        default=False,
        description="Requests a new provider call instead of returning the latest saved recommendation run",
    )
    consent: bool = Field(
        description="Confirms the user understands that limited professional context will be sent to the AI search provider"
    )


class Recommendation(BaseModel):
    name: str
    job_title: str
    company_name: str
    profile_url: AnyHttpUrl
    source_url: AnyHttpUrl
    source_title: str
    connection_reason: str
    evidence: str
    confidence: Literal["high", "medium", "low"]
    school: str | None = None
    is_search_target: bool = False
    is_connected: bool = False


class RecommendationResponse(BaseModel):
    recommendations: list[Recommendation]
    provider_note: str
    cached: bool = False
    run_number: int = 1
    can_find_more: bool = True
