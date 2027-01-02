// The page without a browser: index.src.html and src/ui/main.js run on a small stand-in for the DOM, so that what the page does with
// pointers, keys, the clipboard, the store and a second window can be tested in Node. It lays nothing out and draws nothing: layout is
// checked in layout.test.mjs, and the real thing in ui.mjs.
import fs from 'node:fs';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const here = (f) => fileURLToPath(new URL(f, import.meta.url));
let source = null;
/** The page's own code as one script. A library that is not installed is left out: only what needs it fails. */
async function bundle() {
  const lib = { name: 'libraries', setup(b) { b.onResolve({ filter: /^(polygon-clipping|fzstd)$/ }, async (a) => { if (a.pluginData) return null; const r = await b.resolve(a.path, { resolveDir: a.resolveDir, kind: a.kind, pluginData: 1 }); return r.errors.length ? { path: a.path, namespace: 'missing' } : r; }); b.onLoad({ filter: /.*/, namespace: 'missing' }, (a) => ({ contents: `throw new Error('${a.path} is not installed')` })); } };
  const r = await build({ entryPoints: [here('../src/ui/main.js')], bundle: true, format: 'iife', write: false, target: 'es2022', logLevel: 'silent', plugins: [lib] }); return r.outputFiles[0].text;
}

/** The browser's stores, shared by the windows that are given the same ones. ctl: { deny, quota, delay, lag } switches faults on; lag: how long what one window puts in localStorage takes to be seen in another. */
export function makeStores() {
  const disk = new Map(), ls = new Map(), ctl = { deny: false, quota: false, delay: 0, lag: 0, writes: 0 }, later = (f, ms = 0) => setTimeout(f, ms); let writing = Promise.resolve();
  const indexedDB = { open() { const r = {}; later(() => { if (ctl.deny) { r.error = new Error('denied'); r.onerror?.(); return; } r.result = { createObjectStore() {}, close() {}, transaction(_, mode) { // as in a browser, two transactions that write do not run into each other
    const t = {}, turn = mode === 'readwrite' ? writing : Promise.resolve(); let open = 0, end = null; if (mode === 'readwrite') writing = new Promise((r) => { end = r; });
    const run = (f, ms) => { const q = {}; open++; turn.then(() => later(() => { const e = f(q); if (e) { t.error = e; end?.(); t.onabort?.(); return; } q.onsuccess?.(); if (!--open) { end?.(); t.oncomplete?.(); } }, ms)); return q; };
    t.objectStore = () => ({ get: (k) => run((q) => { q.result = disk.get(k); }, ctl.delay), put: (v, k) => run(() => { if (ctl.quota === true || (ctl.quota && ctl.quota(k))) return Object.assign(new Error('full'), { name: 'QuotaExceededError' }); disk.set(k, structuredClone(v)); ctl.writes++; }), delete: (k) => run(() => { disk.delete(k); }) }); return t; } }; r.onsuccess?.(); }); return r; } };
  return { disk, ls, ctl, indexedDB, windows: [] };
}

const VOID = new Set(['input', 'br', 'hr', 'img', 'meta', 'link']);
const camel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
class Ev { constructor(type, o) { Object.assign(this, { type, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 0, clientY: 0, width: 1, height: 1, altKey: false, shiftKey: false, ctrlKey: false, metaKey: false, repeat: false, code: '', detail: 0, defaultPrevented: false, stopped: false }, o); } preventDefault() { this.defaultPrevented = true; } stopPropagation() { this.stopped = true; } }

