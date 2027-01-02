// RENDER page (the fourth page tab): pose the model in the live view, pick looks, describe a scene, and an image model the user set in Settings paints a
// visualization of it. The render and the model are the context. Faithful (default): Forge renders the object itself at the pose and the image model paints
// only the scene around it; the composite puts every object pixel back, so the object is exact. Creative: the render, depth and edge maps go to the model,
// which redraws the object (its shape may drift). Nothing is sent before the user presses Generate, and the first send to a provider asks first.
// The gallery lives in this browser (src/render/gallery.js), never in the project. Looks and tab settings are a per-browser convenience (af.render).
import { icon } from '../icons.js';
import { fileName } from '../../../packages/core/src/file-name.js';
import { outSize, frameRect, alphaOf, withAlpha, providerMask, flatten, depthMap, edgeMap, resampleCover, composite, coverage, bytesToB64, b64ToBytes } from './pixels.js';
import { modelContext, buildImagePrompt, rewriteMessages, parseRewrite, REWRITE_SYSTEM, FINISHES, MOODS, MODES } from './prompt.js';
import { createOwnKeys } from '../own-keys.js';
import { IMAGE_PROVIDERS, currentImageModel, imageSet, providerName, generateImage, explainImageError } from './providers.js';
import { confirmDialog } from '../confirm.js';
import { openGallery } from './gallery.js';
import { VIEWPORT, pal } from '../../../packages/core/src/tokens.js';

export const CAPTION = 'AI visualization, not to scale or spec';
const VIEWS = [['iso', 'Iso'], ['front', 'Front'], ['right', 'Right'], ['top', 'Top'], ['back', 'Back'], ['left', 'Left']];

