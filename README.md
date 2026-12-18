# Vibe Play

A lightweight, single-file music player for the browser. Search and play YouTube, stream trending tracks from Audius, and tune in to live internet radio — all from one page, no install or build step.

## Features

- **YouTube** – search and browse charts, played through the official YouTube player
- **Songs** – trending and searchable tracks from [Audius](https://audius.co)
- **Radio** – thousands of live stations via [Radio Browser](https://www.radio-browser.info)
- **Liked** – save favourites; they stay in your browser
- Play / pause, next / previous, seek bar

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
