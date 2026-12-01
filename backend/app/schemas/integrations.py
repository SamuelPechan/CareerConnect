from datetime import datetime

from pydantic import BaseModel


class LinkedInStatusResponse(BaseModel):
    provider: str = "linkedin"
    configured: bool
    connected: bool
    display_name: str | None = None
    scopes: list[str] = []
    capabilities: dict[str, bool] = {}
    connection_count: int = 0
    last_synced_at: datetime | None = None
    message: str


class OAuthStartResponse(BaseModel):
    authorization_url: str


class LinkedInSyncResponse(BaseModel):
    provider: str = "linkedin"
    synced_count: int
    message: str
