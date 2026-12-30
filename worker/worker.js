// Vibe Play – YouTube proxy and library sync (Cloudflare Worker)
// Keeps your YouTube Data API key secret, shares cached results between users,
// caps how many fresh YouTube searches one visitor can make per hour,
// and stores synced libraries (likes, playlists, history) under a private sync code.
//
// Settings (Cloudflare dashboard → your Worker → Settings):
//   YT_KEY           (Secret, required)  your YouTube Data API v3 key
//   ALLOWED_ORIGINS  (Text, optional)    comma-separated sites allowed to use this server.
//                                        Leave empty to allow any site (incl. a downloaded index.html).
//   SYNC             (KV namespace binding, optional) turns on library sync
//   JAMENDO_ID       (Text, optional)    Jamendo client ID from devportal.jamendo.com, turns on Jamendo songs

const YTA = 'https://www.googleapis.com/youtube/v3';
const HOUR = 3600;

// Only these YouTube endpoints and parameters are passed through, so the key can't be used for anything else.
const ROUTES = {
  '/search': ['part', 'type', 'videoEmbeddable', 'videoCategoryId', 'maxResults', 'q', 'regionCode'],
  '/videos': ['part', 'chart', 'videoCategoryId', 'regionCode', 'maxResults', 'id'], '/playlistItems': ['part', 'playlistId', 'maxResults', 'pageToken'], '/playlists': ['part', 'id']
};
// Fresh (uncached) requests one visitor may make per hour. A search costs 100 of the 10,000 daily quota units.
const LIMITS = { '/search': 25, '/videos': 200, 'sync-read': 120, 'sync-write': 120, jamendo: 60, ia: 60, genius: 60, '/playlistItems': 100, '/playlists': 50, iafile: 40 };
const MAX_LIBRARY = 400 * 1024;

