"""Shared Gemini generation helper with transient 503/429 retry and model fallback."""

import time
from typing import Any, List, Optional

from google import genai
from google.genai import types

FALLBACK_MODELS = [
    "gemini-3.5-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
]


def _is_transient_or_unavailable(exc: Exception) -> bool:
    msg = str(exc).upper()
    return any(
        code in msg
        for code in (
            "503",
            "504",
            "500",
            "DEADLINE_EXCEEDED",
            "UNAVAILABLE",
            "INTERNAL",
            "429",
            "RESOURCE_EXHAUSTED",
            "404",
            "NOT_FOUND",
            "10053",
            "10054",
            "TIMEOUT",
            "TIMED OUT",
            "CONNECTION",
            "RESET",
            "ABORTED",
            "EOF",
        )
    )


def generate_content_resilient(
    client: genai.Client,
    primary_model: str,
    contents: Any,
    config: Optional[types.GenerateContentConfig] = None,
) -> Any:
    """Call Gemini generate_content with short retry and fallback models on transient 503/429/404 errors."""
    candidates: List[str] = [primary_model] + [m for m in FALLBACK_MODELS if m != primary_model]
    last_exc: Optional[Exception] = None

    for idx, model_name in enumerate(candidates):
        attempts = 2 if idx == 0 else 1
        for attempt in range(attempts):
            try:
                return client.models.generate_content(
                    model=model_name,
                    contents=contents,
                    config=config,
                )
            except Exception as exc:
                last_exc = exc
                if not _is_transient_or_unavailable(exc):
                    raise
                if attempt == 0 and idx == 0:
                    time.sleep(1.2)

    assert last_exc is not None
    raise last_exc
