# Alloy

Alloy is a family of tools on one shared core: **draw it, forge it, slice it**, and now plan the street and build the house.

| Tool | What it is | Where | Status (2026-11-25) |
|---|---|---|---|
| **Alloy Forge** | Parametric 3D CAD for electronics enclosures and small products, AI-native, bring your own model key. Web, static, self-hostable. | [`forge/`](forge/) | Working beta. The OCCT (B-rep) kernel, the PCB enclosure template, the checks scorecard and the design loop are built; the roadmap says plainly what is not: [docs/FORGE_ROADMAP.md](docs/FORGE_ROADMAP.md). |
| **Alloy Slicer** | A real slicer on the phone, first for the Bambu Lab A1 Mini. Native Android (Java, Android Views, an NDK engine in the OrcaSlicer/PrusaSlicer lineage). Sending to the printer is there for retention; slicing quality, speed and preview come first. | [`android/`](android/) | The app builds and its Android acceptance suite passes. **Slicing is not yet qualified for printing: the strict G3 parity check against desktop Orca fails and the gate status is NO-GO for printing and Bambu Handy handoff.** See [docs/SLICER_ROADMAP.md](docs/SLICER_ROADMAP.md). |
| **Alloy Plan** | Streets, junctions and driver behaviour on real map data, drawn and simulated in the browser. | [`plan/`](plan/) | Working beta. The simulated drivers are not calibrated against counts from a real junction; [plan/README.md](plan/README.md) says what is checked and what is not. |
| **Alloy Build** | Buildings from walls, openings, floors and roofs, with quantities and drawings, in the browser. | [`alloy-build/`](alloy-build/) | Working beta. Not a structural or code check; see [alloy-build/README.md](alloy-build/README.md). |
| **Alloy Draft** | Precision 2D drafting and vector design, Figma-easy and AutoCAD-precise. Becomes Forge's sketcher. | `draft/` (not created) | Not started. Spec: [docs/DRAFT_SPEC.md](docs/DRAFT_SPEC.md). |

Workflow chain: **Draft** (sketch) → **Forge** (solid, checked enclosure) → **Slicer** (G-code and print).

Also here: [`slicer-ports/`](slicer-ports/), iOS and Ubuntu Touch companions (preparation and inspection only, no slicing engine, never run on a device; see their docs for the evidence classes).

## Repository layout

```
forge/           Alloy Forge web app (JavaScript, esbuild, three.js, Manifold, Open CASCADE wasm)
plan/            Alloy Plan web app
alloy-build/     Alloy Build web app
packages/        what the web apps share: core, tokens, install and storage setup
runner/          Alloy Runner, the optional job server for heavy analysis
android/         Alloy Slicer (Android app, native engine tree, parity and CI tooling, slicer docs)
slicer-ports/    iOS and Ubuntu Touch companions
docs/            family plan, roadmaps, specs, style canon, consolidation record
.github/         CI (cleanup of old Actions artifacts today; lanes are added per app)
```

Start with [docs/ALLOY_FAMILY.md](docs/ALLOY_FAMILY.md). Working rules for people and agents are in [CLAUDE.md](CLAUDE.md); UI work is checked against [docs/STYLE.md](docs/STYLE.md).

## Run it

**Forge** (Node 22):

```
cd forge
npm ci
npm test         # headless kernel, loop and selection tests
npm run build    # writes dist/
npm run serve    # http://localhost:8765
```

**Plan** and **Build** run the same way from `plan/` and `alloy-build/`: `npm ci`, `npm test`, `npm run build`.

**Slicer:** needs the Android SDK and NDK; see [android/README.md](android/README.md). Without them you can still run its Python tooling and parity tests (`android/tools`, `android/ci`, `android/parity`). The native engine build is heavy (the tree is about 630 MB with prebuilt Boost and OpenCASCADE) and runs in CI.

## Licences differ by directory

| Path | Licence |
|---|---|
| Alloy-owned work at the repository root and in `forge/`, `draft/`, `plan/`, `alloy-build/`, `packages/` (except `packages/tokens/`), `runner/`, and `docs/` | [Alloy Paid Commercial Licence](LICENSE), from Madhav Baliga. The accepted order identifies the covered version and paths. |
| `packages/tokens/` | [MIT](packages/tokens/LICENSE), so the Slicer can read the shared machines and theme. |
| `android/` | [GNU AGPL-3.0](android/LICENSE). The slicing engine and its dependencies retain their applicable notices. |
| `slicer-ports/` | [GNU AGPL-3.0](slicer-ports/LICENSE) for the iOS and Ubuntu Touch ports. |

See [LICENSING.md](LICENSING.md) for who pays and what the purchase covers. See the [Forge](forge/THIRD_PARTY.md), [Runner](runner/THIRD_PARTY.md), and [Slicer](android/THIRD_PARTY.md) third-party notices for individual components.

## Principles

- **No telemetry.** The only network calls are the ones listed here: the model endpoint you configure (text or image; Forge's own address if you use an Alloy credits code), an Alloy Runner you run yourself, the hosts an extension names and you allow, a printer on your LAN (Slicer), and, in Plan, the OpenStreetMap data for the area you ask for (from `overpass.private.coffee`). API keys stay in the browser or on your own server.
- **The AI never edits geometry directly.** Every change is a typed op on the design document: validated, built, undoable, with locks enforced.
- **Honest status.** Roadmaps say what is built, what is partly built and what is not. A green build is not a qualified print.

## How this repository came together

On 2026-11-25 the slicer (spread over about 22 branches) was consolidated into `main` under `android/`. What was kept, ported, archived and decided is in [docs/CONSOLIDATION.md](docs/CONSOLIDATION.md).
