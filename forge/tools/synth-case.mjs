// A synthetic "old case with a mounting clamp", built in code for tests (never a real or owner-supplied model): the synthetic
// board assembly (tools/synth-assembly.mjs) inside a hollow two-part case whose lid carries a hook (a stem with a jaw lip),
// z up as most ECAD exports are. The lid overlaps the top of the shell Alloy designs around the board, so a region kept from
// it fuses to the new shell. HOOK is the clamp's box in the STEP's own frame, KEEP_BOX_STEP that box grown down into the lid.
import { syntheticAssembly } from './synth-assembly.mjs';

export const HOOK = { stem: [-6, 6, 10, 12.5, 8, 13], lip: [-6, 6, 8, 12.5, 11, 13] };
// a locating post hanging from the lid that dips into the USB connector's space (a case made for a taller part than the new design keeps)
export const POST = [14, 18, -1, 1, 3.5, 6.6];
export const KEEP_BOX_STEP = [-6.5, 6.5, 7.5, 13, 6.4, 13.5]; // x0,x1,y0,y1,z0,z1 in the STEP frame

/**
 * opts.hookX shifts the hook (and its locating post stays put) along x in the STEP frame, e.g. 20 puts it at the lid's high-x end;
 * opts.rotZ turns the whole assembly by that many degrees about z (90 turns the file a quarter). Returns { hook, keep } too via synthLayout.
 * Both default to the original file.
 */
export function synthLayout(opts = {}) {
  const dx = opts.hookX || 0, mv = (b) => [b[0] + dx, b[1] + dx, b[2], b[3], b[4], b[5]];
  return { hook: { stem: mv(HOOK.stem), lip: mv(HOOK.lip) }, keep: mv(KEEP_BOX_STEP) };
}

export function syntheticCaseWithHook(R, opts = {}) {
  const parts = syntheticAssembly(R), HK = synthLayout(opts).hook;
  const box = (b) => R.makeBaseBox(b[1] - b[0], b[3] - b[2], b[5] - b[4]).translate((b[0] + b[1]) / 2, (b[2] + b[3]) / 2, b[4]);
  const outer = R.makeBaseBox(52, 32, 11).translate(0, 0, -3), inner = R.makeBaseBox(49, 29, 8).translate(0, 0, -1.5);
  const shell = outer.cut(inner);
  const lowCut = R.makeBaseBox(80, 60, 20).translate(0, 0, 3); // split at z = 3: bottom half and lid
  const bottom = shell.cut(lowCut);
  const top = shell.intersect(lowCut).fuse(box(HK.stem)).fuse(box(HK.lip)).fuse(box(POST));
  const all = [...parts, { shape: bottom, name: 'CASE_BOTTOM' }, { shape: top, name: 'CASE_TOP' }];
  return opts.rotZ ? all.map((p) => ({ ...p, shape: p.shape.rotate(opts.rotZ, [0, 0, 0], [0, 0, 1]) })) : all;
}
export async function syntheticCaseWithHookStep(R, opts = {}) {
  const w = process.stdout.write; process.stdout.write = () => true;
  try { return new Uint8Array(await R.exportSTEP(syntheticCaseWithHook(R, opts)).arrayBuffer()); } finally { process.stdout.write = w; }
}
