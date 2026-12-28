# Flick: animations for file drops

**Nine animations for files flicked or dragged to another device.**

Here is what it looks like:

![The nine animations: UFO, Rocket, Black hole, Portal, Comet, Paper plane, Wave, Thunderstorm and Water bubble](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/styles.png)

![UFO: it brings your file in its beam, sets it down and is gone](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/ufo.png)

![Rocket: it bursts out of the edge with your file on a line](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/rocket.png)

![Water bubble: water swells out of the edge around your file, and pops](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/bubble.png)

![Black hole: your file is thrown out of it, or drawn in](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/hole.png)

![Portal: a ring of fire opens at the edge](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/portal.png)

![Comet: your file comes in with a tail of light](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/comet.png)

![Paper plane: it loops, lands and unfolds into your file](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/plane.png)

![Wave: the sea carries it in](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/wave.png)

![Thunderstorm: a bolt of lightning brings it](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/flick/storm.png)

## What you get

- **Nine scenes**, over the whole screen, with your file in them: its own picture, or how many there are. *Surprise me* takes another one each time.
- **Its own light and sky for each:** the edge glows and bends in its colour, and the file comes through a portal, a whirlpool, a storm, ice, water or parting clouds.
- **For dragged files too.** Files you drag across without flicking them can have any of the nine as well, chosen apart: it plays at the edge while the file stays with your pointer.
- **On your phones too** : the phones connected to this computer show the same animation, with nothing to install on them.
- **From any side.** They come in where the file does, at any edge or corner, and leave the same way.
- **Your colour, size and speed**, and how much smoke and how many sparks.
- **Nothing running between two flicks.** The page that draws is made for a flick and gone a moment after it.

## Install

In TwinDesk 3.6 or later: Plugins › Browse, then Install. Restart TwinDesk to finish. Each computer shows its own, so install it on each one you want it on.

## Use it

File Sharing › Settings › Flick animations: pick one, then press *Sending*, *Receiving* or *Dragging* to see it at the nearest side of the screen.
*TwinDesk's own* brings the usual light back. To have none at all, set *Animation* to *None* in the card under it.

## Limits

- On Linux it needs X11 with compositing: Wayland lets no app draw over the screen.
- With animations turned off in Windows or macOS, the file only fades in and out.

## Tests

`TWINDESK_APP=<a checkout of TwinDesk> node plugins/flick/test/test.js`

Photo in the pictures: Moraine Lake, public domain, from Wikimedia Commons.
