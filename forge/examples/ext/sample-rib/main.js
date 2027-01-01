// Sample plugin. A feature type is a recipe: expand() returns built-in feature specs and the kernel builds them.
forge.featureType.register('rib', {
  expand(v) {
    const along = v.axis === 'y' ? [v.thickness, v.length, v.height] : [v.length, v.thickness, v.height];
    return [{ type: 'box', name: 'wall', size: along, anchor: 'bottom', pos: v.pos }];
  },
});

// A check gets the design being checked as input.project (in the design loop that is the candidate, not necessarily the open
// document) and returns a row for the scorecard. forge.doc.get() would read the open document instead.
const MIN = 1.2;
forge.checks.register('rib-thickness', async (input) => {
  const doc = input.project;
  const ribs = doc.features.filter((f) => f.type === 'xyz.mdhv.sample-rib/rib' && !f.suppressed);
  const all = ribs.map((f) => ({ name: f.name, t: ((input.values || {})[f.id] || {}).thickness })); // the thickness it was built with, not the text typed for it
  const unread = all.filter((r) => typeof r.t !== 'number'); if (unread.length) return { pass: false, validity: 'estimate', detail: `the thickness of ${unread.map((r) => r.name).join(', ')} cannot be worked out`, items: unread };
  const thin = all.filter((r) => r.t < MIN);
  return { pass: thin.length === 0, validity: 'estimate', detail: ribs.length ? (thin.length ? thin.map((r) => `${r.name} ${r.t} mm`).join(', ') + ` is thinner than ${MIN} mm` : `${ribs.length} rib(s) ≥ ${MIN} mm`) : 'no ribs in this design', items: thin };
});
