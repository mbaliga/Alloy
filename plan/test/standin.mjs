// The real page (src/ui/main.js) run in Node, without a browser: parts of the page are found by their ids, buttons are pressed by their
// data-act, and nothing has a place or a size. The map, the 3D view, the first page and the history panel are small stand-ins; what a plan
// is, what is said about it and where it is kept are the real thing. One page to a test file, since it lives in the globals.
import fs from 'node:fs'; import { build } from 'esbuild';
const here = (p) => new URL('../' + p, import.meta.url).pathname;
const PARTS = {
  './map.js': `export class PlanMap { constructor(el, on) { Object.assign(this, { el, on, o: { overlay: 'speed' }, map: { on() {}, invalidateSize() {} }, w: 800, h: 600, dpr: 1, c: {}, light: true }); this.back = this.live = this.top = { width: 800, height: 600 }; } set(d) { this.data = d; } toWorld(x, y) { return [x, y]; } tr() { return { k: 1, x: 0, y: 0 }; } colours() {} fit() {} size() {} frame() {} look() {} clear() {} tiles() {} }`,
  './view3d.js': `export class View3D { constructor(el, on) { this.on = on; } set(d) { this.data = d; } name() {} size() {} frame() {} relief() {} setSun() {} }`,
  '../city/start.js': `export class CityStart { constructor(o) { this.o = o; this.on = false; } async show() { this.on = true; } hide() { this.on = false; } carry() {} say(t) { this.said = t; } }`,
  '../../../packages/history/src/panel.js': `export async function createHistory(o) { globalThis.HISTORY = o; const no = () => {}; return { open: async () => {}, begin: no, step: no, back: no, again: no, before: async () => {}, asked: no, here: no, toggle: no, park: async () => globalThis.PARK ?? true, get looking() { return globalThis.LOOKING || null; } }; }`,
};
async function bundle() {
  const stand = { name: 'stand-ins', setup(b) { b.onResolve({ filter: /.*/ }, (a) => (a.importer.endsWith('/src/ui/main.js') && PARTS[a.path] ? { path: a.path, namespace: 'part' } : /^(node:|d3-delaunay$)/.test(a.path) ? { path: a.path, namespace: 'none' } : undefined)); b.onLoad({ filter: /.*/, namespace: 'part' }, (a) => ({ contents: PARTS[a.path] })); b.onLoad({ filter: /.*/, namespace: 'none' }, () => ({ contents: 'export const createRequire=()=>()=>{};export const Delaunay=null;export default {};' })); } };
  return (await build({ entryPoints: [here('src/ui/main.js')], bundle: true, format: 'iife', write: false, target: 'es2022', plugins: [stand], nodePaths: [here('node_modules')], logLevel: 'error', define: { 'process.env.NODE_ENV': '"production"' } })).outputFiles[0].text;
}
let doc; const made = new Map(), drawn = new Map(), words = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&#39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
class El {
  constructor(id = '', tag = 'div') { Object.assign(this, { id, tagName: tag.toUpperCase(), html: '', textContent: '', hidden: false, dataset: {}, value: '', checked: false, disabled: false, open: false, attrs: {}, on: {}, kids: [], firstChild: {}, files: [], type: '', isConnected: true, scrollTop: 0, offsetHeight: 0, offsetWidth: 0, clientWidth: 1200, clientHeight: 800, style: { setProperty() {} } }); const c = new Set(); this.classList = { add: (...a) => a.forEach((x) => c.add(x)), remove: (...a) => a.forEach((x) => c.delete(x)), contains: (x) => c.has(x), toggle: (x, v = !c.has(x)) => { if (v) c.add(x); else c.delete(x); return v; } }; }
  get innerHTML() { return this.html; } set innerHTML(v) { this.html = String(v); this.textContent = words(this.html); for (const [id, a] of drawn) if (a.host === this) drawn.delete(id); }
  setAttribute(k, v) { this.attrs[k] = String(v); } getAttribute(k) { return this.attrs[k] ?? null; } removeAttribute(k) { delete this.attrs[k]; } hasAttribute(k) { return k in this.attrs; }
  addEventListener(t, f, o) { (this.on[t] ||= []).push({ f, once: !!o?.once }); } removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((q) => q.f !== f); }
  fire(t, e = {}) { for (const q of [...(this.on[t] || [])]) { if (q.once) this.removeEventListener(t, q.f); q.f({ target: this, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...e }); } }
  querySelector(s) { return doc.find(s, this); } querySelectorAll() { return []; } closest() { return null; } contains() { return false; }
  append(...k) { this.kids.push(...k); } appendChild(k) { this.kids.push(k); return k; } replaceChildren(...k) { this.kids = k; } remove() {} blur() {} focus() { doc.activeElement = this; } scrollIntoView() {} getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  click() { if (this.download) doc.files.push({ name: this.download, blob: doc.blobs.get(this.href) }); } showModal() { this.open = true; } close() { if (this.open) { this.open = false; this.fire('close'); } }
  getContext() { const text = (doc.drawn = []); return new Proxy({}, { get: (t, k) => (k === 'measureText' ? (s) => ({ width: s.length * 7 * (parseFloat(t.font) / 12 || 1) }) : k === 'fillText' ? (s, x, y) => text.push([s, x, y]) : k in t ? t[k] : () => ({ addColorStop() {} })), set: (t, k, v) => { t[k] = v; return true; } }); } toBlob(f) { f(new Blob(['png'])); }
}
class Doc extends El {
  constructor() { super('document'); Object.assign(this, { files: [], blobs: new Map(), body: new El('body'), head: new El('head'), documentElement: new El('html') }); this.activeElement = this.body; }
  /** A part by #id, wherever it was drawn, or a button by [data-act=...], which is enough for this page. */
  find(s, host = null) {
    if (s.includes(',')) { for (const q of s.split(',')) { const e = this.find(q.trim(), host); if (e) return e; } return null; } const m = /^#([\w-]+)$/.exec(s); if (m) return this.part(m[1]); const [, id, rest] = /^(?:#([\w-]+) )?(.+)$/.exec(s); if (id === 'ask' || rest === 'header') return new El();
    const a = /^\[data-act=(\w+)\]$/.exec(rest), from = id ? [this.part(id)].filter(Boolean) : host && host !== this ? [host] : [...made.values()]; return a && from.some((h) => h.innerHTML.includes(`data-act="${a[1]}"`)) ? new El() : null;
  }
  part(id) {
    if (made.has(id)) return made.get(id); for (const h of made.values()) { const m = new RegExp(`<(\\w+)[^>]*\\bid="${id}"[^>]*>`).exec(h.innerHTML); if (!m) continue; let a = drawn.get(id); if (a?.host !== h) { a = { host: h, el: new El(id, m[1]) }; a.el.value = /\bvalue="([^"]*)"/.exec(m[0])?.[1] ?? ''; for (const q of m[0].matchAll(/data-([\w-]+)="([^"]*)"/g)) a.el.dataset[q[1]] = q[2]; drawn.set(id, a); } return a.el; } return null;
  }
  querySelector(s) { return this.find(s); } getElementById(id) { return this.part(id); } createElement(t) { return new El('', t); }
}
const shelf = (m) => ({ getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) });
/** IndexedDB, as far as Plan asks of it. globalThis.FULL: nothing more fits. */
const store = (DB) => ({ open(name) { const r = {}, st = DB.get(name) || DB.set(name, new Map()).get(name); setTimeout(() => { r.result = { close() {}, createObjectStore() {}, transaction() { const t = {}, done = (v) => { const q = { result: v }; setTimeout(() => { q.onsuccess?.(); t.oncomplete?.(); }); return q; }; t.objectStore = () => ({ put(v, k) { if (globalThis.FULL) { setTimeout(() => { t.error = new Error('QuotaExceededError'); t.onabort?.(); }); return {}; } st.set(k, v); return done(); }, get: (k) => done(st.get(k)), delete: (k) => done(void st.delete(k)), getAllKeys: () => done([...st.keys()]) }); return t; } }; r.onupgradeneeded?.(); r.onsuccess?.(); }); return r; } });

