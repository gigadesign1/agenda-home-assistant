"""Constants for the Agenda integration."""

from datetime import timedelta

DOMAIN = "agenda"
CARD_URL = "/agenda/agenda-card.js"

CONF_NOTIFY = "notify"

# Told inside Home Assistant when the widget has something new to show.
SIGNAL_NEWS = "agenda_news"

# The event that automations use for free spots and canceled classes.
EVENT_SPORTCITY = "sportcity_event"
# How ticking off or adding a to-do on the phone ended.
EVENT_TODO = "agenda_todo"

# How long the connection may be silent; the service gives a sign of life every 25 seconds.
SILENCE = 60
# A stream should say hello at once. If not, something in between holds it back.
HELLO_WITHIN = 10
# How long one question may wait for news when a stream does not get through.
LONG_POLL = 25
TRY_STREAM_AGAIN = timedelta(hours=1)
RETRY_SECONDS = (3, 5, 10, 20, 40, 60)

# A trip stays the next trip until this long after its arrival.
TRIP_GRACE = timedelta(minutes=5)
