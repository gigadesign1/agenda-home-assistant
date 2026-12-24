"""Talks to the Agenda service. Knows nothing about Home Assistant."""

from __future__ import annotations

import asyncio
import json
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import aiohttp

from .const import HELLO_WITHIN, LONG_POLL, SILENCE

TIMEOUT = aiohttp.ClientTimeout(total=60, connect=15)


class AgendaError(Exception):
    """The service could not do it. The code is for programs, the text for people."""

    def __init__(self, code: str, message: str) -> None:
        super().__init__(message)
        self.code = code


class AgendaConnectionError(AgendaError):
    """The service can't be reached."""

    def __init__(self) -> None:
        super().__init__("unreachable", "De agendaserver is nu niet bereikbaar.")


class AgendaAuthError(AgendaError):
    """The key is wrong."""

    def __init__(self) -> None:
        super().__init__("unauthorized", "De sleutel van de agendaserver klopt niet.")


class NoStream(Exception):
    """The connection was made, but nothing came through."""


@dataclass(slots=True)
class News:
    """One thing that the service tells."""

    id: int
    kind: str
    data: dict[str, Any]


class AgendaApi:
    """The service."""

    def __init__(self, session: aiohttp.ClientSession, url: str, key: str) -> None:
        self._session = session
        self._base = f"{url.rstrip('/')}/api/v1"
        self._headers = {"Authorization": f"Bearer {key}"}

    async def _ask(self, method: str, path: str, **kwargs: Any) -> Any:
        try:
            async with self._session.request(
                method,
                self._base + path,
                headers=self._headers,
                timeout=TIMEOUT,
                allow_redirects=False,
                **kwargs,
            ) as response:
                if response.status == 401:
                    raise AgendaAuthError
                try:
                    data = await response.json()
                except ValueError, aiohttp.ContentTypeError:
                    raise AgendaConnectionError from None
                if response.status >= 400:
                    error = data.get("error") or {}
                    raise AgendaError(
                        error.get("code", "unknown"), error.get("message", "Het lukt nu niet.")
                    )
                return data
        except (aiohttp.ClientError, TimeoutError) as err:
            raise AgendaConnectionError from err

    async def get(self, path: str, **params: str) -> Any:
        """Read something."""
        return await self._ask("GET", path, params=params)

    async def post(self, path: str, body: dict[str, Any] | None = None) -> Any:
        """Do something."""
        return await self._ask("POST", path, json=body or {})

    async def snapshot(self) -> dict[str, Any]:
        """Everything the entities and the widget need."""
        return await self.get("/snapshot")

    async def month(self, month: str) -> dict[str, Any]:
        """Each day of a month at the daycare."""
        return await self.get(f"/daycare/{quote(month, safe='')}")

    async def change(self, key: str, change: dict[str, Any]) -> dict[str, Any]:
        """Ask for a change. The same key twice does it once."""
        return await self.post("/changes", {"key": key, "change": change})

    async def decide(self, change_id: str, approve: bool) -> dict[str, Any]:
        """Approve or refuse a change that waits."""
        answer = "approve" if approve else "reject"
        return await self.post(f"/changes/{quote(change_id, safe='')}/{answer}")

    async def stream(self, cursor: int | None) -> AsyncIterator[News]:
        """News as it happens, from a connection that stays open."""
        headers = self._headers | {"Accept": "text/event-stream"}
        if cursor is not None:
            headers["Last-Event-ID"] = str(cursor)
        timeout = aiohttp.ClientTimeout(total=None, connect=15, sock_read=SILENCE)
        try:
            async with asyncio.timeout(HELLO_WITHIN) as patience:
                async with self._session.get(
                    f"{self._base}/events", headers=headers, timeout=timeout, allow_redirects=False
                ) as response:
                    if response.status == 401:
                        raise AgendaAuthError
                    if response.status != 200:
                        raise AgendaConnectionError
                    async for news in _read(response.content):
                        patience.reschedule(None)
                        yield news
        except TimeoutError as err:
            raise NoStream from err
        except aiohttp.ClientError as err:
            raise AgendaConnectionError from err

    async def wait(self, cursor: int | None) -> dict[str, Any]:
        """The same news by asking again and again, each time with a long wait."""
        params = {"wait": str(LONG_POLL)}
        if cursor is not None:
            params["cursor"] = str(cursor)
        return await self.get("/events", **params)


async def _read(content: aiohttp.StreamReader) -> AsyncIterator[News]:
    """The events in a text/event-stream."""
    fields: dict[str, str] = {}
    async for raw in content:
        line = raw.decode().rstrip("\r\n")
        if line.startswith(":"):
            continue
        if line:
            name, _, value = line.partition(":")
            fields[name] = value.removeprefix(" ")
            continue
        if "event" in fields:
            yield News(
                int(fields.get("id") or 0), fields["event"], json.loads(fields.get("data") or "{}")
            )
        fields = {}
