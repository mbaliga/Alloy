# Alloy Runner

A small HTTP service you run yourself (on your own machine or server) for the analyses that are too heavy or too important for the
browser. Alloy Forge sends it a design, it meshes the bodies with **gmsh** and solves them with **Elmer**, and Forge draws the
result on the part. Nothing goes anywhere else: the runner makes no outbound connection of any kind, has no telemetry, and Forge only
ever talks to the address you type into Settings.

This is step A4 of `docs/EXTENSIONS_SPEC.md`. Read its "A4 done" block for what is and is not finished. In short:

- The **protocol, job lifecycle, auth, retention, cancel, meshing (real gmsh), boundary selection, Elmer input files and result
  reading** are built and tested.
- **ElmerSolver has been run, in CI only** (RN-1, `docs/status/CX-8.md`). The workflow "Runner with real Elmer"
  (`.github/workflows/runner-elmer.yml`) installs a pinned Elmer 9.0 build from the Elmer CSC PPA on Ubuntu 24.04 (below) and runs four reference cases with
  closed-form answers through the HTTP server (`test/elmer-real.test.mjs`): a bar in tension (stress, stiffness and displacement within
  0.001 %), the same bar with the mesh study, a heated slab on a contact sink (top rise +0.41 %, base rise -0.46 %) and a conductive
  block cooled by convection (+0.02 %). The first real runs found two things, now fixed: Elmer writes its VTU into the mesh folder,
  and StressSolve moves the mesh by the displacement unless told not to (the structural `.sif` now says not to). The adapter also
  checks that Elmer's points match the mesh node by node before it maps fields. Beyond those, the A3 bracket (with a 4 mm inside
  fillet) is solved in CI with a converged two-mesh study at 0.4 mm and compared with Forge's estimate (`forge/analysis-validation`,
  numbers in the status file); no reference file is committed. Elmer has not been run outside CI. Treat your own install's first run as commissioning: run `test/elmer-real.test.mjs` on it.
- The container image has **not been built** (no Docker daemon in the sandbox).
- **OpenFOAM (A5): the case writer and the adapter exist, OpenFOAM has never been run.** A `flow` job (below) becomes a steady `simpleFoam` case (blockMesh box, snappyHexMesh around your bodies, k-omega SST) with the flow through named planes read back from `surfaceFieldValue`. The case files are checked as text and the adapter against stub scripts; the real programs were not installable in the build sandbox, the image does not install them, and `chtMultiRegionFoam` (natural convection, conjugate heat) is **not** written. Treat the first real run as commissioning: compare a plain duct with a hand calculation. Forge does not submit flow jobs yet. `GET /v1/health` lists the three programs it needs and which are missing.
- Results from the runner are graded `estimate` at best until your runner carries a qualification file (see below). The simulated
  solver (protocol tests only, off by default) produces `experimental` results labelled SIMULATED.

## The Elmer build CI uses (pinned)

CI installs exactly **`elmerfem-csc 9.0-0ppa0-202612171102~e2cb29aa0~ubuntu24.04.1`** (Elmer 9.0, source revision e2cb29aa0, built by
the PPA on 2026-12-17 at 11:02; .deb sha256 `7e80e5204e642418c2cb19e7210b35f1e7cbb647cd2f0cc6b8b78632b533d499`). Every Elmer number in
`docs/status/CX-8.md` was produced with it. The binary itself prints `Version: 26.2-unknown (Rev: unknown)`, so the package version and
the hash are the pin, not ElmerSolver's banner.

The Elmer CSC PPA publishes dated nightly builds and its package index lists only the newest one, so an old build cannot be installed
from it once a new one is out. `ci/install-elmer.sh` therefore takes the .deb from the Actions cache (key: the pin) when it is there,
otherwise from the PPA only if the PPA still offers exactly that version, checks the hash and the installed version, and **fails with a
message rather than installing a newer build**. A cache entry that is not used for 7 days is dropped by GitHub; after that, and once the
PPA has moved on, the job fails until someone moves the pin on purpose: set `ELMER_PIN` and `ELMER_DEB_SHA256` in the workflow, re-run
it, check the reference cases and the bracket reference again and record the new numbers. `Dockerfile` still installs the PPA's
newest build (it has not been built).

