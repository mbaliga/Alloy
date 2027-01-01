// The empty start: a new project has nothing in it, so the first screen is the grid with ONE card that asks for the board.
//   - primary: Upload a PCB (STEP or an IDF .emn and .emp pair; an STL or OBJ is taken too, and a file dropped anywhere on the window does the same);
//   - secondary: the Pi Zero 2 W example (the old first screen, its assumed values still labelled).
// The card exists only while the project is empty (the middle of the view is canvas once a model is loaded). It disappears as soon as there is
// anything in the project and does not come back by itself: only "New project" asks for it again. Pure helpers are exported for tests.

// OWNER DECISION PENDING: does a fresh visit (nothing saved) open this empty start, or the Pi Zero 2 W starter as before the snapshot?
// START_EMPTY = false (the default) keeps the old behaviour: the Pi Zero starter. true opens the empty start card. Tests flip it with
// window.__ALLOY_START_EMPTY__ = true before the page loads. "New project" and the card itself work either way.
export const START_EMPTY = false;
export const startEmpty = () => (typeof window !== 'undefined' && typeof window.__ALLOY_START_EMPTY__ === 'boolean') ? window.__ALLOY_START_EMPTY__ : START_EMPTY;

/** True when the project has nothing in it: no steps and no imported board or model. */
export const isEmptyProject = (P) => !!P && !(P.features || []).length && !Object.keys(P.assets || {}).length;

/** The kind of a dropped or chosen file, by name: 'step' (a board or assembly), 'idf' (half of an IDF pair), 'mesh' (STL, OBJ), 'project' (.json) or '' (not taken). */
export function uploadKind(name) {
  const ext = String(name || '').toLowerCase().split('.').pop();
  if (ext === 'stp' || ext === 'step') return 'step';
  if (ext === 'stl' || ext === 'obj') return 'mesh';
  if (ext === 'emn' || ext === 'emp') return 'idf';
  if (ext === 'json') return 'project';
  if (ext === 'alloy-sketch') return 'sketch'; // sketches sent from Alloy Draft
  return '';
}

export const START_ACCEPT = '.stp,.step,.emn,.emp,.stl,.obj';
export const START_COPY = {
  label: 'New project',
  line: 'The enclosure is designed around your board.',
  upload: 'Upload a PCB',
  formats: 'STEP, an IDF pair, STL or OBJ. Or drop it here.',
  recent: 'Recent projects',
  example: 'Try the Pi Zero 2 W example',
  exampleTip: 'Outline and ports are from the official drawing. Heights, chip and power are assumed.',
  placeholder: 'Upload a PCB first…',
};

const CSS = `
#startcard{position:fixed;z-index:6;box-sizing:border-box;display:flex;flex-direction:column;gap:12px;padding:18px 20px 16px;border-radius:var(--bar-r,20px);text-align:left;overflow:auto;
  left:var(--sc-l,var(--edge,16px));right:var(--sc-r,var(--edge,16px));margin-inline:auto;width:min(420px,calc(100vw - var(--sc-l,16px) - var(--sc-r,16px)));
  bottom:calc(var(--vh,100vh) - var(--bot-top,70vh) + var(--gap,8px));max-height:calc(var(--bot-top,70vh) - var(--top,64px) - var(--bar-h,48px) - 3 * var(--gap,8px))}
#startcard [hidden],#startcard[hidden],body.toolsopen #startcard{display:none} /* the phone's tool tray is open: it is the one thing above the bar */
@media(min-width:900px){#startcard{--sc-l:calc(var(--edge,16px) + var(--lp-w,340px) + var(--gap,8px));--sc-r:calc(var(--edge,16px) + var(--rcol-w,48px) + var(--gap,8px));bottom:auto;
  top:calc((var(--top,64px) + var(--bar-h,48px) + 2 * var(--gap,8px) + var(--bot-top,70vh)) / 2);transform:translateY(-50%);
  --sc-w:min(420px,calc(100vw - var(--sc-l) - var(--sc-r)));width:var(--sc-w);margin-inline:0;right:auto;left:min(max(var(--sc-l),calc(50vw - var(--sc-w) / 2)),calc(100vw - var(--sc-r) - var(--sc-w)))}} /* centred on the window (the prompt row's centre), never over the left panel or the right column */
#startcard .sc-l{font-family:var(--mono);font-size:var(--t-2);letter-spacing:.14em;text-transform:uppercase;color:var(--acc)}
#startcard .sc-t{font-size:var(--t-4);line-height:1.4;color:var(--ink)}
#startcard .sc-b{display:flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:0 16px;border-radius:var(--tab-r);font:600 var(--t-3) var(--mono);letter-spacing:.08em;text-transform:uppercase;cursor:pointer;border:0;color:inherit;background:none}
#startcard .sc-b.pri{background:var(--acc);color:var(--on-acc,var(--pal-chip-ink))}
#startcard .sc-b.alt{background:var(--pt-fill,rgba(255,255,255,.1))}
#startcard .sc-b:focus-visible{outline:2px solid var(--acc);outline-offset:2px}
#startcard .sc-f{font-family:var(--mono);font-size:var(--t-2);letter-spacing:.04em;color:var(--dim);text-align:center}
#startcard .sc-r{display:flex;align-items:center;gap:6px}#startcard .sc-r .sc-b{flex:1}#startcard .sc-r button.i{margin:0;flex:none}#startcard .tip{font-size:var(--t-3);color:var(--dim)}
#startcard.drop{outline:2px dashed var(--acc);outline-offset:3px}
body.light #startcard .sc-b.pri{color:#fff}
html body #startcard>#nokey.incard{background:none!important;box-shadow:none!important;border:0;border-radius:0;margin:-4px 0 -6px;padding:0;height:auto;min-height:44px;backdrop-filter:none;-webkit-backdrop-filter:none}
html body #startcard>#nokey.incard .nk-i,html body #startcard>#nokey.incard .nk-x{display:none}
html body #startcard>#nokey.incard .nk-t{box-sizing:border-box;min-height:44px;padding-block:13px;margin-block:0} /* the tap target is 44 px tall inside the card */
html body #startcard>#nokey.incard.xp .nk-t{padding-block:6px;display:flex;align-items:center}
@media(max-width:899px){body.emptystart #rcol{display:none}
  body.pbopen #startcard{display:none}} /* a phone with the prompt open: the prompt panel is the one card above the bar (the placeholder still asks for the board) */
@media(max-height:520px){#startcard{padding:10px 14px;gap:8px}}
`;

