# Command palette

A shortcut opens a small window over whatever is open. Type to find something, Enter to run it. It works on Windows, Mac and
Linux, one-to-one and in Multi-device.

## What it finds

| | |
|---|---|
| Actions `>` | what the Deck can do on this computer (sound, media, windows, apps, websites, files, scripts, OBS Studio) and what a phone can be told. What one needs is asked for step by step |
| Devices `>` | connect one that is near, open a phone's screen, ring, lock, send files or the clipboard, move the keyboard and mouse there (Multi-device) |
| Layouts `>` | one-to-one: where the other computer is. Multi-device: save the layout under a name, and go back to it |
| Contacts `@` | message or call |
| Settings and pages `#` | switch or change a TwinDesk setting, open one of its pages |
| Phone apps `/` | open in a window here |
| Notifications `!` | copy the code, reply, the app's own buttons, dismiss |
| Recent copies | put one back on the clipboard. Off at first |
| Sums | `2*(3+4)`: Enter copies the result |

The sign in front keeps only that kind. Words can be in any order, without accents, shortened (`clpbrd`) or with one letter
wrong. What you use often and lately comes first; what you pinned is at the top before you type.

**Keys**: arrows, Enter, Tab for what else can be done with an entry (also to pin it), Esc back and close, Ctrl or Command
with 1 to 9 for the first nine. The mouse works too.

**It asks first** before it sends or calls, before an app's own notification button, before running a script, closing a window
or sleeping, and before switching off something that only you can switch on again. Dismissing a notification doesn't ask.

## Setup

General › Command palette in TwinDesk (after the restart it asks for), or the plugin's page in Plugins & Modules: the
shortcut, what is searched, the size, and Clear history. The shortcut is Ctrl+Alt+Enter at first, Ctrl+Shift+Space on a Mac.
If another app has it, that is said there.

**Wayland** lets no app have a shortcut that works everywhere. General shows a command instead: add a shortcut of your own that
runs it in your system's keyboard settings. It takes a moment longer, as the system starts it each time, and some desktops
open the window without giving it the keyboard.

## Private

Contacts, notifications, phone apps and copies are read when the palette opens and dropped when it closes; the phone is asked
for its contacts only once you type, or when one of them is among what you used or pinned. What you used and
pinned is kept in one file on this computer; devices, contacts and phone apps are in it only as a salted hash, notifications,
copies and what you typed never. Only a layout you save has its name and its devices' ids there. Nothing goes to the internet.

## Limits

- Contacts, phone apps, reply and the phone's screen need an Android phone and those switches on in TwinDesk. The palette
  never switches them on.
- Settings that let another device in can only be switched on in TwinDesk; the palette opens the page.
- Connecting is for devices that are already paired.
- A Bluetooth device or sound output is asked for by its id; for an output, empty goes to the next one.

## What it costs

Closed: one shortcut. No timer, no listener, no message. The window is made at the first use, hidden after, and let go after
3 minutes unused.

## Permissions

Windows of its own, a shortcut, actions, TwinDesk's settings and devices, and your phones; and, if there, choosing files and a
notification when something didn't work after the palette closed.

## Tests

    TWINDESK_APP=<TwinDesk checkout> node plugins/command-palette/test/palette.test.js
    TWINDESK_APP=<TwinDesk checkout> electron plugins/command-palette/test/window.js
