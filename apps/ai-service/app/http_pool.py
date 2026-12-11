from __future__ import annotations

import asyncio
import importlib
from typing import Any
from weakref import WeakKeyDictionary

_LOOP_CLIENTS: WeakKeyDictionary[asyncio.AbstractEventLoop, Any] = WeakKeyDictionary()


def get_pooled_async_httpx_client() -> Any | None:
    """Return a connection-pooled httpx.AsyncClient scoped to the current event loop.

    Returns None when optional ``httpx`` is not installed so callers can fall back to
    stdlib ``urllib`` cleanly in minimal CI environments.
    """
    try:
        httpx = importlib.import_module("httpx")
    except ImportError:
        return None

    loop = asyncio.get_running_loop()
    client = _LOOP_CLIENTS.get(loop)
    if client is not None and not getattr(client, "is_closed", False):
        return client

    limits = httpx.Limits(max_connections=40, max_keepalive_connections=20)
    client = httpx.AsyncClient(limits=limits)
    _LOOP_CLIENTS[loop] = client
    return client


async def close_pooled_async_httpx_client() -> None:
    """Close and release the pooled httpx.AsyncClient bound to the current event loop."""
    loop = asyncio.get_running_loop()
    client = _LOOP_CLIENTS.pop(loop, None)
    if client is not None and not getattr(client, "is_closed", False):
        await client.aclose()
