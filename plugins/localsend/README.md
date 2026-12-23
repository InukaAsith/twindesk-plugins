# LocalSend

**Send files and text to any device with LocalSend, and receive them, right in TwinDesk.**

![Sending a text to a computer nearby](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/localsend/send.png)

## What you get

- **Reach devices without TwinDesk.** Phones, tablets and computers that have the free LocalSend app.
- **Files, folders and text**, to one device or several at once.
- **You are asked first.** See who sends what, and leave out the files you don’t want.
- **Favourites and a PIN** for the devices you trust and the ones you don’t.
- **No app on the other side?** Share a link that opens in a browser.
- **Stays on your network.** Nothing goes over the internet.

## Install

In TwinDesk 3.4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## Pictures

![Receiving, with a folder and a PIN](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/localsend/receive.png)
*Receiving, with a folder and a PIN*

![The question before files are saved](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/localsend/question.png)
*The question before files are saved*

The devices, people and messages in the pictures are made up.

## In detail

Sends files, folders and text to devices on your network that run [LocalSend](https://localsend.org), and receives
them, without the LocalSend app on this computer. Works on Windows, Mac and Linux, one-to-one and in Multi-device.
It isn't made by LocalSend's authors: it speaks their [protocol](https://github.com/localsend/protocol), v2.2 and v1,
written from the specification.

## Use

The LocalSend page is in the sidebar.

- **Send**: choose files, a folder or a text, switch on one or more devices, Send. A device that isn't listed: Search,
  or add its address under Favourites.
- **Receive**: off at first. Switch on *Receive files and text*. A window asks before files are saved and lets you leave
  some out. They go where TwinDesk puts received files, or in a folder you choose. A text is just shown.
- **PIN**: others have to write it first. Five wrong ones from a device, or 20 in all, and it has to wait five minutes.
- **Favourites**: a device's key is remembered. If it changes, nothing is sent until you say it's right. *Save its files
  without asking* is for favourites only, and its key is checked at its address each time.
- **Share with a browser**: a link and a PIN for a device without LocalSend. Not encrypted, and it ends after 30 minutes.

## If a device isn't found

- A firewall: this computer needs TCP port 53317 (or the one the page shows) and UDP port 53317 open for private networks.
  The plugin says so and never changes the firewall.
- Guest and some public networks keep devices apart.
- With the LocalSend app open on the same computer its port is taken: the next free one is used, and the page says so.

## What it does on the network

Nothing until the page is open, receiving is on, or a link is shared. Then one HTTPS port and one UDP socket, both closed
about 15 seconds after the page is left with receiving off. It announces this computer three times within two seconds
when it starts and at Search, not again unless the network changes. Only Search asks every address (at most 254 for each network).
Never the internet.

## Limits

- Someone's name proves nothing on this protocol: accept what you expect. Devices with encryption switched off are
  marked, and can't be saved from without asking.
- At most 5000 files at once. Links in folders are left out. Another device's *Share via link* isn't opened here: use a browser.
- Hashes are checked when the sender gives them; this plugin doesn't send them.
- Texts received are kept until TwinDesk closes. The history has the last 50 transfers.

## Files

`lib/proto.js` what others say, checked, and safe names. `lib/server.js` receiving. `lib/save.js` files on the disk. `lib/send.js`
sending. `lib/discovery.js` finding devices. `lib/client.js` connections checked by key. `lib/cert.js` this computer's
certificate. `lib/share.js` the browser link. `lib/app.js` the page and what is on when. `ui/request.html` the question.

Tests, on 127.0.0.1 only: `TWINDESK_APP=<TwinDesk source> node test/receive.js` and `test/send.js`.