## Run it

Node 20 or newer, gmsh and ElmerSolver on the `PATH` (or use the container). No `npm install`: there are no dependencies.

```sh
export ALLOY_RUNNER_TOKEN="$(openssl rand -hex 24)"       # required; at least 16 characters
export ALLOY_RUNNER_ORIGINS="https://forge.example.org"   # the origin Forge is served from (comma separated); without it the browser is refused
node bin/alloy-runner.mjs                                 # listens on 127.0.0.1:8787
```

Container (not built or run by the author, see the notes at the top of `Dockerfile`):

```sh
docker compose -f runner/docker-compose.yml up --build    # needs ALLOY_RUNNER_TOKEN in the environment
```

In Forge: Settings > Extensions > install **Alloy Runner**, then enter the address and the token under **Alloy Runner** and press
**test**. The test shows what the runner has installed (gmsh and ElmerSolver, per adapter) and whether it accepts your token. A page served over
`https` can only reach an `https` runner (or `http://localhost`): put a TLS reverse proxy in front for a remote machine.

### Configuration (environment)

| Variable | Default | Meaning |
|---|---|---|
| `ALLOY_RUNNER_TOKEN` | none, required | the bearer token. The runner refuses to start without one |
| `ALLOY_RUNNER_ALLOW_NO_AUTH=1` | off | development only, and only accepted when the host is loopback |
| `ALLOY_RUNNER_HOST`, `ALLOY_RUNNER_PORT` | `127.0.0.1`, `8787` | listen address. The container sets `0.0.0.0` |
| `ALLOY_RUNNER_ORIGINS` | none | CORS allow-list of page origins (`*` is accepted but not recommended). Private-network preflight is answered for listed origins |
| `ALLOY_RUNNER_DATA` | `$TMPDIR/alloy-runner` | where jobs live while they exist |
| `ALLOY_RUNNER_TTL_S` | `3600` | an undownloaded finished job is deleted this long after it finished (unless kept) |
| `ALLOY_RUNNER_JOB_TIMEOUT_S` | `3600` | a running job is stopped after this long |
| `ALLOY_RUNNER_MAX_BODY_MB`, `_MAX_BODIES`, `_MAX_JOBS`, `_MAX_TETS`, `_CONCURRENCY` | 100, 16, 50, 400000, 1 | limits |
| `ALLOY_RUNNER_GMSH`, `ALLOY_RUNNER_ELMER` | `gmsh`, `ElmerSolver` | the programs it starts |
| `ALLOY_RUNNER_OPENFOAM_BIN` | none (the `PATH`) | the folder that holds `blockMesh`, `snappyHexMesh` and `simpleFoam` |
| `ALLOY_RUNNER_ENABLE_FAKE=1` | off | enable the **simulated** solver (protocol tests only; every result says SIMULATED) |
| `ALLOY_RUNNER_QUALIFICATION` | none | path of the qualification file (below) |

## Protocol (version 1)

JSON over HTTP. Everything except the first call needs `Authorization: Bearer <token>`.

| Call | Meaning |
|---|---|
| `GET /v1/health` | without the token: `{ ok, name, version, protocol }`. With it also `adapters` (which solvers are ready and why not), `qualification` and `limits` |
| `POST /v1/jobs` | submit a job (below) -> `202 { id, state }` |
| `GET /v1/jobs` | the jobs on this runner |
| `GET /v1/jobs/:id?since=N` | `{ state, stage, progress (0..1), events: [{n, t, msg, progress, stage}], next, files?, error? }`; states `queued`, `running`, `done`, `failed`, `cancelled` |
| `POST /v1/jobs/:id/cancel` | stop a queued or running job (kills the child process) |
| `GET /v1/jobs/:id/result` | the summary JSON |
| `GET /v1/jobs/:id/files/result.vtu` | the solution (VTU, ASCII): all tetrahedra, `body` cell field, nodal fields. Points in **mm**, displacement in **mm**, stress in **MPa**, temperature in **degrees C** whatever the solver used |
| `DELETE /v1/jobs/:id` | delete now |

