# TwinDesk plugins

The plugin store of [TwinDesk](https://github.com/InukaAsith/TwinDesk): General › Plugins & Modules › Open › Browse shows what's
in here. Every plugin and every update is a pull request that's read before it's accepted.

## Plugins

| | |
|---|---|
| <a href="plugins/ai-agents"><img src="media/ai-agents/agents.png" width="360" alt="AI agents"></a> | **[AI agents](plugins/ai-agents)**<br>Let Claude, Cursor and other AI agents use your phone and TwinDesk, as far as you allow. |
| <a href="plugins/automations"><img src="media/automations/automations.png" width="360" alt="Automations"></a> | **[Automations](plugins/automations)**<br>When this happens, do that: for your computers and phones. |
| <a href="plugins/command-palette"><img src="media/command-palette/home.png" width="360" alt="Command palette"></a> | **[Command palette](plugins/command-palette)**<br>One shortcut finds and runs anything in TwinDesk. |
| <a href="plugins/key-mapping"><img src="media/key-mapping/editor.png" width="360" alt="Key mapping"></a> | **[Key mapping](plugins/key-mapping)**<br>Play phone games with your keyboard, mouse or controller. |
| <a href="plugins/localsend"><img src="media/localsend/send.png" width="360" alt="LocalSend"></a> | **[LocalSend](plugins/localsend)**<br>Send files and text to any device with LocalSend, and receive them, right in TwinDesk. |
| <a href="plugins/twindesk-cli"><img src="media/twindesk-cli/examples.png" width="360" alt="TwinDesk CLI"></a> | **[TwinDesk CLI](plugins/twindesk-cli)**<br>TwinDesk from your terminal and your scripts. |
| <a href="plugins/ping"><img src="media/ping/ping.png" width="360" alt="Ping"></a> | **[Ping](plugins/ping)**<br>Measure the response time of your connected computers. Also a sample project for plugin developers. |

All of them are free and open source: the code that runs is the code you see here.

## Send a plugin

1. Copy `plugins/ping` to `plugins/<your-id>` and change it. What a plugin can do is in TwinDesk's
   [docs/plugins.md](https://github.com/InukaAsith/TwinDesk/blob/main/docs/plugins.md).
2. Try it: General › Plugins & Modules › Open › Advanced › *Developer mode*, then *Load plugin*.
3. Say what it does in its `README.md`, with pictures in `media/<your-id>` (made-up people and devices only).
4. `node tools/build.js check`, then open a pull request. An update raises `version`; what's new goes in `CHANGES.md`.

## What's accepted

- A plugin runs inside TwinDesk and can do what TwinDesk can, so **all of its code has to be readable**: no built,
  minified or downloaded code, and no npm packages.
- `needs` and `wants` say everything it uses, `net` (the internet) and `exec` (programs) included.
- It works, or says why not, on every system in `platforms`, one-to-one and in Multi-device.
- Nothing is collected or sent anywhere the person wasn't told about.
- A licence compatible with GPL-3.0.

## How it's published

A merge into `main` packs new versions, releases them and signs `index.json`. TwinDesk installs a plugin only when
that signature and the file's SHA-256 are right. Removing a plugin's folder takes it out of the store.
