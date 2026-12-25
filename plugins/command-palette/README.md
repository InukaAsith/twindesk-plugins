# Command palette

**One shortcut finds and runs anything in TwinDesk.**

![The palette as it opens](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/command-palette/home.png)

## What you get

- **Type a few letters.** Find this computer’s apps and files, actions, devices, contacts, phone apps, notifications, settings and pages.
- **Control what plays.** Play, pause, skip and change the volume, here or on the phone. `volume 40` sets it.
- **Power and windows.** Lock, sleep, restart, shut down; snap, center, minimize or move the window you were in.
- **Find the newest.** `screenshots` and `downloads` list the latest first, `;` your recent copies.
- **It forgives typing.** Any word order, missing accents, short forms and one wrong letter still find it.
- **It learns.** What you use often comes first, and you can pin the rest.
- **Do it from there.** Change a setting, message someone, open a phone app or work out a sum without opening TwinDesk.
- **It asks before it sends or calls**, and forgets contacts and notifications when it closes.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![Switching a setting without leaving it](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/command-palette/settings.png)
*Switching a setting without leaving it*

![What can be done with a contact](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/command-palette/more.png)
*What can be done with a contact*

![The question before a text is sent](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/command-palette/question.png)
*The question before a text is sent*

The devices, people and messages in the pictures are made up.

## In detail

A shortcut opens a small window over whatever is open. Type to find something, Enter to run it. It works on Windows, Mac and
Linux, one-to-one and in Multi-device.

## What it finds

| | |
|---|---|
| Actions `>` | what the Deck can do on this computer (sound, media, windows, apps, websites, files, scripts, OBS Studio) and what a phone can be told. What one needs is asked for step by step |
| Devices `>` | connect one that is near, open a phone's screen, ring, lock, send files or the clipboard, move the keyboard and mouse there (Multi-device) |
| Layouts `>` | one-to-one: where the other computer is. Multi-device: save the layout under a name, and go back to it |
| Contacts `@` | message or call |
| Apps on this computer `/` | open one |
| Files on this computer `?` | by name: open it, open its folder, send it to a device, copy its path |
| Newest files | `screenshots` or `downloads`, with more words to narrow them: `downloads invoice` |
| Power | lock, sleep and displays off, restart, shut down, sign out (not on Linux), hibernate (not on a Mac) |
| Windows | the one you were in: halves, quarters, thirds, center, full screen, minimize, next display, close |
| Media | play, pause and skip here and on a phone, volume and brightness up and down, `volume 40`, `brightness 70` |
| Settings and pages `#` | switch or change a TwinDesk setting, open one of its pages |
| Phone apps `/` | open in a window here |
| Notifications `!` | copy the code, reply, the app's own buttons, dismiss |
| Recent copies `;` | put one back on the clipboard, or paste it in the app you were in |
| Sums | `2*(3+4)`: Enter copies the result |

The sign in front keeps only that kind. Words can be in any order, without accents, shortened (`clpbrd`) or with one letter
wrong. What you use often and lately comes first; what you pinned is at the top before you type.

**Keys**: arrows, Enter, Tab for what else can be done with an entry (also to pin it), Esc back and close, Ctrl or Command
with 1 to 9 for the first nine. The mouse works too.

**It asks first** before it sends or calls, before an app's own notification button, before running a script or a program found as a file, closing a window
or sleeping, restarting, shutting down or signing out, and before switching off something that only you can switch on again. Dismissing a notification doesn't ask.

## Setup

Command palette in TwinDesk's sidebar (after the restart it asks for): the
shortcut, what is searched, the size, and Clear history. The shortcut is Ctrl+Alt+Enter at first, Ctrl+Shift+Space on a Mac.
If another app has it, that is said there.

**Wayland** lets no app have a shortcut that works everywhere. The page shows a command instead: add a shortcut of your own that
runs it in your system's keyboard settings. It takes a moment longer, as the system starts it each time, and some desktops
open the window without giving it the keyboard.

## Private

Files are found by name only, in your home folder and without hidden folders or other apps’ own. Nothing is looked through
until you type three letters (on a Mac, until you type `?` first, as macOS then asks whether TwinDesk may see your folders),
and the names are dropped when the palette closes. What is in a file is never read.

Contacts, notifications, phone apps and copies are read when the palette opens and dropped when it closes; the phone is asked
for its contacts only once you type, or when one of them is among what you used or pinned. What you used and
pinned is kept in one file on this computer; devices, contacts and phone apps are in it only as a salted hash, notifications,
copies and what you typed never. Only a layout you save has its name and its devices' ids there. Nothing goes to the internet.

## Limits

- File search takes the first 20,000 names, those near the top of your home folder first, and stops after 5 seconds.
- Contacts, phone apps, reply and the phone's screen need an Android phone and those switches on in TwinDesk. The palette
  never switches them on.
- Settings that let another device in can only be switched on in TwinDesk; the palette opens the page.
- Connecting is for devices that are already paired.
- A Bluetooth device or sound output is asked for by its id; for an output, empty goes to the next one.

## What it costs

Closed: one shortcut. No timer, no listener, no message, no list of files. The window is made at the first use, hidden after, and let go after
3 minutes unused.

## Permissions

Windows of its own, a shortcut, actions, TwinDesk's settings and devices, and your phones; and, if there, running programs (only the system’s own to
restart, shut down, sign out and hibernate, never forced), choosing files and a
notification when something didn't work after the palette closed.

## Tests

    TWINDESK_APP=<TwinDesk checkout> node plugins/command-palette/test/palette.test.js
    TWINDESK_APP=<TwinDesk checkout> electron plugins/command-palette/test/window.js
