// A synthetic PCB assembly built in code for the tests (never a real or owner-supplied model): a board, two M3 nuts with
// repeating names and a USB connector, as separate named solids in one STEP (z up, as most ECAD exports are).
export function syntheticAssembly(R) {
  return [
    { shape: R.makeBaseBox(40, 24, 1.6), name: 'BOARD' },
    { shape: R.makeBaseBox(5.5, 5.5, 2.4).translate(-14, 6, 1.6), name: 'M3_NUT_1' },
    { shape: R.makeBaseBox(5.5, 5.5, 2.4).translate(14, -6, 1.6), name: 'M3_NUT_2' },
    { shape: R.makeBaseBox(7.4, 9, 3.2).translate(17, 0, 1.6), name: 'USB_C_RECEPTACLE_WITH_A_VERY_LONG_MANUFACTURER_PART_NAME' },
  ];
}
/** STEP bytes of the synthetic assembly. OCCT's writer prints its statistics to stdout; they are muted here. */
export async function syntheticAssemblyStep(R) {
  const w = process.stdout.write; process.stdout.write = () => true;
  try { return new Uint8Array(await R.exportSTEP(syntheticAssembly(R)).arrayBuffer()); } finally { process.stdout.write = w; }
}

/** The same board inside a case someone already made: a hollow shell (two halves) around it, as separate named solids (z up). */
export function syntheticWithCase(R) {
  const parts = syntheticAssembly(R);
  const outer = R.makeBaseBox(70, 46, 26).translate(0, 0, -4), inner = R.makeBaseBox(66, 42, 22).translate(0, 0, -2);
  const shell = outer.cut(inner), cut = R.makeBaseBox(80, 60, 20).translate(0, 0, 9); // split at z = 9: bottom half and lid
  return [...parts, { shape: shell.cut(cut), name: 'CASE_BOTTOM' }, { shape: shell.intersect(cut), name: 'CASE_TOP' }];
}
export async function syntheticWithCaseStep(R) {
  const w = process.stdout.write; process.stdout.write = () => true;
  try { return new Uint8Array(await R.exportSTEP(syntheticWithCase(R)).arrayBuffer()); } finally { process.stdout.write = w; }
}
