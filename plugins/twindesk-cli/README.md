# TwinDesk CLI

**TwinDesk from your terminal and your scripts.**

![A few commands and their answers](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/twindesk-cli/examples.png)

## What you get

- **Twenty-four commands** for layouts, mouse, keyboard, sound, clipboard, files, screen sharing and settings.
- **Made for scripts.** `--json` with every command, clear exit codes, and `watch` to follow what happens.
- **Works while TwinDesk is closed** for settings and layouts. They apply when it starts.
- **Nothing else to install**, and completion for your shell.
- **Private.** It uses a pipe on this computer, not the network, and never shows keys or passwords.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![Every command](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/twindesk-cli/commands.png)
*Every command*

The devices, people and messages in the pictures are made up.

## In detail

A `twindesk` command for your terminal: layouts, mouse, keyboard, sound, clipboard, files, screen sharing and settings.

## Setup

1. Install the plugin and restart TwinDesk.
2. TwinDesk CLI in the sidebar: press **Add to PATH** (Windows) or **Add** (Mac, Linux). It asks first, and **Remove** undoes it.
3. Open a new terminal: `twindesk help`.

On Windows it writes `twindesk.cmd` in the plugin's data folder and adds that folder to your own PATH, keeping the rest of it and its type as they are; the PATH from before is kept in `path-backup.json`. On Mac and Linux it writes `~/.local/bin/twindesk` and never edits a shell's profile: it shows the line to add if your terminal doesn't find the command. Press Remove before you uninstall the plugin.

## Examples

```
twindesk status
twindesk layout set "Work PC" left            twindesk layout save desk
twindesk mouse speed 1.5                      twindesk settings list
twindesk kvm to Mac                           twindesk clipboard send "hello"
twindesk send report.pdf --to "Work PC"       twindesk share start --mode extend
twindesk watch --json                         twindesk completion powershell
```

`--json` works with every command. Exit codes: 0 done, 1 refused or failed, 2 wrong command line, 3 needs TwinDesk running, 4 settings file damaged or busy.

## With and without TwinDesk running

- **Running:** the command asks TwinDesk, and changes apply at once.
- **Not running:** settings, layouts, the paired devices and the last known monitors work on TwinDesk's own files, through its own checks, with a copy in the data folder's `backup`. Changes apply when TwinDesk starts. When another computer connects, values the two share can still come from that one.
- **Only while it runs:** moving the keyboard and mouse, the pointer lock, connecting, the clipboard, sending files, notifications, phones, actions, plugins, watch and screen sharing. `twindesk start --hidden` starts it in the background; `share start` does so itself.

## Does it start Electron?

It starts TwinDesk's own program file, which is Electron, with `ELECTRON_RUN_AS_NODE=1`. That makes it a plain Node.js: no window, no Chromium, no graphics process, and it ends with the command. So you need no Node.js of your own. Measured on a Windows 11 PC with Electron 44: `twindesk status` took about 0.1 s and 41 MB while it ran (the first one after a while can take over a second).

## Limits

- Pairing, and switching on what lets another device in, need you at TwinDesk's window. Keys, tokens and passwords are never shown.
- One-to-one has a side and an offset; the grid, the map and `kvm to` are Multi-device's.
- TwinDesk has no settings for pointer acceleration or screen corners.
- cmd replaces `%NAME%` in what you type, and Windows PowerShell drops double quotes inside a word. For such text use `-` and standard input: `Get-Content note.txt | twindesk clipboard set -`.
- TwinDesk Portable unpacks itself for each run, so its command works only while it runs.

## Private

While the plugin is on and the command was added, TwinDesk listens on a pipe of this computer (a Unix socket on Mac and Linux), not on the network. Its key is in a file in your own profile, new at each start, and both ends prove they know it without sending it. Any program that runs as you can read that file, as it can your other files.

## Tests

`node test/args.js`, `install.js`, `online.js`, `offline.js`, `shells.js`, with `TWINDESK_APP` set to a checkout of TwinDesk. None touches your PATH, registry, profile or TwinDesk's data.
