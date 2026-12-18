// Vibe Play – YouTube proxy (Cloudflare Worker)
// Keeps your YouTube Data API key secret and shares cached results between users.
//
// Settings (Cloudflare dashboard → your Worker → Settings → Variables and Secrets):
//   YT_KEY           (Secret, required)  your YouTube Data API v3 key
//   ALLOWED_ORIGINS  (Text, optional)    comma-separated sites allowed to use this proxy,
//                                        e.g. "https://you.github.io,http://localhost:8000".
//                                        Leave empty to allow any site (incl. a downloaded index.html).

const YTA = 'https://www.googleapis.com/youtube/v3';

// Only these endpoints and parameters are passed through, so the key can't be used for anything else.
const ROUTES = {
  '/search': ['part', 'type', 'videoEmbeddable', 'videoCategoryId', 'maxResults', 'q', 'regionCode'],
  '/videos': ['part', 'chart', 'videoCategoryId', 'regionCode', 'maxResults', 'id']
};

const HOUR = 3600;

export default {
  async fetch(request, env, ctx) {
    const origin = request.headers.get('Origin') || '';
    const cors = corsHeaders(origin, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'GET') return json({ error: { message: 'Method not allowed' } }, 405, cors);
    if (!cors['Access-Control-Allow-Origin']) return json(apiError('forbidden', 'Origin not allowed'), 403, {});
    if (!env.YT_KEY) return json(apiError('proxyNoKey', 'YT_KEY secret is not set on the Worker'), 500, cors);

    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '');
    const allowed = ROUTES[path];
    if (!allowed) return json(apiError('notFound', 'Unknown endpoint'), 404, cors);

    // Rebuild the query from the allow-list, in a fixed order so equal requests share a cache entry.
    const out = new URL(YTA + path);
    for (const k of allowed) {
      const v = url.searchParams.get(k);
      if (v != null && v !== '') out.searchParams.set(k, k === 'q' ? v.trim().toLowerCase().slice(0, 100) : v.slice(0, 600));
    }
    if (out.searchParams.get('maxResults') > 50) out.searchParams.set('maxResults', '50');
    if (path === '/videos' && !out.searchParams.get('id') && !out.searchParams.get('chart'))
      return json(apiError('badRequest', 'id or chart is required'), 400, cors);

    // Edge cache, keyed on the request without the key.
    const cache = caches.default;
    const cacheKey = new Request('https://vibe-play-cache' + path + '?' + out.searchParams.toString());
    let res = await cache.match(cacheKey);

    if (!res) {
      const upstream = new URL(out);
      upstream.searchParams.set('key', env.YT_KEY);
      let r;
      try { r = await fetch(upstream, { headers: { Accept: 'application/json' } }); }
      catch { return json(apiError('network', 'Could not reach YouTube'), 502, cors); }

      const body = await r.text();
      if (!r.ok) {
        // Pass YouTube's error reason (e.g. quotaExceeded) through, but never the key.
        return new Response(body.replaceAll(env.YT_KEY, '***'), {
          status: r.status, headers: { 'Content-Type': 'application/json', ...cors }
        });
      }

      const ttl = path === '/search' ? 12 * HOUR : out.searchParams.get('chart') ? HOUR : 12 * HOUR;
      res = new Response(body, {
        headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${ttl}` }
      });
      ctx.waitUntil(cache.put(cacheKey, res.clone()));
    }

    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    return new Response(res.body, { status: res.status, headers: h });
  }
};

function corsHeaders(origin, env) {
  const list = (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  let allow = '';
  if (!list.length) allow = '*';
  else if (list.includes(origin)) allow = origin;
  const h = { 'Access-Control-Allow-Methods': 'GET, OPTIONS', 'Access-Control-Max-Age': '86400', Vary: 'Origin' };
  if (allow) h['Access-Control-Allow-Origin'] = allow;
  return h;
}

const apiError = (reason, message) => ({ error: { message, errors: [{ reason }] } });
const json = (obj, status, headers) =>
  new Response(JSON.stringify(obj), { status, headers: { 'Content-Type': 'application/json', ...headers } });
