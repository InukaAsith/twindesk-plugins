# Neko

**A little pixel cat that chases your pointer, from one computer's screen to the next.**

![Neko's page in TwinDesk, with the cats to pick from](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/neko/page.png)

## What you get

- **A cat that follows your pointer.** It runs after it, sits when it stops, washes itself, yawns and falls asleep.
- **It changes computers with you.** When your pointer goes to another computer, the cat runs to that edge of the screen, scratches it, and comes in on the next one.
- **Four looks**: Neko, Tabby, Dog and a cat drawn for this plugin, or your own sprite sheet.
- **Zoomies.** One button, and it runs laps around the screen for 10 seconds.
- **Out of the way when you want.** *Only on the desktop* keeps it on your wallpaper, behind every window.

## Install

In TwinDesk 3.4 or later: Plugins › Browse, then Install. Restart TwinDesk to finish. Install it on each computer the cat should visit.

## Pictures

![The cat runs to the edge your pointer left by, and comes in on the next computer](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/neko/screens.png)
*The cat runs to the edge your pointer left by, and comes in on the next computer (an illustration with the plugin's own cats)*

## On its page

- **Call the cat** brings it to this computer.
- **Look, Size and Speed** are the same on every computer.
- **Your computers** says where Neko is on, and why if it isn't running there.
- **Paths between screens** are learned as your pointer moves from one computer to another. *Forget paths* starts over.

## How it works

In TwinDesk 4 the cat is a small window of TwinDesk's own. In TwinDesk 3, and on a Wayland desktop, it is drawn from the readable
files in `helper/`: PowerShell on Windows, `osascript` on the Mac, and `python3` with GTK 3 on Linux. Nothing is downloaded, and
nothing goes to the internet.

## Limits

- On a Wayland desktop other than KDE, the cat sees your pointer only over X11 windows. Its page says so.
- In TwinDesk 3, and on Wayland, Linux needs `python3` with GTK 3.

## Permissions

- **Other computers**: the cat's place, its look and the paths between your screens.
- **Open its own windows**: the cat, in TwinDesk 4.
- **Run programs**: the window that draws the cat, in TwinDesk 3 and on Wayland.

## Credits

Made by [icariantk](https://github.com/icariantk). Neko, Tabby and Dog are classic sheets that
[The Neko Archive](https://bomvel.neocities.org/neko/) lists as public domain.
