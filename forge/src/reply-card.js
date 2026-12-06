// The reply card: what Forge says after a prompt or an action. It used to be a floating card with no size limit that sat over the model, so
// the thing a person needs to look at and pick was hidden (on a phone, 60 to 75 % of the view). Now it is a calm, capped card:
//   - one or two lines of summary (the first sentence), never more than about a fifth of the screen on a phone;
//   - the notes (the log lines, the rest of the text) behind a "details" toggle, closed by default;
//   - Undo and the NEXT chips on one scrolling row that is always reachable;
//   - it shrinks to a single line by itself after a few seconds when nothing is wrong (tap it to bring it back), and has a close button;
//   - it steps aside while a part is being picked, so the whole model is clickable.
// The NEXT chips are honest about the kernel: while the model is still building they say so and a tap is queued and runs when the build
// lands (build-gate.js), instead of opening an analysis on the old board that silently does nothing.
// The caller (main.js say()) still passes the same (text, extra) pair; the DOM it builds is re-arranged here, so existing hooks keep working
// (#reply .nextstrip [data-an=thermal], [data-act=refine], .lnk Undo).
import { createActionQueue } from './build-gate.js';
import { promptLabel, expandNames } from './labels.js';

const NOTE_RE = /\s*\(\s*Read by rules: no AI model was used\.?\s*\)\s*$/i;
const PROBLEM_RE = /^\s*[✕⚠]|\b(fails?|failed|could not|cannot|can't|couldn't|error|refused|nothing to do|found nothing)\b/i;

/** Split a reply into a one-line summary, the rest, and the "no AI used" note. Pure, tested headless. */
export function splitReply(text, max = 260) {
  let t = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
  let note = '';
  const m = t.match(NOTE_RE); if (m) { note = 'Read by rules: no AI model was used.'; t = t.slice(0, m.index).trim(); }
  const problem = PROBLEM_RE.test(t);
  // first sentence: up to the first . ! ? : followed by a space (so 1.2 mm and 0.45 stay whole)
  const cut = t.search(/[.!?](\s|$)/);
  let summary = cut >= 0 ? t.slice(0, cut + 1) : t, rest = cut >= 0 ? t.slice(cut + 1).trim() : '';
  if (summary.length > 60) { // a long first sentence: the parenthesis (the settings) moves to the details
    const pm = summary.match(/^(.{12,}?)\s*\(([^)]*)\)\s*([.!?])?$/);
    if (pm) { summary = pm[1] + (pm[3] || '.'); rest = (pm[2][0].toUpperCase() + pm[2].slice(1) + '. ' + rest).trim(); }
  }
  if (summary.length > max) {
    const w = summary.slice(0, max - 1).replace(/\s+\S*$/, '');
    rest = (summary.slice(w.length).trim() + ' ' + rest).trim(); summary = w + '…';
  }
  return { summary, rest, note, problem };
}

