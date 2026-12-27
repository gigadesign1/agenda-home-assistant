"""The next trip, the next class and the next daycare day as sensors."""

from __future__ import annotations

from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from typing import Any

from homeassistant.components.sensor import (
    SensorDeviceClass,
    SensorEntity,
    SensorEntityDescription,
)
from homeassistant.const import CURRENCY_EURO, EntityCategory, UnitOfTime
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.helpers.event import async_track_point_in_time, async_track_time_interval
from homeassistant.helpers.typing import StateType
from homeassistant.util import dt as dt_util

from .coordinator import AgendaCoordinator, AgendaEntry
from .entity import AgendaEntity, TripEntity

Trip = dict[str, Any]


def _at(value: str | None) -> datetime | None:
    return dt_util.parse_datetime(value) if value else None


def _station(s: dict[str, Any]) -> dict[str, Any]:
    return {
        "name": s["name"],
        "planned_time": s["planned"],
        "actual_time": s["actual"],
        "delay_minutes": s["delay"],
        "track": s["track"],
        "uic_code": s["uic"],
    }


def _leg(leg: dict[str, Any]) -> dict[str, Any]:
    names = {
        "departure_delay": "departure_delay_minutes",
        "arrival_delay": "arrival_delay_minutes",
        "minutes": "duration_minutes",
    }
    return {names.get(k, k): v for k, v in leg.items()}


def _minutes_to_leave(t: Trip) -> int | None:
    leave = _at(t["leave"]["actual"])
    return max(0, round((leave - dt_util.utcnow()).total_seconds() / 60)) if leave else None


def _summary(t: Trip) -> str:
    """One sentence about the trip."""

    def place(s: dict[str, Any], otherwise: str | None) -> str:
        track = f" (spoor {s['track']})" if s["track"] else ""
        return f"{s['name'] or otherwise} {(s['actual'] or '')[11:16] or '?'}{track}"

    parts = [f"{place(t['board'], t['from'])} -> {place(t['alight'], t['to'])}"]
    if ride := next((leg for leg in t["legs"] if leg["type"] == "PUBLIC_TRANSIT"), None):
        name, code = ride["name"], ride["code"]
        train = f"{name} ({code})" if name and code and name != code else name or code
        parts.append(f"{train} ri. {ride['direction']}" if ride["direction"] else str(train))
    if t["transfers"] is not None:
        parts.append(f"{t['transfers']} overstappen")
    late = max(t["board"]["delay"], t["alight"]["delay"])
    if t["status"] and t["status"] != "NORMAL":
        parts.append(t["status"].lower())
    else:
        parts.append(f"+{late} min vertraging" if late else "op tijd")
    return ", ".join(parts)


def _details(t: Trip) -> dict[str, Any]:
    return {
        "planned_departure": t["leave"]["planned"],
        "actual_departure": t["leave"]["actual"],
        "journey_start_planned": t["leave"]["planned"],
        "journey_start_actual": t["leave"]["actual"],
        "planned_arrival": t["arrive"]["planned"],
        "actual_arrival": t["arrive"]["actual"],
        "departure_delay_minutes": t["board"]["delay"],
        "arrival_delay_minutes": t["alight"]["delay"],
        "duration_minutes": t["minutes"],
        "transfers": t["transfers"],
        "status": t["status"],
        "crowd_forecast": t["crowd"],
        "price_eur": t["price"],
        "supplement_eur": t["supplement"],
        "total_price_eur": t["total"],
        "is_delayed": t["board"]["delay"] > 0 or t["alight"]["delay"] > 0,
        "is_disrupted": t["disrupted"],
        "messages": t["messages"],
        "share_url": t["share_url"],
        "summary_text": _summary(t),
        "departure_station": _station(t["board"]),
        "arrival_station": _station(t["alight"]),
        "legs": [_leg(leg) for leg in t["legs"]],
    }


@dataclass(frozen=True, kw_only=True)
class TripSensorDescription(SensorEntityDescription):
    """One thing about the trip."""

    slug: str  # the last part of the entity id
    value: Callable[[Trip], StateType | datetime]
    attributes: Callable[[Trip], dict[str, Any]] | None = None