export default {
  async fetch(request, env, ctx) {
    const cors = corsHeaders(request.headers.get('Origin') || '', env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (!cors['Access-Control-Allow-Origin']) return json(apiError('forbidden', 'Origin not allowed'), 403, {});

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';

    const sync = /^\/sync\/([0-9a-f]{64})$/.exec(path);
    if (sync) return handleSync(request, env, ctx, sync[1], ip, cors);

    if (request.method !== 'GET') return json(apiError('badRequest', 'Method not allowed'), 405, cors);
    if (path === '/jamendo') return cached(ctx, ip, cors, 'jamendo', url, ['search', 'popular', 'similar'], 12 * HOUR, p => jamendo(env, { searchParams: p }));
    if (path === '/iafile') return iaFile(url, ip, ctx, cors);
    if (path === '/genius') return cached(ctx, ip, cors, 'genius', url, ['q'], 7 * 24 * HOUR, p => genius(env, { searchParams: p }));
    if (path === '/ia') return cached(ctx, ip, cors, 'ia', url, ['q'], 24 * HOUR, p => archive({ searchParams: p }));
    if (!env.YT_KEY) return json(apiError('proxyNoKey', 'YT_KEY secret is not set on the Worker'), 500, cors);
    const allowed = ROUTES[path];
    if (!allowed) return json(apiError('notFound', 'Unknown endpoint'), 404, cors);

    // Rebuild the query from the allow-list, in a fixed order so equal requests share a cache entry.
    const out = new URL(YTA + path);
    for (const k of allowed) {
      const v = url.searchParams.get(k);
      if (v != null && v !== '') out.searchParams.set(k, k === 'q' ? v.trim().toLowerCase().slice(0, 100) : v.slice(0, 600));
    }
    if (Number(out.searchParams.get('maxResults')) > 50) out.searchParams.set('maxResults', '50');
    if (path === '/videos' && !out.searchParams.get('id') && !out.searchParams.get('chart'))
      return json(apiError('badRequest', 'id or chart is required'), 400, cors);

    // Edge cache, keyed on the request without the key.
    const cache = caches.default;
    const cacheKey = new Request('https://vibe-play-cache' + path + '?' + out.searchParams.toString());
    let res = await cache.match(cacheKey), state = 'hit';

    if (!res) {
      state = 'miss';
      if (!(await allow(ctx, ip, path, LIMITS[path])))
        return json(apiError('rateLimited', 'Too many new searches from you in the last hour'), 429, { ...cors, 'Retry-After': '600' });
      const upstream = new URL(out);
      upstream.searchParams.set('key', env.YT_KEY);
      let r;
      try { r = await fetch(upstream, { headers: { Accept: 'application/json' } }); }
      catch { return json(apiError('network', 'Could not reach YouTube'), 502, cors); }
      const body = await r.text();
      if (!r.ok) {
        // Pass YouTube's error reason (e.g. quotaExceeded) through, but never the key.
        return new Response(body.replaceAll(env.YT_KEY, '***'), { status: r.status, headers: { 'Content-Type': 'application/json', ...cors } });
      }
      const ttl = path === '/search' ? 12 * HOUR : out.searchParams.get('chart') ? HOUR : 12 * HOUR;
      res = new Response(body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }

    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('X-Vibe-Cache', state);
    return new Response(res.body, { status: res.status, headers: h });
  }
};

async function handleSync(request, env, ctx, id, ip, cors) {
  if (!env.SYNC) return json({ error: 'Sync is not set up on this server' }, 501, cors);
  const noStore = { ...cors, 'Cache-Control': 'no-store' };
  if (request.method === 'GET') {
    if (!(await allow(ctx, ip, 'sync-read', LIMITS['sync-read']))) return json({ error: 'busy' }, 429, noStore);
    const v = await env.SYNC.get('lib:' + id);
    if (!v) return json({ error: 'not found' }, 404, noStore);
    return new Response(v, { headers: { 'Content-Type': 'application/json', ...noStore } });
  }
  if (request.method === 'PUT') {
    if (!(await allow(ctx, ip, 'sync-write', LIMITS['sync-write']))) return json({ error: 'busy' }, 429, noStore);
    const text = await request.text();
    if (text.length > MAX_LIBRARY) return json({ error: 'too large' }, 413, noStore);
    let d; try { d = JSON.parse(text); } catch { return json({ error: 'bad json' }, 400, noStore); }
    if (!d || d.app !== 'vibe-play') return json({ error: 'not a library' }, 400, noStore);
    await env.SYNC.put('lib:' + id, text, { expirationTtl: 60 * 60 * 24 * 365 });   // kept for a year after the last sync
    return json({ ok: true }, 200, noStore);
  }
  return json({ error: 'Method not allowed' }, 405, noStore);
}

// Serve a source from the edge cache; only fresh lookups count towards the visitor's hourly limit.
async function cached(ctx, ip, cors, name, url, keys, ttl, load) {
  const params = new URLSearchParams();
  for (const k of keys) { const v = url.searchParams.get(k); if (v) params.set(k, v.trim().toLowerCase().slice(0, 100)); }
  if (![...params.keys()].length) return json({ error: 'missing query' }, 400, cors);
  const cacheKey = new Request(`https://vibe-play-cache/${name}?${params}`);
  let res = await caches.default.match(cacheKey), state = 'hit';
  if (!res) {
    state = 'miss';
    if (!(await allow(ctx, ip, name, LIMITS[name]))) return json({ error: 'busy' }, 429, cors);
    let out;
    try { out = await load(params); } catch (e) { return json({ error: e.message || 'failed' }, e.status || 502, cors); }
    res = new Response(JSON.stringify(out), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` } });
    ctx.waitUntil(caches.default.put(cacheKey, res.clone()));
  }
  const h = new Headers(res.headers);
  for (const [k, v] of Object.entries(cors)) h.set(k, v);
  h.set('X-Vibe-Cache', state);
  return new Response(res.body, { status: res.status, headers: h });
}
const fail = (message, status) => Object.assign(new Error(message), { status });

// Jamendo: Creative Commons music, full tracks, audio only.
async function jamendo(env, url) {
  if (!env.JAMENDO_ID) throw fail('Jamendo is not set up on this server', 501);
  const api = 'https://api.jamendo.com/v3.0/tracks/';
  const common = { client_id: env.JAMENDO_ID, format: 'json', audioformat: 'mp32', imagesize: '300' };
  const similar = url.searchParams.get('similar'), search = url.searchParams.get('search');
  let u;
  if (similar && /^\d{1,12}$/.test(similar)) u = new URL(api + 'similar/'), Object.entries({ ...common, id: similar, limit: '10' }).forEach(([k, v]) => u.searchParams.set(k, v));
  else if (search) u = new URL(api), Object.entries({ ...common, search: search.slice(0, 100), boost: 'popularity_month', limit: '20' }).forEach(([k, v]) => u.searchParams.set(k, v));
  else u = new URL(api), Object.entries({ ...common, order: 'popularity_week', limit: '20' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || j.headers?.status !== 'success') throw fail('Jamendo error', 502);
  return { items: (j.results || []).filter(x => x.audio).map(x => ({
    id: String(x.id), title: x.name, artist: x.artist_name, duration: +x.duration || 0,
    audio: x.audio, image: x.image || x.album_image || '', link: x.shareurl || '' })) };
}

// Internet Archive: only items with a clear free licence, or the Live Music Archive. Tracks over 15 minutes are skipped.
async function archive(url) {
  const q = (url.searchParams.get('q') || '').replace(/[^\p{L}\p{N} ]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
  if (!q) throw fail('missing query', 400);
  const s = new URL('https://archive.org/advancedsearch.php');
  s.searchParams.set('q', `(title:(${q}) OR creator:(${q}) OR subject:(${q})) AND mediatype:audio AND collection:(opensource_audio OR netlabels OR etree OR audio_music) AND (licenseurl:* OR collection:etree)`);
  ['identifier', 'title', 'creator'].forEach(f => s.searchParams.append('fl[]', f));
  s.searchParams.set('rows', '8'); s.searchParams.set('sort[]', 'downloads desc'); s.searchParams.set('output', 'json');
  const r = await fetch(s, { headers: { Accept: 'application/json' } });
  if (!r.ok) throw fail('Internet Archive search failed', 502);
  const docs = (await r.json()).response?.docs || [];
  const secs = v => { const p = String(v || '').split(':').map(Number); return p.length > 1 ? p.reduce((a, b) => a * 60 + b, 0) : +p[0] || 0; };
  const lists = await Promise.all(docs.map(async d => {
    try {
      const m = await (await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`)).json();
      const creator = [].concat(m.metadata?.creator || d.creator || '')[0] || '';
      return (m.files || []).filter(f => /mp3/i.test(f.format || '') && secs(f.length) >= 30 && secs(f.length) <= 900).slice(0, 2).map(f => ({
        id: `${d.identifier}/${f.name}`, title: f.title || String(f.name).replace(/\.mp3$/i, '').replace(/[_-]+/g, ' '),
        artist: f.creator || creator, duration: Math.round(secs(f.length)),
        audio: `https://archive.org/download/${encodeURIComponent(d.identifier)}/${String(f.name).split('/').map(encodeURIComponent).join('/')}`,
        image: `https://archive.org/services/img/${encodeURIComponent(d.identifier)}`, link: `https://archive.org/details/${encodeURIComponent(d.identifier)}` }));
    } catch { return []; }
  }));
  const tidy = t => String(t || '').replace(/\b[\w-]+(\.[\w-]+)*\.(com|net|org|in|info)\b\S*/gi, ' ').replace(/\bsong id \d+\b/gi, ' ')
    .replace(/\b(indian music|mp3)\b/gi, ' ').replace(/^[\s\d._-]+/, '').replace(/\s+/g, ' ').trim().slice(0, 90);
  const seen = new Set(), out = [];
  for (const x of lists.flat()) {
    x.title = tidy(x.title) || 'Untitled'; x.artist = tidy(x.artist);
    const key = (x.title + '|' + x.artist).toLowerCase();
    if (!seen.has(key)) { seen.add(key); out.push(x); }
  }
  return { items: out.slice(0, 12) };
}

