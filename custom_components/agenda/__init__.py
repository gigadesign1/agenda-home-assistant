"""Agenda: appointments, classes, daycare days and train trips from your own Agenda service."""

from __future__ import annotations

import logging
from pathlib import Path

from homeassistant.components.frontend import add_extra_js_url
from homeassistant.components.http import StaticPathConfig
from homeassistant.const import CONF_API_KEY, CONF_URL, Platform
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers import config_validation as cv
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.typing import ConfigType
from homeassistant.loader import async_get_integration

from .api import AgendaApi
from .approval import async_setup_approval
from .const import CARD_URL, DOMAIN, SIGNAL_NEWS
from .coordinator import AgendaCoordinator, AgendaEntry
from .websocket import async_register_commands

_LOGGER = logging.getLogger(__name__)
PLATFORMS = [Platform.BINARY_SENSOR, Platform.CALENDAR, Platform.SENSOR, Platform.TODO]
CONFIG_SCHEMA = cv.config_entry_only_config_schema(DOMAIN)


async def async_setup(hass: HomeAssistant, config: ConfigType) -> bool:
    """Serve the widget and its commands."""
    path = Path(__file__).parent / "frontend" / "agenda-card.js"
    await hass.http.async_register_static_paths([StaticPathConfig(CARD_URL, str(path), False)])
    async_register_commands(hass)
    return True


async def _load_card(hass: HomeAssistant) -> None:
    """Load the widget on every dashboard, as a resource where Home Assistant keeps those."""
    url = f"{CARD_URL}?v={(await async_get_integration(hass, DOMAIN)).version}"
    resources = getattr(hass.data.get("lovelace"), "resources", None)
    if getattr(resources, "store", None) is None:  # resources are kept in YAML
        add_extra_js_url(hass, url)
        return
    if not resources.loaded:
        await resources.async_load()
        resources.loaded = True
    for item in resources.async_items():
        if item["url"].split("?")[0] == CARD_URL:
            if item["url"] != url:
                await resources.async_update_item(item["id"], {"url": url})
            return
    await resources.async_create_item({"res_type": "module", "url": url})


async def async_setup_entry(hass: HomeAssistant, entry: AgendaEntry) -> bool:
    """Connect to the service."""
    api = AgendaApi(async_get_clientsession(hass), entry.data[CONF_URL], entry.data[CONF_API_KEY])
    coordinator = AgendaCoordinator(hass, entry, api)
    await coordinator.async_start()
    entry.runtime_data = coordinator
    try:
        await _load_card(hass)
    except Exception:  # the agenda must work without the widget too
        _LOGGER.exception("The Agenda widget could not be loaded")
    await hass.config_entries.async_forward_entry_setups(entry, PLATFORMS)
    async_setup_approval(hass, entry)

    @callback
    def tell_widgets() -> None:
        async_dispatcher_send(hass, SIGNAL_NEWS)

    entry.async_on_unload(coordinator.async_add_listener(tell_widgets))
    entry.async_on_state_change(tell_widgets)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: AgendaEntry) -> bool:
    """Disconnect."""
    return await hass.config_entries.async_unload_platforms(entry, PLATFORMS)
