import json

import pytest

from app.core.config import Settings
from app.db.models import ExternalConnection, JobOpportunity
from app.services import gemini, job_import
from app.services.recommendations import build_connection_recommendations, find_recommendations


class FakeResponse:
    status_code = 200
    headers = {"content-type": "text/html; charset=utf-8"}
    content = b"<html>"
    text = """
    <html><head>
      <title>Fallback title</title>
      <script type="application/ld+json">
      {"@type":"JobPosting","title":"Backend Intern","hiringOrganization":{"name":"Example Labs"},"jobLocation":{"address":{"addressLocality":"Seattle","addressRegion":"WA"}},"description":"Build APIs."}
      </script>
    </head></html>
    """

    def json(self):
        return {
            "candidates": [
                {
                    "content": {
                        "parts": [
                            {
                                "text": json.dumps(
                                    {
                                        "recommendations": [
                                            {
                                                "name": "Alex Example",
                                                "job_title": "Engineering Manager",
                                                "company_name": "Example Labs",
                                                "profile_url": "https://www.linkedin.com/in/alex-example",
                                                "source_url": "https://example.com/team/alex-example",
                                                "source_title": "Example Labs team",
                                                "connection_reason": "Works on the team hiring for this role.",
                                                "evidence": "The public team page lists Alex as an Engineering Manager.",
                                                "confidence": "high",
                                            }
                                        ]
                                    }
                                )
                            }
                        ]
                    }
                }
            ]
        }


class FakeHttpClient:
    def __init__(self, **kwargs):  # noqa: ANN003
        self.kwargs = kwargs

    def __enter__(self):
        return self

    def __exit__(self, *args):  # noqa: ANN002, ANN003
        return None

    def get(self, url):  # noqa: ANN001
        return FakeResponse()

    def post(self, url, headers, json):  # noqa: ANN001, A002
        return FakeResponse()


class SimpleJobPageResponse(FakeResponse):
    text = """
    <html><head>
      <meta property="og:site_name" content="Example Careers">
      <meta property="og:description" content="Build APIs for customers.">
    </head><body><h1>Backend Engineer</h1></body></html>
    """


class LeverApiResponse:
    status_code = 200
    headers = {"content-type": "application/json"}
    content = b"{}"

    def json(self):
        return {
            "text": "Software Engineer",
            "categories": {"location": "London, UK"},
            "descriptionPlain": "Build data products.",
        }


class LeverApiClient(FakeHttpClient):
    def get(self, url):  # noqa: ANN001
        assert url == "https://api.lever.co/v0/postings/intropic/4649bd22-9d7b-4927-a367-d1a47985dc67"
        return LeverApiResponse()


