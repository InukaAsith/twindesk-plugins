# Cast to TV

**Cast local videos, audio files, or direct media URLs to DLNA smart TVs and speakers on your local network — no TV app needed.**

## What you get

- **No app on the TV.** Finds DLNA / UPnP MediaRenderer devices on your Wi-Fi via one-shot SSDP discovery.
- **Native playback.** Serves the file you pick over a local HTTP Range server (seeking supported) behind a random per-cast token that is revoked as soon as you stop.
- **Direct URLs too.** Paste an `http://` or `https://` media URL and cast it directly.
- **Playback and volume controls.** Play, pause, stop, −15 s / +30 s, seek slider, volume, and mute right in TwinDesk.
- **Zero idle cost.** Pure Node built-ins (no npm packages). Nothing runs on the network until you press **Find TVs** or **Cast**.

## Limitations (v0.1.0)

- **DLNA first:** Google Cast (`_googlecast._tcp` / CastV2) is planned for the next slice.
- **No transcoding:** TVs decode the stream natively, so playback depends on formats your TV supports (H.264/AAC MP4 works on nearly every TV).
- **Desktop only:** TwinDesk plugins run on macOS, Windows, and Linux.

## Try it in TwinDesk

In TwinDesk: **General › Plugins & Modules › Open › Advanced › Developer mode**, then **Load plugin** and choose `plugins/cast-tv`.