MINUTES = UnitOfTime.MINUTES
TRIP_SENSORS = (
    TripSensorDescription(
        key="departure",
        slug="vertrek",
        device_class=SensorDeviceClass.TIMESTAMP,
        value=lambda t: _at(t["leave"]["actual"]),
        attributes=lambda t: {
            "planned": t["leave"]["planned"],
            "delay_minutes": t["board"]["delay"],
        },
    ),
    TripSensorDescription(
        key="arrival",
        slug="aankomst",
        device_class=SensorDeviceClass.TIMESTAMP,
        value=lambda t: _at(t["arrive"]["actual"]),
        attributes=lambda t: {
            "planned": t["arrive"]["planned"],
            "delay_minutes": t["alight"]["delay"],
        },
    ),
    TripSensorDescription(
        key="departure_station",
        slug="vertrekstation",
        icon="mdi:train",
        value=lambda t: t["board"]["name"],
        attributes=lambda t: _station(t["board"]),
    ),
    TripSensorDescription(
        key="arrival_station",
        slug="aankomststation",
        icon="mdi:train",
        value=lambda t: t["alight"]["name"],
        attributes=lambda t: _station(t["alight"]),
    ),
    TripSensorDescription(
        key="departure_track",
        slug="vertrekspoor",
        icon="mdi:sign-direction",
        value=lambda t: t["board"]["track"],
    ),
    TripSensorDescription(
        key="departure_delay",
        slug="vertrekvertraging",
        icon="mdi:timer-alert-outline",
        native_unit_of_measurement=MINUTES,
        value=lambda t: t["board"]["delay"],
    ),
    TripSensorDescription(
        key="arrival_delay",
        slug="aankomstvertraging",
        icon="mdi:timer-alert-outline",
        native_unit_of_measurement=MINUTES,
        value=lambda t: t["alight"]["delay"],
    ),
    TripSensorDescription(
        key="duration",
        slug="reisduur",
        icon="mdi:timeline-clock-outline",
        native_unit_of_measurement=MINUTES,
        value=lambda t: t["minutes"],
    ),
    TripSensorDescription(
        key="transfers",
        slug="overstappen",
        icon="mdi:transit-transfer",
        value=lambda t: t["transfers"],
    ),
    TripSensorDescription(
        key="status", slug="status", icon="mdi:information-outline", value=lambda t: t["status"]
    ),
    TripSensorDescription(
        key="crowd_forecast",
        slug="drukteverwachting",
        icon="mdi:account-group",
        value=lambda t: t["crowd"],
    ),
    TripSensorDescription(
        key="departure_in",
        slug="vertrek_over",
        icon="mdi:clock-start",
        native_unit_of_measurement=MINUTES,
        value=_minutes_to_leave,
        attributes=lambda t: {"origin": t["from"], **t["leave"]},
    ),
    TripSensorDescription(
        key="price",
        slug="prijs",
        device_class=SensorDeviceClass.MONETARY,
        native_unit_of_measurement=CURRENCY_EURO,
        value=lambda t: t["total"],
        attributes=lambda t: {
            "price_eur": t["price"],
            "supplement_eur": t["supplement"],
            "total_price_eur": t["total"],
        },
    ),
    TripSensorDescription(
        key="summary",
        slug="reisoverzicht",
        icon="mdi:train-variant",
        value=lambda t: f"{t['from']} -> {t['to']}",
        attributes=_details,
    ),
)


