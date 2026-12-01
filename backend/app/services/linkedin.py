from datetime import UTC, datetime, timedelta
from typing import Any
from urllib.parse import urlencode
from uuid import UUID

import httpx
from jose import JWTError, jwt
from sqlalchemy import select

from app.core.config import Settings
from app.core.security import decrypt_provider_token, encrypt_provider_token
from app.db.models import ConnectedAccount, ExternalConnection

LINKEDIN_AUTHORIZE_URL = "https://www.linkedin.com/oauth/v2/authorization"
LINKEDIN_TOKEN_URL = "https://www.linkedin.com/oauth/v2/accessToken"
LINKEDIN_USERINFO_URL = "https://api.linkedin.com/v2/userinfo"
LINKEDIN_CONNECTIONS_URL = "https://api.linkedin.com/v2/connections"
OAUTH_STATE_TTL_MINUTES = 10


def build_authorization_url(user_id: UUID, settings: Settings) -> str:
    state = jwt.encode(
        {
            "sub": str(user_id),
            "purpose": "linkedin_connect",
            "exp": datetime.now(UTC) + timedelta(minutes=OAUTH_STATE_TTL_MINUTES),
        },
        settings.jwt_secret_key,
        algorithm=settings.jwt_algorithm,
    )
    query = urlencode(
        {
            "response_type": "code",
            "client_id": settings.linkedin_client_id,
            "redirect_uri": settings.linkedin_callback_uri,
            "state": state,
            "scope": " ".join(settings.linkedin_scopes),
        }
    )
    return f"{LINKEDIN_AUTHORIZE_URL}?{query}"


def decode_state(state: str, settings: Settings) -> UUID:
    payload = jwt.decode(state, settings.jwt_secret_key, algorithms=[settings.jwt_algorithm])
    if payload.get("purpose") != "linkedin_connect" or not payload.get("sub"):
        raise JWTError("Invalid LinkedIn authorization state")
    return UUID(str(payload["sub"]))


def exchange_code(code: str, settings: Settings) -> dict[str, Any]:
    with httpx.Client(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
        response = client.post(
            LINKEDIN_TOKEN_URL,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": settings.linkedin_callback_uri,
                "client_id": settings.linkedin_client_id,
                "client_secret": settings.linkedin_client_secret,
            },
        )
        response.raise_for_status()
        return response.json()


def fetch_userinfo(access_token: str) -> dict[str, Any]:
    with httpx.Client(timeout=httpx.Timeout(15.0, connect=5.0)) as client:
        response = client.get(LINKEDIN_USERINFO_URL, headers={"Authorization": f"Bearer {access_token}"})
        response.raise_for_status()
        return response.json()


def upsert_account(db: Any, user_id: UUID, token_payload: dict[str, Any], userinfo: dict[str, Any]) -> ConnectedAccount:
    scopes = str(token_payload.get("scope", "")).split()
    account = db.scalar(
        select(ConnectedAccount).where(
            ConnectedAccount.user_id == user_id,
            ConnectedAccount.provider == "linkedin",
        )
    )
    if account is None:
        account = ConnectedAccount(user_id=user_id, provider="linkedin", provider_user_id=str(userinfo["sub"]))
    account.provider_user_id = str(userinfo["sub"])
    account.display_name = str(userinfo.get("name") or userinfo.get("given_name") or "LinkedIn member")
    account.scopes = scopes
    account.capabilities = {
        "connections": "r_1st_connections" in scopes,
        "messaging": False,
    }
    account.access_token_encrypted = encrypt_provider_token(str(token_payload["access_token"]))
    refresh_token = token_payload.get("refresh_token")
    account.refresh_token_encrypted = encrypt_provider_token(str(refresh_token)) if refresh_token else None
    expires_in = token_payload.get("expires_in")
    account.expires_at = datetime.now(UTC) + timedelta(seconds=int(expires_in)) if expires_in else None
    db.add(account)
    db.commit()
    db.refresh(account)
    return account


def _localized_value(field: object) -> str | None:
    if not isinstance(field, dict):
        return None
    localized = field.get("localized")
    if isinstance(localized, dict) and localized:
        return str(next(iter(localized.values())))
    return None


def _connection_name(connection: dict[str, Any]) -> str | None:
    decorated = connection.get("to~")
    if isinstance(decorated, dict):
        first_name = _localized_value(decorated.get("firstName")) or ""
        last_name = _localized_value(decorated.get("lastName")) or ""
        name = f"{first_name} {last_name}".strip()
        if name:
            return name
    return None


def sync_connections(account: ConnectedAccount, db: Any) -> int:
    access_token = decrypt_provider_token(account.access_token_encrypted)
    total = 0
    start = 0
    with httpx.Client(timeout=httpx.Timeout(20.0, connect=5.0)) as client:
        while start < 500:
            response = client.get(
                LINKEDIN_CONNECTIONS_URL,
                params={
                    "q": "viewer",
                    "start": start,
                    "count": 50,
                    "projection": "(elements(*(to~)),paging)",
                },
                headers={"Authorization": f"Bearer {access_token}"},
            )
            response.raise_for_status()
            payload = response.json()
            elements = payload.get("elements", [])
            if not isinstance(elements, list):
                break
            for connection in elements:
                if not isinstance(connection, dict) or not connection.get("to"):
                    continue
                external_id = str(connection["to"])
                record = db.scalar(
                    select(ExternalConnection).where(
                        ExternalConnection.user_id == account.user_id,
                        ExternalConnection.provider == "linkedin",
                        ExternalConnection.external_id == external_id,
                    )
                )
                name = _connection_name(connection)
                if not name:
                    continue
                if record is None:
                    record = ExternalConnection(
                        user_id=account.user_id,
                        account_id=account.id,
                        provider="linkedin",
                        external_id=external_id,
                        name=name,
                    )
                record.account_id = account.id
                record.name = name
                record.profile_url = None
                db.add(record)
                total += 1
            paging = payload.get("paging") if isinstance(payload.get("paging"), dict) else {}
            page_count = int(paging.get("count", len(elements)) or 0)
            if len(elements) < 50 or page_count == 0:
                break
            start += len(elements)
        account.last_synced_at = datetime.now(UTC)
        db.add(account)
        db.commit()
    return total
