# Key mapping

**Play phone games with your keyboard, mouse or controller.**

![The editor with the Shooter layout. The picture stands in for a game](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/key-mapping/editor.png)

## What you get

- **Drag, press, play.** Put a control on the picture and press the key for it.
- **Start from a layout** for shooters, MOBAs, racing or platformers.
- **More than taps.** Movement stick, mouse aim, free look, swipes, zoom, skill pads and small scripts.
- **Each game keeps its own keys**, for the phone held sideways and upright.
- **Share them.** A layout is one readable file.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![Starting a layout for a new app](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/key-mapping/start.png)
*Starting a layout for a new app*

![Playing, with the keys shown on the picture](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/key-mapping/playing.png)
*Playing, with the keys shown on the picture*

The devices, people and messages in the pictures are made up.

## In detail

Play phone games with this computer's keyboard, mouse or controller: they become touches in TwinDesk's windows of your phone's screen and apps.

**Some online games don't allow key mapping and may ban accounts for it. Check the game's rules first.** This plugin does nothing to hide itself from games.

## Setup

1. Open the phone's screen or an app here. Press the controller button at the top of that window.
2. Start with an empty scheme or a general one (shooter, MOBA, racing, platformer). Drag controls onto the picture and press a key for each. Right click for more.
3. Save and close. The scheme now belongs to that app and plays whenever it opens. Apps without one are untouched.

`` ` `` (left of 1) switches between playing and typing. Settings are in Camera & Controller › Controller.

## Controls

Tap spot, repeated tap, D-pad, aim/pan/shoot, free look, swipe, zoom, rotate, MOBA movement and skill pad, edge scroll, scroll, and script (touch, wait and key steps only). Keys, up to three together, mouse buttons, the wheel, and a controller's buttons and sticks can be used.

## Files

A scheme is one readable JSON file (`"format": "twindesk-keymap", "version": 1`) with its own controls for a sideways and an upright picture. Places are 0 to 1 of the picture, lengths parts of its shorter side. Files are checked in full before they are used. NectarLink's profiles can be imported too. Export saves to Downloads.

## Limits

- Several fingers at once need wireless debugging or the USB cable to an Android phone. Any other connection, and an iPhone, holds one.
- No tilt: it is a sensor, and touches can't imitate it.
- TwinDesk can't tell when a text field opens on the phone, so switching to typing is your key press.
- Text is in English.

## Tests

`node test/play.js`, `APP=<TwinDesk checkout> node test/model.js`, `APP=<TwinDesk checkout> <electron> test/editor-window.js [windows|linux|mac]`
