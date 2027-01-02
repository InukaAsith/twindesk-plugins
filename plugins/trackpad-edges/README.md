# Trackpad edges

Slide one finger along an edge of your trackpad to change the volume, the brightness and more.

![The edges and what each one does, and the level on the screen](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/trackpad-edges/overview.png)

## Install

In TwinDesk 4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## What an edge can do

Each of the four edges does one of these, or nothing:

| | |
|---|---|
| Volume | of this computer. Turning it up also takes it out of mute |
| Brightness | of the built-in display, else of the first one |
| Keyboard light | on a Mac, and on a Linux laptop with `brightnessctl` |
| Microphone | how loud it records |
| Seek | 2 minutes of a song or film for the whole edge. It jumps when you lift the finger |
| Next and previous | a slide to the right or up is the next one |

At first the left edge is brightness, the right one volume, the top one seek, and the bottom one nothing.

Start with the finger in the edge itself, and go along it. The pointer stays where it is meanwhile. Two fingers, a click and a finger that
comes from the middle do what they always did.

## Limits

- Windows: needs a precision touchpad (Settings › Bluetooth & devices › Touchpad says so).
- The Mac and Linux: TwinDesk needs its usual access to the mouse and keyboard.
- Seek needs a player that says where it is. A live stream has no place to go to.

## Permissions

- **Trackpad**: a slide along an edge, and nothing else you do on it. It's read only while this plugin is on.
- **This computer's sound, screen and media**: to change them.
- **Window**: the small level on the screen. You can switch it off.

It uses nothing while no finger slides.
