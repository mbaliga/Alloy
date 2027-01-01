// The review card after an import (and "Review this model" / "Sort parts"): one model call in the background when a model is set up, or the local
// rules when it is not (src/import-review.js does the reading; this file is the card). Never blocks the page: the call is cancellable, a new import
// cancels it, and a newer reply is never overwritten. Every suggestion is a typed op: roles are accepted by the person (never applied silently),
// each quick-link tap is one undoable commit through runLocalPlan, and the links were checked with applyOps before they are shown.
import { reviewSummary, reviewRequest, parseReview, rulesReview, sortProposals, validateLinksAsync, validateRoles, assemblyId, modelImports, ROLE_LABEL } from './import-review.js';
import { ROLES } from '../../packages/core/src/device.js';
import { acceptsImages, withImages } from '../../packages/core/src/model-images.js';

const STYLE = `
.rvroles{margin:6px 0;font-size:var(--t-4)}
.rvroles summary{cursor:pointer;font-family:var(--mono);font-size:var(--t-2);letter-spacing:.06em;text-transform:uppercase;color:var(--dim);min-height:32px;display:flex;align-items:center}
.rvrole{display:flex;align-items:center;gap:6px;min-height:40px;flex-wrap:wrap}
.rvrole .nm{flex:1 1 120px;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rvrole .why{flex:1 1 100%;color:var(--dim);font-size:var(--t-2);margin-top:-6px}
.rvrole select{min-height:36px;font-size:var(--t-3)}
.rvrole .chip[disabled]{opacity:.6}
.rvacts{display:flex;gap:8px;margin-top:6px}
@media(max-width:899px),(pointer:coarse){.rvrole select,.rvrole .chip,.rvacts .chip,.rvroles summary{min-height:44px}}
`;
function ensureCss() { if (typeof document === 'undefined' || document.getElementById('review-css')) return; const s = document.createElement('style'); s.id = 'review-css'; s.textContent = STYLE; document.head.append(s); }

/**
 * host: { S, h, say, card(): replyCard, applyOps, commit, runLocalPlan, blip, noModel(), cfg(), reviewOn(), online(), callModel, explain(cfg, e, timedOut),
 *         images(), provName(), encloseModel() }
 */
