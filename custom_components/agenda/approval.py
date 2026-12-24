"""Asks on your phone whether a change by an AI app may go ahead."""

from __future__ import annotations

import logging
from typing import Any

from homeassistant.core import Event, HomeAssistant, callback

from .api import AgendaError
from .const import CONF_NOTIFY
from .coordinator import AgendaEntry

_LOGGER = logging.getLogger(__name__)
ACTION_EVENT = "mobile_app_notification_action"
APPROVE, REJECT = "AGENDA_APPROVE_", "AGENDA_REJECT_"


@callback
def async_setup_approval(hass: HomeAssistant, entry: AgendaEntry) -> None:
    """Send a message for each change that waits, and act on its buttons."""
    coordinator = entry.runtime_data
    asked: set[str] = set()

    async def send(message: str, title: str | None, data: dict[str, Any]) -> None:
        for service in entry.options.get(CONF_NOTIFY, []):
            body = {"message": message, "data": data} | ({"title": title} if title else {})
            try:
                await hass.services.async_call("notify", service, body, blocking=True)
            except Exception:  # one phone that is gone must not stop the others
                _LOGGER.exception("The message through notify.%s was not sent", service)

    def tell(message: str, title: str | None, change_id: str, **data: Any) -> None:
        entry.async_create_task(hass, send(message, title, {"tag": f"agenda_{change_id}", **data}))

    @callback
    def look() -> None:
        waiting = {c["id"]: c for c in coordinator.data["pending"]}
        for gone in asked - waiting.keys():
            tell("clear_notification", None, gone)
        for change_id in waiting.keys() - asked:
            change = waiting[change_id]
            tell(
                change["summary"],
                f"{change['name'] or 'Een AI-app'} vraagt je goedkeuring",
                change_id,
                actions=[
                    {
                        "action": APPROVE + change_id,
                        "title": "Goedkeuren",
                        "authenticationRequired": True,
                    },
                    {"action": REJECT + change_id, "title": "Weigeren", "destructive": True},
                ],
            )
        asked.clear()
        asked.update(waiting)

    async def answer(event: Event) -> None:
        action = event.data.get("action") or ""
        prefix = next((p for p in (APPROVE, REJECT) if action.startswith(p)), None)
        if prefix is None:
            return
        change_id = action.removeprefix(prefix)
        try:
            result = await coordinator.async_decide(change_id, prefix == APPROVE)
            error = result["error"]
            if prefix == APPROVE and result["state"] == "expired":
                error = "De goedkeuring kwam te laat. Er is niets veranderd."
        except AgendaError as err:
            error = str(err)
        if error:
            tell(error, "Niet gelukt", f"{change_id}_result")

    look()
    entry.async_on_unload(coordinator.async_add_listener(look))
    entry.async_on_unload(hass.bus.async_listen(ACTION_EVENT, answer))
