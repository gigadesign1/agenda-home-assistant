"""Whether the next trip is late or disrupted, and whether the service can be reached."""

from __future__ import annotations

from typing import Any

from homeassistant.components.binary_sensor import BinarySensorDeviceClass, BinarySensorEntity
from homeassistant.const import EntityCategory
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .coordinator import AgendaCoordinator, AgendaEntry
from .entity import AgendaEntity, TripEntity


async def async_setup_entry(
    hass: HomeAssistant, entry: AgendaEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Add the sensors."""
    coordinator = entry.runtime_data
    async_add_entities([Delayed(coordinator), Disrupted(coordinator), Reachable(coordinator)])


class Delayed(TripEntity, BinarySensorEntity):
    """On when the train leaves or arrives at least a minute late."""

    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "delayed")
        self.entity_id = "binary_sensor.ns_trip_next_vertraagd"

    @property
    def is_on(self) -> bool:
        """Late or not."""
        trip = self.coordinator.trip
        return bool(trip) and max(trip["board"]["delay"], trip["alight"]["delay"]) > 0

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        """How late."""
        if not (trip := self.coordinator.trip):
            return None
        return {
            "departure_delay_minutes": trip["board"]["delay"],
            "arrival_delay_minutes": trip["alight"]["delay"],
        }


class Disrupted(TripEntity, BinarySensorEntity):
    """On when the trip is cancelled or changed, or when NS has a message about it."""

    _attr_device_class = BinarySensorDeviceClass.PROBLEM

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "disruption")
        self.entity_id = "binary_sensor.ns_trip_next_verstoring"

    @property
    def is_on(self) -> bool:
        """Disrupted or not."""
        trip = self.coordinator.trip
        return bool(trip and trip["disrupted"])

    @property
    def extra_state_attributes(self) -> dict[str, Any] | None:
        """What NS says."""
        trip = self.coordinator.trip
        return {"status": trip["status"], "messages": trip["messages"]} if trip else None


class Reachable(AgendaEntity, BinarySensorEntity):
    """On while the service can be reached. A short break, such as a restart, doesn't count."""

    _attr_device_class = BinarySensorDeviceClass.CONNECTIVITY
    _attr_entity_category = EntityCategory.DIAGNOSTIC

    def __init__(self, coordinator: AgendaCoordinator) -> None:
        super().__init__(coordinator, "reachable", "server", "Agenda server")
        self.entity_id = "binary_sensor.agenda_server"

    @property
    def is_on(self) -> bool:
        """Connected or not."""
        return self.coordinator.connected
