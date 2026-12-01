from fastapi import APIRouter, HTTPException, Query, status
from fastapi.responses import RedirectResponse
from sqlalchemy import func, select

from app.api.deps import CurrentUser, DbSession
from app.core.config import get_settings
from app.db.models import ConnectedAccount, ExternalConnection, User
from app.schemas.integrations import (
    LinkedInStatusResponse,
    LinkedInSyncResponse,
    OAuthStartResponse,
)
from app.services.linkedin import (
    build_authorization_url,
    decode_state,
    exchange_code,
    fetch_userinfo,
    sync_connections,
    upsert_account,
)

router = APIRouter(prefix="/integrations", tags=["integrations"])


def frontend_redirect_url(status_value: str) -> str:
    settings = get_settings()
    origin = settings.allowed_frontend_origins[0] if settings.allowed_frontend_origins else "http://localhost:5173"
    return f"{origin}/connections?linkedin={status_value}"


@router.get("/linkedin/status", response_model=LinkedInStatusResponse)
def linkedin_status(user: CurrentUser, db: DbSession) -> LinkedInStatusResponse:
    settings = get_settings()
    account = db.scalar(
        select(ConnectedAccount).where(
            ConnectedAccount.user_id == user.id,
            ConnectedAccount.provider == "linkedin",
        )
    )
    connection_count = 0
    if account:
        connection_count = int(
            db.scalar(
                select(func.count(ExternalConnection.id)).where(
                    ExternalConnection.account_id == account.id,
                    ExternalConnection.user_id == user.id,
                )
            )
            or 0
        )
    capabilities = account.capabilities if account else {}
    if not settings.linkedin_is_configured:
        message = "Connect LinkedIn after adding a LinkedIn Developer app to the backend settings."
    elif not account:
        message = "LinkedIn sign-in is ready. Connection sync still requires approved LinkedIn access."
    elif not capabilities.get("connections", False):
        message = "LinkedIn is connected, but this app was not granted first-degree connection access."
    else:
        message = "LinkedIn is connected. Sync your permitted first-degree connections when you choose."
    return LinkedInStatusResponse(
        configured=settings.linkedin_is_configured,
        connected=account is not None,
        display_name=account.display_name if account else None,
        scopes=account.scopes if account else [],
        capabilities=capabilities,
        connection_count=connection_count,
        last_synced_at=account.last_synced_at if account else None,
        message=message,
    )


@router.get("/linkedin/start", response_model=OAuthStartResponse)
def start_linkedin(user: CurrentUser) -> OAuthStartResponse:
    settings = get_settings()
    if not settings.linkedin_is_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="LinkedIn is not configured on the backend yet.",
        )
    return OAuthStartResponse(authorization_url=build_authorization_url(user.id, settings))


@router.get("/linkedin/callback")
def linkedin_callback(
    db: DbSession,
    code: str | None = Query(default=None),
    state: str | None = Query(default=None),
    error: str | None = Query(default=None),
) -> RedirectResponse:
    settings = get_settings()
    if error or not code or not state:
        return RedirectResponse(frontend_redirect_url("cancelled"), status_code=status.HTTP_303_SEE_OTHER)
    try:
        user_id = decode_state(state, settings)
        if db.get(User, user_id) is None:
            raise ValueError("Unknown CareerConnect user")
        token_payload = exchange_code(code, settings)
        userinfo = fetch_userinfo(str(token_payload["access_token"]))
        upsert_account(db, user_id, token_payload, userinfo)
        db.commit()
    except Exception:
        db.rollback()
        return RedirectResponse(frontend_redirect_url("error"), status_code=status.HTTP_303_SEE_OTHER)
    return RedirectResponse(frontend_redirect_url("connected"), status_code=status.HTTP_303_SEE_OTHER)


@router.post("/linkedin/sync", response_model=LinkedInSyncResponse)
def sync_linkedin(user: CurrentUser, db: DbSession) -> LinkedInSyncResponse:
    account = db.scalar(
        select(ConnectedAccount).where(
            ConnectedAccount.user_id == user.id,
            ConnectedAccount.provider == "linkedin",
        )
    )
    if account is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="LinkedIn is not connected")
    if not account.capabilities.get("connections", False):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="LinkedIn connection access was not granted to this application.",
        )
    try:
        count = sync_connections(account, db)
    except Exception as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="LinkedIn connection sync is unavailable. The account remains connected.",
        ) from exc
    return LinkedInSyncResponse(
        synced_count=count,
        message="Your permitted LinkedIn connection data was refreshed. No messages were sent.",
    )


@router.delete("/linkedin", status_code=status.HTTP_204_NO_CONTENT)
def disconnect_linkedin(user: CurrentUser, db: DbSession) -> None:
    account = db.scalar(
        select(ConnectedAccount).where(
            ConnectedAccount.user_id == user.id,
            ConnectedAccount.provider == "linkedin",
        )
    )
    if account is None:
        return
    db.delete(account)
    db.commit()
