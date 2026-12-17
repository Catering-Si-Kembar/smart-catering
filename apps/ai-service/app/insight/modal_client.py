from __future__ import annotations

import asyncio
import importlib
import ipaddress
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Mapping, Sequence
from typing import Any, Final

from app.http_pool import get_pooled_async_httpx_client
from app.insight.ports import (
    InsightConfigurationError,
    InsightRateLimitError,
    InsightTimeoutError,
    InsightUpstreamError,
    ModalSLMCompletion,
)
from app.prompts.profiles import get_generation_profile

_COLD_START_THRESHOLD_MS: Final[int] = 4000
_COLD_START_HEADERS: Final[tuple[str, ...]] = ("x-modal-cold-start", "x-cold-start")


def _is_private_lan_url(base_url: str) -> bool:
    """Return True when base_url targets localhost or a private/loopback/link-local LAN IP."""
    parsed = urllib.parse.urlparse(base_url)
    if parsed.scheme not in {"http", "https"}:
        return False
    host = (parsed.hostname or "").strip().lower()
    if not host:
        return False
    if host == "localhost":
        return True
    try:
        ip_obj = ipaddress.ip_address(host)
    except ValueError:
        return False
    return bool(ip_obj.is_private or ip_obj.is_loopback or ip_obj.is_link_local)


def _extract_cold_start_flag(headers: Mapping[str, str], latency_ms: int) -> bool:
    lower_headers = {k.lower(): v.strip().lower() for k, v in headers.items()}
    for header_name in _COLD_START_HEADERS:
        raw = lower_headers.get(header_name)
        if raw in {"1", "true", "yes"}:
            return True
        if raw in {"0", "false", "no"}:
            return False
    return latency_ms >= _COLD_START_THRESHOLD_MS


async def _post_json(
    *,
    url: str,
    headers: Mapping[str, str],
    json_body: dict[str, Any],
    timeout_seconds: float,
) -> tuple[int, Mapping[str, str], Any]:
    """Perform async JSON POST via httpx when optional insight extra is installed, else urllib."""
    client = get_pooled_async_httpx_client()
    if client is not None:
        httpx = importlib.import_module("httpx")
        try:
            response = await client.post(
                url=url,
                headers=dict(headers),
                json=json_body,
                timeout=timeout_seconds,
            )
            body = response.json() if response.content else {}
            return int(response.status_code), dict(response.headers), body
        except httpx.TimeoutException as exc:
            raise InsightTimeoutError("Modal vLLM inference request timed out.") from exc
        except httpx.HTTPError as exc:
            raise InsightUpstreamError(
                "Modal vLLM HTTP transport failed.",
                retryable=True,
            ) from exc
        except ValueError as exc:
            raise InsightUpstreamError("Modal vLLM returned invalid JSON payload.") from exc

    return await asyncio.to_thread(
        _urllib_post_json_sync,
        url=url,
        headers=headers,
        json_body=json_body,
        timeout_seconds=timeout_seconds,
    )


def _urllib_post_json_sync(
    *,
    url: str,
    headers: Mapping[str, str],
    json_body: dict[str, Any],
    timeout_seconds: float,
) -> tuple[int, Mapping[str, str], Any]:
    data_bytes = json.dumps(json_body, ensure_ascii=False).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=data_bytes,
        headers=dict(headers),
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout_seconds) as resp:  # noqa: S310
            raw = resp.read().decode("utf-8")
            parsed = json.loads(raw) if raw.strip() else {}
            resp_headers = {k: v for k, v in resp.headers.items()}
            return int(resp.status), resp_headers, parsed
    except urllib.error.HTTPError as exc:
        raw_err = exc.read().decode("utf-8", errors="replace")
        try:
            parsed_err: Any = json.loads(raw_err) if raw_err.strip() else {}
        except ValueError:
            parsed_err = {"detail": raw_err[:200]}
        err_headers = {k: v for k, v in exc.headers.items()} if exc.headers else {}
        return int(exc.code), err_headers, parsed_err
    except TimeoutError as exc:
        raise InsightTimeoutError("Modal vLLM inference request timed out.") from exc
    except urllib.error.URLError as exc:
        if isinstance(exc.reason, TimeoutError):
            raise InsightTimeoutError("Modal vLLM inference request timed out.") from exc
        raise InsightUpstreamError("Modal vLLM connection failed.", retryable=True) from exc
    except ValueError as exc:
        raise InsightUpstreamError("Modal vLLM returned invalid JSON payload.") from exc


