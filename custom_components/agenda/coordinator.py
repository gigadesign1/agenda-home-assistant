"""Keeps the agenda up to date. The service tells when something changed; nothing is polled."""

from __future__ import annotations

import asyncio
import logging
from contextlib import aclosing
from datetime import datetime, timedelta
from typing import Any
from uuid import uuid4

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import CALLBACK_TYPE, HomeAssistant, callback
from homeassistant.exceptions import ConfigEntryAuthFailed
from homeassistant.helpers.event import async_track_point_in_time, async_track_time_change
from homeassistant.helpers.storage import Store
from homeassistant.helpers.update_coordinator import DataUpdateCoordinator, UpdateFailed
from homeassistant.util import dt as dt_util

from .api import AgendaApi, AgendaAuthError, AgendaConnectionError, AgendaError, News, NoStream
from .const import DOMAIN, EVENT_SPORTCITY, EVENT_TODO, RETRY_SECONDS, TRIP_GRACE, TRY_STREAM_AGAIN

_LOGGER = logging.getLogger(__name__)

type AgendaEntry = ConfigEntry[AgendaCoordinator]


class AgendaCoordinator(DataUpdateCoordinator[dict[str, Any]]):
    """The last known agenda, and the open connection that keeps it right."""

    config_entry: AgendaEntry

    def __init__(self, hass: HomeAssistant, entry: AgendaEntry, api: AgendaApi) -> None:
        super().__init__(hass, _LOGGER, config_entry=entry, name="Agenda", update_interval=None)
        self.api = api
        self.connected = False
        self._cursor: int | None = None
        self._store: Store[dict[str, Any]] = Store(
            hass, 1, f"{DOMAIN}.{entry.entry_id}", private=True
        )
        self._trip_ends: CALLBACK_TYPE | None = None
        self._ends_at: datetime | None = None

    # --- starting ---------------------------------------------------------------------------

    async def async_start(self) -> None:
        """Get the agenda, or what was known before the restart, and stay connected."""
        saved = await self._store.async_load()
        self._cursor = saved["cursor"] if saved else None
        try:
            await self.async_config_entry_first_refresh()
        except ConfigEntryAuthFailed:
            raise
        except Exception:
            if not saved:
                raise
            _LOGGER.warning("The agenda service can't be reached; using the last known agenda")
            self.data = saved["data"]
        self.config_entry.async_on_unload(
            async_track_time_change(self.hass, self._new_day, hour=0, minute=0, second=5)
        )
        self.config_entry.async_on_unload(self._forget_trip)
        self.config_entry.async_create_background_task(
            self.hass, self._stay_connected(), "agenda news"
        )

    async def _async_update_data(self) -> dict[str, Any]:
        try:
            data = await self.api.snapshot()
        except AgendaAuthError as err:
            raise ConfigEntryAuthFailed(str(err)) from err
        except AgendaError as err:
            raise UpdateFailed(str(err)) from err
        if self._cursor is None:
            self._cursor = data["revision"]
        self._save(data)
        self._watch_trip(data)
        return data

    @callback
    def _save(self, data: dict[str, Any]) -> None:
        self._store.async_delay_save(lambda: {"cursor": self._cursor, "data": data}, 5)

    @callback
    def _new_day(self, _now: datetime) -> None:
        """The period of the agenda moves along once a day."""
        self.hass.async_create_task(self.async_refresh())

    @callback
    def _forget_trip(self) -> None:
        if self._trip_ends:
            self._trip_ends()
            self._trip_ends = None
        self._ends_at = None

    @callback
    def _watch_trip(self, data: dict[str, Any]) -> None:
        """When a trip is over, ask for the next one."""
        self._forget_trip()
        trip = data.get("trip")
        arrival = (
            dt_util.parse_datetime(trip["arrive"]["actual"]) if trip and trip["known"] else None
        )
        if arrival is None:
            return
        ends = arrival + TRIP_GRACE + timedelta(seconds=5)
        if ends > dt_util.utcnow():
            self._ends_at = ends
            self._trip_ends = async_track_point_in_time(self.hass, self._trip_over, ends)

    @callback
    def _trip_over(self, _now: datetime) -> None:
        self._trip_ends = None
        self.async_update_listeners()
        self.hass.async_create_task(self.async_refresh())

    @property
    def trip(self) -> dict[str, Any] | None:
        """The next trip, if NS knows it and it is not over."""
        trip = self.data.get("trip")
        if not trip or not trip["known"]:
            return None
        arrival = dt_util.parse_datetime(trip["arrive"]["actual"] or "")
        return trip if arrival is None or arrival + TRIP_GRACE > dt_util.utcnow() else None

    # --- the connection --------------------------------------------------------------------------

    async def _stay_connected(self) -> None:
        """Listen for as long as Home Assistant runs, and start again after trouble."""
        fails = 0
        blocked = 0
        stream_from = dt_util.utcnow()
        while True:
            try:
                if dt_util.utcnow() >= stream_from:
                    async with aclosing(self.api.stream(self._cursor)) as stream:
                        async for news in stream:
                            fails = blocked = 0
                            await self._hear(news)
                    _LOGGER.debug("The service closed the connection")
                else:
                    answer = await self.api.wait(self._cursor)
                    fails = 0
                    await self._hear(News(answer["cursor"], "hello", {"resync": answer["resync"]}))
                    for item in answer["items"]:
                        await self._hear(News(item["id"], item["kind"], item["data"]))
                    continue
            except NoStream:
                blocked += 1
                if blocked >= 2:
                    _LOGGER.warning(
                        "News can't be streamed to here; asking for it with long waits instead"
                    )
                    stream_from, blocked = dt_util.utcnow() + TRY_STREAM_AGAIN, 0
            except AgendaAuthError:
                self._set_connected(False)
                self.config_entry.async_start_reauth(self.hass)
                return
            except AgendaError as err:
                _LOGGER.debug("No connection: %s", err)
            except Exception:
                _LOGGER.exception("The agenda connection stopped unexpectedly")
            pause = RETRY_SECONDS[min(fails, len(RETRY_SECONDS) - 1)]
            fails += 1
            if fails > 1:  # one short break is normal, for example when the service restarts
                self._set_connected(False)
            await asyncio.sleep(pause)

    @callback
    def _set_connected(self, connected: bool) -> None:
        if connected != self.connected:
            self.connected = connected
            if self.data:
                self.async_update_listeners()

    async def _hear(self, news: News) -> None:
        """Act on one thing that the service tells."""
        if news.kind == "hello":
            # After a break anything can have changed. What was missed also follows as news.
            first, resync = not self.connected, news.data.get("resync")
            self._set_connected(True)
            if first or resync:
                await self._refresh()
            if self._cursor is None or resync:
                self._cursor = news.id
            return
        if news.kind == "sportcity":
            self._tell_automations(news.data)
        elif news.kind == "todo":
            # The service tells this right after the news that the lists changed.
            self.hass.bus.async_fire(EVENT_TODO, news.data)
        elif news.id > self.data["revision"]:  # otherwise the last answer already had it
            await self._refresh()
        self._cursor = news.id
        self._save(self.data)

    async def _refresh(self) -> None:
        """Get the agenda. If that fails, connect again; the same news then comes again."""
        await self.async_refresh()
        if not self.last_update_success:
            raise AgendaConnectionError

    @callback
    def _tell_automations(self, data: dict[str, Any]) -> None:
        # While the service only looks, the old integration still tells these itself.
        start = dt_util.parse_datetime(data.get("start") or "")
        if self.data.get("live") and start and start > dt_util.utcnow():
            self.hass.bus.async_fire(EVENT_SPORTCITY, data)

    # --- doing ---------------------------------------------------------------------------------

    async def async_change(self, change: dict[str, Any]) -> dict[str, Any]:
        """Add, edit or delete something."""
        return await self._async_once("/changes", {"change": change})

    async def async_add_suggestion(self, source: str, suggestion_id: str, day: str) -> dict[str, Any]:
        """Put a suggestion in the calendar."""
        body = {"source": source, "id": suggestion_id, "day": day}
        return await self._async_once("/suggestions/add", body)

    async def async_tick(self, task: str, due: str | None, done: bool) -> None:
        """Have the phone tick this off, or take that back while the phone doesn't know of it."""
        await self._async_once("/tasks/tick", {"task": task, "due": due, "done": done})

    async def async_add_todo(
        self, list_id: str, title: str, notes: str | None, due: str | None
    ) -> None:
        """Have the phone add this."""
        body = {"list": list_id, "title": title, "notes": notes, "due": due}
        await self._async_once("/tasks/add", body)

    async def _async_once(self, path: str, body: dict[str, Any]) -> dict[str, Any]:
        """Send something. If the answer gets lost, ask again; the key prevents doing it twice."""
        body = {"key": str(uuid4()), **body}
        try:
            result = await self.api.post(path, body)
        except AgendaConnectionError:
            await asyncio.sleep(1)
            result = await self.api.post(path, body)
        await self.async_refresh()
        return result

    async def async_decide(self, change_id: str, approve: bool) -> dict[str, Any]:
        """Approve or refuse a change that waits."""
        result = await self.api.decide(change_id, approve)
        await self.async_refresh()
        return result
