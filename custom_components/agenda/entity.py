"""What the entities have in common."""

from __future__ import annotations

from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.update_coordinator import CoordinatorEntity

from .const import DOMAIN
from .coordinator import AgendaCoordinator


class AgendaEntity(CoordinatorEntity[AgendaCoordinator]):
    """An entity that keeps showing the last known agenda when the service is away."""

    _attr_has_entity_name = True

    def __init__(self, coordinator: AgendaCoordinator, key: str, device: str, name: str) -> None:
        super().__init__(coordinator)
        entry_id = coordinator.config_entry.entry_id
        self._attr_unique_id = f"{entry_id}_{key}"
        self._attr_translation_key = key
        self._attr_device_info = DeviceInfo(
            identifiers={(DOMAIN, f"{entry_id}_{device}")},
            name=name,
            entry_type=DeviceEntryType.SERVICE,
        )

    @property
    def available(self) -> bool:
        """An agenda of an hour ago is more use than none."""
        return bool(self.coordinator.data)


class TripEntity(AgendaEntity):
    """Something about the next trip."""

    def __init__(self, coordinator: AgendaCoordinator, key: str) -> None:
        super().__init__(coordinator, key, "trip", "NS Trip (Next)")

    @property
    def available(self) -> bool:
        """Only with a trip."""
        return super().available and self.coordinator.trip is not None