export const RENDER_CSS = `
#p-render{display:flex;flex-direction:column;gap:10px}
#p-render[hidden]{display:none}
#p-render .rrow{display:flex;flex-wrap:wrap;align-items:center;gap:6px}
#p-render .rlab{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--quiet);min-width:56px}
#p-render .seg{display:inline-flex;gap:2px;padding:2px;border-radius:var(--item-r);background:var(--glass2)}
#p-render .seg button{min-height:32px;padding:0 12px;border-radius:var(--item-r);font-size:var(--t-4);color:var(--dim)}
#p-render .seg button[aria-pressed=true]{background:var(--panel);color:var(--acc);box-shadow:0 0 0 1px color-mix(in srgb,var(--acc) 40%,transparent)}
#p-render select,#p-render textarea,#p-render input[type=text]{background:var(--glass2);border:1px solid transparent;border-radius:var(--item-r);color:var(--ink);font:inherit;font-size:var(--t-4);padding:6px 8px;min-height:32px;box-sizing:border-box}
#p-render textarea{width:100%;resize:vertical;min-height:56px}
#p-render textarea:focus,#p-render select:focus{outline:0;border-color:color-mix(in srgb,var(--acc) 55%,transparent)}
#p-render .looks{display:flex;flex-direction:column;gap:4px}
#p-render .look{display:grid;grid-template-columns:minmax(0,1fr) 36px auto;align-items:center;gap:6px}
#p-render .look .nm{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:var(--t-4)}
#p-render .look input[type=color]{width:36px;height:32px;padding:0;border:0;border-radius:var(--item-r);background:none}
#p-render .rnote{font-size:var(--t-3);color:var(--dim)}
#p-render .rnote.warn{color:var(--warn)}
#p-render .rnote.bad{color:var(--bad)}
#p-render .racts{display:flex;gap:6px;flex-wrap:wrap}
#p-render .racts .btn{flex:1 1 0}
#p-render .rprog{display:flex;align-items:center;gap:8px;font-family:var(--mono);font-size:var(--t-2);color:var(--dim)}
#p-render .rprog[hidden]{display:none}
#p-render .rgal{display:grid;grid-template-columns:repeat(auto-fill,minmax(72px,1fr));gap:6px}
#p-render .rgal button{padding:0;border:0;border-radius:var(--item-r);overflow:hidden;aspect-ratio:1;background:var(--glass2)}
#p-render .rgal img{display:block;width:100%;height:100%;object-fit:cover}
@media(pointer:coarse){#p-render .seg button,#p-render select,#p-render .chip,#p-render .btn,#p-render .rgal button,#p-render .look input[type=color]{min-height:44px}#p-render select,#p-render textarea{font-size:16px}}
/* the framing guide: the picture is exactly what is inside it */
#rframe{position:fixed;z-index:1;pointer-events:none;box-sizing:border-box;border:1px dashed color-mix(in srgb,var(--acc) 70%,transparent);border-radius:var(--r-sm);box-shadow:0 0 0 100vmax rgba(0,0,0,.28)}
body.light #rframe{box-shadow:0 0 0 100vmax rgba(255,255,255,.35)}
#rframe[hidden]{display:none}
#rframe .rf-l{position:absolute;left:6px;top:6px;font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--dim)}
/* the result viewer: the only thing that may sit over the middle of the view, and only on this page while a result is open */
#rview{position:fixed;z-index:30;left:50%;top:calc(var(--top) + 4px);transform:translateX(-50%);width:min(860px,calc(100vw - 2 * var(--edge)));max-height:calc(var(--vh,100vh) - var(--top) - var(--tabs-h,60px) - 2 * var(--gap));display:flex;flex-direction:column;gap:8px;padding:var(--bar-pad,4px) var(--bar-pad,4px) 8px;border-radius:var(--bar-r,20px);box-sizing:border-box;overflow:auto}
#rview[hidden]{display:none}
#rview .rv-imgs{display:grid;grid-template-columns:1fr;gap:6px}
#rview.sbs .rv-imgs{grid-template-columns:1fr 1fr}
#rview figure{margin:0;display:flex;flex-direction:column;gap:4px;min-width:0}
#rview [hidden]{display:none!important}
#rview img{display:block;max-width:100%;width:auto;height:auto;max-height:calc(var(--vh,100vh) - var(--top) - var(--tabs-h,60px) - 150px);margin:0 auto;border-radius:var(--tab-r);object-fit:contain}
#rview.sbs img{max-height:calc(var(--vh,100vh) - var(--top) - var(--tabs-h,60px) - 170px)}
#rview .rv-cap{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--warn);text-align:center}
#rview .rv-plain-cap{font-family:var(--mono);font-size:var(--t-1);letter-spacing:.1em;text-transform:uppercase;color:var(--dim);text-align:center}
#rview .rv-bar{display:flex;flex-wrap:wrap;gap:6px;align-items:center;padding:0 var(--pad-x,12px)}
#rview .rv-bar .gap{flex:1}
#rview .rv-p{font-size:var(--t-3);color:var(--dim);padding:0 var(--pad-x,12px);max-height:3.2em;overflow:auto}
@media(pointer:coarse){#rview .chip{min-height:44px;min-width:44px}}
@media(min-width:900px){#rview{left:calc(var(--edge) + var(--lp-w,340px) + var(--gap));right:calc(var(--edge) + var(--rcol-w,48px) + var(--gap));width:auto;transform:none}}
@media(min-width:900px){
 html body[data-page=render] #left.sec:not(#_){width:var(--lp-w,340px);top:var(--top);bottom:calc(var(--tabs-h) + var(--gap));max-height:none;overflow:auto}
}
body[data-page=render] #bottom,body[data-page=render] #gzhint,body[data-page=render] #inspsec{display:none!important} /* the tab has its own prompt; the design prompt and its hints step aside */
@media(max-width:899px){
 html body[data-page=render] #left.sec.show:not(#_){top:calc(var(--vh,100vh) * .6);bottom:calc(var(--tabs-h) + var(--gap));height:auto;max-height:none;overflow:auto;left:calc(var(--edge) + var(--sal));right:calc(var(--edge) + var(--sar));width:auto;z-index:10}
 html body[data-page=render] #left.sec.show::before{display:none}
 html body[data-page=render] #left .ptabs{display:none}
 #rview{top:calc(var(--top) + 2px);width:calc(100vw - 2 * var(--edge))}
}
@media(min-width:900px){html body[data-page=render] #left .ptabs{display:none}}
/* the phone peek bar: while posing, the sheet is one row (prompt, Generate, expand) above the page bar, so the middle of the view is the model */
#p-render .rpeek,#p-render #r-fold{display:none}
@media(max-width:899px){
 #p-render .rpeek{display:none;gap:6px;align-items:center}
 #p-render.peek .rpeek{display:flex}
 #p-render.peek>:not(.rpeek):not(#r-prog):not(#r-status){display:none}
 #p-render.peek #r-status:empty{display:none}
 #p-render .rpeek input{flex:1 1 0;min-width:0;min-height:44px;background:var(--glass2);border:1px solid transparent;border-radius:var(--item-r);color:var(--ink);font:inherit;font-size:16px;padding:6px 10px;box-sizing:border-box}
 #p-render .rpeek .btn{flex:none;min-height:44px}
 #p-render .rpeek #r-expand,#p-render #r-fold{flex:none;min-width:44px;min-height:44px}
 #p-render:not(.peek) #r-fold{display:inline-flex;align-items:center;justify-content:center} /* left of the sheet × */
 html body[data-page=render] #left.sec.show:has(#p-render.peek):not(#_){top:auto;height:auto;max-height:calc(var(--vh,100vh) * .25);overflow:hidden}
 html body[data-page=render] #left.sec.show:has(#p-render.peek) #p-render{flex:none}
 html body[data-page=render] #left.sec.show:has(#p-render.peek) .sheet-close{display:none}
}
`;

const hex2rgb = (h) => { const v = parseInt(String(h).replace('#', ''), 16) || 0; return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; };
const pngB64 = (rgba, w, hh) => new Promise((res, rej) => {
  const c = document.createElement('canvas'); c.width = w; c.height = hh; c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba), w, hh), 0, 0);
  c.toBlob((b) => { if (!b) return rej(new Error('could not encode')); b.arrayBuffer().then((ab) => res({ blob: b, b64: bytesToB64(new Uint8Array(ab)) })); }, 'image/png');
});
async function decode(bytes, mime, w, hh) {
  const blob = new Blob([bytes], { type: mime || 'image/png' }), bm = await createImageBitmap(blob);
  const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const x = c.getContext('2d'); x.drawImage(bm, 0, 0);
  const d = x.getImageData(0, 0, bm.width, bm.height).data; const sw = bm.width, sh = bm.height; bm.close && bm.close();
  return sw === w && sh === hh ? new Uint8ClampedArray(d) : resampleCover(d, sw, sh, w, hh);
}

