# TwinDesk plugins

The plugin store of [TwinDesk](https://github.com/InukaAsith/TwinDesk): General › Plugins › Browse shows what's
in here. Every plugin and every update is a pull request that's read before it's accepted.

## Send a plugin

1. Copy `plugins/ping` to `plugins/<your-id>` and change it. What a plugin can do is in TwinDesk's
   [docs/plugins.md](https://github.com/InukaAsith/TwinDesk/blob/main/docs/plugins.md).
2. Try it: General › Plugins › Advanced › *Allow plugins loaded by hand*, then *Load a plugin*.
3. `node tools/build.js check`, then open a pull request. An update raises `version`; what's new goes in `CHANGES.md`.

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
