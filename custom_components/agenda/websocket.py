"""The commands of the widget. They go over the connection that the dashboard already has."""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from datetime import datetime, timedelta
from functools import wraps
from typing import Any

import voluptuous as vol
from homeassistant.components import websocket_api
from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.util import dt as dt_util

from .api import AgendaError
from .const import DOMAIN, SIGNAL_NEWS
from .coordinator import AgendaCoordinator

DAYS_SHOWN = 28

type Connection = websocket_api.ActiveConnection
type Command = Callable[[AgendaCoordinator, dict[str, Any]], Awaitable[Any]]


def _coordinator(hass: HomeAssistant) -> AgendaCoordinator | None:
    for entry in hass.config_entries.async_entries(DOMAIN):
        if entry.state is ConfigEntryState.LOADED:
            return entry.runtime_data
    return None


def _command(
    name: str, **fields: Any
) -> Callable[[Command], Callable[[HomeAssistant, Connection, dict[str, Any]], None]]:
    """A command that asks the service something and passes on the answer or the reason why not."""
    schema = {vol.Required("type"): f"{DOMAIN}/{name}"}
    schema |= {vol.Required(k): v for k, v in fields.items()}

    def wrap(work: Command) -> Callable[[HomeAssistant, Connection, dict[str, Any]], None]:
        @wraps(work)
        async def handle(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
            if (coordinator := _coordinator(hass)) is None:
                connection.send_error(msg["id"], "not_ready", "De agenda is niet geladen.")
                return
            try:
                connection.send_result(msg["id"], await work(coordinator, msg))
            except AgendaError as err:
                connection.send_error(msg["id"], err.code, str(err))

        return websocket_api.websocket_command(schema)(websocket_api.async_response(handle))

    return wrap


def _for_widget(coordinator: AgendaCoordinator) -> dict[str, Any]:
    """What the widget shows first. Other weeks are asked for with agenda/list."""
    data = coordinator.data
    start = dt_util.start_of_local_day() - timedelta(days=7)
    end = start + timedelta(days=7 + DAYS_SHOWN)

    def near(item: dict[str, Any]) -> bool:
        if item["all_day"]:
            return item["end"] > start.date().isoformat() and item["start"] < end.date().isoformat()
        return (
            datetime.fromisoformat(item["end"]) > start
            and datetime.fromisoformat(item["start"]) < end
        )

    return {
        "ready": True,
        "from": start.date().isoformat(),
        "until": end.date().isoformat(),
        "connected": coordinator.connected,
        "trip": coordinator.trip,
        "items": [i for i in data["items"] if near(i)],
        **{
            k: data.get(k)
            for k in ("calendars", "daycare", "watched", "pending", "sources", "live")
        },
    }


@websocket_api.websocket_command({vol.Required("type"): f"{DOMAIN}/subscribe"})
@callback
def ws_subscribe(hass: HomeAssistant, connection: Connection, msg: dict[str, Any]) -> None:
    """Send the agenda now, and again each time it changes."""

    @callback
    def send() -> None:
        coordinator = _coordinator(hass)
        event = _for_widget(coordinator) if coordinator else {"ready": False}
        connection.send_message(websocket_api.event_message(msg["id"], event))

    # Not tied to one coordinator, so that it goes on after the integration is reloaded.
    connection.subscriptions[msg["id"]] = async_dispatcher_connect(hass, SIGNAL_NEWS, send)
    connection.send_result(msg["id"])
    send()


@_command("list", **{"from": str, "to": str})
async def ws_list(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Another period."""
    return (await coordinator.api.get("/agenda", **{"from": msg["from"], "to": msg["to"]}))["items"]


@_command("clubs")
async def ws_clubs(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """The chosen clubs."""
    return await coordinator.api.get("/clubs")


@_command("classes", club=str, day=str)
async def ws_classes(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """All classes of a club on a day."""
    return (await coordinator.api.get("/classes", club=msg["club"], day=msg["day"]))["classes"]


@_command("fitting", **{"from": str, "to": str})
async def ws_fitting(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Classes that fit the agenda."""
    return (await coordinator.api.get("/fitting", **{"from": msg["from"], "to": msg["to"]}))[
        "classes"
    ]


@_command("suggestions", day=str)
async def ws_suggestions(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """What fits on a day, from every source; the ones that suit best are marked."""
    return await coordinator.api.post("/suggestions", {"day": msg["day"]})


@_command("complete", text=str, day=str)
async def ws_complete(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Suggestions for a new appointment, from the first letters of its title."""
    return await coordinator.api.post("/complete", {"text": msg["text"], "day": msg["day"]})


@_command("add_suggestion", source=str, suggestion_id=str, day=str)
async def ws_add_suggestion(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Put a suggestion in the calendar. The service knows what it is."""
    return await coordinator.async_add_suggestion(msg["source"], msg["suggestion_id"], msg["day"])


@_command("watch", class_id=str, club=str, day=str, on=bool)
async def ws_watch(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Follow a full class, or stop following it."""
    body = {"id": msg["class_id"], "club": msg["club"], "day": msg["day"], "on": msg["on"]}
    return await coordinator.api.post("/watch", body)


@_command("month", month=str)
async def ws_month(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Each day of a month at the daycare."""
    return await coordinator.api.month(msg["month"])


@_command("change", change=dict)
async def ws_change(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Add, edit or delete an appointment, change daycare days, or undo a change."""
    return await coordinator.async_change(msg["change"])


@_command("decide", change_id=str, approve=bool)
async def ws_decide(coordinator: AgendaCoordinator, msg: dict[str, Any]) -> Any:
    """Approve or refuse a change that waits."""
    return await coordinator.async_decide(msg["change_id"], msg["approve"])


@callback
def async_register_commands(hass: HomeAssistant) -> None:
    """Make the commands known."""
    for command in (
        ws_subscribe,
        ws_list,
        ws_clubs,
        ws_classes,
        ws_fitting,
        ws_suggestions,
        ws_complete,
        ws_add_suggestion,
        ws_watch,
        ws_month,
        ws_change,
        ws_decide,
    ):
        websocket_api.async_register_command(hass, command)
