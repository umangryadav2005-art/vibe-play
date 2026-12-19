# Vibe Play server (Cloudflare Worker)

This small Worker lets Vibe Play use YouTube **without each user needing an API key**. Your key is stored as a secret on Cloudflare and never appears in the app or this repo. Results are cached at the edge, so popular searches and charts don't use up your daily quota.

## 1. Prepare your YouTube key

In [Google Cloud Console → Credentials](https://console.cloud.google.com/apis/credentials), edit your key:

- **API restrictions:** Restrict key → only **YouTube Data API v3**
- **Application restrictions:** **None** (the Worker calls YouTube from a server, so a "Websites" restriction would block it)

## 2. Deploy the Worker (free, about 5 minutes)

1. Sign in at [dash.cloudflare.com](https://dash.cloudflare.com) (a free account is fine).
2. Go to **Workers & Pages → Create → Create Worker** (start from "Hello World"), name it `vibe-play-yt`, and click **Deploy**.
3. Click **Edit code**, replace everything with the contents of [`worker.js`](worker.js), and click **Deploy**.
4. Open the Worker's **Settings → Variables and Secrets → Add**:
   - Type **Secret**, name `YT_KEY`, value = your YouTube API key → **Deploy**.
   - *(Optional)* Type **Text**, name `ALLOWED_ORIGINS`, value = the sites allowed to use it, e.g. `https://YOURNAME.github.io`. Leave this unset if people should also be able to use a downloaded `index.html`.
5. Copy the Worker's address, e.g. `https://vibe-play-yt.YOURNAME.workers.dev`.

Check it works by opening
`https://vibe-play-yt.YOURNAME.workers.dev/videos?part=snippet&chart=mostPopular&videoCategoryId=10&regionCode=IN&maxResults=5`
— you should see JSON with an `items` list.

## 3. Point the app at it

In `index.html`, set:

```js
const YT_PROXY = 'https://vibe-play-yt.YOURNAME.workers.dev';
```

Commit, and the YouTube tab now works for everyone with no setup.

## Optional extras

- **Library sync**: create a KV namespace (Storage & databases → Workers KV), then add it to the Worker under **Settings → Bindings → KV namespace** with the variable name `SYNC`.
- **Jamendo songs**: register a free app at [devportal.jamendo.com](https://devportal.jamendo.com), then add its Client ID under **Settings → Variables and Secrets** as a Text variable named `JAMENDO_ID`.
- **Internet Archive songs** work without any setup.

Each visitor can make up to 25 new YouTube searches an hour (repeats come from the cache and don't count).

## Limits

All users share your key's free daily quota (10,000 units; a search costs about 100). The cache helps a lot, but if it runs out, the app tells users it resets at 1:30 pm IST, and anyone can still paste their own key in settings.
