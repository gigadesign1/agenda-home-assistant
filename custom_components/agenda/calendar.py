"""One calendar entity per calendar."""

from __future__ import annotations

from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.components.calendar import (
    CalendarEntity,
    CalendarEntityFeature,
    CalendarEvent,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.update_coordinator import CoordinatorEntity
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from .api import AgendaError
from .coordinator import AgendaCoordinator, AgendaEntry


async def async_setup_entry(
    hass: HomeAssistant, entry: AgendaEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Add the calendars, also those that are made later."""
    coordinator = entry.runtime_data
    known: set[str] = set()

    @callback
    def add_new() -> None:
        new = [c for c in coordinator.data["calendars"] if c["id"] not in known]
        known.update(c["id"] for c in new)
        async_add_entities(AgendaCalendar(coordinator, c) for c in new)

    add_new()
    entry.async_on_unload(coordinator.async_add_listener(add_new))


def _moment(value: str, all_day: bool) -> date | datetime:
    return date.fromisoformat(value) if all_day else datetime.fromisoformat(value)


def _instant(value: date | datetime) -> datetime:
    return value if isinstance(value, datetime) else dt_util.start_of_local_day(value)


def to_event(item: dict[str, Any]) -> CalendarEvent:
    """Home Assistant's form of an item."""
    return CalendarEvent(
        summary=item["title"],
        start=_moment(item["start"], item["all_day"]),
        end=_moment(item["end"], item["all_day"]),
        location=item["place"],
        description=item["notes"],
        uid=item["uid"],
        recurrence_id=item["rid"],
    )


def _to_change(event: dict[str, Any]) -> dict[str, Any]:
    """The service's form of an event."""
    names = {"summary": "title", "location": "place", "description": "notes", "rrule": "rrule"}
    out = {new: event[old] for old, new in names.items() if event.get(old) is not None}
    for old, new in (("dtstart", "start"), ("dtend", "end")):
        if event.get(old) is not None:
            out[new] = event[old].isoformat()
    return out


class AgendaCalendar(CoordinatorEntity[AgendaCoordinator], CalendarEntity):
    """One calendar."""

    _attr_supported_features = (
        CalendarEntityFeature.CREATE_EVENT
        | CalendarEntityFeature.DELETE_EVENT
        | CalendarEntityFeature.UPDATE_EVENT
    )

    def __init__(self, coordinator: AgendaCoordinator, calendar: dict[str, Any]) -> None:
        super().__init__(coordinator)
        self._id = calendar["id"]
        self._attr_name = calendar["name"]
        self._attr_unique_id = calendar["id"]
        self._attr_initial_color = calendar["color"]
        # The names that automations and dashboards know.
        self.entity_id = f"calendar.{slugify(calendar['name'])}"

    def _calendar(self) -> dict[str, Any] | None:
        return next((c for c in self.coordinator.data["calendars"] if c["id"] == self._id), None)

    @property
    def available(self) -> bool:
        """Until the calendar itself is gone."""
        return self._calendar() is not None

    def _items(self) -> list[dict[str, Any]]:
        calendar = self._calendar()
        name = calendar["name"] if calendar else None
        return [i for i in self.coordinator.data["items"] if name and i["calendar"] == name]

    @property
    def event(self) -> CalendarEvent | None:
        """The current or next event."""
        now = dt_util.utcnow()
        for item in self._items():
            if _instant(_moment(item["end"], item["all_day"])) > now:
                return to_event(item)
        return None

    async def async_update(self) -> None:
        """Asked for by homeassistant.update_entity."""
        await self.coordinator.async_request_refresh()

    async def async_get_events(
        self, hass: HomeAssistant, start_date: datetime, end_date: datetime
    ) -> list[CalendarEvent]:
        """All events in a period."""
        data = self.coordinator.data
        items = self._items()
        first, last = (datetime.fromisoformat(data[k]) for k in ("from", "until"))
        if start_date < first or end_date > last:
            items = await self._fetch(start_date, end_date)
        events = [to_event(i) for i in items]
        return [e for e in events if _instant(e.start) < end_date and _instant(e.end) > start_date]

    async def _fetch(self, start: datetime, end: datetime) -> list[dict[str, Any]]:
        if end <= start:
            return []
        try:
            answer = await self.coordinator.api.get(
                "/agenda",
                **{"from": start.isoformat(), "to": end.isoformat()},
                calendar=self._attr_name,
            )
        except AgendaError as err:
            raise HomeAssistantError(str(err)) from err
        return answer["items"]

    async def _change(self, change: dict[str, Any]) -> None:
        try:
            result = await self.coordinator.async_change(change)
        except AgendaError as err:
            raise HomeAssistantError(str(err)) from err
        if result["state"] != "done":
            raise HomeAssistantError(result["error"] or "De wijziging is niet gelukt.")

    async def _find(self, uid: str, recurrence_id: str | None) -> dict[str, Any]:
        def match(items: list[dict[str, Any]]) -> dict[str, Any] | None:
            same = [i for i in items if i["uid"] == uid]
            return next((i for i in same if i["rid"] == recurrence_id), None) or (
                same[0] if same and recurrence_id is None else None
            )

        if found := match(self._items()):
            return found
        now = dt_util.utcnow()
        found = match(await self._fetch(now - timedelta(days=130), now + timedelta(days=400)))
        if not found:
            raise HomeAssistantError("Deze afspraak is niet gevonden. Misschien is hij te oud.")
        return found

    async def async_create_event(self, **kwargs: Any) -> None:
        """Add an event."""
        await self._change({"kind": "add", "calendar": self._id, **_to_change(kwargs)})

    async def async_delete_event(
        self, uid: str, recurrence_id: str | None = None, recurrence_range: str | None = None
    ) -> None:
        """Delete an event, one moment of a series, or the whole series."""
        if recurrence_range:
            raise HomeAssistantError(
                "Deze en alle volgende verwijderen kan hier niet. Gebruik je agenda-app."
            )
        item = await self._find(uid, recurrence_id)
        if item["type"] == "daycare":
            raise HomeAssistantError("Opvangdagen wijzig je in de agendakaart.")
        await self._change({"kind": "delete", "id": item["id"], "all": recurrence_id is None})

    async def async_update_event(
        self,
        uid: str,
        event: dict[str, Any],
        recurrence_id: str | None = None,
        recurrence_range: str | None = None,
    ) -> None:
        """Change an event."""
        item = await self._find(uid, recurrence_id)
        if item["type"] == "daycare":
            raise HomeAssistantError("Opvangdagen wijzig je in de agendakaart.")
        change = _to_change(event)
        change.pop("rrule", None)
        await self._change({"kind": "edit", "id": item["id"], "place": "", "notes": "", **change})
