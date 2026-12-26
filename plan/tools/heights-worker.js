// A pass-through for the Copernicus height files, to run on Cloudflare Workers. The public store does not answer web pages directly (it sends no
// CORS header), so Plan cannot read it from a browser. This hands on the pieces a page asks for and keeps nothing. Not deployed by anything here:
// see docs/PLAN_GROUND.md for what it costs. Its address goes into Settings > Height server.
const FROM = 'https://copernicus-dem-30m.s3.amazonaws.com', NAME = /^\/(Copernicus_DSM_COG_10_[NS]\d\d_00_[EW]\d\d\d_00_DEM)\/\1\.tif$/, MOST = 16e6;
export default {
  async fetch(req, env = {}) {
    const site = env.SITE || '*', cors = { 'access-control-allow-origin': site, 'access-control-allow-headers': 'range', 'access-control-expose-headers': 'content-range', 'access-control-max-age': '86400' }; if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    const path = new URL(req.url).pathname, range = req.headers.get('range')?.match(/^bytes=(\d+)-(\d+)$/); if (req.method !== 'GET' || !NAME.test(path) || !range || range[2] - range[1] > MOST) return new Response('Only pieces of the height files are passed on.', { status: 400, headers: cors });
    const r = await fetch(FROM + path, { headers: { range: range[0] }, cf: { cacheTtl: 2592000 } }), h = new Headers(cors); for (const k of ['content-range', 'content-length', 'content-type']) if (r.headers.get(k)) h.set(k, r.headers.get(k)); h.set('cache-control', 'public, max-age=2592000'); return new Response(r.body, { status: r.status, headers: h });
  },
};
