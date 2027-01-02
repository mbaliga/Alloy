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
import { isLast, stepMark, undoLink } from './undo-link.js';
import { createActionQueue } from './build-gate.js';
import { promptLabel, expandNames, partsInWords } from '../../packages/core/src/labels.js';

const NOTE_RE = /\s*\(\s*Read by rules: no AI model was used\.?\s*\)\s*$/i;
const LEAD_RE = /^(?:Nothing (?:was )?changed|No change)\.\s+(?=\S)/, MISSED = /^(?:Not (?:used: "|done: )|It replaces the earlier |Replaced: |Check "[^"]+": |It has \d+ screws?, not \d)/;
// what was asked and is not so, or what the change broke: it stands on the card beside what was done, and the card does not fold away
const WRONG = /^(?:Fit check: |The (?:case|box|walls?|corners?|top corners|bottom corners|lid|floor|board) stays? |The parts (?:need|set) |It was not made |It got no |The body was not |Vents were not placed |The cap has no screws now|No screw fits )|, too deep to plug in\b|\bis the most I allow\b/;
const PROBLEM_RE = /^\s*[✕⚠]|\b(fails?|failed|could not|cannot|can't|couldn't|error|refused|nothing to do|found nothing)\b/i;

/** A line of the log as a note: part names in words, a full stop at the end. */
export const asNote = (line) => partsInWords(line).trim().replace(/([^.!?:…])$/, '$1.');
const sentenceEnd = (t) => t.search(/[.!?]["”]?(\s|$)/); // up to the first . ! ? followed by a space, so 1.2 mm and 0.45 stay whole
const endOf = (t, i) => i + (/["”]/.test(t[i + 1] || '') ? 2 : 1);
/**
 * Split a reply into what stands on the card, the rest, and the "no AI used" note. Pure, tested headless. outcome: 'done' | 'answer' | 'refused' | 'failed' when the caller knows it; without it
 * the words decide. wrong: a piece of the text that says what the change broke. A refusal leads with its reason and the way to do it, never with "Nothing changed", and `unused` is the wish that was dropped from a request that was done.
 */
export function splitReply(text, max = 260, outcome = '', wrong = '') {
  let t = partsInWords(text).replace(/\s+/g, ' ').trim(); wrong = partsInWords(wrong);
  let note = '', unused = '', nothing = false;
  const tail = wrong && t.endsWith(wrong) && t.slice(0, -wrong.length).match(NOTE_RE); if (tail) t = `${t.slice(0, tail.index)} ${wrong}${tail[0]}`; // the verdict was added behind the note
  const m = t.match(NOTE_RE); if (m) { note = 'Read by rules: no AI model was used.'; t = t.slice(0, m.index).trim(); }
  // a failure ("✕ …") said after a lead-in ("Read <file> as an assembly …. ✕ The new body does not contain …") leads the card: the headline is never the neutral part
  const fx = t.search(/(^|\s)✕\s/);
  if (fx > 0) t = (t.slice(fx).trim() + ' ' + t.slice(0, fx).trim()).trim();
  const lead = LEAD_RE.exec(t); if (lead) { t = t.slice(lead[0].length); nothing = true; }
  let warn = false; const problem = () => warn || (outcome ? outcome === 'refused' || outcome === 'failed' || /^✕/.test(t) : PROBLEM_RE.test(t)), refused = nothing || outcome === 'refused';
  if (!refused && wrong && t.includes(wrong)) { t = t.replace(wrong, ' ').replace(/\s+/g, ' ').trim(); unused = wrong.replace(/ Undo, or ask for less\.$/, ''); warn = true; }
  if (!refused && outcome !== 'answer') for (let from = 0, k = 0; k < 4;) { // one sentence after another, the first stays where it is; a question brings its answer with it
    const end = (i) => { const n = sentenceEnd(t.slice(i)); return n < 0 ? t.length : i + endOf(t.slice(i), n); }, at = from ? from : end(0) + 1; if (at >= t.length) break;
    let to = end(at); const s = t.slice(at, to), bad = WRONG.test(s); if (!bad && !MISSED.test(s)) { from = to + 1; continue; }
    if (/\?["”]?$/.test(s) && to < t.length) to = end(to + 1); k++; warn = warn || bad && !!outcome;
    unused = `${unused} ${t.slice(at, to).replace(/^(Not used: [^:]*): .*$/, '$1.')}`.trim(); t = `${t.slice(0, at)}${t.slice(to)}`.replace(/\s+/g, ' ').trim(); from = at;
  }
  const cut = sentenceEnd(t), endAt = (i) => endOf(t, i);
  let at = cut >= 0 ? endAt(cut) : t.length;
  for (let n; refused && at < t.length && (n = sentenceEnd(t.slice(at + 1))) >= 0 && endAt(at + 1 + n) <= 200;) at = endAt(at + 1 + n); // the reason and the way to do it: as many whole sentences as the card holds
  let summary = t.slice(0, at), rest = t.slice(at).trim();
  if (summary.length > 60 && !refused) { // a long first sentence: the parenthesis (the settings) moves to the details
    const pm = summary.match(/^(.{12,}?)\s*\(([^)]*)\)\s*([.!?])?$/);
    if (pm) { summary = pm[1] + (pm[3] || '.'); rest = (pm[2][0].toUpperCase() + pm[2].slice(1) + '. ' + rest).trim(); }
  }
  if (summary.length > max) {
    const w = summary.slice(0, max - 1).replace(/\s+\S*$/, '');
    rest = (summary.slice(w.length).trim() + ' ' + rest).trim(); summary = w + '…';
  }
  return { summary, rest, note, problem: problem(), unused, refused, warn };
}

export function mountReplyCard({ S, h, $, gate, send, pickPart, undo, after, more }) {
  const box = $('#reply');
  // a slim reply whose one-tap chips do not fit its one row on a window 600 px or wider (a phone keeps one slim line that scrolls sideways, and gives Undo and the next steps a line of their own): the chips get a line of their own, so none is cut
  // A reply that carries next steps gets their line at once (late chips and the measured headline arrive seconds later: Q4, a pointer resting on a chip must
  // still hit it), and a reply's line, once given, is kept until the next reply, so nothing that is shown re-lays the row under the pointer.
  const fitChips = () => {
    if (box.dataset.wrapRid !== box.dataset.rid) box.classList.remove('wrap2');
    if (!box.hidden && box.dataset.slim === '1' && box.dataset.head === '1') { box.classList.add('wrap2'); box.dataset.wrapRid = box.dataset.rid; return; } // a headline that must read whole (an import: solids and board) keeps its own line on any width, the chips the line under it
    // a passive hint (the example's "Describe the enclosure you want, or tap one" and its prompts) stays ONE slim row on every width: from 600 px its words
    // are one short line (ellipsis) and the no-key note is its short chip (src/page-tabs.js), so the three prompts show whole at rest (r19 dry0: at 1440 px all
    // three were cut and hidden) and the row still ends below the middle of the view
    if (!box.hidden && box.dataset.passive === '1') { box.classList.remove('wrap2'); return; }
    if (box.hidden || box.dataset.slim !== '1' || innerWidth < 600) { box.classList.remove('wrap2'); return; }
    const a = box.querySelector('.rc-acts'); if (a && (a.querySelector('.nextstrip') || a.scrollWidth > a.clientWidth + 1)) { box.classList.add('wrap2'); box.dataset.wrapRid = box.dataset.rid; }
  };
  // A phone has room for ONE 44 px row between the middle of the view (it ends at 75 % of the height) and the prompt row: a reply with next steps
  // puts its words at the start of the sideways-scrolling chip row (DETAILS and the x keep their own slots at the end), never on a line of their own above it.
  // The opened sheet and a wider window keep the words in the top row.
  const placeTxt = () => {
    const txt = box.querySelector('.txt:not(.note)'), top = box.querySelector('.rc-top'), acts = box.querySelector('.rc-acts');
    if (!txt || !top) return;
    const one = innerWidth < 600 && box.dataset.slim === '1' && box.dataset.head !== '1' && box.dataset.tell !== '1' && !!acts && !!acts.querySelector('.nextstrip, .chip, .lnk, .tag'); // any reply with a button row (a review's status and Cancel too): one row, DETAILS and the x never over a chip
    box.classList.toggle('one', one);
    if (one && txt.parentElement !== acts) acts.prepend(txt);
    else if (!one && txt.parentElement !== top) top.prepend(txt);
  };
  // The slim row scrolls sideways; at rest only WHOLE chips show (r17 dry1: "Sli" of Slimmer, "Design an er" and "Co" were cut against the DETAILS slot or the x).
  // A chip that runs past either edge of the scrolling slot is hidden (it keeps its place, so a swipe brings it in whole); while the row moves every chip shows.
  let cutTimer = 0;
  // the "building… N s" badge is a status, not a chip: it is never hidden (a phone showed no build cue at all while it was marked cut)
  const unitsOf = (a) => [...a.children].flatMap((c) => (c.matches('.chips,.nextstrip') ? [...c.children] : [c])).filter((u) => !u.matches('.txt,.nsb,[role=status]'));
  const markCut = () => {
    const a = box.querySelector('.rc-acts'); if (!a) return;
    const on = !box.hidden && (box.dataset.slim === '1' || box.dataset.passive === '1') && box.dataset.sheet !== '1' && a.scrollWidth > a.clientWidth + 1;
    const ar = a.getBoundingClientRect();
    for (const u of unitsOf(a)) { const r = u.getBoundingClientRect(); u.classList.toggle('rc-cut', on && r.width > 0 && r.width <= ar.width && (r.left < ar.left - 0.5 || r.right > ar.right + 0.5)); }
  };
  const cutSoon = () => { cancelAnimationFrame(cutTimer); cutTimer = requestAnimationFrame(markCut); };
  // a tap on a hidden (cut) chip: if the row has since moved it in whole, it acts; otherwise the row brings it in and the tap does nothing else.
  // Only a person's own tap: a queued tap replayed when the build lands (dataset.passed) or any other programmatic click always acts, wherever the chip sits by then
  // (the chip's label shrinks from "… · waiting for the build…" back to its name, which moves it, so the replay used to be swallowed and Heat never opened)
  box.addEventListener('click', (e) => {
    const u = e.target.closest && e.target.closest('.rc-cut'); if (!u) return;
    if (!e.isTrusted || u.dataset.passed) { u.classList.remove('rc-cut'); return; }
    const a = box.querySelector('.rc-acts'), ar = a.getBoundingClientRect(), r = u.getBoundingClientRect();
    if (r.left >= ar.left - 0.5 && r.right <= ar.right + 0.5) { u.classList.remove('rc-cut'); return; }
    e.preventDefault(); e.stopImmediatePropagation(); u.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' });
  }, true);
  box.addEventListener('scroll', (e) => { if (!e.target.classList || !e.target.classList.contains('rc-acts')) return; for (const u of e.target.querySelectorAll('.rc-cut')) u.classList.remove('rc-cut'); clearTimeout(box._cutRest); box._cutRest = setTimeout(markCut, 140); }, true);
  box.addEventListener('replyshown', () => requestAnimationFrame(() => { fitChips(); cutSoon(); })); addEventListener('resize', () => requestAnimationFrame(() => { placeTxt(); fitChips(); cutSoon(); }));
  if (typeof MutationObserver === 'function') new MutationObserver(() => requestAnimationFrame(() => { fitChips(); cutSoon(); })).observe(box, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'data-slim', 'data-passive', 'data-sheet'] });
  if (typeof ResizeObserver === 'function') new ResizeObserver(cutSoon).observe(box);
  box.classList.add('rc');
  const timing = { compactMs: 7000 }; // a card that is fine settles to one line; one that is opened, or that says what could not be done, stays
  let timer = 0, tick = 0, rid = 0, undoMark = null;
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
    const st = gate.state(), strips = [...box.querySelectorAll('.nextstrip')], phone = innerWidth < 600;
    let b = box.querySelector('.nsb');
    if (!st.building || !strips.length) { if (b) b.remove(); for (const s of strips) s.classList.remove('waiting'); return; }
    for (const s of strips) s.classList.add('waiting');
    if (!b) b = h('span', { class: 'nsb', role: 'status' });
    // the badge goes after the chips from 600 px (Q4): when the build lands it is removed, and nothing before it moves under a resting pointer.
    // A phone gives it a slot of its own in the reply row, before DETAILS (r18 dry1: inside the sideways-scrolling chips it was cut to "bu" behind DETAILS)
    if (phone) { const top = box.querySelector('.rc-top'), det = top && top.querySelector('.rc-det, .rc-x'); if (top && b.parentElement !== top) top.insertBefore(b, det || null); }
    else if (b.parentElement !== strips[0]) strips[0].append(b);
    b.textContent = `Building… ${Math.round(st.seconds)} s`;
    b.title = 'Building; your tap will wait';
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
      if (matchMedia('(max-width:899px)').matches && document.body.classList.contains('hasfocus')) { box.hidden = true; closeSheet(); return; } // phone with a spot held: the reply took the actions' row while it showed (any reply, so the stack never rises into the middle); now they return
      box.classList.remove('open'); box.classList.add('mini'); closeSheet();
      const d = box.querySelector('.rc-det'); if (d) d.setAttribute('aria-expanded', 'false');
    }, ms);
  }
  // a reply is one slim line (src/page-tabs.js); a tap on its words opens it as a bottom sheet, a second tap, the timer or a new reply closes it
  function closeSheet() { if (box.dataset.sheet !== '1') return; box.dataset.sheet = ''; box.dataset.slim = '1'; const b = box.querySelector('.rc-body'); if (b) b.hidden = true; box.classList.remove('open'); const d = box.querySelector('.rc-det'); if (d) d.setAttribute('aria-expanded', 'false'); placeTxt(); }
  function toggleSheet() {
    const body = box.querySelector('.rc-body'), det = box.querySelector('.rc-det');
    if (box.dataset.sheet === '1') { closeSheet(); arm(timing.compactMs); return; }
    box.dataset.sheet = '1'; box.dataset.slim = ''; box.classList.remove('mini'); placeTxt();
    if (body && det) { body.hidden = false; box.classList.add('open'); det.setAttribute('aria-expanded', 'true'); }
    clearTimeout(timer); // opened by the person: it stays until they close it
  }
  function flipBody(det, body) { if (box.dataset.slim === '1' || box.dataset.sheet === '1') return toggleSheet(); const on = body.hidden; body.hidden = !on; box.classList.toggle('open', on); det.setAttribute('aria-expanded', String(on)); box.classList.remove('mini'); if (on) clearTimeout(timer); else arm(timing.compactMs); }
  function show(text, extra, opts) {
    clearTimeout(timer); // a queued next step is not tied to this card: a newer message must not drop it
    rid++; box.dataset.rid = String(rid); // a late note (addNote) belongs to the reply it was made for, not to whichever card is showing then
    box.textContent = ''; box.hidden = !text; box.classList.remove('mini', 'open', 'full');
    box.dataset.yield = ''; // a new reply takes the bottom row back from the selection bar
    box.dataset.head = text && opts && opts.head ? '1' : '';
    box.dataset.passive = text && opts && opts.passive ? '1' : ''; box.dataset.slim = text && !box.dataset.passive ? '1' : ''; box.dataset.sheet = ''; // a hint (first screen, a template loaded): one slim line above the bar, src/hint-row.js
    if (!text) { box.dispatchEvent(new CustomEvent('replyshown')); return; }
    const { summary, rest, note, problem, unused, refused, warn } = splitReply(text, 260, (opts && opts.outcome) || '', (opts && opts.wrong) || '');
    box.dataset.problem = problem ? '1' : ''; box.dataset.tell = problem && refused ? '1' : '';
    const live = document.getElementById('reply-live'); if (live) live.textContent = [summary, unused, problem && note].filter(Boolean).join(' '); // the card itself holds buttons, so a screen reader hears its sentence from here
    const codes = [], acts = [];
    if (extra) {
      if (extra.classList && extra.classList.contains('log')) for (const c of [...extra.children]) (c.tagName === 'CODE' ? codes : acts).push(c);
      else acts.push(extra);
    }
    const hasUndo = acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk')));
    const hasStrip = acts.some((a) => (a.matches && a.matches('.nextstrip')) || (a.querySelector && a.querySelector('.nextstrip')) || (a.matches && a.matches('.chips.starter')));
    const isUndone = /^Undone\.?$/.test(String(text).trim());
    // Every reply that follows a change keeps Undo for it (until something else changes the document), so an analysis reply is not a dead end.
    if (!hasUndo && !isUndone && undo && isLast(S, undoMark) && !/^(Thinking|Working|Reading|Switching)/.test(String(text))) {
      acts.push(undoLink({ h, S, undo, say: show }, undoMark));
    }
    if (hasUndo) undoMark = (acts.find((a) => a.mark) || {}).mark || stepMark(S);
    // a reply about an edit with no next steps of its own: honest ones (heat again, point at a part, make smaller)
    if (!problem && !hasStrip && !isUndone && after && acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk')))) { const st = after({ text }); if (st) acts.push(st); }
    // a reply that says something failed must not be a dead end: it keeps a next step even though the NEXT row was dropped
    if (problem && !warn && !isUndone && !hasStrip && !(opts && opts.own)) {
      acts.push(chip('Rephrase', 'Rephrase in the prompt', () => { const a = $('#ask'); if (a) { const pb = $('#promptbar'); if (pb) pb.classList.add('open'); a.focus(); } }, { 'data-act': 'retry' }));
      if (pickPart) acts.push(chip('Point', 'Tap a part, then say what', () => pickPart(), { 'data-act': 'point' }));
    }
    const row = acts.length ? h('div', { class: 'rc-acts' }, acts) : null;
    const moreSteps = [];
    if (row) {
      row.querySelectorAll('.nextstrip').forEach((st) => { const m = coachify(st); if (m) moreSteps.push(m); });
      row.querySelectorAll('.chips.starter .chip').forEach((c, i) => { const full = c.textContent; c.dataset.prompt = full; c.title = full; c.textContent = promptLabel(full, i); c.setAttribute('aria-label', full); });
    }
    for (const c of codes) { const said = c.textContent, full = expandNames(said); c.textContent = asNote(said); if (full !== said) c.title = full; } // a long part name is shortened on the surface; the full text stays in a title
    box.dataset.undo = acts.some((a) => (a.matches && a.matches('.lnk')) || (a.querySelector && a.querySelector('.lnk'))) ? '1' : '';
    const nDetails = codes.length + moreSteps.length + (rest ? 1 : 0) + (note ? 1 : 0) + (problem && !refused && !rest && !note ? 1 : 0);
    const txt = h('div', { class: 'txt', tabindex: '0', role: 'button', 'aria-label': unused ? `${summary} ${unused}` : summary, title: 'Tap to expand or shrink' }, h('span', {}, summary));
    const top = h('div', { class: 'rc-top' }, txt);
    const body = h('div', { class: 'rc-body', hidden: true });
    if (rest) body.append(h('p', { class: 'rc-rest' }, rest));
    if (moreSteps.length) body.append(h('div', { class: 'rc-more' }, ...moreSteps));
    if (codes.length) body.append(h('div', { class: 'rc-codes' }, codes));
    if (note) body.append(h('p', { class: 'rc-note' }, note));
    if (problem && !refused && !rest && !note) body.append(h('p', { class: 'rc-rest' }, 'Nothing was changed. Try the same thing in other words, or point at the part you mean.'));
    if (nDetails) {
      const det = h('button', { class: 'rc-det', type: 'button', 'aria-expanded': 'false', title: 'Show notes and next steps' }, 'Details', h('span', { class: 'rc-n' }, String(codes.length || nDetails)));
      det.addEventListener('click', () => flipBody(det, body));
      top.append(det);
    }
    const x = h('button', { class: 'rc-x', type: 'button', 'aria-label': 'Dismiss', title: 'Dismiss' }, '×');
    x.addEventListener('click', () => { box.hidden = true; clearTimeout(timer); });
    if (summary.length > 80 && box.dataset.tell !== '1') { // a long sentence is wrapped to three lines; past that a clear "more" shows all of it, never a cut-off word
      const more = h('button', { class: 'rc-more-btn', type: 'button', 'aria-expanded': 'false', title: 'Show the whole sentence' }, 'More');
      more.addEventListener('click', () => { const on = !box.classList.contains('full'); box.classList.toggle('full', on); more.textContent = on ? 'Less' : 'More'; more.setAttribute('aria-expanded', String(on)); box.classList.remove('mini'); });
      top.append(more);
    }
    top.append(x);
    const toggleMini = () => toggleSheet();
    txt.addEventListener('click', toggleMini);
    txt.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleMini(); } });
    box.append(top); if (row) box.append(row); if (unused) box.append(h('div', { class: 'rc-miss' }, unused)); box.append(body); placeTxt();
    paintStrip(); paintChips();
    if (!problem) arm(timing.compactMs);
    box.dispatchEvent(new CustomEvent('replyshown'));
  }
  // while the prompt panel is picking a part, the card must not be in the way; opening the card's notes is the person's choice
  /** A late line for the reply with id `forRid` (default: the one showing); a reply that has since been replaced drops it. It goes behind "details". */
  function note(text, tipEls, forRid) {
    if (!text || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false;
    const line = h('div', { class: 'txt note', 'data-note': 'compact' }, tipEls ? partsInWords(text) : asNote(text));
    if (tipEls) line.append(' ', ...tipEls);
    let body = box.querySelector('.rc-body'); if (!body) return false;
    body.prepend(line);
    let det = box.querySelector('.rc-det');
    if (!det) { // no details toggle yet: make one
      const top = box.querySelector('.rc-top'), x = box.querySelector('.rc-x');
      det = h('button', { class: 'rc-det', type: 'button', 'aria-expanded': 'false', title: 'Show notes and next steps' }, 'Details', h('span', { class: 'rc-n' }, '0'));
      det.addEventListener('click', () => flipBody(det, body));
      if (top) top.insertBefore(det, x || null);
    }
    const n = det.querySelector('.rc-n'); if (n) n.textContent = String((+n.textContent || 0) + 1);
    return true;
  }
  /** A block (a list, a form) behind "details" of the reply `forRid`, after the notes; counted like a note. */
  function addBody(el, forRid) {
    if (!el || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false;
    if (!note(' ', null, forRid)) return false; // makes the details toggle and counts it; the blank line is replaced by the block
    const body = box.querySelector('.rc-body'), blank = body && body.querySelector('[data-note=compact]');
    if (blank && blank.textContent.trim() === '') blank.replaceWith(el); else if (body) body.append(el);
    return true;
  }
  /** Open the details of the reply showing (a review card wants its lists seen). */
  function openDetails() { if (innerWidth < 900) return; /* under 900 px the opened card lies over the model: only the person opens it (a tap on the words or DETAILS) */ const det = box.querySelector('.rc-det'), body = box.querySelector('.rc-body'); if (!det || !body || box.hidden) return; if (box.dataset.slim === '1') { toggleSheet(); return; } body.hidden = false; box.classList.add('open'); box.classList.remove('mini'); det.setAttribute('aria-expanded', 'true'); clearTimeout(timer); }
  /** Replace the first line of the reply showing as `forRid` once the result is known ("Designed a fitted enclosure." becomes the measured sentence). */
  function headline(text, forRid) {
    if (!text || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false; text = partsInWords(text);
    const txt = box.querySelector('.txt:not(.note)'), sp = txt && txt.querySelector('span'); if (!sp) return false;
    sp.textContent = text; txt.setAttribute('aria-label', text);
    if (box.dataset.problem !== '1') { box.dataset.yield = ''; if (box.classList.contains('mini')) { box.classList.remove('mini'); arm(timing.compactMs); } } // the measured sentence is news: it shows again and takes the row back from the selection bar
    return true;
  }
  /** What the finished design does not do as asked, on its own line of the reply `forRid`, which then stays open. */
  function miss(text, forRid) {
    if (!text || box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return false;
    text = partsInWords(text); let m = box.querySelector('.rc-miss'); if (!m) { m = h('div', { class: 'rc-miss' }); box.insertBefore(m, box.querySelector('.rc-body')); }
    if (!m.textContent.includes(text)) m.textContent = `${m.textContent} ${text}`.trim(); box.dataset.problem = '1'; box.classList.remove('mini'); clearTimeout(timer);
    const live = document.getElementById('reply-live'); if (live) live.textContent = `${(box.querySelector('.txt span') || {}).textContent || ''} ${m.textContent}`.trim();
    return true;
  }
  /** One more chip on the reply's next-step row (a lever the reply just named), for the reply `forRid`. */
  function addChip(label, tip, fn, extra, forRid, first) {
    if (box.hidden || (forRid != null && String(forRid) !== box.dataset.rid)) return null;
    const host = box.querySelector('.nextstrip') || box.querySelector('.rc-acts'); if (!host) return null;
    // a lever named late goes first on a phone (its row scrolls sideways and is tapped, not hovered); from 600 px it goes last, so the chips already shown keep their place
    const c = chip(label, tip, fn, extra);
    if (first && innerWidth < 600) host.prepend(c);
    else if (first) { const prev = host.querySelector('[data-late-first]'); if (prev) host.insertBefore(c, prev); else host.append(c); c.dataset.lateFirst = '1'; } // in the same order as on a phone, after the chips shown
    else host.append(c);
    return c;
  }
  /** A newer selection takes the reply's place (the selection bar and the reply share one row): the reply settles and yields the row until a new reply or its measured sentence. Its own timer only settles it; it keeps the row. */
  function settle() { if (box.hidden || box.dataset.passive === '1') return; box.dataset.yield = '1'; clearTimeout(timer); closeSheet(); box.classList.remove('open'); box.classList.add('mini'); const d = box.querySelector('.rc-det'); if (d) d.setAttribute('aria-expanded', 'false'); }
  return { show, note, miss, addBody, settle, openDetails, headline, addChip, id: () => rid, paintStrip, setDelays(c) { timing.compactMs = c; }, gate, queue };
}
