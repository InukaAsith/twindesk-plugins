# Cast to TV

Play videos and music of this computer, or a link, on a TV or speaker on your network. The TV needs no app.

![A film playing on a TV, with its controls in TwinDesk](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/cast-tv/overview.png)

By [hardiksethi22](https://github.com/hardiksethi22).

## Install

In TwinDesk 4 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

## How it works

1. Press **Find TVs**. Google Cast and DLNA TVs and speakers show up.
2. Choose a file, or type a link to a video or song.
3. Press **Play here** on a TV. Pause, seek, volume and Stop are on the same page.

If a Google Cast TV isn't found, add it by its IP address.

The TV fetches the file from this computer, at an address with a random key that's there only while you cast. Keep TwinDesk open meanwhile.

## Limits

- The TV plays the file itself, and nothing is converted. MP4 with H.264 and AAC works on nearly all. MKV, AC-3 and DTS work on some.
- No subtitles from a file of their own.
- On a Mac, allow TwinDesk in System Settings › Privacy & Security › Local Network.

## Permissions

- **Network**: to find and control the TVs, and give them the file. Nothing is sent until you press Find TVs or play something, and nothing outside your own network.
- **Files**: the file you choose.