/** Settings > Image model: the block's fields, read and written here so main.js only calls fill() and save(). Keys follow the text model's rule: kept for the visit, remembered only when asked. */
export function imageSettings({ $, store }) {
  let cfg = { provider: 'none', base: '', model: '', key: '', controlnet: '' }, shown = 'none';
  const own = createOwnKeys((p) => !!(Object.hasOwn(IMAGE_PROVIDERS, p) && IMAGE_PROVIDERS[p].key)), form = () => ({ base: $('#s-img-base').value.trim(), model: $('#s-img-model').value.trim(), key: $('#s-img-key').value.trim() });
  try { const c = JSON.parse(store.get('imgcfg') || 'null'); if (c && Object.hasOwn(IMAGE_PROVIDERS, c.provider || '')) { cfg = currentImageModel({ ...cfg, ...c }); delete cfg.own; own.load({ ...c, ...cfg }); if (!IMAGE_PROVIDERS[cfg.provider].key) cfg.key = ''; } } catch (_) { /* nothing stored (a provider this build no longer has reads as none) */ }
  const NOTE = {
    none: 'No image model: renders only. Nothing is sent.',
    openai: 'The render goes to OpenAI with your key.',
    gemini: 'The render goes to Google with your key.',
    fal: 'The render goes to fal.ai with your key.',
    replicate: 'Replicate refuses calls from a browser (CORS) unless the URL is a proxy you run.',
    comfyui: 'The render goes to the ComfyUI address you type. Start it with --enable-cors-header.',
  };
  const sync = () => {
    const p = $('#s-img-provider').value, P = Object.hasOwn(IMAGE_PROVIDERS, p) ? IMAGE_PROVIDERS[p] : IMAGE_PROVIDERS.none;
    $('#s-img-box').hidden = p === 'none'; $('#s-img-note').textContent = NOTE[p] || '';
    $('#s-img-keyrow').hidden = !P.key; $('#s-img-cnrow').hidden = p !== 'comfyui';
    $('#s-img-model').placeholder = P.model || 'server default'; $('#s-img-base').placeholder = P.local ? P.base + ' (type it)' : P.base || 'default';
  };
  const wire = () => {
    $('#s-img-provider').addEventListener('change', () => { const to = $('#s-img-provider').value, v = own.swap(shown, form(), to); shown = to; $('#s-img-base').value = v.base; $('#s-img-model').value = v.model; $('#s-img-key').value = v.key; sync(); });
    $('#s-img-eye').onclick = () => { const k = $('#s-img-key'), show = k.type === 'password'; k.type = show ? 'text' : 'password'; $('#s-img-eye').textContent = show ? 'Hide' : 'Show'; $('#s-img-eye').setAttribute('aria-pressed', String(show)); $('#s-img-eye').setAttribute('aria-label', show ? 'Hide image key' : 'Show image key'); };
  };
  return {
    get: () => cfg,
    wire,
    fill() {
      shown = cfg.provider; $('#s-img-provider').value = cfg.provider; $('#s-img-base').value = cfg.base || ''; $('#s-img-model').value = cfg.model || ''; $('#s-img-key').value = cfg.key || ''; $('#s-img-cn').value = cfg.controlnet || '';
      try { $('#s-img-remember').checked = !!JSON.parse(store.get('imgcfg') || '{}').key; } catch (_) { /* none */ }
      const k = $('#s-img-key'); k.type = 'password'; $('#s-img-eye').textContent = 'Show'; sync();
    },
    save() {
      const p = $('#s-img-provider').value;
      cfg = { provider: Object.hasOwn(IMAGE_PROVIDERS, p) ? p : 'none', base: $('#s-img-base').value.trim(), model: $('#s-img-model').value.trim(), key: $('#s-img-key').value.trim(), controlnet: $('#s-img-cn').value.trim() };
      const remember = $('#s-img-remember').checked; own.put(cfg.provider, cfg); if (!IMAGE_PROVIDERS[cfg.provider].key) cfg.key = '';
      store.set('imgcfg', JSON.stringify({ ...cfg, key: remember ? cfg.key : '', own: own.stored(remember) }));
      return cfg;
    },
  };
}

/**
 * The Render page. deps: { S, $, h, view, store, tip, blip, imgCfg(), textReady(), textName(), callText(messages, signal, system), openSettings(), download(blob, name), pageOf, onChange }.
 */
