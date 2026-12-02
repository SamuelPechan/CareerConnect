from datetime import UTC, datetime, timedelta
from threading import Lock
from uuid import UUID

from fastapi import APIRouter, HTTPException, status
from pydantic import AnyHttpUrl, TypeAdapter, ValidationError
from sqlalchemy import select

from app.api.deps import CurrentUser, DbSession
from app.core.config import get_settings
from app.db.models import ExternalConnection, JobOpportunity, RecommendationRun
from app.schemas.recommendations import (
    Recommendation,
    RecommendationRequest,
    RecommendationResponse,
)
from app.services.recommendations import build_connection_recommendations, find_recommendations

router = APIRouter(prefix="/assistant", tags=["career assistant"])
http_url = TypeAdapter(AnyHttpUrl)
MAX_RECOMMENDATION_REQUESTS_PER_DAY = 3
_request_lock = Lock()
_request_history: dict[UUID, list[datetime]] = {}


def enforce_recommendation_limit(user_id: UUID) -> None:
    now = datetime.now(UTC)
    cutoff = now - timedelta(days=1)
    with _request_lock:
        recent = [timestamp for timestamp in _request_history.get(user_id, []) if timestamp > cutoff]
        if len(recent) >= MAX_RECOMMENDATION_REQUESTS_PER_DAY:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Recommendation limit reached for today. Try again tomorrow.",
            )
        recent.append(now)
        _request_history[user_id] = recent


def owned_opportunity(opportunity_id: UUID, user_id: UUID, db: DbSession) -> JobOpportunity:
    opportunity = db.scalar(
        select(JobOpportunity).where(JobOpportunity.id == opportunity_id, JobOpportunity.user_id == user_id)
    )
    if opportunity is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Opportunity not found")
    return opportunity


def recommendation_response(
    runs: list[RecommendationRun], *, cached: bool, can_find_more: bool | None = None
) -> RecommendationResponse:
    latest_run = runs[-1]
    recommendations: list[Recommendation] = []
    seen: set[tuple[str, str]] = set()
    for run in runs:
        for item in run.recommendations:
            try:
                item["profile_url"] = str(http_url.validate_python(item.get("profile_url", "")))
                item["source_url"] = str(http_url.validate_python(item.get("source_url", "")))
                recommendation = Recommendation.model_validate(item)
            except (ValidationError, TypeError, ValueError):
                continue
            if recommendation.is_search_target:
                if not recommendation.name.casefold().startswith("search plan:"):
                    recommendation.name = f"Search plan: {recommendation.name}"
                recommendation.job_title = "Unverified search plan"
                recommendation.confidence = "low"
            key = (recommendation.name.casefold(), str(recommendation.profile_url))
            if key not in seen:
                seen.add(key)
                recommendations.append(recommendation)
    return RecommendationResponse(
        recommendations=recommendations,
        provider_note=latest_run.provider_note,
        cached=cached,
        run_number=latest_run.run_number,
        can_find_more=latest_run.can_find_more if can_find_more is None else can_find_more,
    )


@router.get("/recommendations/{opportunity_id}", response_model=RecommendationResponse | None)
def get_recommendation_cache(
    opportunity_id: UUID, user: CurrentUser, db: DbSession
) -> RecommendationResponse | None:
    owned_opportunity(opportunity_id, user.id, db)
    runs = list(db.scalars(
        select(RecommendationRun)
        .where(
            RecommendationRun.opportunity_id == opportunity_id,
            RecommendationRun.user_id == user.id,
        )
        .order_by(RecommendationRun.run_number)
    ))
    return recommendation_response(runs, cached=True) if runs else None


@router.post("/recommendations", response_model=RecommendationResponse)
def recommend_connections(
    payload: RecommendationRequest, user: CurrentUser, db: DbSession
) -> RecommendationResponse:
    opportunity = owned_opportunity(payload.opportunity_id, user.id, db)
    existing_runs = list(db.scalars(
        select(RecommendationRun)
        .where(
            RecommendationRun.opportunity_id == opportunity.id,
            RecommendationRun.user_id == user.id,
        )
        .order_by(RecommendationRun.run_number)
    ))
    latest_run = existing_runs[-1] if existing_runs else None
    if existing_runs and not payload.find_more:
        return recommendation_response(existing_runs, cached=True)
    if not payload.consent:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Confirm the AI research consent before requesting more recommendations",
        )
    excluded_names = {
        str(item.get("name", "")).strip()
        for previous_run in existing_runs
        for item in previous_run.recommendations
        if str(item.get("name", "")).strip()
    }
    synced_connections = list(
        db.scalars(
            select(ExternalConnection)
            .where(
                ExternalConnection.user_id == user.id,
                ExternalConnection.provider == "linkedin",
            )
            .order_by(ExternalConnection.name)
        )
    )
    can_find_more = True
    provider_note: str | None = None
    if synced_connections:
        raw_recommendations = build_connection_recommendations(
            synced_connections, opportunity, user.profile, excluded_names
        )
        if raw_recommendations:
            provider_note = (
                "These suggestions came from your permitted first-degree LinkedIn connections. "
                "No AI request was used; verify each person’s current role before saving."
            )
        else:
            provider_note = (
                "There are no new synced LinkedIn connections to recommend for this job. "
                "No AI request was used."
            )
            can_find_more = False
    else:
        enforce_recommendation_limit(user.id)
        try:
            raw_recommendations = find_recommendations(
                opportunity, user.profile, get_settings(), excluded_names=excluded_names
            )
        except RuntimeError as exc:
            raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc

    recommendations: list[Recommendation] = []
    for item in raw_recommendations:
        try:
            item["profile_url"] = str(http_url.validate_python(item.get("profile_url", "")))
            item["source_url"] = str(http_url.validate_python(item.get("source_url", "")))
            recommendations.append(Recommendation.model_validate(item))
        except (ValidationError, TypeError, ValueError):
            continue
    has_search_targets = any(recommendation.is_search_target for recommendation in recommendations)
    if provider_note is None:
        provider_note = (
            "No individual was auto-identified, so these are role-based public search targets. Review the results before "
            "saving a person."
            if has_search_targets
            else "These are AI-assisted suggestions based on the job and profile context, not live-verified endorsements. "
            "Review every public source before saving anyone."
        )
    run = RecommendationRun(
        user_id=user.id,
        opportunity_id=opportunity.id,
        run_number=(latest_run.run_number + 1) if latest_run else 1,
        recommendations=[recommendation.model_dump(mode="json") for recommendation in recommendations],
        provider_note=provider_note,
        can_find_more=can_find_more,
    )
    db.add(run)
    db.commit()
    db.refresh(run)
    return recommendation_response([*existing_runs, run], cached=False, can_find_more=can_find_more)
