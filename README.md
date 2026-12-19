# Vibe Play

**Open it here:** https://umangryadav2005-art.github.io/vibe-play/

A lightweight, single-file music player for the browser. Search and play YouTube, stream trending tracks from Audius, and tune in to live internet radio — all from one page, no install or build step.

## Features

- **One search for everything**: YouTube, [Audius](https://audius.co), [Jamendo](https://www.jamendo.com) and [Internet Archive](https://archive.org/details/audio) songs, plus live radio from [Radio Browser](https://www.radio-browser.info), in a single list
- **Synced lyrics** from [LRCLIB](https://lrclib.net), highlighted line by line; tap a line to jump to it
- **Playlists, liked songs and recently played** in the Library tab
- **Up next queue**: play next, add to queue, reorder by removing
- **Picks up where you left off** when you reopen the app
- **Sleep timer**, recent searches, share links for any song
- **Back up your library** to a file and load it on another device
- **Installable**: add it to your phone or PC home screen like an app
- **For you**, listening stats, voice search, keep-playing with similar songs, sync across devices, Hindi interface
- Calm, minimal light and dark design that takes its colour from the song that's playing

## Download & run

1. Click **Code → Download ZIP** (or clone the repo) and unzip it.
2. Open `index.html` in any modern browser.

That's it — everything is in one file.

> Tip: YouTube playback works best when the page is served over `http(s)` rather than opened as a local file. A quick way: run `python3 -m http.server` in the folder and visit `http://localhost:8000`.

## API keys

- **YouTube** – no key needed: the app uses a small built-in proxy service (see [`worker/`](worker/README.md)). If the shared daily limit runs out, you can paste your own [YouTube Data API v3](https://console.cloud.google.com/apis/credentials) key in settings.
- **Audius API key (optional)**
- Radio needs no key.

### Hosting your own copy

If you fork this project, deploy your own YouTube proxy by following [`worker/README.md`](worker/README.md), then set `YT_PROXY` near the top of the script in `index.html`.

Keys are stored only in your browser's localStorage and are never sent anywhere except the matching API.

## License

[MIT](LICENSE)