export function mountReplyCard({ S, h, $, gate, send, pickPart, undo, after, more }) {
  const box = $('#reply');
  box.classList.add('rc');
  const timing = { compactMs: 7000, openMs: 14000 };
  let timer = 0, tick = 0, rid = 0, undoDepth = -1;
  const queue = createActionQueue(gate, { onChange: () => paintChips() });

  const chipEls = () => [...box.querySelectorAll('.chip[data-label]')];
  function paintChips() {
    const k = queue.key;
    for (const c of chipEls()) {
      const queued = c === k;
      c.classList.toggle('queued', queued); c.setAttribute('aria-busy', String(queued));
      c.textContent = queued ? c.dataset.label + ' · waiting for the build…' : c.dataset.label;
    }
  }
  function paintStrip() {
    const st = gate.state();
    for (const s of box.querySelectorAll('.nextstrip')) {
      s.classList.toggle('waiting', st.building);
      let b = s.querySelector('.nsb');
      if (st.building) {
        if (!b) { b = h('span', { class: 'nsb', role: 'status' }); s.insertBefore(b, s.children[1] || null); }
        b.textContent = `building… ${Math.round(st.seconds)} s`;
        b.title = 'Building; your tap will wait';
      } else if (b) b.remove();
    }
  }
  gate.subscribe(() => { paintStrip(); if (!gate.isBuilding()) clearInterval(tick), tick = 0; else if (!tick) tick = setInterval(paintStrip, 1000); });

  // a tap on a NEXT chip while the model is building is queued, not lost
  box.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('.chip[data-label]');
    if (!b || b.dataset.passed || b.dataset.act === 'point' || b.dataset.act === 'smaller' || !gate.isBuilding()) return; // picking and re-designing do not need the finished solid
    e.stopImmediatePropagation(); e.preventDefault();
    queue.queue(b, async () => {
      if (!S.result || !S.result.bodies || !S.result.bodies.length) { show('✕ The build finished with no solid, so there is nothing to analyse yet. Open Layers to see which step failed, or undo.'); return; }
      b.dataset.passed = '1'; try { b.click(); } finally { delete b.dataset.passed; }
    });
  }, true);

  function chip(label, tip, fn, extra = {}) {
    const b = h('button', { class: 'chip', type: 'button', title: tip, 'data-label': label, ...extra }, label);
    b.addEventListener('click', fn); return b;
  }
  // The strip nextStrip() builds is re-arranged into three plain steps; the other chips (airflow, refine in a loop, ...) go behind "details".
  // Returns the element holding the other chips, or null.
  function coachify(strip) {
    if (strip.dataset.coach) return null; strip.dataset.coach = '1';
    const tag = strip.querySelector('.tag'), heat = strip.querySelector('[data-an=thermal]');
    const others = [...strip.querySelectorAll('.chip')].filter((c) => c !== heat);
    if (heat) { heat.dataset.label = 'Heat'; heat.textContent = 'Heat'; }
    const smaller = chip('Make smaller', 'Redesign smaller, thin walls', () => send('Make it as small as it can be: compact, thin walls.'), { 'data-act': 'smaller' });
    const point = chip('Point', 'Tap a part, then say what', () => pickPart(), { 'data-act': 'point' });
    const moreA = chip('More analyses', 'Open the Analysis tab', () => (more ? more() : null), { 'data-act': 'more' });
    const kids = [tag, heat, smaller, point, moreA].filter(Boolean);
    for (const c of others) c.dataset.label = c.textContent;
    strip.replaceChildren(...kids);
    return others.length ? h('div', { class: 'nsmore' }, others) : null;
  }

  function arm(ms) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (box.hidden || box.dataset.problem === '1') return;
      if (matchMedia('(hover:hover)').matches && box.matches(':hover')) return arm(2000); // a mouse resting on the card keeps it; on touch :hover sticks after a tap, so it is ignored
      if (matchMedia('(max-width:899px)').matches && document.body.classList.contains('hasfocus') && box.dataset.undo === '1') { box.hidden = true; closeSheet(); return; } // phone with a spot held: the reply gave the actions' row up while it showed; now they return
      box.classList.remove('open'); box.classList.add('mini'); closeSheet();
      const d = box.querySelector('.rc-det'); if (d) d.setAttribute('aria-expanded', 'false');
    }, ms);
  }
  // a reply is one slim line (src/page-tabs.js); a tap on its words opens it as a bottom sheet, a second tap, the timer or a new reply closes it
  function closeSheet() { if (box.dataset.sheet !== '1') return; box.dataset.sheet = ''; box.dataset.slim = '1'; const b = box.querySelector('.rc-body'); if (b) b.hidden = true; box.classList.remove('open'); const d = box.querySelector('.rc-det'); if (d) d.setAttribute('aria-expanded', 'false'); }
  function toggleSheet() {
    const body = box.querySelector('.rc-body'), det = box.querySelector('.rc-det');
    if (box.dataset.sheet === '1') { closeSheet(); arm(timing.compactMs); return; }
    box.dataset.sheet = '1'; box.dataset.slim = ''; box.classList.remove('mini');
    if (body && det) { body.hidden = false; box.classList.add('open'); det.setAttribute('aria-expanded', 'true'); }
    arm(timing.openMs);
  }
  function show(text, extra, opts) {
    clearTimeout(timer); // a queued next step is not tied to this card: a newer message must not drop it
    rid++; box.dataset.rid = String(rid); // a late note (addNote) belongs to the reply it was made for, not to whichever card is showing then
    box.textContent = ''; box.hidden = !text; box.classList.remove('mini', 'open', 'full');
    box.dataset.passive = text && opts && opts.passive ? '1' : ''; box.dataset.slim = text && !box.dataset.passive ? '1' : ''; box.dataset.sheet = ''; // a hint (first screen, a template loaded): one slim line above the bar, src/hint-row.js
    if (!text) { box.dispatchEvent(new CustomEvent('replyshown')); return; }
    const { summary, rest, note, problem } = splitReply(text);
    box.dataset.problem = problem ? '1' : '';
    const codes = [], acts = [];
    if (extra) {
      if (extra.classList && extra.classList.contains('log')) for (const c of [...extra.children]) (c.tagName === 'CODE' ? codes : acts).push(c);
      else acts.push(extra);
    }
    const hasUndo = acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk')));
    const hasStrip = acts.some((a) => (a.matches && a.matches('.nextstrip')) || (a.querySelector && a.querySelector('.nextstrip')) || (a.matches && a.matches('.chips.starter')));
    const isUndone = /^Undone\.?$/.test(String(text).trim());
    // Every reply that follows a change keeps Undo for it (until something else changes the document), so an analysis reply is not a dead end.
    if (!hasUndo && !isUndone && undo && undoDepth === S.undo.length && S.undo.length && !/^(Thinking|Reading|Switching)/.test(String(text))) {
      acts.push(h('button', { class: 'lnk', type: 'button', onclick: () => { undo(); show('Undone.'); } }, 'Undo'));
    }
    if (hasUndo) undoDepth = S.undo.length;
    // a reply about an edit with no next steps of its own: honest ones (heat again, point at a part, make smaller)
    if (!problem && !hasStrip && !isUndone && after && acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk')))) { const st = after({ text }); if (st) acts.push(st); }
    // a reply that says something failed must not be a dead end: it keeps a next step even though the NEXT row was dropped
    if (problem && !isUndone && !hasStrip) {
      acts.push(chip('Rephrase', 'Rephrase in the prompt', () => { const a = $('#ask'); if (a) { const pb = $('#promptbar'); if (pb) pb.classList.add('open'); a.focus(); } }, { 'data-act': 'retry' }));
      if (pickPart) acts.push(chip('Point', 'Tap a part, then say what', () => pickPart(), { 'data-act': 'point' }));
    }
    const row = acts.length ? h('div', { class: 'rc-acts' }, acts) : null;
    const moreSteps = [];
    if (row) {
      row.querySelectorAll('.nextstrip').forEach((st) => { const m = coachify(st); if (m) moreSteps.push(m); });
      row.querySelectorAll('.chips.starter .chip').forEach((c, i) => { const full = c.textContent; c.dataset.prompt = full; c.title = full; c.textContent = promptLabel(full, i); c.setAttribute('aria-label', full); });
    }
    for (const c of codes) { const full = expandNames(c.textContent); if (full !== c.textContent) c.title = full; } // a long part name is shortened on the surface; the full text stays in a title
    box.dataset.undo = acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk'))) ? '1' : '';
    const nDetails = codes.length + moreSteps.length + (rest ? 1 : 0) + (note ? 1 : 0) + (problem && !rest && !note ? 1 : 0);
    const txt = h('div', { class: 'txt', tabindex: '0', role: 'button', 'aria-label': summary, title: 'Tap to expand or shrink' }, h('span', {}, summary));
    const top = h('div', { class: 'rc-top' }, txt);
    const body = h('div', { class: 'rc-body', hidden: true });
    if (rest) body.append(h('p', { class: 'rc-rest' }, rest));
    if (moreSteps.length) body.append(h('div', { class: 'rc-more' }, h('span', { class: 'tag' }, 'more next steps'), ...moreSteps));
    if (codes.length) body.append(h('div', { class: 'rc-codes' }, codes));
    if (note) body.append(h('p', { class: 'rc-note' }, note));
    if (problem && !rest && !note) body.append(h('p', { class: 'rc-rest' }, 'Nothing was changed. Try the same thing in other words, or point at the part you mean.'));
    if (nDetails) {
      const det = h('button', { class: 'rc-det', type: 'button', 'aria-expanded': 'false', title: 'Show notes and next steps' }, 'details', h('span', { class: 'rc-n' }, String(codes.length || nDetails)));
      det.addEventListener('click', () => { if (box.dataset.slim === '1' || box.dataset.sheet === '1') return toggleSheet(); const on = body.hidden; body.hidden = !on; box.classList.toggle('open', on); det.setAttribute('aria-expanded', String(on)); box.classList.remove('mini'); arm(on ? timing.openMs : timing.compactMs); });
      top.append(det);
    }
    const x = h('button', { class: 'rc-x', type: 'button', 'aria-label': 'Dismiss', title: 'Dismiss' }, '×');
    x.addEventListener('click', () => { box.hidden = true; clearTimeout(timer); });
    if (summary.length > 80) { // a long sentence is wrapped to three lines; past that a clear "more" shows all of it, never a cut-off word
      const more = h('button', { class: 'rc-more-btn', type: 'button', 'aria-expanded': 'false', title: 'Show the whole sentence' }, 'more');
      more.addEventListener('click', () => { const on = !box.classList.contains('full'); box.classList.toggle('full', on); more.textContent = on ? 'less' : 'more'; more.setAttribute('aria-expanded', String(on)); box.classList.remove('mini'); });
      top.append(more);
    }
    top.append(x);
    const toggleMini = () => toggleSheet();
    txt.addEventListener('click', toggleMini);
    txt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleMini(); } });
    box.append(top); if (row) box.append(row); box.append(body);
    paintStrip(); paintChips();
    if (!problem) arm(timing.compactMs);
    box.dispatchEvent(new CustomEvent('replyshown'));
  }
  // while the prompt panel is picking a part, the card must not be in the way; opening the card's notes is the person's choice
  /** A late line for the reply with id `forRid` (default: the one showing); a reply that has since been replaced drops it. It goes behind "details". */
  function note(text, tipEls, forRid) {
    if (!text || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false;
    const line = h('div', { class: 'txt note', 'data-note': 'compact' }, text);
    if (tipEls) line.append(' ', ...tipEls);
    let body = box.querySelector('.rc-body'); if (!body) return false;
    body.prepend(line);
    let det = box.querySelector('.rc-det');
    if (!det) { // no details toggle yet: make one
      const top = box.querySelector('.rc-top'), x = box.querySelector('.rc-x');
      det = h('button', { class: 'rc-det', type: 'button', 'aria-expanded': 'false', title: 'Show notes and next steps' }, 'details', h('span', { class: 'rc-n' }, '0'));
      det.addEventListener('click', () => { if (box.dataset.slim === '1' || box.dataset.sheet === '1') return toggleSheet(); const on = body.hidden; body.hidden = !on; box.classList.toggle('open', on); det.setAttribute('aria-expanded', String(on)); box.classList.remove('mini'); arm(on ? timing.openMs : timing.compactMs); });
      if (top) top.insertBefore(det, x || null);
    }
    const n = det.querySelector('.rc-n'); if (n) n.textContent = String((+n.textContent || 0) + 1);
    return true;
  }
  /** Replace the first line of the reply showing as `forRid` once the result is known ("Designed a fitted enclosure." becomes the measured sentence). */
  function headline(text, forRid) {
    if (!text || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false;
    const txt = box.querySelector('.rc-top .txt'), sp = txt && txt.querySelector('span'); if (!sp) return false;
    sp.textContent = text; txt.setAttribute('aria-label', text); return true;
  }
  /** One more chip on the reply's next-step row (a lever the reply just named), for the reply `forRid`. */
  function addChip(label, tip, fn, extra, forRid) {
    if (box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return null;
    const host = box.querySelector('.nextstrip') || box.querySelector('.rc-acts'); if (!host) return null;
    const c = chip(label, tip, fn, extra); host.append(c); return c;
  }
  return { show, note, headline, addChip, id: () => rid, paintStrip, setDelays(c, o) { timing.compactMs = c; timing.openMs = o; }, gate, queue };
}
