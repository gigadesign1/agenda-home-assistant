# Agenda for Home Assistant

Shows appointments, SportCity classes, DoggyDoggy daycare days and NS trips from your own Agenda
service, in one card. The service tells Home Assistant when something changes; nothing is polled.

## What you get

- A calendar entity for each calendar, with adding, editing and deleting.
- `sensor.ns_trip_next_*` and `binary_sensor.ns_trip_next_*` for the next train trip,
  `sensor.sportcity_volgende_les` and `sensor.doggydoggy_volgende_opvangdag`.
- The event `sportcity_event` for automations. `type` is `booking_added`, `class_canceled`,
  `class_missing` or `spot_opened`.
- A message with buttons on your phone when an AI app asks for something that needs your approval.
  Choose the phones under Configure.
- A to-do list for each list that your phone shares, `todo.herinneringen_*`. Automations can tick items off
  and, once the app on the phone can do that, add them. Changing and deleting stays in the reminders app.
  The phone does the real work; `sensor.herinneringen_in_de_wacht` counts what it still has to do, and the
  event `agenda_todo` tells how it ended (`result` is `done`, `failed` or `dropped`).
- `binary_sensor.agenda_server`: whether the service can be reached, for a warning when it is down.
- Birthdays and milestones of the people on your own list, as whole days on top. The list itself stays
  on the service and the phones.
- The card. A day shows suggestions that fit your agenda, such as classes close to where you are
  that day. "Toon meer" shows all of them, "Toon alles" also the ones that overlap with something in
  your agenda and full classes, which you can follow until there is a free spot; there you can choose one kind.
  The service decides
  which sources there are, and which suggestions can be added to a calendar with one tap.

If the service can't be reached, everything keeps showing the last known agenda, also after a
restart of Home Assistant.

## Install

Add this repository to HACS as an integration and restart Home Assistant. Then add the integration
Agenda, with the address of your service and the key from `node cli.js key`.

## Card

```yaml
type: custom:agenda-card
days: 2          # how many days to show at first, 1 to 7
calendar: Privé  # chosen first for a new appointment
```