**Retention.** When every file of a finished job has been downloaded the runner deletes the job (unless it was submitted with
`options.keep`); otherwise it deletes it `ALLOY_RUNNER_TTL_S` after it finished. The STL a client sent is dropped from memory and disk as soon as the
solve ends. Failed and cancelled jobs are deleted by Forge right away.

**A job** (`POST /v1/jobs`): `{ protocol: 1, kind: "structural" | "thermal", adapter: "auto" | "elmer" | "fake", label, bodies: [{ name, format: "stl", data_b64, material: { E_Pa, nu, rho, yield_Pa, tensile_Pa, k, cp } }], conditions: { ambient_K, h_conv_W_m2K, gravity, self_weight, mounts: [{ id, kind: fixed|slider|contact, body, face: "+x".."-z", box?: [x0,x1,y0,y1,z0,z1], conductance_W_m2K? }], loads: [{ id, kind: force|pressure|acceleration, ... }], heat: [{ id, body, power_W }] }, options: { mesh_size_mm (0 = automatic), mesh_study, keep } }`.
**Thermal extras (CX-9).** A thermal body's `material` may give `k_xyz: [kx, ky, kz]` (anisotropic, axes of the model) or `k_table: [[T_K, k], ...]` (k as a function of temperature, 2 to 200 rows, temperatures increasing; Elmer interpolates and the solve becomes nonlinear) instead of `k`. A thermal job may also carry
`pcb: [{ name, role: "board" | "component", box: [x0,x1,y0,y1,z0,z1], material: { k | k_xyz | k_table, rho, cp } }]` (at most 200 box parts; names unique and not a body's), heat on a part as `heat: [{ id, pcb: "<part>", power_W }]` (each heat entry names exactly one of `body` or `pcb`), and `conditions.enclosed_air: { material: { k | k_table, rho?, cp? } }`, the air the bodies enclose as a still-air conductor (no convection, no radiation inside).
**Refinement options (A2-ref, thermal jobs only, both opt-in).** `options.element_order: 2` has Elmer solve with second-order (p:2)
elements on the same tetrahedra (the result is still one temperature per mesh node: the vertex values of the quadratic solution).
`options.part_layers: N` (1 to 16) meshes every PCB part with at least N elements across its thinnest side (a gmsh size field inside
its box, growing back to the global size over one global size around it). With a mesh study, the second mesh refines the part sizes by
the same 1.5 as the global size. Left out (or 1 and 0), a job is meshed and solved exactly as before. Why they exist: linear tetrahedra at
one size converge very slowly through a thin board that conducts 70 times better along its plane than across it (`docs/status/A2-ref.md`).
The STL must be closed and wound outward (it is checked). Faces are the same vocabulary as Forge's Analyze pane: a direction of a body's bounding box, optionally inside a box.
`step` is accepted by the schema but **refused in this version** (send STL).

**A flow job** (`kind: "flow"`, adapter `auto` or `openfoam`): `flow: { speed_ms, dir: "+x".."-z", nu_m2s?, margin_mm?, planes: [{ id, point_mm, normal, bounds_mm }] }`; the bodies are closed walls (no material), the box of air is their bounding box plus a margin (upstream and sides `margin_mm`, downstream twice that), and each plane yields a summary row `plane_<id>_flow` in L/s (the sum of `phi` over it, signed by its normal). There is no `result.vtu` for a flow job.

**Mesh study.** With `options.mesh_study` the runner solves twice, at the mesh size and at a size 1.5 times finer, and reports the relative change of
displacement, stiffness and von Mises (tolerances 2 %, 2 %, 10 %), or for a thermal job of the max temperature (2 %), in `study`. `study.converged` is true only when all are within tolerance.

**Qualification.** A result is `validated` in Forge only when a real solver ran, the mesh study converged **and** the runner's operator
has attested that it reproduces the reference cases: a JSON file `{ "passed": true, "cases": [...], "note": "..." }` named by `ALLOY_RUNNER_QUALIFICATION`.
It is a statement by whoever runs the runner, shown in every result; this repository ships none. Without it the grade is `estimate`.

## What it does to a job

1. Validates the request (sizes, names, closed STL, materials, faces).
2. A thermal job with PCB parts or enclosed air is meshed as **one assembly** (CX-9, `src/lib/assembly.mjs`): every body's STL becomes a faceted OpenCASCADE solid (a hollow case keeps its cavity as a hole), the parts are boxes, the bounding box is added and gmsh fragments them all, so touching regions share nodes (bonded, conforming). Each cell is classified by a point inside it (part box, then inside a body, else air); air that touches the bounding box is outside air and is dropped, the rest is the enclosed air (or dropped, with a warning, without `enclosed_air`). Each region's volume is checked against its STL or box (5 %). Outer surfaces get the film coefficient; heat goes uniformly into the named body or part.
   Otherwise it meshes each body on its own with gmsh. First it re-meshes the surface at the element size; if that fails (surfaces with needle triangles, typical after boolean
   operations) it keeps the STL triangles as the boundary mesh and says so in the result.
3. Finds the boundary faces and attaches the mounts and loads to them. Writes the Elmer mesh (metres) and the `.sif`.
4. Runs `ElmerSolver case.sif` as a child process, killed on cancel or timeout.
5. Reads Elmer's VTU, converts the units, computes the safety factor and the summary metrics, and writes `result.vtu` and `result.json`.

## Known limits

- **Bodies are meshed separately and are not bonded** where they touch (no shared nodes, no contact model); every body needs its own fixed mount
  (structural) and exchanges no heat with a neighbour (thermal), except in a thermal assembly (PCB parts or enclosed air), where everything is bonded.
- **Thermal assembly:** PCB parts are boxes (no cylinders), each a lumped block; no traces, vias or junction-to-case resistance. The enclosed air
  only conducts. The faceted solids keep the STL triangles, so a curved body is as faceted as Forge's tessellation.
- **Structural:** linear elasticity, one load case, isotropic material (no FDM knock-down). Mounts: `fixed` and `slider`.
- **Thermal:** steady state; free surfaces lose heat by a single film coefficient (`h_conv_W_m2K`, default 10); no separate radiation. Heat sources are on bodies or on PCB box parts;
  Forge sends box parts with the properties A2 assumes (board FR-4 through its thickness, `board_k_inplane` in its plane; parts k 5) and says which parts and watts it left out (cylinders, unusual names).
- **Mesh:** first-order tetrahedra only; stress at sharp corners depends on the mesh (the study shows how much).
- Not implemented: `chtMultiRegionFoam`, a Forge client for flow jobs, OpenFOAM in the image, STEP input, transient thermal, contact, GPU.

## Tests

`npm test` (Node >= 20, gmsh installed for the meshing tests; they are skipped without it): protocol, auth, CORS, validation, lifecycle, retention, cancel,
timeout and the mesh study with the simulated solver; the real gmsh on boxes and on the starter enclosure; mesh and `.sif` writing as text; the Elmer
adapter against a **stub** `ElmerSolver` script (not Elmer); the VTU, STL and gmsh readers.

`test/elmer-real.test.mjs` (part of `npm test`) runs the reference cases above against the **real** ElmerSolver. Without ElmerSolver
(or gmsh) on the `PATH` (or at `ALLOY_RUNNER_ELMER`) they are skipped with the reason; `ALLOY_RUNNER_REQUIRE_ELMER=1` makes a missing
solver a failure instead, as the CI job does. A pass is commissioning evidence, not a qualification file: those results stay `estimate`.

## Licence

Alloy-owned Runner code is covered by the [Alloy Paid Commercial Licence](LICENSE). Gmsh, Elmer, and Node are separate programs with their own licences. See [THIRD_PARTY.md](THIRD_PARTY.md).