// Small per-visitor counter kept in the edge cache, one bucket per hour.
async function allow(ctx, ip, bucket, limit) {
  const hour = Math.floor(Date.now() / 3600e3);
  const key = new Request(`https://vibe-play-limits/${bucket}/${hour}/${encodeURIComponent(ip)}`);
  const hit = await caches.default.match(key);
  const n = hit ? Number(await hit.text()) || 0 : 0;
  if (n >= limit) return false;
  ctx.waitUntil(caches.default.put(key, new Response(String(n + 1), { headers: { 'Cache-Control': 'max-age=3700' } })));
  return true;
}

function corsHeaders(origin, env) {
  const list = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  let allowOrigin = '';
  if (!list.length) allowOrigin = '*';
  else if (list.includes(origin)) allowOrigin = origin;
  const h = { 'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type',
              'Access-Control-Expose-Headers': 'X-Vibe-Cache', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
  if (allowOrigin) h['Access-Control-Allow-Origin'] = allowOrigin;
  return h;
}
const apiError = (reason, message) => ({ error: { message, errors: [{ reason }] } });
const json = (obj, status, headers) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });

// Genius: finds the song so the app can show Genius's own lyrics box. The token is the GENIUS_TOKEN secret.
async function genius(env, url) { if (!env.GENIUS_TOKEN) throw fail('Genius is not set up on this server', 501); const q = (url.searchParams.get('q') || '').slice(0, 100); if (!q) throw fail('missing query', 400); const r = await fetch('https://api.genius.com/search?q=' + encodeURIComponent(q), { headers: { Authorization: 'Bearer ' + env.GENIUS_TOKEN, Accept: 'application/json' } }); const j = await r.json().catch(() => ({})); if (!r.ok) throw fail('Genius error', 502); return { items: (j.response?.hits || []).filter(h => h.type === 'song' && h.result?.id).slice(0, 5).map(h => ({ id: h.result.id, title: h.result.title || '', artist: h.result.primary_artist?.name || '', url: h.result.url || '' })) }; }

// Internet Archive files for saving offline: archive.org doesn't let other sites save them directly, so they pass through here. Audio only, up to 40 MB.
async function iaFile(url, ip, ctx, cors) { const p = url.searchParams.get('p') || ''; if (!/^[\w.\-]+\/[^?#]{1,400}$/.test(p) || p.includes('..')) return json({ error: 'bad file' }, 400, cors); if (!(await allow(ctx, ip, 'iafile', LIMITS.iafile))) return json({ error: 'busy' }, 429, cors); let r; try { r = await fetch('https://archive.org/download/' + p, { redirect: 'follow' }); } catch { return json({ error: 'network' }, 502, cors); } const type = r.headers.get('Content-Type') || ''; if (!r.ok || !/^(audio\/|application\/ogg|video\/ogg)/.test(type)) return json({ error: 'not audio' }, 502, cors); const len = +r.headers.get('Content-Length') || 0; if (len > 40e6) return json({ error: 'too big' }, 413, cors); const h = new Headers(cors); h.set('Content-Type', type); if (len) h.set('Content-Length', String(len)); h.set('Cache-Control', 'no-store'); return new Response(r.body, { status: 200, headers: h }); }
