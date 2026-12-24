"""Settings screens."""

from __future__ import annotations

from collections.abc import Mapping
from typing import Any
from urllib.parse import urlsplit

import voluptuous as vol
from homeassistant.config_entries import (
    SOURCE_USER,
    ConfigEntry,
    ConfigFlow,
    ConfigFlowResult,
    OptionsFlowWithReload,
)
from homeassistant.const import CONF_API_KEY, CONF_URL
from homeassistant.core import callback
from homeassistant.helpers.aiohttp_client import async_get_clientsession
from homeassistant.helpers.selector import (
    SelectSelector,
    SelectSelectorConfig,
    TextSelector,
    TextSelectorConfig,
    TextSelectorType,
)

from .api import AgendaApi, AgendaAuthError, AgendaError
from .const import CONF_NOTIFY, DOMAIN

URL = TextSelector(TextSelectorConfig(type=TextSelectorType.URL))
KEY = TextSelector(TextSelectorConfig(type=TextSelectorType.PASSWORD, autocomplete="off"))


def _clean(url: str) -> str | None:
    """Only the address of the service; the key may not travel unprotected."""
    parts = urlsplit(url.strip())
    local = parts.hostname in ("localhost", "127.0.0.1")
    if not parts.hostname or parts.scheme not in (("http", "https") if local else ("https",)):
        return None
    return f"{parts.scheme}://{parts.netloc}"


class AgendaFlow(ConfigFlow, domain=DOMAIN):
    """Ask for the address and the key."""

    VERSION = 1

    async def _check(self, url: str, key: str) -> dict[str, str]:
        try:
            await AgendaApi(async_get_clientsession(self.hass), url, key).snapshot()
        except AgendaAuthError:
            return {CONF_API_KEY: "invalid_auth"}
        except AgendaError:
            return {"base": "cannot_connect"}
        return {}

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Set up, or change the address or the key later."""
        errors: dict[str, str] = {}
        entry = None if self.source == SOURCE_USER else self._get_reconfigure_entry()
        if user_input is not None:
            url = _clean(user_input[CONF_URL])
            errors = (
                await self._check(url, user_input[CONF_API_KEY])
                if url
                else {CONF_URL: "invalid_url"}
            )
            if not errors:
                data = {CONF_URL: url, CONF_API_KEY: user_input[CONF_API_KEY]}
                if entry:
                    return self.async_update_reload_and_abort(entry, data=data)
                return self.async_create_entry(title=urlsplit(url).hostname, data=data)
        address = (user_input or (entry.data if entry else {})).get(CONF_URL, "https://")
        schema = vol.Schema(
            {vol.Required(CONF_URL, default=address): URL, vol.Required(CONF_API_KEY): KEY}
        )
        return self.async_show_form(step_id=self._step, data_schema=schema, errors=errors)

    @property
    def _step(self) -> str:
        return "user" if self.source == SOURCE_USER else "reconfigure"

    async def async_step_reconfigure(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Another address or key."""
        return await self.async_step_user(user_input)

    async def async_step_reauth(self, entry_data: Mapping[str, Any]) -> ConfigFlowResult:
        """The key no longer works."""
        return await self.async_step_reauth_confirm()

    async def async_step_reauth_confirm(
        self, user_input: dict[str, Any] | None = None
    ) -> ConfigFlowResult:
        """Ask for the new key."""
        entry = self._get_reauth_entry()
        errors: dict[str, str] = {}
        if user_input is not None:
            errors = await self._check(entry.data[CONF_URL], user_input[CONF_API_KEY])
            if not errors:
                return self.async_update_reload_and_abort(entry, data_updates=user_input)
        return self.async_show_form(
            step_id="reauth_confirm",
            data_schema=vol.Schema({vol.Required(CONF_API_KEY): KEY}),
            errors=errors,
        )

    @staticmethod
    @callback
    def async_get_options_flow(config_entry: ConfigEntry) -> AgendaOptions:
        """The options."""
        return AgendaOptions()


class AgendaOptions(OptionsFlowWithReload):
    """Choose which phones may approve changes by AI apps."""

    async def async_step_init(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        """Ask for the phones."""
        if user_input is not None:
            return self.async_create_entry(data=user_input)
        chosen = self.config_entry.options.get(CONF_NOTIFY, [])
        known = [
            s
            for s in self.hass.services.async_services_for_domain("notify")
            if s.startswith("mobile_app_")
        ]
        choice = SelectSelector(
            SelectSelectorConfig(options=sorted({*known, *chosen}), multiple=True)
        )
        schema = vol.Schema({vol.Optional(CONF_NOTIFY, default=chosen): choice})
        return self.async_show_form(step_id="init", data_schema=schema)