def test_job_import_extracts_public_json_ld(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(job_import, "_public_host", lambda hostname: True)
    monkeypatch.setattr(job_import.httpx, "Client", FakeHttpClient)

    imported = job_import.import_job_from_url("https://jobs.example.com/backend-intern")

    assert imported.title == "Backend Intern"
    assert imported.company_name == "Example Labs"
    assert imported.location == "Seattle, WA"
    assert imported.description == "Build APIs."


def test_job_import_rejects_local_urls() -> None:
    with pytest.raises(ValueError, match="Private or local"):
        job_import.validate_public_url("http://127.0.0.1/job")


def test_ai_job_import_does_not_bypass_public_url_validation() -> None:
    settings = Settings(gemini_api_key="test-key", gemini_model="test-model")

    with pytest.raises(ValueError, match="Private or local"):
        job_import.import_job_with_ai("http://127.0.0.1/job", settings)


def test_job_import_uses_public_page_metadata_without_json_ld(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(job_import, "_public_host", lambda hostname: True)

    class SimpleJobClient(FakeHttpClient):
        def get(self, url):  # noqa: ANN001
            return SimpleJobPageResponse()

    monkeypatch.setattr(job_import.httpx, "Client", SimpleJobClient)

    imported = job_import.import_job_from_url("https://careers.example.com/backend-engineer")

    assert imported.title == "Backend Engineer"
    assert imported.company_name == "Example"
    assert imported.description == "Build APIs for customers."


def test_job_import_infers_ats_company_from_path(monkeypatch: pytest.MonkeyPatch) -> None:
    assert job_import._company_from_url("https://boards.greenhouse.io/example-labs/jobs/123") == "Example Labs"


def test_job_import_uses_lever_public_api(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(job_import, "_public_host", lambda hostname: True)
    monkeypatch.setattr(job_import.httpx, "Client", LeverApiClient)

    imported = job_import.import_job_from_url(
        "https://jobs.lever.co/intropic/4649bd22-9d7b-4927-a367-d1a47985dc67"
    )

    assert imported.title == "Software Engineer"
    assert imported.company_name == "Intropic"
    assert imported.location == "London, UK"
    assert imported.description == "Build data products."


def test_recommendation_service_parses_structured_response(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr("app.services.gemini.httpx.Client", FakeHttpClient)
    opportunity = JobOpportunity(title="Backend Intern", company_name="Example Labs", description="Build APIs.")
    settings = Settings(gemini_api_key="test-key", gemini_model="test-model")

    recommendations = find_recommendations(opportunity, None, settings)

    assert recommendations[0]["name"] == "Alex Example"
    assert recommendations[0]["source_url"] == "https://example.com/team/alex-example"


def test_gemini_parser_accepts_fenced_json() -> None:
    parsed = gemini._parse_json_text('```json\n{"recommendations": []}\n```')

    assert parsed == {"recommendations": []}


def test_recommendation_service_uses_non_person_search_targets_when_empty(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr("app.services.recommendations.generate_json", lambda **kwargs: {"recommendations": []})
    opportunity = JobOpportunity(
        title="Backend Intern",
        company_name="Example Labs",
        job_url="https://jobs.example.com/backend-intern",
    )
    settings = Settings(gemini_api_key="test-key", gemini_model="test-model")

    recommendations = find_recommendations(opportunity, None, settings)

    assert len(recommendations) == 3
    assert all(item["is_search_target"] is True for item in recommendations)


def test_recommendation_service_falls_back_when_gemini_returns_invalid_json(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    def invalid_response(**kwargs):  # noqa: ANN003
        raise RuntimeError("Gemini returned an invalid structured result")

    monkeypatch.setattr("app.services.recommendations.generate_json", invalid_response)
    opportunity = JobOpportunity(title="Backend Intern", company_name="Example Labs")
    settings = Settings(gemini_api_key="test-key", gemini_model="test-model")

    recommendations = find_recommendations(opportunity, None, settings)

    assert recommendations
    assert all(item["is_search_target"] is True for item in recommendations)


def test_recommendation_service_downgrades_broad_alumni_label_to_search_plan(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(
        "app.services.recommendations.generate_json",
        lambda **kwargs: {
            "recommendations": [
                {
                    "name": "Cal Poly Pomona alumni at Example Labs",
                    "job_title": "Unknown",
                    "company_name": "Example Labs",
                    "profile_url": "https://www.google.com/search?q=cal+poly+pomona+example+labs",
                    "source_url": "https://jobs.example.com/backend-intern",
                    "source_title": "Search result",
                    "connection_reason": "Possible school connection",
                    "evidence": "A broad search was returned.",
                    "confidence": "medium",
                }
            ]
        },
    )
    opportunity = JobOpportunity(title="Backend Intern", company_name="Example Labs")
    settings = Settings(gemini_api_key="test-key", gemini_model="test-model")

    recommendations = find_recommendations(opportunity, None, settings)

    assert recommendations[0]["is_search_target"] is True
    assert recommendations[0]["name"].startswith("Search plan:")
    assert recommendations[0]["job_title"] == "Unverified search plan"


def test_synced_connections_are_ranked_without_an_ai_call() -> None:
    opportunity = JobOpportunity(title="Backend Engineer", company_name="Example Labs")
    connections = [
        ExternalConnection(name="Jordan Example", company_name="Example Labs", job_title="Backend Engineer"),
        ExternalConnection(name="Taylor Other", company_name="Other Co", job_title="Designer"),
    ]

    recommendations = build_connection_recommendations(connections, opportunity, None)

    assert recommendations[0]["name"] == "Jordan Example"
    assert recommendations[0]["is_connected"] is True
