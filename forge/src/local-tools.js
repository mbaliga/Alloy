// Plain-sentence entry to the F8 modelling tools for the no-model rules planner (local-prompt.js): "sketch a 40 by 20 rectangle and
// extrude it 10 mm", "round the top edges 2 mm", "hollow it 2 mm open top", "subtract Hole from Body", "mirror it across x".
// It returns typed ops (the same ones the copilot writes) or null when the words are not about these tools. It never invents geometry
// it was not told: a missing size takes the default said in the reply.
const NUM = '(\\d+(?:\\.\\d+)?)';
const n1 = (t, re) => { const m = t.match(re); return m ? parseFloat(m[1]) : null; };
const SIDES = { triangle: 3, square: 4, pentagon: 5, hexagon: 6, heptagon: 7, octagon: 8, nonagon: 9, decagon: 10 };

function bodyNames(P) { return [...new Set(P.features.filter((f) => f.op !== 'ref' && f.body && f.body !== '*').map((f) => f.body))]; }
function findBody(P, t, word) {
  const names = bodyNames(P), w = String(word || '').toLowerCase();
  return names.find((n) => n.toLowerCase() === w) || names.find((n) => w && n.toLowerCase().includes(w)) || null;
}
function uniq(P, taken, base) { const all = new Set([...P.features.map((f) => f.name), ...taken]); if (!all.has(base)) return base; for (let i = 2; ; i++) if (!all.has(`${base} ${i}`)) return `${base} ${i}`; }

