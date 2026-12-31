# Cast to TV

**Cast local videos, audio files, or direct media URLs to Google Cast and DLNA smart TVs and speakers on your local network — no TV app needed.**

![Cast to TV in TwinDesk discovering a Google Cast device](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/cast-tv/overview.png)

## What you get

- **No app on the TV.** Finds **DLNA / UPnP** renderers (SSDP) and **Google Cast** devices (`_googlecast._tcp` mDNS + CastV2 Default Media Receiver) on your Wi-Fi.
- **Native playback.** Serves the file you pick over a local HTTP Range server (seeking supported) behind a random per-cast token that is revoked as soon as you stop.
- **Direct URLs too.** Paste an `http://` or `https://` media URL and cast it directly.
- **Playback and volume controls.** Play, pause, stop, −15 s / +30 s, seek slider, volume, and mute right in TwinDesk.
- **Zero idle cost.** Pure Node built-ins (no npm packages). Nothing runs on the network until you press **Find TVs** or **Cast**.

## Limitations (v0.2.4)

- **No transcoding:** TVs decode the stream natively, so playback depends on formats your TV supports (H.264/AAC MP4 works on nearly every TV; some MKV/AC-3/DTS files won't play on Chromecast).
- **Desktop only:** TwinDesk plugins run on macOS, Windows, and Linux.

## Try it in TwinDesk

In TwinDesk: **General › Plugins & Modules › Open › Advanced › Developer mode**, then **Load plugin** and choose `plugins/cast-tv`.