/** Opens the page on the sample district. Gives { P: window.__plan, $, press(act, data), key(k), drop(name, text), say(): the message, doc, wait }. */
export async function openPage({ width = 1280, height = 800, net = null } = {}) {
  const g = globalThis, win = new El('window'); doc = new Doc(); for (const [, id] of fs.readFileSync(here('index.src.html'), 'utf8').matchAll(/<[a-z]+[^>]*\bid="([\w-]+)"/g)) made.set(id, new El(id)); for (const id of ['sunbar', 'cmp', 'side', 'note']) made.get(id).hidden = true;
  Object.assign(g, { document: doc, window: g, localStorage: shelf(new Map()), sessionStorage: shelf(new Map()), addEventListener: (...a) => win.addEventListener(...a), removeEventListener: (...a) => win.removeEventListener(...a), matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: width, innerHeight: height, devicePixelRatio: 1, ResizeObserver: class { observe() {} }, requestAnimationFrame: () => 1, getComputedStyle: () => ({ getPropertyValue: () => '#123456' }), CSS: { escape: (s) => s }, Path2D: class { moveTo() {} lineTo() {} closePath() {} arc() {} }, history: { replaceState() {} }, indexedDB: store((g.DB = new Map())), fetch: async (u) => (net ? net(String(u)) : Promise.reject(new TypeError('Failed to fetch'))), isSecureContext: false }); g.location = new URL('http://localhost/?start=sample'); Object.defineProperty(g, 'navigator', { value: { hardwareConcurrency: 2, userAgent: 'x', onLine: true }, configurable: true });
  let n = 0; URL.createObjectURL = (b) => { const u = `blob:${++n}`; doc.blobs.set(u, b); return u; }; URL.revokeObjectURL = () => {}; const box = new El('samples'); box.textContent = JSON.stringify([{ name: 'Sample district', about: '', invented: true, data: JSON.parse(fs.readFileSync(here('samples/sample-district.json'), 'utf8')) }]); made.set('samples', box);
  (0, eval)(await bundle()); const wait = (ms) => new Promise((ok) => setTimeout(ok, ms)), until = async (f, what = 'it never came') => { for (let i = 0; i < 600; i++) { if (f()) return; await wait(25); } throw new Error(what); }; await until(() => g.__plan, 'the page did not start');
  const $ = (q) => doc.find(q), press = (act, data = {}) => { const b = new El(); b.dataset = { act, ...data }; b.closest = (s) => (s === '[data-act]' ? b : null); doc.fire('click', { target: b }); };
  return { P: g.__plan, doc, $, press, wait, until, win, key: (k, o = {}) => { const t = new El('', 'body'); doc.fire('keydown', { key: k, target: t, ...o }); }, drop: async (name, text) => { doc.fire('drop', { dataTransfer: { files: [new File([text], name)] } }); await wait(150); }, say: () => ($('#note').hidden ? '' : $('#note').textContent), type: (id, v) => { const e = $(id); e.value = v; doc.fire('change', { target: e }); } };
}
