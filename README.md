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

- **YouTube API key (required for the YouTube tab)** – create one in [Google Cloud Console](https://console.cloud.google.com/apis/credentials) with the *YouTube Data API v3* enabled, then paste it into the app's settings. Restrict the key to your site's address.
- **Audius API key (optional)**
- Radio needs no key.

Keys are stored only in your browser's localStorage and are never sent anywhere except the matching API.

## License

[MIT](LICENSE)
