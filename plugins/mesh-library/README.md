# Media Library

**The music and videos of all your computers in one library. Search it, make playlists, and play it here or on another computer.**

![Media Library’s Home: new albums, playlists, and what plays](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/home.png)

## What you get

- **One library** of the folders you choose on each computer. The files stay where they are.
- **New files are added by themselves**, a few seconds after they are copied into a folder. Only the folders that changed are read.
- **Search as you type** in titles, artists, albums and folders. Accents don't matter. 30,000 songs are fine.
- **Browse** by artist, album, genre, year, or your own folders.
- **Play from anywhere to anywhere**: a song on one computer plays on another at once, and what plays can move to another
  computer at the same moment of the song. Each computer's page controls what plays on the others.
- **Playlists**, the same on every computer.
- **Videos** with a picture of each: films, series with their episodes in order, clips. They play in a window of their own, full screen if you
  like, with subtitles and the file's other languages, and go on where you left off, on any of your computers.
- **On your phone**: open *Media Library* under Plugins in TwinDesk on Android, iPhone or iPad. Search and browse, choose which computer plays,
  and control it.
- **Downloads**: keep a song, an album, a video or a playlist here for when the other computer is off. The next songs to play are fetched ahead.
- **Putting details right**: what the files don't say is guessed from the names of files and folders. Correct one song or many
  at once, or look up what is missing in [MusicBrainz](https://musicbrainz.org), covers too.
- **Finds** songs that are there twice, whatever they are called, and damaged files.
- The keyboard's media keys, and the system's media controls.

MP3, FLAC, M4A, AAC, Ogg, Opus and WAV. WMA too, if the computer that has the file has [ffmpeg](https://ffmpeg.org).

MP4 and WebM videos play as they are. The rest (MKV, AVI, WMV, MPG, MOV, FLV…) are converted while you watch, which needs ffmpeg on the
computer that has the file. So do the pictures and the subtitles inside a file.

## Install

In TwinDesk 3.6 or later: General › Plugins & Modules › Open › Browse, then Install. Restart TwinDesk to finish.

Install it on each computer that has music, or should play it. Then open *Media Library* and choose *Add a folder*.

## Pictures

![What plays, large](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/playing.png)
*What plays, large*

![Your songs, with the queue beside them](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/queue.png)
*Your songs, with the queue beside them*

![Albums of all your computers](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/albums.png)
*Albums of all your computers*

![Search finds songs, albums and videos at once](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/search.png)
*Search finds songs, albums and videos at once*

![Films, series and clips, and the computer each is on](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/videos.png)
*Films, series and clips, and the computer each is on*

![Artists, in the light look](https://raw.githubusercontent.com/InukaAsith/twindesk-plugins/main/media/mesh-library/artists.png)
*Artists, in the light look*

The artists, albums and films in the pictures are made up.

## Your files

They are only read: never changed, moved or deleted. What you correct is kept in the library.

A folder on a cloud drive is a poor choice: reading its songs downloads part of every file. You are asked first.

## What goes where

- Your computers tell each other what they have, over TwinDesk's own connection. Every connected computer with this plugin can see
  and play everything in the library. To keep one out, set it to *Not allowed* in the plugin's rows in the Plugins window.
- Only if you ask for details from the internet: titles and artists of the songs without them go to MusicBrainz, one a second. No
  file names, and nothing about you. Covers come from the Cover Art Archive.

## Limits

- A playlist, or the queue, holds 5,000 songs at most.
- At most three videos at once are converted by one computer. Subtitles that are pictures (Blu-ray, DVD) aren't shown.
- One computer plays its own queue: the same song in several rooms at once isn't possible.
- The phone's page is for finding music and controlling what your computers play. It doesn't play on the phone itself.
- Your home network, as far as TwinDesk's connection reaches.
- The mouse and keyboard come first: on a slow Wi-Fi a big download takes longer, and a film in high quality may have to wait.

## Permissions

- **Other computers**: the library, and the songs and videos that are played or downloaded from them.
- **Windows**: what plays, and the videos' own window.
- **Files**: to choose the folders of the library.
- **Internet**: only when you ask it to look up details. **Programs**: ffmpeg, if it is installed.
