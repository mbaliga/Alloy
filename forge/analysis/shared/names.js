// Shared by the durability packages (bundled in by tools/bundle-ext.mjs): names a part or a body gives to a result, and the thicker wall they all propose.
/** A piece of a metric name for a part or a body: letters, digits, _ . and - only, at most `max` long, and its own even when two names come to the same letters. `used` is a Set kept by the caller. */
function ownName(used, name, max = 36) {
  const base = String(name == null ? '' : name).replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, max) || 'part';
  let s = base; for (let i = 2; used.has(s); i++) s = `${base.slice(0, max - 4)}_${i}`; used.add(s); return s;
}
/** Two flags never share an id: a second one gets a number. Mutates and returns the list. */
function ownFlagIds(flags) {
  const seen = new Set(); for (const f of flags) { const id = f.id; for (let i = 2; seen.has(f.id); i++) f.id = `${id.slice(0, 75)}_${i}`; seen.add(f.id); } return flags;
}
/** The ops for a wall 0.8 mm thicker, and its new size in words. A case that was made round a board is fitted again, so its outside, its closings and its vents follow the wall; on any other step the number is changed. */
function thickerWall(enc) {
  const made = enc.type === 'enclosure' && enc.spec && enc.spec.compact, w = Number(enc.wall), now = Number.isFinite(w) ? w : made ? Number(enc.spec.compact.wall) : NaN;
  if (made && now >= 6) return null; // the thickest wall a design takes
  if (made) { const to = Math.min(6, +(now + 0.8).toFixed(2)); return { to: String(to), ops: [{ op: 'design_enclosure', wall: to }] }; }
  const to = Number.isFinite(w) ? String(+(w + 0.8).toFixed(2)) : `(${enc.wall}) + 0.8`; return { to, ops: [{ op: 'update_feature', id: enc.id, set: { wall: to } }] };
}