/**
 * Mount the card in the viewport. `upload()` opens the file chooser, `example()` loads the Pi Zero example, `tip(text)` returns [button, tipEl].
 * Returns { sync, begin, el }: sync() follows the project (call it after every change); begin() shows the card again (New project).
 */
export function mountStartCard({ S, h, tip, setIcon, upload, example, recent, hasRecent, onToggle, nokey, restore }) {
  const [tb, tt] = tip ? tip(START_COPY.exampleTip) : [null, null];
  // the no-key note (the same #nokey element, its tap and its Settings button) is the last line of this card while the card is up, on a phone and on a desktop,
  // so only ONE card sits above the bar; it goes back to its row above the prompt when the card goes (restore(), the hint row's own placement)
  const pri = h('button', { type: 'button', class: 'sc-b pri', id: 'sc-upload', onclick: () => upload() }, START_COPY.upload);
  const alt = h('button', { type: 'button', class: 'sc-b alt', id: 'sc-example', onclick: () => example() }, START_COPY.example);
  const rec = h('button', { type: 'button', class: 'sc-b alt', id: 'sc-recent', hidden: true, onclick: () => recent() }, START_COPY.recent); // only when there is one
  if (setIcon) setIcon(pri, 'upload', 18);
  const el = h('section', { id: 'startcard', class: 'glass', 'aria-label': 'Start a project', hidden: true },
    h('div', { class: 'sc-l' }, START_COPY.label),
    h('div', { class: 'sc-t' }, START_COPY.line),
    pri, h('div', { class: 'sc-f' }, START_COPY.formats), rec,
    h('div', { class: 'sc-r' }, alt, tb), tt);
  const st = document.createElement('style'); st.textContent = CSS; document.head.append(st);
  document.body.append(el);
  function sync() {
    if (S.start && !isEmptyProject(S.project)) S.start = false; // something is in the project: the card is gone and stays gone
    const on = !!S.start;
    if (on && hasRecent) hasRecent().then((n) => { rec.hidden = !n; });
    el.hidden = !on; document.body.classList.toggle('emptystart', on);
    if (nokey && nokey.el) {
      const inCard = on, k = nokey.el;
      if (inCard && k.parentNode !== el) { k.classList.add('incard'); el.append(k); }
      else if (!inCard && k.classList.contains('incard')) { k.classList.remove('incard'); if (restore) restore(); }
    }
    if (on !== !!S.startShown) { S.startShown = on; if (onToggle) onToggle(on); }
  }
  // a file dragged over the window lights the card; dropping is handled by the caller (the same path as the button)
  let depth = 0;
  const files = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
  addEventListener('dragenter', (e) => { if (files(e)) { depth++; el.classList.add('drop'); } });
  addEventListener('dragleave', (e) => { if (files(e) && --depth <= 0) { depth = 0; el.classList.remove('drop'); } });
  addEventListener('drop', () => { depth = 0; el.classList.remove('drop'); }, true);
  return { sync, begin() { S.start = true; sync(); }, el };
}
