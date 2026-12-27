"""One to-do list per list that the phone shares. The phone has the real lists."""

from __future__ import annotations

from datetime import date, datetime
from typing import Any

from homeassistant.components.todo import (
    TodoItem,
    TodoItemStatus,
    TodoListEntity,
    TodoListEntityFeature,
)
from homeassistant.core import HomeAssistant, callback
from homeassistant.exceptions import HomeAssistantError, ServiceValidationError
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback
from homeassistant.util import dt as dt_util
from homeassistant.util import slugify

from .api import AgendaError
from .coordinator import AgendaCoordinator, AgendaEntry
from .entity import AgendaEntity

# Home Assistant allows a date only together with these, also when an item is only ticked off.
FEATURES = (
    TodoListEntityFeature.UPDATE_TODO_ITEM
    | TodoListEntityFeature.SET_DUE_DATE_ON_ITEM
    | TodoListEntityFeature.SET_DUE_DATETIME_ON_ITEM
    | TodoListEntityFeature.SET_DESCRIPTION_ON_ITEM
)


async def async_setup_entry(
    hass: HomeAssistant, entry: AgendaEntry, async_add_entities: AddConfigEntryEntitiesCallback
) -> None:
    """Add the lists, also those that are shared later."""
    coordinator = entry.runtime_data
    known: set[str] = set()

    @callback
    def add_new() -> None:
        tasks = coordinator.data.get("tasks") or {"lists": []}
        new = [one for one in tasks["lists"] if one["id"] not in known]
        known.update(one["id"] for one in new)
        async_add_entities(AgendaTodoList(coordinator, one) for one in new)

    add_new()
    entry.async_on_unload(coordinator.async_add_listener(add_new))


def _due(value: str | None) -> date | datetime | None:
    if value is None:
        return None
    return date.fromisoformat(value) if len(value) == 10 else dt_util.as_local(datetime.fromisoformat(value))


def _text(value: date | datetime | None) -> str | None:
    if isinstance(value, datetime):
        value = value if value.tzinfo else value.replace(tzinfo=dt_util.get_default_time_zone())
        return value.replace(microsecond=0).isoformat()
    return value.isoformat() if value else None


class AgendaTodoList(AgendaEntity, TodoListEntity):
    """The open items of one list."""

    def __init__(self, coordinator: AgendaCoordinator, one: dict[str, Any]) -> None:
        super().__init__(coordinator, f"todo_{one['id']}", "todos", "Herinneringen")
        self._list = one["id"]
        self._attr_translation_key = None
        self._attr_name = one["name"]
        self.entity_id = f"todo.herinneringen_{slugify(one['name'])}"
        self._read()

    @property
    def _tasks(self) -> dict[str, Any]:
        return self.coordinator.data.get("tasks") or {"lists": [], "tasks": [], "can_add": False}

    def _read(self) -> None:
        tasks = self._tasks
        one = next((x for x in tasks["lists"] if x["id"] == self._list), None)
        self._shared = one is not None
        if one:
            self._attr_name = one["name"]
        self._attr_supported_features = FEATURES
        if tasks["can_add"]:
            self._attr_supported_features |= TodoListEntityFeature.CREATE_TODO_ITEM
        mine = [t for t in tasks["tasks"] if t["list"] == self._list]
        # What is due first comes first, and what has no date last.
        mine.sort(key=lambda t: (t["due"] is None, t["due"] or "", t["title"].casefold()))
        self._due_as_told = {t["id"]: t["due"] for t in mine}
        self._attr_todo_items = [
            TodoItem(
                uid=t["id"],
                summary=t["title"],
                description=t["notes"],
                due=_due(t["due"]),
                status=TodoItemStatus.COMPLETED if t["done"] else TodoItemStatus.NEEDS_ACTION,
            )
            for t in mine
        ]

    @property
    def available(self) -> bool:
        """Not when the phone doesn't share the list any more."""
        return super().available and self._shared

    @callback
    def _handle_coordinator_update(self) -> None:
        self._read()
        super()._handle_coordinator_update()

    async def async_update_todo_item(self, item: TodoItem) -> None:
        """Tick an item off, or take that back. Anything else is for the reminders app."""
        now = next((x for x in self._attr_todo_items or [] if x.uid == item.uid), None)
        if now is None:
            raise ServiceValidationError("Deze taak is er niet meer.")
        if (item.summary, item.description or None, item.due) != (now.summary, now.description, now.due):
            raise ServiceValidationError("Een taak wijzigen kan alleen in Herinneringen.")
        if item.status == now.status:
            return
        await self._do(
            self.coordinator.async_tick(
                item.uid or "", self._due_as_told[now.uid], item.status == TodoItemStatus.COMPLETED
            )
        )

    async def async_create_todo_item(self, item: TodoItem) -> None:
        """Add an item. The phone puts it in the real list."""
        await self._do(
            self.coordinator.async_add_todo(
                self._list, item.summary or "", item.description or None, _text(item.due)
            )
        )

    async def _do(self, asked: Any) -> None:
        try:
            await asked
        except AgendaError as err:
            # The list may be older than the service's.
            await self.coordinator.async_refresh()
            raise HomeAssistantError(str(err)) from err