export function mountReview(host) {
  const { S, h } = host;
  let seq = 0, cur = null;
  const pl = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

  function cancel(silent = false) {
    if (!cur) return false;
    cur.ac.abort(); seq++; cur = null; S.reviewing = false;
    if (!silent) host.say('Review cancelled.');
    return true;
  }
  const chip = (label, tip, fn, extra = {}) => { const b = h('button', { class: 'chip', type: 'button', title: tip || label, ...extra }, label); b.addEventListener('click', fn); return b; };

  /** Start a review. o: { kind: 'review' | 'sort', auto: bool (after an import), importText: the import reply's words, if any, lead: () => chips the import reply led with }. */
  async function start(o = {}) {
    cancel(true);
    const kind = o.kind || 'review', P = S.project, cfg = host.cfg();
    if (!assemblyId(P) && !modelImports(P).length) { host.say('Nothing to review yet: import a model or an assembly first.'); return null; }
    if (kind === 'sort' && !assemblyId(P)) { host.say('Sort parts needs an assembly: Import > PCB assembly.'); return null; }
    const hasModel = !host.noModel() && cfg.provider !== 'rules';
    const wanted = hasModel && (!o.auto || host.reviewOn());
    const offline = wanted && !host.online() && !['local', 'device'].includes(cfg.provider);
    if (!wanted || offline) return showRules(o, offline ? 'offline' : !hasModel ? 'nokey' : 'off');
    const tok = ++seq, ac = new AbortController(); cur = { tok, ac }; S.reviewing = true;
    const status = h('span', { class: 'tag', id: 'review-status', role: 'status' }, kind === 'sort' ? 'Sorting parts…' : 'Reviewing the model…');
    host.say(o.importText || (kind === 'sort' ? 'Sorting the parts with the model…' : 'Reviewing the model…'), h('div', { class: 'chips', id: 'review-wait' }, status, chip('Cancel', 'Stop the review', () => cancel(false), { 'data-act': 'review-cancel' })), o.head && o.importText ? { head: true } : undefined);
    const rid = host.card() && host.card().id();
    let timedOut = false; const timer = setTimeout(() => { timedOut = true; ac.abort(); }, 60000);
    try {
      const bodies = ((S.result && S.result.bodies) || []).filter((b) => !b.ghost && b.bbox).map((b) => ({ name: b.name, size_mm: b.bbox.max.map((v, i) => v - b.bbox.min[i]) }));
      const summary = reviewSummary(P, { bodies }), req = reviewRequest(summary, { sort: kind === 'sort' });
      let imgs = null; if (kind !== 'sort' && acceptsImages(cfg)) { try { imgs = host.images(); } catch (_) { imgs = null; } }
      const text = await host.callModel(cfg, [{ role: 'user', content: withImages(req.text, imgs) }], ac.signal, req.system, { maxTokens: req.maxTokens });
      if (tok !== seq) return null;
      const rv = parseReview(text, S.project, summary, { validate: false });
      const v = await validateLinksAsync(S.project, kind === 'sort' ? [] : rv.links, { signal: ac.signal });
      if (tok !== seq) return null;
      rv.links = v.links; rv.dropped = v.dropped; rv.images = !!(imgs && imgs.length);
      if (kind === 'sort') { rv.links = []; rv.dropped = 0; }
      S.lastReview = rv; cur = null; S.reviewing = false;
      if (host.card() && host.card().id() !== rid) return rv; // the person moved on: a newer reply is not overwritten
      showCard(rv, o);
      return rv;
    } catch (e) {
      if (tok !== seq) return null;
      cur = null; S.reviewing = false;
      if (host.card() && host.card().id() !== rid) return null;
      return showRules(o, 'failed', timedOut ? 'no answer in 60 seconds' : host.explain(cfg, e, false));
    } finally { clearTimeout(timer); }
  }

  async function showRules(o, why, err) {
    const kind = o.kind || 'review', tok = ++seq, ac = new AbortController(); cur = { tok, ac };
    const rid0 = host.card() && host.card().id();
    let rv;
    if (kind === 'sort') rv = { by: 'rules', comparison: '', claims: [], roles: sortProposals(S.project), links: [], dropped: 0 };
    else {
      rv = rulesReview(S.project, { validate: false });
      const v = await validateLinksAsync(S.project, rv.links, { actor: 'user', signal: ac.signal });
      if (tok !== seq) return null;
      rv.links = v.links; rv.dropped = v.dropped;
    }
    cur = null;
    if (o.auto && host.card() && rid0 != null && host.card().id() !== rid0) return rv; // after an import the person already acted: keep their reply
    rv.why = why; rv.err = err || '';
    showCard(rv, o);
    return rv;
  }

  function rolesBlock(rows, sort) {
    ensureCss();
    const n = rows.length, sel = new Map();
    const det = h('details', { class: 'rvroles', id: 'review-roles', ...(sort ? { open: true } : {}) }, h('summary', {}, `${sort ? 'Parts by family' : 'Suggested roles'} (${n})`));
    const accept = (list) => {
      const ops = list.map((r) => ({ ...r.op, role: sel.get(r.family) || r.to })).filter((op) => { const r = list.find((x) => x.family === op.family); return !(r && r.from === op.role); });
      if (!ops.length) { host.say('Nothing to change: those families already have that role.'); return; }
      try {
        const res = host.applyOps(S.project, ops, { actor: 'user' });
        host.commit(res.project); host.blip && host.blip(780); host.renderPanes && host.renderPanes();
        for (const r of list) { const b = det.querySelector(`[data-accept="${CSS.escape(r.family)}"]`); if (b) { b.textContent = 'Accepted'; b.disabled = true; } r.from = sel.get(r.family) || r.to; }
        const warn = res.log.filter((l) => /^!/.test(l)).map((l) => l.slice(2));
        if (warn.length && host.card()) host.card().note(warn[0] + '.');
      } catch (e) { host.say('✕ ' + String(e.message || e)); }
    };
    for (const r of rows) {
      const s = h('select', { 'aria-label': `Role of ${r.label}`, onchange: (e) => sel.set(r.family, e.target.value) }, ROLES.map((q) => h('option', { value: q, ...(q === r.to ? { selected: true } : {}) }, ROLE_LABEL[q])));
      det.append(h('div', { class: 'rvrole', 'data-family': r.family }, h('span', { class: 'nm', title: r.label }, `${r.count > 1 ? r.count + ' × ' : ''}${r.label}`), h('span', { class: 'tag' }, (ROLE_LABEL[r.from] || r.from) + ' →'), s,
        h('button', { class: 'chip', type: 'button', 'data-accept': r.family, title: 'Set this role', onclick: () => accept([r]) }, r.from === r.to ? 'Keep' : 'Accept'),
        r.why ? h('span', { class: 'why' }, r.why) : null));
    }
    if (n > 1) det.append(h('div', { class: 'rvacts' }, h('button', { class: 'chip', type: 'button', id: 'review-accept-all', title: 'Set every role listed', onclick: () => accept(rows.filter((r) => (sel.get(r.family) || r.to) !== r.from)) }, 'Accept all')));
    return det;
  }

  function showCard(rv, o) {
    const kind = o.kind || 'review', isImport = !!o.importText && kind === 'review', card = host.card();
    const changes = rv.roles.filter((r) => r.from !== r.to).length;
    const head = kind === 'sort' ? (rv.by === 'model' ? `The model suggests ${pl(changes, 'role change')}.` : `Sorted by rules: ${pl(changes, 'role change')} suggested.`)
      : isImport && (rv.by === 'rules' || !rv.comparison) ? o.importText : rv.comparison || (rv.by === 'model' ? 'Reviewed the model.' : 'Read the model by rules.'); // the model's comparison leads its card; the rules' card keeps the import's words
    const links = rv.links.map((l) => chip(l.label, l.tip || l.label, () => host.runLocalPlan({ ops: l.ops, run: l.run, understood: true, say: `${l.label}.` }), { 'data-act': l.act, 'data-link': '1' }));
    const extra = [];
    const lead = isImport && typeof o.lead === 'function' ? o.lead() : []; // the import's own invite (Design an enclosure) stays first on the card that replaces its reply
    if (!assemblyId(S.project) && modelImports(S.project).length) extra.push(chip('Enclose it', 'Read as assembly, then design', () => host.encloseModel(), { 'data-act': 'enclose-model' }));
    if (kind !== 'sort' && assemblyId(S.project)) extra.push(chip('Sort parts', 'Role per family', () => start({ kind: 'sort' }), { 'data-act': 'sort-parts' }));
    if (rv.by === 'rules' && !host.noModel()) extra.push(chip('Review this model', 'One call to your model', () => start({ kind: 'review' }), { 'data-act': 'review' }));
    host.say(head, h('div', { class: 'chips', id: isImport && rv.by === 'rules' ? 'import-chips' : 'review-links', 'data-review': rv.by }, ...lead, ...links, ...extra), o.head && head === o.importText ? { head: true } : undefined); // the import's headline (solids, board) reads whole
    const rid = card && card.id(); if (!card) return;
    // details, last first (each note goes on top)
    const foot = rv.by === 'rules'
      ? (rv.why === 'offline' ? 'Offline: no model call was made. Read by rules.' : rv.why === 'off' ? 'AI review of new imports is off in Settings. Read by rules.' : rv.why === 'failed' ? `The model call failed (${rv.err}). Read by rules.` : 'Read by rules; add a model in Settings for a fuller review.')
      : `Reviewed by ${host.provName()}: a numbers summary${rv.images ? ' and small images' : ''} was sent, no geometry.`;
    card.note(foot, null, rid);
    if (rv.dropped) card.note(`${pl(rv.dropped, 'suggested quick-link')} dropped: ${rv.dropped === 1 ? 'it' : 'they'} failed the check.`, null, rid);
    if (rv.rolesDropped) card.note(`${pl(rv.rolesDropped, 'role suggestion')} dropped: not a family or not a change.`, null, rid);
    if (rv.roles.length) card.addBody(rolesBlock(rv.roles, kind === 'sort'), rid);
    for (const c of [...rv.claims].reverse()) card.note(`${c.text} (from ${c.numbers.join(', ')})`, null, rid);
    if (isImport && rv.comparison && head !== rv.comparison) card.note(rv.comparison, null, rid);
    else if (isImport && head !== o.importText) card.note(o.importText, null, rid);
    if (kind === 'sort' && rv.roles.length) card.openDetails && card.openDetails();
  }

  /** Accept every role the last review suggested (for tests and the keyboard): the same op the rows run. */
  function acceptAll() { const rv = S.lastReview; if (!rv || !rv.roles.length) return null; const ok = validateRoles(S.project, rv.roles.map((r) => ({ family: r.family, role: r.to })), { actor: 'user' }); return ok.roles.length ? host.applyOps(S.project, ok.roles.map((r) => r.op), { actor: 'user' }) : null; }

  return { start, cancel, busy: () => !!cur, acceptAll };
}