async def async_setup_entry(
    hass: HomeAssistant, entry: AgendaEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Add the sensors."""
    coordinator = entry.runtime_data
    async_add_entities(TripSensor(coordinator, d) for d in TRIP_SENSORS)
    async_add_entities([NextClass(coordinator), NextDaycareDay(coordinator)])
    added = False

    @callback
    def add_waiting() -> None:
        nonlocal added
        if not added and coordinator.data.get("tasks"):
            added = True
            async_add_entities([WaitingTodos(coordinator)])

    add_waiting()
    entry.async_on_unload(coordinator.async_add_listener(add_waiting))


class WaitingTodos(AgendaEntity, SensorEntity):
    """How many to-dos the phone still has to tick off or add."""

    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "todos_waiting", "todos", "Herinneringen")
        self.entity_id = "sensor.herinneringen_in_de_wacht"

    @property
    def native_value(self) -> int:
        """The number."""
        return len((self.coordinator.data.get("tasks") or {"waiting": []})["waiting"])

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """Since when, and when the phone was last heard. No titles: states may be sent elsewhere."""
        tasks = self.coordinator.data.get("tasks") or {"waiting": [], "failed": [], "at": None}
        return {
            "oldest": min((w["since"] for w in tasks["waiting"]), default=None),
            "failed": len(tasks["failed"]),
            "phone_seen": tasks["at"],
        }


class TripSensor(TripEntity, SensorEntity):
    """One thing about the next trip."""

    entity_description: TripSensorDescription

    def __init__(self, coordinator: AgendaCoordinator, description: TripSensorDescription) -> None:
        super().__init__(coordinator, description.key)
        self.entity_description = description
        self.entity_id = f"sensor.ns_trip_next_{description.slug}"

    async def async_added_to_hass(self) -> None:
        """Let the minutes count down."""
        await super().async_added_to_hass()
        if self.entity_description.key == "departure_in":
            self.async_on_remove(
                async_track_time_interval(self.hass, self._tick, timedelta(minutes=1))
            )

    @callback
    def _tick(self, _now: datetime) -> None:
        self.async_write_ha_state()

    @property
    def native_value(self) -> StateType | datetime:
        """The value."""
        trip = self.coordinator.trip
        return self.entity_description.value(trip) if trip else None

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        """The details."""
        trip, details = self.coordinator.trip, self.entity_description.attributes
        return details(trip) if trip and details else None


class _Next(AgendaEntity, SensorEntity):
    """The first of a row of moments. It moves on by itself when that moment has passed."""

    _unrecorded_attributes = frozenset({"bookings", "pets"})
    _stop: Callable[[], None] | None = None

    def _changes_at(self) -> datetime | None:
        """When the first one makes room for the next."""
        raise NotImplementedError

    async def async_added_to_hass(self) -> None:
        """Start waiting."""
        await super().async_added_to_hass()
        self.async_on_remove(self._forget)
        self._wait()

    @callback
    def _forget(self) -> None:
        if self._stop:
            self._stop()
            self._stop = None

    @callback
    def _wait(self) -> None:
        self._forget()
        if (at := self._changes_at()) and at > dt_util.utcnow():
            self._stop = async_track_point_in_time(self.hass, self._passed, at)

    @callback
    def _passed(self, _now: datetime) -> None:
        self._stop = None
        self._handle_coordinator_update()

    @callback
    def _handle_coordinator_update(self) -> None:
        self._wait()
        super()._handle_coordinator_update()


class NextClass(_Next):
    """Start of the next booked class."""

    _attr_device_class = SensorDeviceClass.TIMESTAMP
    _attr_icon = "mdi:dumbbell"

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "next_class", "sportcity", "SportCity")
        self.entity_id = "sensor.sportcity_volgende_les"

    def _classes(self) -> list[dict[str, Any]]:
        now = dt_util.utcnow()
        return [
            i
            for i in self.coordinator.data["items"]
            if i["type"] == "class" and not i["all_day"] and datetime.fromisoformat(i["end"]) > now
        ]

    def _changes_at(self) -> datetime | None:
        return min((datetime.fromisoformat(i["end"]) for i in self._classes()), default=None)

    @property
    def native_value(self) -> datetime | None:
        """When it starts."""
        return next((datetime.fromisoformat(i["start"]) for i in self._classes()), None)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """All booked classes."""
        return {
            "bookings": [
                {
                    "id": i["class"]["id"],
                    "name": i["title"],
                    "start": i["start"],
                    "end": i["end"],
                    "location": i["place"],
                    "venue": i["class"].get("club"),
                    "status": i["class"].get("status"),
                    "instructor": i["class"].get("teacher"),
                    "room": i["class"].get("room"),
                }
                for i in self._classes()
            ]
        }


class NextDaycareDay(_Next):
    """The next booked daycare day, today included."""

    _attr_device_class = SensorDeviceClass.DATE
    _attr_icon = "mdi:dog-side"

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "next_day", "daycare", "DoggyDoggy")
        self.entity_id = "sensor.doggydoggy_volgende_opvangdag"

    def _bookings(self) -> list[dict[str, Any]]:
        today = dt_util.now().date().isoformat()
        daycare = self.coordinator.data.get("daycare") or {"bookings": []}
        return [b for b in daycare["bookings"] if b["day"] >= today]

    def _changes_at(self) -> datetime | None:
        return dt_util.start_of_local_day() + timedelta(days=1)

    @property
    def native_value(self) -> date | None:
        """The day."""
        return next((date.fromisoformat(b["day"]) for b in self._bookings()), None)

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        """All booked days."""
        pets = (self.coordinator.data.get("daycare") or {}).get("pets", [])
        return {"bookings": self._bookings(), "pets": pets}
