import json
import re
from typing import Any
from urllib.parse import quote

import httpx

from app.core.config import Settings

GEMINI_API_BASE_URL = "https://generativelanguage.googleapis.com/v1beta/models"
GEMINI_FALLBACK_MODELS = ("gemini-3.8-flash", "gemini-flash-latest")
GEMINI_REQUEST_TIMEOUT_SECONDS = 90.0


def _gemini_schema(schema: dict[str, Any]) -> dict[str, Any]:
    """Convert the shared JSON schema into Gemini's response-schema subset."""
    result: dict[str, Any] = {}
    if "type" in schema:
        result["type"] = str(schema["type"]).upper()
    if "description" in schema:
        result["description"] = schema["description"]
    if "enum" in schema:
        result["enum"] = schema["enum"]
    if "required" in schema:
        result["required"] = schema["required"]
    if "items" in schema and isinstance(schema["items"], dict):
        result["items"] = _gemini_schema(schema["items"])
    if "properties" in schema and isinstance(schema["properties"], dict):
        result["properties"] = {
            name: _gemini_schema(value)
            for name, value in schema["properties"].items()
            if isinstance(value, dict)
        }
    return result


def _response_text(payload: dict[str, Any]) -> str:
    candidates = payload.get("candidates")
    if not isinstance(candidates, list):
        return ""
    text_parts: list[str] = []
    for candidate in candidates:
        if not isinstance(candidate, dict):
            continue
        content = candidate.get("content")
        if not isinstance(content, dict):
            continue
        parts = content.get("parts")
        if not isinstance(parts, list):
            continue
        for part in parts:
            if isinstance(part, dict) and isinstance(part.get("text"), str):
                text_parts.append(part["text"])
    return text_parts[0].strip() if text_parts else ""


def _parse_json_text(text: str) -> dict[str, Any]:
    """Parse JSON even when a model wraps it in a Markdown fence or short preamble."""
    cleaned = text.strip()
    if not cleaned:
        raise ValueError("Gemini returned no text")

    fenced = re.fullmatch(r"```(?:json)?\s*(.*?)\s*```", cleaned, flags=re.DOTALL | re.IGNORECASE)
    if fenced:
        cleaned = fenced.group(1).strip()

    try:
        parsed = json.loads(cleaned)
    except json.JSONDecodeError:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start < 0 or end <= start:
            raise
        parsed = json.loads(cleaned[start : end + 1])

    if not isinstance(parsed, dict):
        raise ValueError("Gemini returned a non-object JSON result")
    return parsed


def generate_json(
    *,
    settings: Settings,
    prompt: str,
    system_instruction: str,
    response_schema: dict[str, Any],
    use_google_search: bool = False,
    max_output_tokens: int = 1200,
) -> dict[str, Any]:
    if not settings.gemini_api_key:
        raise RuntimeError("Gemini AI is not configured. Add GEMINI_API_KEY to the backend first.")

    request_body: dict[str, Any] = {
        "systemInstruction": {"parts": [{"text": system_instruction}]},
        "contents": [{"role": "user", "parts": [{"text": prompt}]}],
        "generationConfig": {
            "responseMimeType": "application/json",
            "responseSchema": _gemini_schema(response_schema),
            "maxOutputTokens": max_output_tokens,
        },
    }
    if use_google_search:
        request_body["tools"] = [{"google_search": {}}]

    model_names = tuple(dict.fromkeys((settings.gemini_model, *GEMINI_FALLBACK_MODELS)))
    response: httpx.Response | None = None
    selected_model = settings.gemini_model
    try:
        # Grounded requests can take longer than a normal text generation because
        # Gemini may perform one or more web searches before returning JSON.
        # Keep connection failure detection short while allowing the provider
        # enough time to complete the search-backed response.
        timeout = httpx.Timeout(GEMINI_REQUEST_TIMEOUT_SECONDS, connect=10.0)
        with httpx.Client(timeout=timeout, trust_env=False) as client:
            for model_name in model_names:
                selected_model = model_name
                model = quote(model_name, safe="")
                response = client.post(
                    f"{GEMINI_API_BASE_URL}/{model}:generateContent",
                    headers={
                        "x-goog-api-key": settings.gemini_api_key,
                        "Content-Type": "application/json",
                    },
                    json=request_body,
                )
                if response.status_code != 404:
                    break
    except httpx.HTTPError as exc:
        raise RuntimeError("The Gemini AI provider could not be reached") from exc

    if response is None:
        raise RuntimeError("The Gemini AI provider returned no response")
    if response.status_code >= 400:
        try:
            error_payload = response.json().get("error", {})
        except (TypeError, ValueError, json.JSONDecodeError):
            error_payload = {}
        error_code = error_payload.get("status") if isinstance(error_payload, dict) else None
        if response.status_code in {401, 403}:
            raise RuntimeError("The Gemini API key was rejected; check GEMINI_API_KEY and project access")
        if response.status_code == 404:
            raise RuntimeError(f"No configured Gemini model is available: {selected_model}")
        if response.status_code == 429:
            if use_google_search:
                raise RuntimeError(
                    "Gemini Google Search is unavailable because this project has no remaining grounding quota. "
                    "Enable Google AI Studio billing, or use a public company/ATS job URL."
                )
            raise RuntimeError("The Gemini project is out of quota or rate-limited")
        if response.status_code == 400:
            raise RuntimeError("Gemini rejected the request; check the model or search settings")
        if response.status_code >= 500:
            raise RuntimeError("The Gemini service is temporarily unavailable; try again")
        suffix = f" ({error_code})" if error_code else ""
        raise RuntimeError(f"Gemini rejected the request ({response.status_code}){suffix}")

    try:
        payload = response.json()
        parsed = _parse_json_text(_response_text(payload))
    except (TypeError, ValueError, json.JSONDecodeError) as exc:
        raise RuntimeError("Gemini returned an invalid structured result") from exc
    return parsed