class ModalVLLMClient:
    """OpenAI-compatible SLM client for Modal Serverless GPU (OPS-04) or LAN llama.cpp.

    Strictly isolated to AI Business Insight (AI-06); never used for chatbot RAG (AI-05).
    """

    def __init__(
        self,
        *,
        base_url: str,
        api_key: str,
        default_model: str = "",
        max_retries: int = 1,
        max_tokens: int = 1024,
        disable_thinking: bool = False,
    ) -> None:
        self._base_url = base_url.strip().rstrip("/")
        self._api_key = api_key.strip()
        self._default_model = default_model.strip()
        self._max_retries = max(0, max_retries)
        self._max_tokens = max_tokens
        self._disable_thinking = disable_thinking

    def _resolve_endpoint(self) -> str:
        if self._base_url.endswith("/chat/completions"):
            return self._base_url
        if self._base_url.endswith("/v1"):
            return f"{self._base_url}/chat/completions"
        return f"{self._base_url}/v1/chat/completions"

    async def generate_insight_json(
        self,
        *,
        messages: Sequence[dict[str, str]],
        model: str,
        timeout_seconds: float,
    ) -> ModalSLMCompletion:
        resolved_model = model.strip() or self._default_model
        requires_api_key = not _is_private_lan_url(self._base_url)
        if not self._base_url or not resolved_model or (requires_api_key and not self._api_key):
            raise InsightConfigurationError(
                "MODAL_SLM_BASE_URL, MODAL_API_KEY, and MODAL_SLM_MODEL must be configured."
            )

        endpoint = self._resolve_endpoint()
        headers = {
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "smart-catering-ai-service/1.0",
        }
        if self._api_key:
            headers["Authorization"] = f"Bearer {self._api_key}"
        insight_profile = get_generation_profile("local_insight")
        payload: dict[str, Any] = {
            "model": resolved_model,
            "messages": list(messages),
            "temperature": insight_profile.temperature,
            "top_p": insight_profile.top_p,
            "max_tokens": self._max_tokens,
            "response_format": {"type": "json_object"},
        }
        if self._disable_thinking:
            payload["chat_template_kwargs"] = {"enable_thinking": False}

        last_exc: Exception | None = None
        for attempt in range(self._max_retries + 1):
            started_at = time.perf_counter()
            try:
                status_code, response_headers, body = await _post_json(
                    url=endpoint,
                    headers=headers,
                    json_body=payload,
                    timeout_seconds=timeout_seconds,
                )
            except InsightTimeoutError:
                raise
            except InsightUpstreamError as exc:
                last_exc = exc
                if exc.retryable and attempt < self._max_retries:
                    continue
                raise

            latency_ms = max(0, int(round((time.perf_counter() - started_at) * 1000.0)))

            if status_code == 429:
                raise InsightRateLimitError("Modal GPU endpoint rate limit or quota exceeded.")
            if status_code in {401, 403}:
                raise InsightUpstreamError(
                    f"Modal GPU authentication rejected (HTTP {status_code}).",
                    retryable=False,
                )
            if status_code in {500, 502, 503, 504} and attempt < self._max_retries:
                last_exc = InsightUpstreamError(
                    f"Modal GPU returned transient HTTP {status_code}.",
                    retryable=True,
                )
                continue
            if status_code != 200:
                raise InsightUpstreamError(
                    f"Modal GPU returned HTTP {status_code}.",
                    retryable=False,
                )

            return self._parse_completion(
                body=body,
                headers=response_headers,
                requested_model=resolved_model,
                latency_ms=latency_ms,
            )

        raise last_exc or InsightUpstreamError("Modal GPU request failed after retries.")

    def _parse_completion(
        self,
        *,
        body: Any,
        headers: Mapping[str, str],
        requested_model: str,
        latency_ms: int,
    ) -> ModalSLMCompletion:
        if not isinstance(body, Mapping):
            raise InsightUpstreamError("Modal vLLM returned non-object JSON payload.")

        choices = body.get("choices")
        if not isinstance(choices, list) or not choices:
            raise InsightUpstreamError("Modal vLLM returned empty choices array.")

        first_choice = choices[0]
        if not isinstance(first_choice, Mapping):
            raise InsightUpstreamError("Modal vLLM returned malformed choice item.")

        message = first_choice.get("message")
        if not isinstance(message, Mapping):
            raise InsightUpstreamError("Modal vLLM returned malformed message object.")

        content = str(message.get("content") or "").strip()
        if not content:
            raise InsightUpstreamError("Modal vLLM returned empty completion content.")

        raw_model = str(body.get("model") or requested_model).strip() or requested_model
        usage = body.get("usage")
        tokens_used: int | None = None
        if isinstance(usage, Mapping) and isinstance(usage.get("total_tokens"), int):
            tokens_used = max(0, int(usage["total_tokens"]))

        cold_start = _extract_cold_start_flag(headers, latency_ms)
        return ModalSLMCompletion(
            content=content,
            model_used=raw_model,
            latency_ms=latency_ms,
            cold_start=cold_start,
            tokens_used=tokens_used,
        )
