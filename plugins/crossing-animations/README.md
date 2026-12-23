# Crossing animations

**Eight more animations for when your pointer crosses to another computer.**

![The eight animations: Tide, Aurora, Petals, Constellation, Confetti, Sound bars, Frost and Fireflies](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/crossing-animations/styles.png)

## What you get

- **Eight styles**: Tide, Aurora, Petals, Constellation, Confetti, Sound bars, Frost and Fireflies.
- **Your colour, size and speed.** Multicolour at first, or the system's accent colour, one of six, or any colour you like, and a second one with it.
- **Leaving and arriving** each have their own movement, and so has a jump by shortcut.
- **Nothing running between crossings.** TwinDesk gets the drawing once and plays it itself.

## Install

In TwinDesk 3.4 or later: Plugins › Browse, then Install. Restart TwinDesk to finish. Install it on each computer you want it on.

## Use it

Mouse › Feel › Crossing animations: pick one, then press *Leaving* or *Arriving* to see it at the nearest edge of the screen.
The last swatch under Colour and Second colour takes any colour.
*TwinDesk's own* brings the usual glow back. To have none at all, turn off *Crossing animation* on the same page.

## Limits

- On Linux it needs X11 with compositing: Wayland lets no app draw at the edge of the screen.
- With animations turned off in Windows or macOS, none is shown.

## Tests

`TWINDESK_APP=<a checkout of TwinDesk> node plugins/crossing-animations/test/test.js`

Inspired by [Beamer](https://github.com/kalkman-code/beamer). The animations and their code are this plugin's own.