export function mountRender(deps) {
  const { S, $, h, view, store, tip, blip, imgCfg, textReady, textName, callText, openSettings, download } = deps;
  if (!document.getElementById('render-style')) { const st = document.createElement('style'); st.id = 'render-style'; st.textContent = RENDER_CSS; document.head.append(st); }
  const root = $('#p-render'); if (!root) return null;
  let st = { aspect: '1:1', size: 1024, mood: 'studio', mode: 'faithful', looks: {}, asm: null, prompt: '' };
  try { const v = JSON.parse(store.get('render') || 'null'); if (v && typeof v === 'object') st = { ...st, ...v, looks: v.looks && typeof v.looks === 'object' ? v.looks : {} }; } catch (_) { /* first visit */ }
  const save = () => store.set('render', JSON.stringify({ aspect: st.aspect, size: st.size, mood: st.mood, mode: st.mode, looks: st.looks, asm: st.asm, prompt: st.prompt }));
  let gallery = null, items = [], urls = [], busy = null, active = false, lastPrompt = null;
  const T = { last: null, sent: [], gallery: () => gallery };

  // ---- the panel
  const seg = (opts, cur, on, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, t]) => h('button', { type: 'button', 'data-v': v, 'aria-pressed': String(v === cur), onclick: () => { on(v); for (const b of document.querySelectorAll(`#p-render [aria-label="${label}"] button`)) b.setAttribute('aria-pressed', String(b.dataset.v === v)); blip(700); } }, t)));
  const [ti, tt] = tip('Pose the model, pick looks and a scene, then Generate. The image model set in Settings paints the picture.');
  const provLine = h('div', { class: 'rnote', id: 'r-prov' });
  const views = h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'View'), VIEWS.map(([v, l]) => h('button', { type: 'button', class: 'chip', 'data-view': v, onclick: () => { view.setView(v); fitFrame(); blip(720); } }, l)),
    h('button', { type: 'button', class: 'chip', id: 'r-fit', title: 'Fit the model to the frame', onclick: () => { fitFrame(); blip(720); } }, 'Fit'));
  const frameRow = h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Frame'), seg([['1:1', '1:1'], ['4:3', '4:3'], ['16:9', '16:9']], st.aspect, (v) => { st.aspect = v; save(); place(); }, 'Frame aspect'),
    h('select', { id: 'r-size', 'aria-label': 'Picture size', onchange: (e) => { st.size = +e.target.value; save(); place(); } }, [768, 1024, 1536].map((s) => h('option', { value: s, selected: s === st.size }, s + ' px'))));
  const looksBox = h('div', { class: 'looks', id: 'r-looks' });
  const moodSel = h('select', { id: 'r-mood', 'aria-label': 'Scene', onchange: (e) => { st.mood = e.target.value; save(); } }, Object.entries(MOODS).map(([k, m]) => h('option', { value: k, selected: k === st.mood }, m.label)));
  const ask = h('textarea', { id: 'r-ask', rows: 2, placeholder: 'Describe the scene', 'aria-label': 'Describe the scene', oninput: (e) => { st.prompt = e.target.value; save(); } }); ask.value = st.prompt || '';
  const [mi, mt] = tip('Faithful: Forge draws the object and the model paints only the scene. Creative: the model redraws the object from the render, depth and edges.');
  const drift = h('div', { class: 'rnote warn', id: 'r-drift', hidden: st.mode !== 'creative' }, 'Shape may drift from the design.');
  const modeRow = h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Mode'), seg(Object.entries(MODES).map(([k, l]) => [k, l]), st.mode, (v) => { st.mode = v; save(); drift.hidden = v !== 'creative'; finalBox.value = ''; }, 'Mode'), mi);
  const finalBox = h('textarea', { id: 'r-final', rows: 3, placeholder: 'Image prompt (written when you generate)', 'aria-label': 'Image prompt' });
  const finalBy = h('span', { class: 'rnote', id: 'r-final-by' });
  const [fi, ft] = tip('What the image model gets; edit it freely. Your text model writes it from the bodies, sizes and looks, or rules do.');
  const writeB = h('button', { type: 'button', class: 'chip', id: 'r-write', onclick: () => writePrompt() }, 'Write prompt');
  const status = h('div', { class: 'rnote', id: 'r-status', role: 'status', 'aria-live': 'polite' });
  const progT = h('span', { id: 'r-prog-t' }), cancelB = h('button', { type: 'button', class: 'chip', id: 'r-cancel', onclick: () => { if (busy) busy.abort(); } }, 'Cancel');
  const prog = h('div', { class: 'rprog', id: 'r-prog', hidden: true }, progT, cancelB);
  const renderB = h('button', { type: 'button', class: 'btn ghost', id: 'r-render', onclick: () => plain() }, 'Render');
  const genB = h('button', { type: 'button', class: 'btn', id: 'r-gen', onclick: () => generate() }, 'Generate');
  const galBox = h('div', { class: 'rgal', id: 'r-gal', role: 'list', 'aria-label': 'Results in this browser' });
  // the phone peek bar (src: Q11): the prompt, Generate and a button that opens the whole panel; the full panel has a button that folds it back
  const peekAsk = h('input', { type: 'text', id: 'r-ask-peek', placeholder: 'Describe the scene', 'aria-label': 'Describe the scene', oninput: (e) => { st.prompt = e.target.value; ask.value = st.prompt; save(); } }); peekAsk.value = st.prompt || '';
  ask.addEventListener('input', () => { peekAsk.value = ask.value; });
  const setPeek = (on) => { root.classList.toggle('peek', !!on); expandB.setAttribute('aria-expanded', String(!on)); requestAnimationFrame(place); };
  const expandB = h('button', { type: 'button', class: 'ib', id: 'r-expand', 'aria-expanded': 'false', 'aria-label': 'Show all render settings', title: 'Show all render settings', onclick: () => { setPeek(false); blip(700); } }, icon('chevron-up', 18));
  const foldB = h('button', { type: 'button', class: 'ib', id: 'r-fold', 'aria-label': 'Fold to pose the model', title: 'Fold to pose the model', onclick: () => { setPeek(true); blip(700); } }, icon('chevron-down', 18));
  const genPeek = h('button', { type: 'button', class: 'btn', id: 'r-gen-peek', onclick: () => generate() }, 'Generate'), peekRow = h('div', { class: 'rpeek' }, peekAsk, genPeek, expandB);
  const [gi, gt] = tip('Kept in this browser only, never in the project file.');
  root.append(peekRow,
    h('div', { class: 'shead' }, h('h2', {}, 'Render'), ti, foldB), tt, views,
    frameRow, h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Looks')), looksBox,
    h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Scene'), moodSel), ask, modeRow, mt, drift,
    h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Prompt'), writeB, finalBy, fi), ft, finalBox,
    provLine, h('div', { class: 'racts' }, renderB, genB), prog, status,
    h('div', { class: 'rrow' }, h('span', { class: 'rlab' }, 'Gallery'), gi), gt, galBox);

  // ---- looks per body (and one for imported parts)
  const bodies = () => ((S.result && S.result.bodies) || []).filter((b) => !b.ghost && !(S.project.bodies && S.project.bodies[b.name] && S.project.bodies[b.name].hidden));
  const asmIds = () => Object.entries(S.project.assets || {}).filter(([, a]) => a && a.kind === 'assembly').map(([id]) => id);
  const lookOf = (name) => { const b = bodies().find((x) => x.name === name); const l = st.looks[name] || {}; return { color: l.color || (b && b.color) || VIEWPORT.fixed.default_body, finish: FINISHES.includes(l.finish) ? l.finish : 'satin' }; };
  const asmLook = () => ({ color: (st.asm && st.asm.color) || VIEWPORT.fixed.default_assembly, finish: (st.asm && FINISHES.includes(st.asm.finish)) ? st.asm.finish : 'satin' });
  function lookRow(name, lk, set) {
    return h('div', { class: 'look', role: 'group', 'aria-label': 'Look of ' + name },
      h('span', { class: 'nm', title: name }, name),
      h('input', { type: 'color', value: lk.color, 'aria-label': 'Colour of ' + name, oninput: (e) => set({ color: e.target.value }) }),
      h('select', { 'aria-label': 'Finish of ' + name, onchange: (e) => set({ finish: e.target.value }) }, FINISHES.map((f) => h('option', { value: f, selected: f === lk.finish }, f[0].toUpperCase() + f.slice(1)))));
  }
  function drawLooks() {
    looksBox.textContent = '';
    for (const b of bodies()) looksBox.append(lookRow(b.name, lookOf(b.name), (p) => { st.looks[b.name] = { ...lookOf(b.name), ...p }; save(); finalBox.value = ''; }));
    if (asmIds().length) looksBox.append(lookRow('Imported parts', asmLook(), (p) => { st.asm = { ...asmLook(), ...p }; save(); finalBox.value = ''; }));
    if (!looksBox.children.length) looksBox.append(h('div', { class: 'rnote' }, 'Nothing to render yet.'));
  }
  function drawProv() {
    const c = imgCfg(), has = imageSet(c); provLine.textContent = '';
    genB.classList.toggle('ghost', !has); renderB.classList.toggle('ghost', has); genPeek.classList.toggle('ghost', !has); // the one that works now is the one that stands out
    if (has) provLine.append('Image model: ', h('b', {}, providerName(c)), ' ', h('button', { type: 'button', class: 'lnk', onclick: () => openSettings('image') }, 'Change'));
    else provLine.append('No image model set, so Generate has nothing to paint with. ', h('button', { type: 'button', class: 'lnk', id: 'r-setup', onclick: () => openSettings('image') }, 'Set one in Settings'));
    writeB.title = textReady() ? 'Written by ' + textName() : 'Written by rules (no text model)';
  }

  // ---- the framing guide and the view insets (the model is centred in the part of the view the panel leaves free)
  const frameEl = h('div', { id: 'rframe', hidden: true, 'aria-hidden': 'true' }, h('span', { class: 'rf-l' }));
  document.body.append(frameEl);
  const cssPx = (n, d) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(n)) || d;
  const phone = () => matchMedia('(max-width:899px)').matches;
  const canvas = () => { const vp = $('#vp'); return vp && vp.querySelector('canvas'); };
  // posing on a phone (a touch on the model) folds the open panel back to the peek bar, so the model has the room
  const vpEl = $('#vp'); if (vpEl) vpEl.addEventListener('pointerdown', () => { if (active && phone() && !root.classList.contains('peek')) setPeek(true); }, true);
  let fr = null;
  function insets() {
    const cv = canvas(); if (!cv) return null; const r = cv.getBoundingClientRect(), lf = $('#left');
    let insetL = 0, insetB = 0;
    if (lf && lf.getClientRects().length && getComputedStyle(lf).display !== 'none' && active) { const lr = lf.getBoundingClientRect(); if (phone()) insetB = Math.max(0, r.bottom - lr.top + cssPx('--gap', 6)); else insetL = Math.max(0, lr.right - r.left + cssPx('--gap', 8)); }
    return { r, insetL, insetB };
  }
  function place() {
    const show = active && !(deps.isPopped && deps.isPopped('design'));
    if (!active) fr = null;
    if (!show) { frameEl.hidden = true; fr = null; return; }
    const g = insets(); if (!g) return;
    view.setSideInset && view.setSideInset(g.insetL); view.setInset && view.setInset(g.insetB);
    const top = cssPx('--hdr-b', 56) + cssPx('--gap', 8), bar = $('#botstrip'), bot = bar ? Math.max(0, g.r.bottom - bar.getBoundingClientRect().top) + cssPx('--gap', 8) : 16;
    const rc = $('#rcol'), right = !phone() && rc && rc.offsetWidth ? rc.offsetWidth + cssPx('--edge', 16) + cssPx('--gap', 8) : 16;
    const pad = Math.max(top, g.insetB ? 16 : bot, right, 16);
    fr = frameRect(g.r.width, g.r.height, st.aspect, { insetL: g.insetL, insetB: g.insetB, pad });
    Object.assign(frameEl.style, { left: g.r.left + fr.x + 'px', top: g.r.top + fr.y + 'px', width: fr.w + 'px', height: fr.h + 'px' });
    const o = outSize(st.aspect, st.size); frameEl.firstChild.textContent = `${st.aspect} · ${o.w} × ${o.h}`; frameEl.hidden = false;
  }
  /** Fit: the model fills the guide (the view's own fit fills the whole view, so the camera steps back by the ratio of the two). */
  function fitFrame() {
    place(); if (!fr) return; const g = insets(); if (!g) return;
    view.fit(); const fw = g.r.width - g.insetL, fh = g.r.height - g.insetB;
    view.zoomBy && view.zoomBy(Math.max(1, Math.min(fw / fr.w, fh / fr.h) * 1.08));
  }
  let fitted = false;
  addEventListener('resize', () => { if (active) requestAnimationFrame(place); });
  if (typeof ResizeObserver === 'function' && $('#left')) new ResizeObserver(() => { if (active) requestAnimationFrame(place); }).observe($('#left'));

  // ---- capture at the pose
  function capture() {
    const o = outSize(st.aspect, st.size);
    if (!fr) { const cv = canvas(); if (cv) { const r = cv.getBoundingClientRect(); fr = frameRect(r.width, r.height, st.aspect, { pad: 16 }); } } // a popped-out Render window: the guide is not drawn, the frame is the middle of the view
    const L = view.captureLayers({ width: o.w, height: o.h, frame: fr, looks: (n) => lookOf(n), asmLook: () => asmLook(), dropCase: bodies().length > 0, backdrop: (MOODS[st.mood] || MOODS.studio).backdrop });
    if (!L) throw new Error('The view could not draw.');
    const alpha = alphaOf(L.mask), w = L.width, hh = L.height;
    return { w, hh, alpha, beauty: L.beauty, depth: depthMap(L.depth, alpha) };
  }
  const context = () => modelContext({ name: S.project.name, purpose: S.project.description || '', bodies: bodies(), looks: Object.fromEntries(bodies().map((b) => [b.name, lookOf(b.name)])), parts: asmIds().length ? 1 : 0, asmLook: asmLook() });
  async function writePrompt(signal) {
    const ctx = context(), args = { user: ask.value, mood: st.mood, mode: st.mode };
    let p = '', by = 'rules';
    if (textReady()) {
      const ac = signal ? null : new AbortController();
      writeB.disabled = true; finalBy.textContent = 'Writing…';
      try { p = parseRewrite(await callText(rewriteMessages(ctx, args), signal || ac.signal, REWRITE_SYSTEM)); if (p) by = textName(); } catch (e) { if (e && e.name === 'AbortError') throw e; status.className = 'rnote warn'; status.textContent = 'The text model did not answer; the prompt was written by rules.'; }
      finally { writeB.disabled = false; }
    }
    if (!p) p = buildImagePrompt(ctx, args);
    finalBox.value = p; finalBy.textContent = 'by ' + by; return p;
  }

  // ---- the viewer
  const imgA = h('img', { alt: '', id: 'rv-img' }), imgP = h('img', { alt: 'Forge render', id: 'rv-plain' });
  const capEl = h('figcaption', { class: 'rv-cap', id: 'rv-cap' }, CAPTION);
  const figP = h('figure', { hidden: true }, imgP, h('figcaption', { class: 'rv-plain-cap' }, 'Forge render'));
  const figA = h('figure', {}, imgA, capEl);
  const pText = h('div', { class: 'rv-p', id: 'rv-p' });
  const sbsB = h('button', { type: 'button', class: 'chip', id: 'rv-sbs', 'aria-pressed': 'false', onclick: () => { const on = !viewer.classList.contains('sbs'); viewer.classList.toggle('sbs', on); figP.hidden = !on; sbsB.setAttribute('aria-pressed', String(on)); } }, 'Side by side');
  const dlB = h('button', { type: 'button', class: 'chip', id: 'rv-dl', onclick: () => downloadCur() }, 'Download PNG');
  const regenB = h('button', { type: 'button', class: 'chip', id: 'rv-regen', onclick: () => { const it = cur; closeViewer(); if (it && it.prompt) finalBox.value = it.prompt; generate(); } }, 'Regenerate');
  const delB = h('button', { type: 'button', class: 'chip', id: 'rv-del', onclick: async () => { if (!cur || !cur.id || !await confirmDialog({ title: 'Delete picture', lose: ['This picture from the gallery on this device'], note: 'There is no undo. Download it first to keep a copy.' })) return; try { await gallery.remove(cur.id); } catch (_) { /* gone */ } closeViewer(); await drawGallery(); } }, 'Delete');
  const closeB = h('button', { type: 'button', class: 'chip', id: 'rv-close', 'aria-label': 'Close the result', onclick: () => closeViewer() }, '×');
  const viewer = h('section', { id: 'rview', class: 'glass', role: 'dialog', 'aria-label': 'Result', hidden: true }, h('div', { class: 'rv-bar' }, sbsB, regenB, dlB, delB, h('span', { class: 'gap' }), closeB), h('div', { class: 'rv-imgs' }, figP, figA), pText);
  document.body.append(viewer);
  viewer.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.stopPropagation(); closeViewer(); } });
  let cur = null, curUrls = [];
  function openViewer(it) {
    cur = it; for (const u of curUrls) URL.revokeObjectURL(u); curUrls = [];
    const ai = it.kind !== 'plain', u1 = URL.createObjectURL(it.image); curUrls.push(u1); imgA.src = u1;
    if (it.plain) { const u2 = URL.createObjectURL(it.plain); curUrls.push(u2); imgP.src = u2; }
    imgA.alt = ai ? CAPTION : 'Forge render'; capEl.textContent = ai ? CAPTION : 'Forge render'; capEl.className = ai ? 'rv-cap' : 'rv-plain-cap';
    sbsB.hidden = !ai || !it.plain; regenB.hidden = !ai; delB.hidden = !ai || !it.id; pText.textContent = it.prompt || ''; pText.hidden = !it.prompt;
    viewer.classList.remove('sbs'); figP.hidden = true; sbsB.setAttribute('aria-pressed', 'false');
    viewer.hidden = false; document.body.classList.add('rviewing'); closeB.focus({ preventScroll: true });
  }
  function closeViewer() { viewer.hidden = true; cur = null; document.body.classList.remove('rviewing'); }
  async function downloadCur() {
    if (!cur) return;
    const bm = await createImageBitmap(cur.image), ai = cur.kind !== 'plain', band = ai ? Math.max(28, Math.round(bm.height * 0.045)) : 0;
    const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height + band; const x = c.getContext('2d'); x.drawImage(bm, 0, 0);
    if (ai) { x.fillStyle = pal('night'); x.fillRect(0, bm.height, c.width, band); x.fillStyle = pal('amber'); x.font = `${Math.round(band * 0.42)}px ui-monospace,monospace`; x.textBaseline = 'middle'; x.fillText(CAPTION.toUpperCase(), Math.round(band * 0.5), bm.height + band / 2); } // the caption travels with the file
    c.toBlob((b) => { if (b) download(b, `${fileName(S.project.name, 'forge')}-${ai ? 'visualization' : 'render'}.png`); }, 'image/png');
  }

  // ---- gallery
  async function drawGallery() {
    if (!gallery) gallery = await openGallery();
    try { items = await gallery.list(); } catch (_) { items = []; }
    for (const u of urls) URL.revokeObjectURL(u); urls = []; galBox.textContent = '';
    items.slice(0, 48).forEach((it, i) => { const u = URL.createObjectURL(it.image); urls.push(u); galBox.append(h('button', { type: 'button', role: 'listitem', 'aria-label': `Open result ${i + 1}`, 'data-id': it.id, onclick: () => openViewer(it) }, h('img', { src: u, alt: '' }))); });
    if (!items.length) galBox.append(h('div', { class: 'rnote', style: 'grid-column:1/-1' }, gallery.kind === 'memory' ? 'Nothing yet. This browser keeps no gallery, so results last this visit.' : 'Nothing yet.'));
  }

  // ---- the plain render (works offline) and generation
  function setBusy(text) { prog.hidden = !text; progT.textContent = text || ''; genB.disabled = renderB.disabled = !!text; const pg = root.querySelector('#r-gen-peek'); if (pg) pg.disabled = !!text; }
  async function plain() {
    try { place(); const c = capture(); const p = await pngB64(flatten(c.beauty, c.alpha, hex2rgb((MOODS[st.mood] || MOODS.studio).backdrop)), c.w, c.hh); openViewer({ kind: 'plain', image: p.blob }); blip(880); }
    catch (e) { status.className = 'rnote bad'; status.textContent = String(e.message || e); }
  }
  const askSend = (who) => new Promise((res) => {
    const d = h('dialog', { class: 'sheet', id: 'r-notice', 'aria-labelledby': 'r-notice-t' },
      h('h2', { id: 'r-notice-t' }, 'Send the render'), h('p', {}, `The render of this design goes to ${who}, with your prompt. Nothing else is sent.`),
      h('div', { class: 'dact' }, h('button', { type: 'button', class: 'btn ghost', id: 'r-notice-no', onclick: () => { d.close(); d.remove(); res(false); } }, 'Cancel'), h('button', { type: 'button', class: 'btn', id: 'r-notice-ok', onclick: () => { d.close(); d.remove(); res(true); } }, 'Send')));
    d.addEventListener('cancel', () => res(false)); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); d.querySelector('#r-notice-no').focus();
  });
  async function generate() {
    if (busy) return;
    const c0 = imgCfg();
    if (!imageSet(c0)) { status.className = 'rnote warn'; status.textContent = 'Set an image model in Settings first.'; return; }
    const local = !!IMAGE_PROVIDERS[c0.provider].local;
    if (!local && typeof navigator !== 'undefined' && navigator.onLine === false) { status.className = 'rnote warn'; status.textContent = 'Generating needs a connection. Render works offline.'; return; }
    const okKey = 'render.ok.' + c0.provider;
    if (store.get(okKey) !== '1') { if (!await askSend(providerName(c0))) { status.className = 'rnote'; status.textContent = 'Not sent.'; return; } store.set(okKey, '1'); }
    const ac = new AbortController(); busy = ac; status.className = 'rnote'; status.textContent = '';
    try {
      setBusy('Rendering…'); place(); await new Promise((r) => requestAnimationFrame(r));
      const c = capture();
      if (coverage(c.alpha) < 0.002) throw new Error('The model is outside the frame. Pose it inside the guide.');
      setBusy('Writing prompt…'); const prompt = finalBox.value.trim() || await writePrompt(ac.signal);
      setBusy('Preparing…');
      const bg = hex2rgb((MOODS[st.mood] || MOODS.studio).backdrop), flat = flatten(c.beauty, c.alpha, bg);
      const [image, object, keep, edit, depth, edges] = await Promise.all([pngB64(flat, c.w, c.hh), pngB64(withAlpha(c.beauty, c.alpha), c.w, c.hh), pngB64(providerMask(c.alpha, c.w, c.hh, 'keep-alpha'), c.w, c.hh), pngB64(providerMask(c.alpha, c.w, c.hh, 'white-edit'), c.w, c.hh), pngB64(c.depth, c.w, c.hh), pngB64(edgeMap(c.depth, c.alpha, c.w, c.hh), c.w, c.hh)]);
      const job = { mode: st.mode, prompt, aspect: st.aspect, width: c.w, height: c.hh, image: image.b64, object: object.b64, maskKeep: keep.b64, maskEdit: edit.b64, depth: depth.b64, edges: edges.b64, seed: Math.floor(Math.random() * 1e9) };
      T.sent.push({ provider: c0.provider, mode: st.mode, w: c.w, h: c.hh });
      const res = await generateImage(c0, job, { signal: ac.signal, onStatus: (t) => setBusy(t) });
      setBusy('Compositing…');
      const ai = await decode(res.bytes, res.mime, c.w, c.hh);
      const out = st.mode === 'creative' ? ai : composite(c.beauty, c.alpha, ai, bg); // the beauty layer was drawn over the backdrop bg: the edge swaps bg for the model's pixel
      const outPng = await pngB64(out, c.w, c.hh);
      const it = { id: 'r' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), at: Date.now(), kind: 'ai', mode: st.mode, provider: c0.provider, prompt, w: c.w, h: c.hh, plain: image.blob, image: outPng.blob };
      T.last = { w: c.w, h: c.hh, alpha: c.alpha, plain: flat, out, mode: st.mode, id: it.id };
      if (!gallery) gallery = await openGallery();
      try { await gallery.put(it); } catch (_) { /* the result still shows; it is not kept */ }
      await drawGallery(); openViewer(it); lastPrompt = prompt; blip(980);
      status.className = 'rnote'; status.textContent = st.mode === 'creative' ? 'Done. Creative: the shape may differ from the design.' : 'Done. The object is Forge’s own render.';
    } catch (e) {
      status.className = e && e.name === 'AbortError' ? 'rnote' : 'rnote bad';
      status.textContent = e && e.name === 'AbortError' ? 'Cancelled.' : (/outside the frame|Too large|could not draw|Set an image/.test(String(e && e.message)) ? e.message : explainImageError(c0, e));
    } finally { busy = null; setBusy(''); }
  }

  // ---- page life
  function sync(page) {
    const was = active, popped = !!(deps.isPopped && deps.isPopped('render'));
    active = page === 'render';
    if (active && !was) setPeek(phone()); // a phone comes to the page posing: the sheet is the peek bar until expanded
    if (!active) { if (!popped) closeViewer(); if (was) { view.setSideInset && view.setSideInset(0); dispatchEvent(new Event('resize')); } }
    if (active || popped) { drawLooks(); drawProv(); if (!gallery) drawGallery(); }
    requestAnimationFrame(() => { place(); if (active && !fitted) { fitted = true; fitFrame(); } }); // the first visit fits the model to the guide; after that the pose is the user's
  }
  function refresh() { if (!active && !(deps.isPopped && deps.isPopped('render'))) return; drawLooks(); drawProv(); place(); }
  drawLooks(); drawProv();
  return { sync, refresh, place, writePrompt, generate, plain, closeViewer, state: () => st, test: T, frame: () => fr, viewing: () => !viewer.hidden, peek: () => root.classList.contains('peek'), setPeek, get lastPrompt() { return lastPrompt; } };
}

export { b64ToBytes };
