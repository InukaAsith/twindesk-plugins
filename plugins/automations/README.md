# Automations

**When this happens, do that: for your computers and phones.**

![Five automations, four of them on](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/automations/automations.png)

## What you get

- **Start from a ready-made one.** Lock when you walk away, mute for a call, copy sign-in codes, and nine more.
- **Many things can start one.** Calls, messages, notifications, files, battery, Wi-Fi, the app in front, a time or a shortcut.
- **Do several steps.** Run actions, ask you, wait, repeat, send, copy, or choose between steps.
- **Try it first.** Test runs the steps with made-up values, and History says why a run did nothing.
- **Costs nothing while off**, and watches only what your automations use.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![Editing the one that copies sign-in codes](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/automations/editor.png)
*Editing the one that copies sign-in codes*

![The ready-made ones](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/automations/ready-made.png)
*The ready-made ones*

The devices, people and messages in the pictures are made up.

## In detail

"When this happens, do this", for your computers and phones. A page in TwinDesk's sidebar.

- **When**: a device connects, leaves, is nearby or no longer is; a call rings, starts or ends; a text message or a
  notification, from someone or some app, or with some text; a file arrives, by name or type; battery levels and
  charging, of a phone or this computer; locked, unlocked, nobody there; Wi-Fi networks; the app in front; something
  copied; media starts or stops; mouse and keyboard move to another device; a time on chosen days; every few minutes; a
  keyboard shortcut. Several in one automation, and Run now.
- **Only if**: time of day, days, which device, connected, battery, app in front, Wi-Fi network, locked, a value or
  variable. All of them, or any.
- **Do**: the Deck's actions and the phone's, notifications, questions and lists to choose from, wait, if and otherwise,
  repeat, variables, copy, open a link, send files, text messages and replies, calls, a TwinDesk setting, another
  automation, a web address. Values of what started it go into text as `{sender}`, `{text}`, `{file}` and so on.

**Setup**: Ready-made has twelve to start from. They are added switched off. New automation makes one of your own. Test does
its steps at once, with made-up values. History says why a run did nothing or failed.

## Limits

- Calls, Messages and Notifications have to be on in TwinDesk for what needs them; the list says when one is off.
- On Wayland nothing tells which app is in front, and no app gets global shortcuts. The page says so.
- A battery, Wi-Fi or app automation runs when something changes, not for how it already was as TwinDesk started.
- What this computer can't tell (say, the Wi-Fi's name with Location off) never counts as yes.
- At a time the computer slept through, an automation is skipped, or runs as it wakes if you chose that. A clock changed by hand is
  noticed within the hour.
- A web address gets no headers or passwords of yours. 20 text messages an hour is the most, for all automations together.

## Safety

- **Values from outside are only text.** What a message, a file name or a web address says can be shown, copied, stored or
  sent. It is never put into a program, script, path, key press or typing; in an address only after the `?`, encoded.
- **Somebody else's automations** are shown in full before they are added, start switched off, and ask before a run's
  first step that opens, runs, types, sends or contacts something, until you allow that automation. Export leaves your devices out, but
  not the numbers, addresses and texts in your steps.
- **Nothing runs wild**: one run at a time (skip, wait or start again), 20 times a minute, 10 minutes, 500 steps, a pause
  between runs if you want one. One that starts itself is held back for a minute, and switched off the third time. Stop all, and
  Pause all.

## What it asks for

Actions, events and asking you: always used. Phones: messages, replies, calls, media and switches in steps, and battery
conditions. TwinDesk's settings: the setting step, sending files, copying, mouse and keyboard back here. Shortcuts, windows (choosing
from a list), notifications, clipboard, files (Choose, in the editor), your devices' names. The internet: only for
"Call a web address", to the address in the step.

## Cost

With everything off: no listener, timer or message, and about 1 MB of memory. On: only the events in use are watched, once each; times share one
timer, set for the next one due and looked at once an hour at most until then. Conditions are read when they are asked.

## Tests

`node plugins/automations/test/engine.js` and `node plugins/automations/test/plugin.js` (with `TWINDESK_APP=<TwinDesk's
source>` it also runs in TwinDesk's own plugin host).
