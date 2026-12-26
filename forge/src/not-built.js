// What the open project has and the built model lacks, one line each: a file of the model would miss it without a word. Pure: test_exports_honest.mjs.
export function notBuilt(project, result) {
  if (!result) return [];
  const f = new Map((project.features || []).map((x) => [x.id, x])), out = [];
  for (const [id, st] of Object.entries(result.status || {})) { const x = f.get(id); if (x && !x.suppressed && st && st.ok === false) out.push(`${x.name || id}${x.body && x.body !== '*' ? ` in ${x.body}` : ''}: ${st.error || 'it failed'}`); }
  for (const b of result.bodies || []) if (b.valid === false) out.push(`${b.name}: its solid is not valid, so a slicer or another CAD app may refuse it`);
  return out;
}