/** planTools(text, project) -> { ops, say } | null */
export function planTools(text, project) {
  const t = String(text || '').toLowerCase();
  const P = project || { features: [], settings: {} };
  const verbs = /\b(sketch|draw|extrude|revolve|lathe|loft|sweep|fillet|chamfer|bevel|hollow|combine|union|merge|subtract|intersect|mirror|array|align|stack)\b|\b(round|rounded)\b.*\b(edges?|corners?)\b|\bshell out\b/;
  if (!verbs.test(t)) return null;
  const ops = [], said = [], taken = [];
  const mm = n1(t, new RegExp(NUM + '\\s*mm'));
  const sketches = () => [...P.features, ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature)].filter((f) => f.type === 'sketch');
  const isOpen = (s) => ['points', 'spline'].includes(s.shape) && s.closed === 'open';
  const lastClosed = () => sketches().filter((s) => !isOpen(s)).pop();
  const lastOpen = () => sketches().filter(isOpen).pop();
  const bodies = () => [...new Set([...bodyNames(P), ...ops.filter((o) => o.op === 'add_feature').map((o) => o.feature.body).filter((b) => b && b !== 'Sketches' && b !== '*')])];
  const target = (word) => findBody(P, t, word) || bodies().slice(-1)[0] || 'Body';
  const needBrep = () => { if (P.settings?.kernel !== 'occt' && !ops.some((o) => o.op === 'set_setting')) { ops.unshift({ op: 'set_setting', key: 'kernel', value: 'occt' }); said.push('switched to the B-rep kernel (needed for this)'); } };

  // sketch ("sketch a 40 by 20 rectangle", "draw a circle 25 mm", "hexagon 30 mm")
  const shp = t.match(/\b(rounded rect(?:angle)?|rect(?:angle)?|square|circle|ellipse|slot|triangle|pentagon|hexagon|heptagon|octagon|nonagon|decagon|polygon)\b/);
  if (/\b(sketch|draw)\b/.test(t) && shp) {
    const kind = shp[1], by = t.match(new RegExp(NUM + '\\s*(?:x|by|×)\\s*' + NUM)), r = n1(t, new RegExp('radius\\s*' + NUM)), d = n1(t, new RegExp('(?:diameter|dia)\\s*' + NUM)) ?? mm;
    const plane = /\b(front|xz)\b/.test(t) ? 'xz' : /\b(side|right|yz)\b/.test(t) ? 'yz' : 'xy';
    const f = { type: 'sketch', name: uniq(P, taken, 'Sketch'), plane };
    if (/rounded/.test(kind)) { f.shape = 'rounded_rect'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); f.r = String(n1(t, new RegExp('(?:corner|round(?:ed)?|r)\\s*' + NUM)) ?? 3); }
    else if (/^(rect|square)/.test(kind)) { f.shape = 'rect'; const w = by ? +by[1] : d ?? 40; f.w = String(w); f.h = String(kind === 'square' ? w : by ? +by[2] : w / 2); }
    else if (kind === 'circle') { f.shape = 'circle'; f.w = String(r != null ? r * 2 : d ?? 20); }
    else if (kind === 'ellipse') { f.shape = 'ellipse'; f.w = String(by ? by[1] : d ?? 40); f.h = String(by ? by[2] : (d ?? 40) / 2); }
    else if (kind === 'slot') { f.shape = 'slot'; f.w = String(by ? by[1] : d ?? 30); f.h = String(by ? by[2] : 8); }
    else { f.shape = 'polygon'; f.n = String(SIDES[kind] || n1(t, new RegExp(NUM + '[- ]?(?:sides|gon)')) || 6); f.w = String(d ?? 30); }
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
    said.push(`sketched a ${f.shape.replace('_', ' ')} on ${plane}`);
  }

  // extrude
  if (/\bextrude\b/.test(t)) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Extrude needs a sketch. Say "sketch a 40 by 20 rectangle and extrude it 10 mm", or add a sketch first (Add, Sketch).', understood: false };
    const dist = n1(t, new RegExp('extrude[^.]*?' + NUM + '\\s*mm')) ?? mm ?? 10, taper = n1(t, new RegExp('(?:taper|draft)(?:ed)?(?:\\s*(?:of|by|at))?\\s*' + NUM)) ?? 0;
    const cut = /\b(cut|through|subtract|remove|pocket)\b/.test(t);
    const f = { type: 'extrude', name: uniq(P, taken, 'Extrude'), profile: sk.name, dist: String(dist), mode: /\b(symmetric|both ways|both sides|mid[- ]?plane)\b/.test(t) ? 'symmetric' : /\bthrough\b/.test(t) ? 'through' : 'blind', taper: String(taper), body: cut ? target() : 'Body', op: cut ? 'cut' : 'add' };
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f });
    said.push(`extruded "${sk.name}" ${f.mode === 'through' ? 'through' : dist + ' mm'}${f.mode === 'symmetric' ? ' both ways' : ''}${taper ? `, ${taper} degree draft` : ''}${cut ? ' as a cut' : ''}`);
  }
  // revolve
  if (/\b(revolve|lathe|spin)\b/.test(t)) {
    const sk = lastClosed();
    if (!sk) return { ops: [], say: 'Revolve needs a sketch on one side of an axis. Add a sketch first.', understood: false };
    const ang = n1(t, new RegExp(NUM + '\\s*(?:°|deg)')) ?? 360;
    const f = { type: 'revolve', name: uniq(P, taken, 'Revolve'), profile: sk.name, angle: String(ang), axis: /\b(horizontal|u axis)\b/.test(t) ? 'u' : 'v', body: 'Body', op: 'add' };
    taken.push(f.name); ops.push({ op: 'add_feature', feature: f }); said.push(`revolved "${sk.name}" ${ang} degrees`);
  }
  if (/\bsweep\b/.test(t)) {
    const pr = lastClosed(), pa = lastOpen();
    if (!pr || !pa) return { ops: [], say: 'Sweep needs a closed sketch and an open sketch to follow. Make the path with shape points or spline, closed set to open.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'sweep', name: uniq(P, taken, 'Sweep'), profile: pr.name, path: pa.name, body: 'Body', op: 'add' } }); said.push(`swept "${pr.name}" along "${pa.name}"`);
  }
  if (/\bloft\b/.test(t)) {
    const list = sketches().filter((s) => !isOpen(s));
    if (list.length < 2) return { ops: [], say: 'Loft needs two or more closed sketches on different planes. Add them first.', understood: false };
    ops.push({ op: 'add_feature', feature: { type: 'loft', name: uniq(P, taken, 'Loft'), profiles: list.map((s) => s.name).join('|'), style: /\bsmooth\b/.test(t) ? 'smooth' : 'ruled', body: 'Body', op: 'add' } }); said.push(`lofted ${list.length} sketches`);
  }

  // fillet / chamfer ("round the top edges 2 mm", "chamfer the bottom edges 1 mm")
  const fil = /\b(fillet|round|rounded)\b/.test(t) && /\b(edges?|corners?)\b/.test(t) && !/\brounded rect/.test(t), cha = /\b(chamfer|bevel)\b/.test(t);
  if (fil || cha) {
    const edges = /\bvertical\b/.test(t) ? 'vertical' : /\btop\b/.test(t) ? 'top' : /\bbottom\b/.test(t) ? 'bottom' : 'all';
    const r = n1(t, new RegExp(NUM + '\\s*mm')) ?? 1;
    const body = target();
    if (!bodies().length) return { ops: [], say: 'There is no body to round yet.', understood: false };
    needBrep();
    ops.push({ op: 'add_feature', feature: { type: 'fillet', name: uniq(P, taken, cha && !fil ? 'Chamfer' : 'Fillet'), body, edges, radius: String(r), mode: cha && !fil ? 'chamfer' : 'fillet' } });
    said.push(`${cha && !fil ? 'chamfered' : 'rounded'} the ${edges} edges of ${body} by ${r} mm`);
  }
  if (/\b(hollow|shell out)\b/.test(t)) {
    const body = target(), wall = n1(t, new RegExp(NUM + '\\s*mm')) ?? 2;
    const open = /\bopen (?:the )?(top|bottom)\b|\b(top|bottom) open\b/.exec(t);
    needBrep();
    ops.push({ op: 'add_feature', feature: { type: 'hollow', name: uniq(P, taken, 'Hollow'), body, wall: String(wall), open: open ? ((open[1] || open[2]) === 'top' ? '+z' : '-z') : /\bclosed\b/.test(t) ? 'none' : '+z' } });
    said.push(`hollowed ${body} with ${wall} mm walls`);
  }

  // combine ("subtract Tool from Body", "union A and B", "intersect A with B")
  let m;
  if ((m = t.match(/\bsubtract\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\b(?:cut|remove)\s+(?:the\s+)?([\w-]+)\s+from\s+(?:the\s+)?([\w-]+)/))) {
    const tool = findBody(P, t, m[1]), tg = findBody(P, t, m[2]);
    if (!tool || !tg) return { ops, say: `I could not find ${!tool ? m[1] : m[2]} among the bodies (${bodies().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, 'Subtract'), body: tg, tool, mode: 'subtract' } }); said.push(`subtracted ${tool} from ${tg}`);
  } else if ((m = t.match(/\b(combine|union|merge|join|intersect)\s+(?:the\s+)?([\w-]+)\s+(?:and|with|into|to)\s+(?:the\s+)?([\w-]+)/))) {
    const a = findBody(P, t, m[2]), b = findBody(P, t, m[3]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[2] : m[3]} among the bodies (${bodies().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const mode = m[1] === 'intersect' ? 'intersect' : 'union';
    ops.push({ op: 'add_feature', feature: { type: 'combine', name: uniq(P, taken, mode === 'union' ? 'Union' : 'Intersect'), body: a, tool: b, mode } }); said.push(`${mode === 'union' ? 'joined' : 'intersected'} ${a} and ${b}`);
  }
  // mirror, pattern, align
  if ((m = t.match(/\bmirror\b[^.]*?\b(?:across|about|over|in|on)\s+(?:the\s+)?([xyz])\b/)) || (/\bmirror\b/.test(t) && (m = [null, 'x']))) {
    const body = target(), off = n1(t, new RegExp('(?:at|offset)\\s*' + NUM)) ?? 0;
    ops.push({ op: 'add_feature', feature: { type: 'mirror_body', name: uniq(P, taken, 'Mirror'), body, plane: m[1], offset: String(off) } }); said.push(`mirrored ${body} across ${m[1]}${off ? ' at ' + off : ''}`);
  }
  if ((m = t.match(new RegExp('\\b(?:array|pattern|repeat)\\b[^.]*?' + NUM + '\\s*(?:copies|times|instances|x)?')))) {
    const n = Math.round(parseFloat(m[1])), body = target(), step = n1(t, new RegExp(NUM + '\\s*mm\\s*(?:apart|spacing|between|pitch)?')) ?? 15;
    const polar = /\b(around|circular|polar|radial)\b/.test(t), ax = /\bin y\b|\balong y\b/.test(t) ? [0, 1, 0] : /\bin z\b|\balong z\b/.test(t) ? [0, 0, 1] : [1, 0, 0];
    if (n >= 2 && n <= 200) {
      ops.push({ op: 'add_feature', feature: { type: 'pattern_body', name: uniq(P, taken, 'Pattern'), body, kind: polar ? 'polar' : 'linear', count: String(n), step: ax.map((v) => String(v * step)) } });
      said.push(`repeated ${body} ${n} times${polar ? ' around z' : `, ${step} mm apart`}`);
    }
  }
  if ((m = t.match(/\bstack\s+(?:the\s+)?([\w-]+)\s+(?:on top of|on|onto|above)\s+(?:the\s+)?([\w-]+)/)) || (m = t.match(/\balign\s+(?:the\s+)?([\w-]+)\s+(?:to|with)\s+(?:the\s+)?([\w-]+)/))) {
    const a = findBody(P, t, m[1]), b = findBody(P, t, m[2]);
    if (!a || !b) return { ops, say: `I could not find ${!a ? m[1] : m[2]} among the bodies (${bodies().join(', ') || 'none yet'}).`, understood: ops.length > 0 };
    const stack = /\bstack\b/.test(t);
    ops.push({ op: 'add_feature', feature: { type: 'align', name: uniq(P, taken, stack ? 'Stack' : 'Align'), body: a, to: b, axes: stack ? 'z' : 'xy', mode: stack ? 'stack' : 'center' } }); said.push(`${stack ? 'stacked' : 'aligned'} ${a} ${stack ? 'on' : 'with'} ${b}`);
  }

  if (!ops.length) return null;
  return { ops, say: `${said[0][0].toUpperCase()}${said.join(', ').slice(1)}.`, understood: true };
}
