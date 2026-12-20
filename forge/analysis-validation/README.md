# Analysis validation

`npm run test:analysis` (or `node analysis-validation/harness.mjs [--only <part of a file name>] [--json out.json] [--md out.md]`)
runs every case in `cases/*.json` through the real runner and a real package Worker (or, for `function` and `core` cases, the
package's own functions) and prints a table. A case that misses its tolerance fails the run (exit 1). Tolerances are written in the
case file before the run and are never adjusted by the harness. An analysis that returns `validity: "validated"` must pass **every**
one of its cases, or the run fails, except cases scoped to another mode (`validates`, below).

## Case file

```json
{ "analysis": "<package id>/<analysis id>", "package": "examples/ext/<folder>", "cases": [ ... ] }
```

Every case has an `id`, a `title` and a `reference` (the analytic derivation or the published source, with the numbers it gives).
Kinds:

| `kind` | What it runs | Compared |
|---|---|---|
| (none) | the analysis on a design (`setup`), through the runner and a Worker | `expect: [{ metric, value, unit, tol, where? }]` against the summary rows |
| `function` | pure functions of the package's `main.js` | `calls: [{ fn, args, value, tol, mul? }]` |
| `core` | the same, with the analysis input built from a design (`"$input"` in `args`) | as `function` |
| `compare` | the analysis `a` and a second package `b` on the same design | the **rise above ambient** of `a.metric` against `b.metric`, `tol` |
| `reference` | the analysis on a design, against numbers in a data file | `expect: [{ metric, refKey, tol }]`, the value comes from `values[refKey]` of `referenceFile` |

A tolerance is exactly one of `{ "rel": x }` (fraction of the expected value) or `{ "abs": x }` (in the unit of the value).

`expectValidity` (optional, kinds `(none)` and `reference`): the validity the run must return, or the case fails.

### Scope of a case: `validates`

A case of any kind may carry `"validates": "<mode>"`, one lower-case word naming the mode of the analysis it gates (for example `"forced"` or
`"natural"`). The rule "an analysis that returns `validated` must pass every one of its cases" then reads: every case must pass **except a case
scoped to a mode other than the one validated**. The validated mode is the scope of the case(s) whose run returned `validated`; if any of them is
unscoped, the claim is for the whole analysis and every case gates it, scoped or not. Otherwise the rule is as strict as before: a skipped,
failing or diverging case that is unscoped, or scoped to the validated mode, fails the `(rule)` row. A scoped case is still run and reported
as it is (a SKIPPED case is still not a pass and is still counted in the summary); when it is what the scope lets through, an INFO row under
`(rule)` says so. A case with a `validates` scope that is not one lower-case word is refused by the lint.

Currently (owner's decision, 20 Dec 2026): `airflow.json` / `enclosure-forced-vs-openfoam` is `validates: "forced"` (with `expectValidity:
"validated"`) and `enclosure-natural-vs-chtmultiregionfoam` is `validates: "natural"`, so Airflow returns `validated` for exactly the inputs of the
forced OpenFOAM case while the natural case is skipped for want of a reference; natural convection stays `experimental`. Every other airflow case
is unscoped and gates the claim.

## Cases that need the Alloy Runner

A `reference` case compares an analysis with a number produced by an independent solver (Elmer, OpenFOAM) that the Alloy Runner
(step A4) runs once on the customer's or the maintainer's machine. The numbers are stored as a small data file, for example
`analysis-validation/reference/enclosure-elmer.json`:

```json
{
  "source": { "tool": "Elmer FEM", "version": "9.0", "runner": "Alloy Runner 0.1.0", "produced": "2027-01-15", "mesh": "tetrahedral, 1.2 million elements" },
  "setup": { },
  "values": { "max_temp_C": 61.8 }
}
```

`source` and `values` are required; `setup` (optional) is merged over the case's `setup` so the data file can carry the exact
design and settings the reference solver used. If the file does not exist the case is reported as

    SKIPPED (not a pass): skipped: needs runner (reference file ... not found)

A skipped case is **not** counted as a pass, does not fail the run, and, because the analysis then has a case that has not passed,
blocks the analysis from returning `validated` (unless the case is scoped to another mode, `validates` above). The count appears in the summary line (`N case(s) SKIPPED`).

**Producing a reference file.** `node tools/make-reference.mjs --case <structural/bracket-vs-elmer|thermal-3d/enclosure-vs-elmer-fine> --runner <url> --token <token> [--mesh-mm n] [--elmer-pin p]` (`npm run reference:make -- ...`)
builds the case's design, sends it to **your** Alloy Runner with a two-mesh study, and writes the file only when the solve was done by a real Elmer (adapter `elmer`, never the
simulated solver) and the study converged; otherwise it refuses and writes nothing.

**Provenance and the inputs hash (RN-2, CX-9).** The file's `source` records the Elmer build (`elmer_pin`, `elmer_deb_sha256`), the commit, the date, how it was produced,
the mesh size and element count, the study, and `inputs_hash`: the SHA-256 of the canonical JSON of the runner request for the case (bodies, materials, PCB parts,
conditions; not the adapter, label or mesh options), computed by `reference-inputs.mjs`. When a reference carries `inputs_hash`, the harness rebuilds the request for the
case and **refuses a file made for other inputs** (FAIL: "stale reference"), so a changed case is never compared with an old answer. A2 (`thermal-3d`) carries the same
idea on its side: it returns `validated` only for a run whose inputs are exactly those of `enclosure-vs-elmer-fine` and only while every case of `thermal-3d.json` passes
(`VALIDATION` in its package; `test_thermal3d.mjs` recomputes its signature from the case).

The enclosure case now carries the board's heat source like for like (CX-9): the runner meshes the case, the board, the part and the enclosed air together (bonded) with the
properties A2 assumes for them, and the case sets the physics both solvers share (conduction, still enclosed air, a 10 W/(m2 K) film outside, no radiation).

`--reference-dir <dir>` makes the harness read reference files from `<dir>` (by file name) instead of `reference/`. The job
"A3 bracket against a fresh Elmer reference" in `.github/workflows/runner-elmer.yml` uses it on every push that touches the runner or
these cases: it runs make-reference against a runner with the pinned Elmer build (Elmer 9.0, CSC PPA), tries the mesh sizes 0.8, 0.6 and
0.4 mm, keeps the file as a build artifact (not committed) and runs `--only structural.json` against it. The job "A2 enclosure against a fresh Elmer reference" does the
same for `enclosure-vs-elmer-fine`; it runs every mesh size (2, 1 and 0.75 mm by default) and uses the finest whose study converged.

The bracket has a **4 mm fillet in its inside corner** (CX-8, owner's decision). Without it the corner is a stress singularity: in the
first run the von Mises peak grew with every refinement and no study converged. With it, the study converges at 0.4 mm (fine solve
0.267 mm; changes 1.73 % displacement, 1.75 % stiffness, 8.08 % von Mises) and A3 is compared with that reference: displacement
2.67 % and stiffness 2.81 % (PASS, 5 %), but the stress peak reads 6.17 MPa against Elmer's 9.11 MPa, 32.3 % low (**FAIL**, 25 %). Both
peaks sit at the upper end of the fillet. The tolerance is unchanged, so that job is red until A3's stress at the fillet is fixed or the
owner decides otherwise (`docs/status/CX-8.md`).

Currently pending: `structural.json` / `bracket-vs-elmer` (A3, below), `thermal-3d.json` / `enclosure-vs-elmer-fine` (A2: 3D enclosure against Elmer within 5 % max-temperature error at
`fine`), and, for A5, `airflow.json` / `enclosure-forced-vs-openfoam` (total flow through the vents within 10 %, file `reference/airflow-enclosure-openfoam.json`, key `through_flow_L_s`) and `enclosure-natural-vs-chtmultiregionfoam` (peak temperature rise within 10 %, file `reference/airflow-natural-chtmultiregionfoam.json`, key `max_temperature_rise_K`). The forced-flow reference is produced (CX-10): `node tools/make-reference.mjs --case airflow/enclosure-forced-vs-openfoam --runner <url> --token <token> --mesh-mm 2` sends the runner a flow job built by `reference-inputs.mjs` (`flowRequest`: the case's geometry in the package's own box and free stream, the vent planes from the case's `runnerFlow`), and writes the file only for a real OpenFOAM, a converged two-mesh study and steady solves on both meshes; the through flow is the smaller of the total air in and out over the vents, as the package counts it. The CI job "A5 airflow enclosure against a fresh OpenFOAM reference" makes it. The natural-convection reference cannot be produced: the runner has no `chtMultiRegionFoam` case.

### Documented expected divergence

A case of any kind may carry `"expectedDivergence": "<why, one sentence or more>"`. If the comparison (or any asserted value of the case) misses its tolerance, the row is printed as
`DIVERGES (documented expected divergence, NOT a pass)` and the run does not exit 1 for it. The tolerance is not changed; the case is not a pass,
it is counted separately in the summary line (`N DIVERGE`), and, like a skipped case, it blocks the analysis from returning `validated`. If the case
passes, it is a plain PASS.

Currently: `thermal-3d.json` / `enclosure-2-handheld-pc` (A1 against A2, 20.8 % apart, 15 % tolerance) and `structural.json` / `plate-hole-kirsch-conservative-voxelizer` (A3 plate with a hole at the conservative voxelizer, the default before A3-fix, 12.9 % under the Kirsch reference against 10 %; the default since A3-fix, the hybrid voxelizer with the surface recovery, passes as `plate-hole-kirsch-default-voxelizer`). (`thermal-3d.json` / `enclosure-vs-elmer-fine` was one from CX-9 until A2-ref re-solved its Elmer reference at 104.65 °C; A2 now passes it at 1.38 %, `docs/status/A2-ref.md`.) A divergence covers missed numbers only: a crash or a broken or stale reference file still FAILS. All are listed in the summary line as DIVERGE and are not passes.

### Slow cases

`slow/*.json` holds cases that take minutes on the CPU (about 250 000 voxels at the quality `fine`). They are not in `npm run test:analysis`; `npm run test:analysis:slow` (or `node analysis-validation/harness.mjs --slow`) runs only them. Currently `slow/structural-fine.json`: the A3 cantilever at the quality fine, within 3 % of Euler-Bernoulli (the spec's wording). A result from it is only evidence when somebody has run it; the default run does not.

### Cases that need the Alloy Runner, A3

`structural.json` / `bracket-vs-elmer` (A3: an L bracket with a 4 mm inside fillet against Elmer: displacement and stiffness within 5 %, stress peak within 25 %; the tolerances are this repository's choice, the spec states none) reads `analysis-validation/reference/bracket-elmer.json` with `values` keys `max_displacement_mm`, `stiffness_N_per_mm` and `max_von_mises_MPa`. Until the Alloy Runner writes it, the case is SKIPPED (not a pass) and A3 stays `estimate`.

### A5 airflow cases

`cases/airflow.json` mixes `function` cases (the package's own reference problems, called through `__core`: `refCavity` Ghia lid-driven cavity, `refCylinder` Schaefer-Turek 2D-2 Strouhal number, `refPoiseuille`, `refDeVahl` the heated cavity), `run` cases through the real runner and a Worker (a closed box: no through flow; a duct: mass balance) and the two OpenFOAM `reference` cases: the forced-flow enclosure (compared with a committed reference since CX-10; since A5-fix it passes, 2.6 % low against 10 %, `docs/status/A5-fix.md`) and the natural-convection enclosure (SKIPPED: no reference can be made). The reference problems memoise their run, so a case with two calls on one problem runs it once. `slow/airflow-slow.json` has the Re 1000 cavity at 128 x 128 and the cylinder at 66 cells across (minutes on the CPU; `npm run test:analysis:slow`). The tolerances were written down before the runs; for the Ghia and Strouhal cases they are this repository's (the spec gives none), for the Nusselt number the spec's 2 %.

### A6a durability cases

`cases/durability-a6a.json` is written by `gen-durability-a6a-cases.mjs` (run it to regenerate; the 2 % tolerances are fixed in the generator before the package is run against the file). The references are **self-consistency** references: the VDI 2230 equations written a second time in the generator, and for the creep an independent fine-grid Volterra (backward Euler) solution of the Boltzmann superposition integral with a reduced-time clock; the generator does not import the package. The package steps the same integral with an implicit midpoint scheme and far fewer steps. A superseded time-hardening version disagreed with this reference by 19 % at one year isothermal, which is why it was replaced. They are not published figures. Six `function` cases call the package's own functions (`preloadFromTorque`, `layerCompliance`, `boltCompliance`, `tanPhi`, `embeddingLoss`, `thermalPreloadChange`, `creepRelaxNumbers`, `jointModel`), and one pair of run cases (`run-no-sleeve`, `run-sleeve`) goes through the real runner and a Worker. A `setup` may now also carry `conditions.duty` and `joints[]`, which the harness applies as `set_duty` and `set_joint` ops.