function makeDom(rectOf) {
  const doc = { on: {}, first: {}, hidden: false, activeElement: null }; // first: the listeners that hear an event on its way down
  const simple = (e, s) => { const m = s.match(/^([a-z0-9*]*)((?:[#.][\w-]+|\[[^\]]+\]|:[\w-]+(?:\([^)]*\))?)*)$/i); if (!m) throw new Error(`selector ${s}`); if (m[1] && m[1] !== '*' && e.tag !== m[1].toLowerCase()) return false; for (const p of m[2].match(/[#.][\w-]+|\[[^\]]+\]/g) || []) { if (p[0] === '#' ? e.id !== p.slice(1) : p[0] === '.' ? !e.classList.contains(p.slice(1)) : (() => { const [, k, op, v] = p.match(/^\[([\w-]+)(?:(\^?=)"?([^"\]]*)"?)?\]$/); const a = e.getAttribute(k); return a === null || (op === '=' && a !== v) || (op === '^=' && !a.startsWith(v)); })()) return false; } return true; };
  const matches = (e, sel) => sel.split(',').some((one) => { const parts = one.trim().split(/\s+(?![^[]*\])/); if (!simple(e, parts.at(-1))) return false; let p = e.parentNode, i = parts.length - 2; while (i >= 0) { while (p && p.tag && !simple(p, parts[i])) p = p.parentNode; if (!p || !p.tag) return false; p = p.parentNode; i--; } return true; });
  const all = (e, out = []) => { for (const k of e.childNodes) if (k.tag) { out.push(k); all(k, out); } return out; };
  class El {
    constructor(tag) { this.tag = tag.toLowerCase(); this.tagName = tag.toUpperCase(); this.attrs = {}; this.childNodes = []; this.parentNode = null; this.on = {}; this.style = { setProperty() {} }; this._v = ''; const self = this; this.dataset = new Proxy({}, { get: (_, k) => self.getAttribute('data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase())) ?? undefined, set: (_, k, v) => { self.setAttribute('data-' + k.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()), v); return true; }, has: (_, k) => self.getAttribute('data-' + k) !== null }); const set = () => new Set((self.attrs.class || '').split(/\s+/).filter(Boolean)), put = (s) => { self.attrs.class = [...s].join(' '); }; this.classList = { add: (...c) => put(new Set([...set(), ...c])), remove: (...c) => put(new Set([...set()].filter((x) => !c.includes(x)))), contains: (c) => set().has(c), toggle: (c, on) => { const s = set(), want = on ?? !s.has(c); if (want) s.add(c); else s.delete(c); put(s); return want; } }; }
    get id() { return this.attrs.id || ''; } set id(v) { this.attrs.id = v; }
    get className() { return this.attrs.class || ''; } set className(v) { this.attrs.class = v; }
    get hidden() { return 'hidden' in this.attrs; } set hidden(v) { if (v) this.attrs.hidden = ''; else delete this.attrs.hidden; }
    get disabled() { return 'disabled' in this.attrs; } set disabled(v) { if (v) this.attrs.disabled = ''; else delete this.attrs.disabled; }
    get title() { return this.attrs.title || ''; } set title(v) { this.attrs.title = v; }
    get options() { return all(this).filter((o) => o.tag === 'option'); }
    get value() { return this.tag === 'select' ? (this.options.find((o) => o._sel) || this.options[0] || { value: '' }).value : this.tag === 'option' ? this.attrs.value ?? this.textContent : this._v; }
    set value(v) { if (this.tag === 'select') for (const o of this.options) o._sel = o.value === String(v); else this._v = String(v); }
    get textContent() { return this.childNodes.map((k) => (k.tag ? k.textContent : k.text)).join(''); } set textContent(v) { for (const k of this.childNodes) k.parentNode = null; this.childNodes = []; if (v !== '') this.append(String(v)); }
    get children() { return this.childNodes.filter((k) => k.tag); } get childElementCount() { return this.children.length; } get firstChild() { return this.childNodes[0] || null; } get lastChild() { return this.childNodes.at(-1) || null; }
    get offsetWidth() { return rectOf(this).width; } get offsetHeight() { return rectOf(this).height; }
    get isConnected() { for (let e = this; e; e = e.parentNode) if (e === doc.body) return true; return false; }
    getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; } setAttribute(k, v) { this.attrs[k] = String(v); } hasAttribute(k) { return k in this.attrs; } removeAttribute(k) { delete this.attrs[k]; }
    append(...l) { for (const k of l) { const n = typeof k === 'object' ? k : { text: String(k) }; if (n.tag && n.parentNode) n.remove(); n.parentNode = this; this.childNodes.push(n); } }
    remove() { if (!this.parentNode) return; this.parentNode.childNodes = this.parentNode.childNodes.filter((k) => k !== this); this.parentNode = null; }
    replaceWith(n) { const p = this.parentNode; p.childNodes[p.childNodes.indexOf(this)] = n; n.parentNode = p; this.parentNode = null; }
    addEventListener(t, f) { (this.on[t] ||= []).push(f); } removeEventListener(t, f) { this.on[t] = (this.on[t] || []).filter((x) => x !== f); }
    contains(x) { for (; x; x = x.parentNode) if (x === this) return true; return false; }
    matches(s) { return matches(this, s); } closest(s) { for (let e = this; e && e.tag; e = e.parentNode) if (matches(e, s)) return e; return null; }
    querySelector(s) { return all(this).find((e) => matches(e, s)) || null; } querySelectorAll(s) { return all(this).filter((e) => matches(e, s)); }
    focus() { if (this.disabled) return; const was = doc.activeElement; if (was === this) return; if (was && was !== doc.body) was.blur(); doc.activeElement = this; } blur() { if (doc.activeElement !== this) return; doc.activeElement = doc.body; doc.fire(this, 'blur'); } select() {} scrollIntoView() {}
    click() { doc.fire(this, 'click', { detail: 0 }); } setPointerCapture() {} getBoundingClientRect() { return rectOf(this); }
    getContext() { return (this.ctx ||= new Proxy({ said: [], measureText: (t) => ({ width: String(t).length * 6 }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }), fillText(t) { this.said.push([String(t), this.fillStyle]); if (this.said.length > 4000) this.said.splice(0, 2000); } }, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => { t[k] = v; return true; } })); }
    showModal() { this.open = true; } close() { if (!this.open) return; this.open = false; setTimeout(() => doc.fire(this, 'close')); }
    get open() { return !!this._open; } set open(v) { this._open = v; }
  }
  const quiet = new Set(['blur', 'focus', 'close']), byId = new Map();
  doc.fire = (target, type, o = {}) => { const e = new Ev(type, { target, ...o }), call = (x) => { const h = x['on' + type]; if (typeof h === 'function') h.call(x, e); for (const f of [...((x.on || {})[type] || [])]) f.call(x, e); }; if (!quiet.has(type)) for (const f of doc.first[type] || []) f.call(doc, e); for (let n = target; n && !e.stopped; n = quiet.has(type) ? null : n.parentNode) if (n.tag) call(n); if (!quiet.has(type) && !e.stopped) { call(doc); if (!e.stopped && doc.win) call(doc.win); } return e; };
  Object.assign(doc, { createElement: (t) => new El(t), createElementNS: (_, t) => new El(t), querySelector: (s) => { const id = /^#[\w-]+$/.test(s) && s.slice(1), was = id && byId.get(id); if (was && was.isConnected && was.id === id) return was; const e = doc.documentElement.querySelector(s); if (id && e) byId.set(id, e); return e; }, querySelectorAll: (s) => doc.documentElement.querySelectorAll(s), addEventListener: (t, f, down) => ((down === true ? doc.first : doc.on)[t] ||= []).push(f), removeEventListener() {}, elementFromPoint: () => null });
  doc.read = (html) => { const root = new El('html'), stack = [root]; for (const m of html.replace(/<!--[\s\S]*?-->|<!doctype[^>]*>|<style[\s\S]*?<\/style>|<script[\s\S]*?<\/script>/gi, '').matchAll(/<\/([\w-]+)>|<([\w-]+)((?:\s+[\w:-]+(?:="[^"]*")?)*)\s*(\/?)>|([^<]+)/g)) { const top = stack.at(-1); if (m[1]) { if (top.tag === m[1].toLowerCase()) stack.pop(); } else if (m[2]) { if (m[2] === 'html') continue; const e = new El(m[2]); for (const a of m[3].matchAll(/([\w:-]+)(?:="([^"]*)")?/g)) e.attrs[a[1]] = (a[2] || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&'); if ('value' in e.attrs && e.tag !== 'option') e._v = e.attrs.value; if ('selected' in e.attrs) e._sel = true; top.append(e); if (!VOID.has(e.tag) && !m[4]) stack.push(e); } else if (m[5].trim()) top.append(m[5]); } doc.documentElement = root; doc.body = root.querySelector('body'); doc.activeElement = doc.body; return doc; };
  return { doc, El };
}

/** Open Draft in a window. Resolves it with helpers: fire, key, press (pointer), tap, drag, click, text, settle. */
export async function openPage({ stores = makeStores(), w = 1280, h = 720, coarse = false, wait = true, worker = null } = {}) { // worker: a stand-in for Worker, as the page finds none here
  source ||= await bundle(); const k = coarse ? 52 : 48, rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height, x: left, y: top });
  const rectOf = (e) => { switch (e.id) { case 'cv': return rect(22, 22, w - 22, h - 22); case 'rx': return rect(22, 0, w - 22, 22); case 'ry': return rect(0, 22, 22, h - 22); case 'hr': return rect(w - 16 - k * 5, 38, k * 5, k); case 'tbar': return w <= 699 && h > 520 ? rect(10, h - 10 - k - 6 - 58, w - 20, 58) : rect(w - 16 - k, 38 + k + 8, k, h - 2 * k - 80); case 'bot': return rect(w / 2 - 150, h - 16 - k, 300, k);
    case 'sheet': case 'params': case 'boxcard': case 'files': case 'layers': return w <= 699 && h > 520 ? rect(10, h - 10 - k - 6 - 400, w - 20, 400) : /^(files|layers)$/.test(e.id) ? rect(38, 38 + k + 8, 272, 400) : rect(w - 24 - k - 320, 38 + k + 8, 320, 500); // the docks
    case 'selrow': return rect(0, 0, 280, k); default: return rect(40, 90, 200, 120); } };
  const { doc, El } = makeDom(rectOf); doc.read(fs.readFileSync(here('../index.src.html'), 'utf8').replace(/[\s\S]*?<body/, '<body'));
  const on = {}, errors = [], media = (q) => q.split(',').some((one) => (one.match(/\([^)]+\)/g) || []).every((c) => { const [, a, b] = c.match(/\(([\w-]+):\s*([^)]+)\)/); const n = parseFloat(b); return { 'min-width': w >= n, 'max-width': w <= n, 'min-height': h >= n, 'max-height': h <= n, pointer: b === (coarse ? 'coarse' : 'fine'), 'prefers-color-scheme': b === 'dark' }[a] ?? false; }));
  const behindBy = new Map(), localStorage = { getItem: (key) => (behindBy.has(key) ? behindBy.get(key) : stores.ls.has(key) ? stores.ls.get(key) : null), setItem: (key, v) => { const was = stores.ls.get(key) ?? null, lag = stores.ctl.lag; behindBy.delete(key); stores.ls.set(key, String(v)); for (const o of stores.windows) if (o !== win) { if (lag && !o.behindBy.has(key)) o.behindBy.set(key, was); setTimeout(() => { o.behindBy.delete(key); o.tell('storage', { key }); }, lag); } }, removeItem: (key) => stores.ls.delete(key) };
  const timers = new Set(), setT = (f, ms, ...a) => { const t = setTimeout(() => { timers.delete(t); try { f(...a); } catch (e) { errors.push(e); } }, ms); timers.add(t); return t; };
  const g = { ...(worker ? { Worker: worker } : {}), document: doc, localStorage, indexedDB: stores.indexedDB, console, setTimeout: setT, clearTimeout: (t) => { timers.delete(t); clearTimeout(t); }, setInterval: (...a) => { const t = setInterval(...a); t.unref(); return t; }, clearInterval, performance, structuredClone, crypto, TextDecoder, TextEncoder, Uint8Array, Blob, File, URL, AbortController, Response, DataView,
    requestAnimationFrame: (f) => setT(f, 1), getComputedStyle: () => ({ getPropertyValue: (q) => (q.includes('rgb') ? '230,234,238' : q === '--ink' ? '#e6eaee' : '#112233') }), matchMedia: (q) => ({ matches: media(q), addEventListener() {} }), getSelection: () => '',
    Option: function Option(t, v, d, s) { const o = new El('option'); o.textContent = t; o.attrs.value = String(v); o._sel = !!s; return o; }, ResizeObserver: class { observe() {} }, Path2D: class { moveTo() {} lineTo() {} bezierCurveTo() {} closePath() {} rect() {} roundRect() {} ellipse() {} }, Image: class {}, CSS: { escape: (s) => s }, navigator: { userAgent: 'test', platform: 'Linux', maxTouchPoints: 0, clipboard: { writeText: async (t) => { win.copied = t; } } }, location: { href: 'https://draft.test/', protocol: 'https:' },
    addEventListener: (t, f) => (on[t] ||= []).push(f), removeEventListener() {}, innerWidth: w, innerHeight: h, devicePixelRatio: 1 };
  Object.assign(g, { window: g, self: g, top: g }); doc.win = { on }; vm.createContext(g);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms)), $ = (q) => doc.querySelector(q);
  const win = {
    g, doc, $, errors, stores, sleep, behindBy, fire: doc.fire, tell: (type, o = {}) => { const e = new Ev(type, { target: g, ...o }); for (const f of [...(on[type] || [])]) f(e); return e; }, get app() { return g.__draft; }, get S() { return g.__draft.S; },
    page: () => g.__draft.page(), nodes: () => g.__draft.page().nodes, text: (q) => ($(q) ? $(q).textContent : null), click: (q, detail = 1) => { const e = typeof q === 'string' ? $(q) : q; if (!e) throw new Error(`no ${q}`); return doc.fire(e, 'click', { detail }); },
    button: (words, inside = 'body') => $(inside).querySelectorAll('button').find((b) => b.textContent.trim() === words), ask: async (words) => { const b = win.button(words, '#dlg'); if (!b) throw new Error(`no "${words}" in: ${win.text('#dlg')}`); doc.fire(b, 'click', { detail: 1 }); await sleep(40); },
    key: (key, o = {}) => doc.fire(doc.activeElement || doc.body, 'keydown', { key, ...o }), up: (key) => doc.fire(doc.body, 'keyup', { key }),
    /** A place on the screen for a point of the drawing. */
    spot: ([x, y]) => { const c = g.__draft.S.cam; return { clientX: 22 + (x - c.x) * c.z, clientY: 22 + (y - c.y) * c.z }; },
    press: (type, at, o = {}) => doc.fire($('#cv'), 'pointer' + type, { ...win.spot(at), ...o }),
    drag: (a, b, o = {}) => { const [p, m, q] = [a, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], b].map(win.spot); for (const [t, at] of [['down', p], ['move', m], ['move', q], ['up', q]]) doc.fire($('#cv'), 'pointer' + t, { ...at, ...o }); }, tap: (a, o = {}) => { win.press('down', a, o); win.press('up', a, o); },
    close: () => { for (const t of timers) clearTimeout(t); stores.windows = stores.windows.filter((x) => x !== win); },
  };
  stores.windows.push(win); new vm.Script(source).runInContext(g); if (wait) for (let i = 0; i < 500 && !g.__draft; i++) await sleep(10); if (wait && !g.__draft) throw new Error(`The page did not start. ${errors.map((e) => e.stack).join('\n')}`); return win;
}
/** What is saved in the stores as the open drawing. */
export const kept = (stores) => { const r = stores.disk.get('project'); return r ? JSON.parse(r.text) : null; };
/** The names of the drawings on the shelf, newest first. */
export const shelf = (stores) => (stores.disk.get('shelf') || []).map((e) => e.name);
