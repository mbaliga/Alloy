# Alloy build plan for Claude Code

10 Dec 2026 · Madhav Baliga

## Strategy

Alloy wins by making one job radically easier than Creo makes it, then widening from that job. It does not win by matching Creo's feature list.

The job is: a board goes in, a checked, manufacturable enclosure comes out, by pointing and prompting, on any device. Everything in Phases 0 and 1 serves that job. Phases 2 and 3 widen it along three rules.

1. **Outcome by prompt, judged by code.** Every capability ships with four parts: typed ops on the design document, a deterministic check that joins the scorecard, an AI tool, and a rules vocabulary so it works with no model. A capability without its check is not done.
2. **Open what Creo gates.** Creo sells mould design, GD&T, tolerance analysis, fatigue, clearance and creepage, and generative optimisation behind high prices: upper tiers, paid extensions and a subscription. Alloy ships each as an extension inside Forge, the paid app of the family: free for students, discounted for non-commercial use, and never a subscription.
3. **A family, one specialised agent per app.** Forge designs, Draft drafts and documents, the Slicer prints, the Runner verifies. They share one core (document, ops, tool registry, MCP), so an outside agent such as Claude Code can drive the whole chain.

**Out of scope until users pull for it:** cabling and harness, CAM, large-assembly management and a PLM system. Building these early would make Alloy a slower Creo.

This plan follows from the review in *Alloy vs Creo: where Alloy leads, where it doesn't* (9 Dec 2026, repo commit `872dbb6`). Milestone ids below are new; where one continues a roadmap item, the old id is in brackets.

## Licensing

The Slicer is free and open, Draft is free for non-commercial use, and Forge is paid for everyone except students. Every paid licence is a one-time purchase, never a subscription.

| Part | Licence | What people pay |
| --- | --- | --- |
| Alloy Slicer (`android/`) | AGPL-3.0, as now | Nothing. It links AGPL engine code, so it has to stay open. |
| Alloy Draft | PolyForm Noncommercial 1.0.0, the repo's current licence | Nothing for non-commercial use. Commercial use needs a paid licence. |
| Alloy Forge (`forge/`) | Source stays public under a trial-only licence; PolyForm Free Trial 1.0.0 is the proposed text. Use beyond the trial needs an Alloy licence. | Trial: free, under 32 days. Students: free. Personal, non-commercial: a discounted price. Commercial: the full price. White-label: by agreement. |
| Code Draft shares with Forge (`packages/core`, `packages/kernel`, the solver) | PolyForm Noncommercial 1.0.0 | The same as Draft. |
| `packages/tokens` and the STEP conformance corpus | MIT | Nothing. The AGPL Slicer and Forge both have to be able to use them. |
| Extension API and the sample extensions | MIT | Nothing, so anyone can write an extension. |
| Runner, `slicer-ports/`, `docs/` | Unchanged: PolyForm Noncommercial 1.0.0 | Unchanged. |

**Why this split**

- **The Slicer has no other option.** Its engine code is AGPL, and it is already published that way.
- **Draft is the free way in.** 2D drawing has strong free tools, so a paid-only Draft would see little use. Free for non-commercial use brings hobbyists and students into the family while companies still pay.
- **Forge is where the paid value sits.** Its buyers are companies and people doing paid work, and it is the app that takes on Creo.

**What the switch does not reach.** The commits made before the switch stay in the public history with the old licence file inside them, so anyone who takes one later gets Forge as it stands today, free for non-commercial use. The owner's understanding is that nobody has a copy yet. If that holds, the old terms matter only while that history stays public: leaving it up keeps today's Forge as a free non-commercial baseline, and restarting the public history in a fresh repository stops offering it. Either way the new terms apply from the first commit after the switch, which is milestone L-1. L-1 should merge before step 4, so that no new enclosure architecture is ever published under the old terms.

**The risk in this choice.** SketchUp grew on a free version, and charging hobbyists for Forge narrows that route. The trial, the free student licence, a low Personal price and a free Draft and Slicer keep it open. If adoption is slow, the Personal price is the first thing to revisit.

**Not legal drafting.** These are product terms. Have a lawyer confirm the licence texts and the wording of the paid licences before L-1 merges.

### Licensing milestones

| Id | Milestone | Done when | Start in |
| --- | --- | --- | --- |
| L-1 | **Licence switch.** Place the approved licence text in each directory and update every reference. The owner supplies the texts; the session writes none of its own. | Every directory in the table above carries its licence file. The README licence table, `docs/ALLOY_FAMILY.md` (its editions table and decision 1) and `forge/README.md` agree with it. A plain-language `LICENSING.md` says who pays for what. A CI check fails when a directory's licence file is missing or differs. The last commit under the old terms is tagged. | `LICENSE`, `README.md`, `docs/ALLOY_FAMILY.md`, `forge/README.md` |
| L-2 | **Licence keys in Forge.** Offline, signed licence files for the Student, Personal, Commercial and White-label editions. No account, no server, no network call. | A signed licence file unlocks its edition with no network request, and a test asserts that. Without one, Forge runs in full for the trial and shows the days left; after the trial the sample boards still work and export of other projects is off. Student and Personal exports carry the edition in the report and the STEP header. A script the owner runs offline issues a licence from a name, an edition and a date. A tampered or expired file fails with a plain message. | `forge/src/export-ui.js`, `forge/src/io.js`, the settings UI |

## Lanes at a glance

*(Diagram left out of this file: one lane per app, phases left to right. The tables below carry the same information.)*

The highlighted cell is the goal that comes first. The Core, Draft, Slicer and Runner lanes touch different directories from Forge, so they can start in parallel sessions once T1, E1 and E2 are merged.

The session schedule below sets the actual order and divides these rows between Claude Code and Codex.

## How every session runs

One milestone per session, one branch, one pull request, and the milestone's Done list is the definition of done. These rules extend the repo's `CLAUDE.md`; where they differ, `CLAUDE.md` wins.

**Rules**

- Read `CLAUDE.md`, `docs/ALLOY_FAMILY.md` and the roadmap of the app you are in before changing anything. Codex also reads `AGENTS.md`.
- The AI never edits geometry directly. Every change is a typed op through `applyOps`: validated, lock-checked, undoable.
- Every new capability ships its four parts: ops, a check, an AI tool, rules vocabulary. Say in the PR which parts are present.
- Keep `cd forge && npm test` green. Add a headless test for every new op, check and kernel feature, and one Playwright smoke test per new UI flow.
- The full headless suite took about half an hour on a two-core sandbox during the review. Run the test files your change touches while you work, and the full suite once before the pull request.
- Never loosen a tolerance, a parity threshold or a validity label to make something pass. A missed target is reported as missed.
- Never commit client geometry, owner-supplied models, keys or build output. The benchmark boards in the public repo are synthetic.
- No telemetry and no network calls except the model endpoint the user configures.
- Stay inside your lane's paths for the session, listed in the lane tables. If the milestone needs a file outside them, stop and ask.
- Record the result in `docs/status/<session>.md` in the same PR: every Done item as MET or NOT MET with its test, and what was not done. Do not edit the roadmap files. The roadmap sessions (T2 and each close-out) do that, so two open pull requests never collide on them.
- Stop and ask when a milestone needs an owner decision (listed at the end), a licence change, a new runtime dependency over 1 MB, or a change to the vendored loop engine.

**The four roles in every session**

Each milestone is written to split into four roles, with the fourth independent of the first two. Claude Code runs them as Ultracode subagents. Codex runs them in order inside one task.

1. **Build:** the ops, kernel code and UI for the milestone.
2. **Test:** headless tests written from the Done list, not from the implementation.
3. **Break:** try to produce an invalid solid, a silent failure, a lock bypass or a wrong check result. Every break found becomes a test.
4. **Verify:** a fresh agent that has not seen roles 1 to 3 reads the Done list, runs the suites and reports each item as met or not met.

**Claude Code build prompt**

```text
ultracode: You are the Claude Code lane. Work on session <CC-n>, milestone
<ID>, from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the
   milestone's row in the plan and this session's row in the Claude Code lane.
2. Check "Needs first". For each session listed, docs/status/<session>.md
   must be on main. For a design note, docs/notes/<ID>.md must be on main.
   For an owner decision, ask me. If anything is missing, stop.
3. Write a short plan: the ops, checks, AI tools and rules words you will add,
   the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh
   agent working only from the Done list.
5. Stay inside the paths in your lane row. If you need a file the Codex lane
   owns, stop and ask.
6. Open one PR from one branch. Add docs/status/<CC-n>.md: every Done item as
   MET or NOT MET with the test that proves it, and what you did not do.
   Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency
over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

For CC-1, leave out the first word so Ultracode stays off.

**Codex build prompt**

```text
You are the Codex lane. Work on session <CX-n>, milestone <ID>, from
docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md,
   the milestone's row in the plan and this session's row in the Codex lane.
2. Check "Needs first". For each session listed, docs/status/<session>.md
   must be on main. For a design note, docs/notes/<ID>.md must be on main.
   For an owner decision, ask me. If anything is missing, stop.
3. Write a short plan first: what you will add, the tests you will write, and
   anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation.
   Then try to break your own work (an invalid result, a silent failure, a
   wrong check) and turn every break into a test.
5. Stay inside the paths in your lane row. forge/src and forge/templates
   belong to the Claude Code lane. If you need more there than your row
   allows, stop and ask.
6. Keep everything in one change set for one pull request. Add
   docs/status/<CX-n>.md: every Done item as MET or NOT MET with the test
   that proves it, and what you did not do. Do not edit the roadmap files
   unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency
over 1 MB, loosening any tolerance or validity label, or anything the Done
list does not cover.
```

The exact, filled-in prompt for every session is in `docs/SESSION_PROMPTS.md`. The two prompts above are the templates they were made from.

**Review prompts**

For a Claude Code pull request, comment on the pull request:

```text
@codex review against the Done list for <ID> in docs/BUILD_PLAN.md
```

For a Codex pull request, start a short Claude Code session with Ultracode off:

```text
Review pull request #<N> in mbaliga/Alloy. Do not change any code.
Read the Done list for <ID> in docs/BUILD_PLAN.md and docs/status/<CX-n>.md
in the pull request. Check out the branch, run the tests it names, and try
to break the change. Report each Done item as MET or NOT MET with evidence,
any edit outside the Codex lane's paths, and anything that will conflict with
the Claude Code session open in this step.
```

Pass each review's findings back to the author's session, and merge when the review comes back clean.

**`AGENTS.md`, committed at step 0**

```text
# Agents in this repository

Read CLAUDE.md first. Its rules apply to every agent, not only Claude.
Then read docs/BUILD_PLAN.md: the rules, the session schedule and your lane.

## Lanes
- Claude Code owns forge/src and forge/templates.
- Codex owns CI, the roadmap sync, the ECAD module, new packages, the Draft
  app, runner/, android/ and slicer-ports/.
- Do not edit the other lane's paths unless your session's row allows it.

## Commands
- Install: cd forge && npm ci
- Tests: cd forge && npm test && npm run test:analysis
- Build: cd forge && npm run build

## Every pull request
- One session, one branch, one pull request.
- Add docs/status/<session>.md: each Done item MET or NOT MET with its test.
- Do not edit roadmap files unless the session is T2 or a close-out.

## Review guidelines
- Check each Done item of the milestone against the test named for it.
- Treat as P1: a Done item marked MET with no passing test, an invalid solid
  that does not fail its feature, a silent failure, a loosened tolerance or
  validity label, and any edit outside the author's lane.
```

Save this plan in the repo as `docs/BUILD_PLAN.md` so the prompt can point at it.

## Session schedule

Two agents work at the same time and you follow one table. Claude Code takes every session that edits Forge's core (`forge/src` and `forge/templates`), which is the critical path to 100% on enclosures. Codex takes the work that can run beside it in other files: CI, the roadmap, the ECAD importer, new packages, Draft, the Runner and the Slicer.

The main line through Forge is sequential because its sessions share files, so a second agent cannot shorten it by working in the same files. It helps by taking the other directories and by reviewing. Apart from the IDF importer and the reviews, nothing on the critical path depends on Codex. If Codex stops being available, its remaining rows run as Claude Code sessions with the same prompt.

In this section a lane is one agent's queue of sessions. The app lanes of Phase 2 are divided between the two.

### Rules of the schedule

1. **One session per agent per step.** Start a step when its "Start when" cell is true.
2. **A lane may run ahead.** A session can start as soon as everything in its own "Needs first" cell is merged or done, even if the other lane is behind.
3. **Merge one at a time.** After you merge the first pull request of a step, the second may no longer merge cleanly. Tell its agent: rebase on main, resolve the conflicts, re-run the tests.
4. **Cross-review Forge changes.** Any pull request that changes `forge/src` or `forge/templates` is reviewed by the other agent before you merge it. The review prompts are in the section above.
5. **Status files prove the order.** Each pull request adds `docs/status/<session>.md`. A session checks that the status file of every session it needs is on `main` before it starts, so a step started too early stops itself.

**Settings.** Claude Code: Sonnet, medium effort, Ultracode off for CC-1 and on from CC-2. Codex: its default model and settings, as cloud tasks unless a row says otherwise. A Codex cloud task ends with a diff; you create the pull request from it.

### Step 0: setup, once

- [ ] Commit three files on `main`: this plan as `docs/BUILD_PLAN.md`, `docs/SESSION_PROMPTS.md` and `AGENTS.md`.
- [ ] In Codex settings, create a cloud environment for `mbaliga/Alloy` with the setup script `cd forge && npm ci`.
- [ ] Leave the agent's internet access off. The setup script has internet; the sessions do not need it.
- [ ] Turn on Codex code review for the repository, so `@codex review` works on pull requests.
- [ ] Read the Licensing section and send the licence texts to a lawyer. Commit the approved texts under `docs/licences/`. CX-L1 has to merge before step 4.
- [ ] Optional, before step 2: give Claude Code's environment a model key and a spend cap for the benchmark's real-model run. Never commit the key.

### The schedule

Twenty-one steps cover the whole plan. Steps 1 to 9 take enclosures to 100%. Steps 10 to 21 build the rest of the family and open the capabilities Creo gates. The two unnumbered rows are the licensing sessions.

| Step | Claude Code | Codex | Start when | Your part |
| --- | --- | --- | --- | --- |
| 1 | CC-1: T1 no silent invalid solids | CX-1: T3 browser tests in CI | Step 0 done | Check that CI is green on CX-1's own pull request. That run is its proof. |
| 2 | CC-2: E1 benchmark | CX-2: T2 roadmap matches main | Step 1 merged | From here on, ask a larger model in chat for the E5 and DR-1 design notes and commit them to `docs/notes/`. |
| 3 | CC-3: E2 tool registry and CLI | CX-3: E6 part 1, the IDF reader | Step 2 merged |  |
| Before 4 | None | CX-L1: L-1 licence switch | Any time, once you approve the licence texts | Have a lawyer check the texts first. Merge this before step 4, or the new architectures are published under the old terms, free for non-commercial use. |
| 4 | CC-4: E3 clamshell | CX-4: E6 part 2, board diff and `--watch` | Step 3 merged |  |
| 5 | CC-5: E4 snap-fit and slide lid | CX-5: CORE-2 MCP server | Step 4 merged |  |
| 6 | CC-6: E7 parts with meaning | CX-6: E9 timing page | Step 5 merged | When CX-6 is merged, run the timing page on your phone and on a laptop with a real GPU, and paste the numbers where it says. |
| 7 | CC-7: E5 real part shapes | CX-7: DR-1 constraint solver | Step 6 merged; both design notes committed |  |
| 8 | CC-8: E8 mounts and templates as extensions | CX-8: RN-1 real Elmer | Step 7 merged | Run CX-8 with the Codex CLI on a machine of yours that has Docker. |
| 9 | CC-9: Phase 1 close-out | CX-9: RN-2 reference files and `validated` | Step 8 merged; timing numbers pasted | Read the close-out. If it lists misses, run fix sessions in the Claude Code lane and repeat CC-9 before going on. |
| Before 10 | CC-L2: L-2 licence keys | None | Step 9 and CX-L1 merged | Run it before CC-10. Forge cannot be sold until it is merged. |
| 10 | CC-10: CORE-1 shared tokens | CX-10: X-7 thermal and flow sign-off | Step 9 merged; Slicer engine decided | Decide the Slicer engine first. Ask a larger model for the Slicer comparison and the FG-4 design note. |
| 11 | CC-11: CORE-3 core and kernel packages | CX-11: SL-2 G-code parity gate | Step 10 merged | Open no other session that touches `forge/` until CC-11 is merged. |
| 12 | CC-12: CORE-4 white-label config | CX-12: DR-2 Draft v1 | Step 11 merged |  |
| 13 | CC-13: FG-1 missing modify tools | CX-13: X-5 fatigue with confidence | Step 12 merged | Give CX-13 one measured result to compare against. |
| 14 | CC-14: DR-3 Forge sketches on the solver | CX-14: SL-3 Forge to Slicer handoff | Step 13 merged | When CX-14 is merged, run the print pilot (SL-4) on the A1 mini and record it. |
| 15 | CC-15: X-1 moulding checks | CX-15: DR-4 drawings from a Forge model | Step 14 merged |  |
| 16 | CC-16: FG-2 light assemblies | CX-16: DR-5 drafter agent | Step 15 merged |  |
| 17 | CC-17: FG-4 surfacing | CX-17: X-2 tolerances | Step 16 merged; FG-4 note committed |  |
| 18 | CC-18: FG-3 local version history | CX-18: X-6 ECAD round trip | Step 17 merged |  |
| 19 | CC-19: RN-3 verifier agent | CX-19: X-3 clearance and creepage | Step 18 merged |  |
| 20 | CC-20: X-4 shape optimisation | CX-20: SL-5 print-engineer agent | Step 19 merged; print pilot recorded |  |
| 21 | CC-21: X-8 basic sheet metal | None | Step 20 merged |  |

**Each step, in order:** start the two sessions with their prompts; when a pull request opens, get its cross-review if it touches Forge's core; pass the findings back to the author's session; merge one, then the other; move to the next row.

**If the Slicer engine is still undecided at step 10,** only the Slicer sessions wait. Every other session in steps 10 and 11 can start.

### Claude Code lane

Twenty-two sessions, all inside Forge's core or the packages cut from it. The Done list for each milestone is in its phase table below; this table says what the session is for, what must be on `main` first, and where it may edit.

| Session | Milestone | What Claude Code does | Needs first | Works in |
| --- | --- | --- | --- | --- |
| CC-1 | T1 | Validates every B-rep feature, so an invalid solid fails loudly and the scorecard reads validity. | Plan on `main` | `forge/src/occt`, `forge/src/checks.js`, Forge tests |
| CC-2 | E1 | Builds the synthetic reference boards and the benchmark runner, and records the first numbers. | CC-1 | `forge/tools`, a new benchmark folder |
| CC-3 | E2 | Puts read, apply, build, check, render and export behind one tool registry, with a command line on top. | CC-2 | `forge/src` (AI and extension API), a new CLI |
| CC-4 | E3 | Adds the clamshell: split halves, lip and groove, bosses on the mounting holes, three new checks. | CC-3, CX-3 | `forge/templates`, `forge/src` |
| CC-5 | E4 | Adds the snap-fit and slide-lid architectures and the snap strain check. | CC-4 | `forge/templates`, `forge/src` |
| CC-6 | E7 | Adds the component library, button cap, light pipe and text features. | CC-5, CX-3 | `forge/src`, `forge/examples/ext` |
| CC-7 | E5 | Keeps B-rep on STEP import and lets keep-outs follow real part shapes. | CC-6, CX-4, E5 note | `forge/src`, `forge/templates` |
| CC-8 | E8 | Ships rail, wall and desk mounts and one style pack as extensions. | CC-7 | `forge/src/ext`, `forge/examples/ext` |
| CC-9 | Phase 1 close-out | Runs the benchmark on every architecture, records pass rate, rounds and spend, updates the roadmap, and lists anything short of 100%. | CC-8, CX-4, timing numbers pasted | Benchmark results, `docs/` |
| CC-L2 | L-2 | Adds offline, signed licence files and the Student, Personal, Commercial and White-label editions to Forge. | CC-9, CX-L1 | Forge's export and settings code, a key-issuing script |
| CC-10 | CORE-1 | Creates the shared tokens package and makes Forge read machines and theme from it. | CC-9, CX-L1 | `packages/tokens` (new), `forge/src` |
| CC-11 | CORE-3 | Moves the document model and the kernel into shared packages with no behaviour change. | CC-9 | All of `forge/src`, with no other Forge session open |
| CC-12 | CORE-4 | Makes a client-branded build come from the config file alone. | CC-10, CC-11 | Forge's build, `packages/tokens` |
| CC-13 | FG-1 | Adds face draft, face offset, variable fillet, path pattern and per-face shell. | CC-11 | The kernel package, `forge/src` |
| CC-14 | DR-3 | Moves Forge sketches onto the solver: constraints, dimensions, holes in profiles, picked faces. | CC-11, CX-12 | Forge's sketch code |
| CC-15 | X-1 | Adds the moulding check pack and its fix ops. | CC-13 | `forge/src`, a new extension |
| CC-16 | FG-2 | Adds mates, assembly interference and a parts list. | CC-13 | `forge/src` |
| CC-17 | FG-4 | Adds boundary blend, fill and thicken on the B-rep kernel. | CC-16, FG-4 note | The kernel package, `forge/src` |
| CC-18 | FG-3 | Adds named versions and branches of the project file. | CC-11 | `forge/src` |
| CC-19 | RN-3 | Builds the verifier agent, which runs a mesh study on the Runner and compares it with the estimate. | CC-11, CX-9 | Forge's analysis code |
| CC-20 | X-4 | Adds the shape optimiser that proposes ribs and wall changes as typed ops. | CX-13 | `forge/src`, a new extension |
| CC-21 | X-8 | Adds basic sheet metal with a flat pattern. | CC-13, CX-15 | The kernel package, `forge/src` |

### Codex lane

Twenty-one sessions, almost all outside Forge's core. E6 is one milestone run as two sessions: part 1 is the reader, part 2 is the re-import diff and `--watch`.

| Session | Milestone | What Codex does | Needs first | Works in |
| --- | --- | --- | --- | --- |
| CX-1 | T3 | Runs the browser tests in CI on every pull request, and lists the setup lines both agents need to run browser tests themselves. | Plan on `main` | `.github/workflows` |
| CX-2 | T2 | Re-marks every roadmap status line against the code and the tests. | CC-1, CX-1 | The roadmap files in `docs/` |
| CX-L1 | L-1 | Places the licence texts you approved in each directory, updates every licence reference and adds a CI licence check. Writes no licence text of its own. | Licence texts approved by you | Licence files, the README, the docs, the CI workflow |
| CX-3 | E6 part 1 | Writes the IDF reader: outline, holes, keep-out areas, placements, reference designators and heights become the same project a STEP import gives. | CC-1 | A new ECAD module in Forge, one hook in the import code, test fixtures |
| CX-4 | E6 part 2 | Adds the board diff on re-import and `--watch` in the command line. | CX-3, CC-3 | The ECAD module, the CLI |
| CX-5 | CORE-2 | Builds the MCP server over the tool registry. | CC-3 | `packages/mcp` (new) |
| CX-6 | E9 | Builds the one-tap timing page and the place to paste results. | CC-1 | `forge/tools` |
| CX-7 | DR-1 | Builds the 2D constraint solver as a package with a test corpus. | DR-1 note | A new solver package |
| CX-8 | RN-1 | Runs the Runner against real Elmer and unskips the validation cases. | CC-1 | `runner/`, on a machine with Docker |
| CX-9 | RN-2 | Adds the reference files so one thermal and one structural analysis can return `validated`. | CX-8 | `runner/`, Forge's validation files |
| CX-10 | X-7 | Validates the heat and airflow packages through the Runner. | CX-9 | The heat and airflow packages in `forge/examples/ext` |
| CX-11 | SL-2 | Gets the chosen slicing engine through the strict G-code parity gate. | Slicer engine decided | `android/`, `slicer-ports/` |
| CX-12 | DR-2 | Builds Draft v1 to the spec. | CX-7, CC-11 | The Draft app (new) |
| CX-13 | X-5 | Gives the fatigue and durability packages datasheet materials and one measured comparison. | CX-9, your measured result | The durability packages, the materials file |
| CX-14 | SL-3 | Makes Forge's 3MF plate open in the Slicer with the machine and material from the tokens. | CX-11, CC-10 | `android/`, one change in Forge's export |
| CX-15 | DR-4 | Builds drawings from a Forge model: views, sections, dimensions, title block, PDF and DXF. | CX-12, CC-14 | The Draft app |
| CX-16 | DR-5 | Builds the drafter agent. | CX-15 | The Draft app |
| CX-17 | X-2 | Adds fit classes, the 1D stack-up check and basic GD&T symbols. | CX-15 | The Draft app, Forge's dimension ops |
| CX-18 | X-6 | Adds IDX export of proposed changes back to the layout tool. | CX-4, CC-11 | The ECAD module |
| CX-19 | X-3 | Adds the clearance and creepage check on a richer ECAD import. | CX-18 | The ECAD module, one new Forge check |
| CX-20 | SL-5 | Builds the print-engineer agent. | CX-14, print pilot recorded | `android/` |

Six Codex sessions edit Forge's core and so get a Claude Code review before merge: CX-3, CX-4, CX-14, CX-17, CX-18 and CX-19. CX-11 may also need your own machine if the engine build is too heavy for a cloud task.

## Phase 0: trust

Three small milestones make Forge's results safe to rely on, and nothing in Phase 1 starts before T1 is merged.

| Id | Milestone | Done when | Start in |
| --- | --- | --- | --- |
| T1 | **No silent invalid solids.** Validate after every B-rep feature; an invalid result fails the feature with a plain message, and the scorecard's solid-body row reads validity. | The four review cases are tests and behave: fillet radius 2.5 and 3 on a 10 × 10 × 4 box fails cleanly; a sweep along a bulge-arc path is valid or fails; hollow on a ruled loft is valid or fails; closed hollow on a filleted box works or gives a plain message, never raw kernel text. A project holding an invalid body fails its check. | `src/occt/session.js`, `src/occt/modify.js`, `src/occt/checks.js`, `src/checks.js`, `test_modelling.mjs` |
| T2 | **Roadmap matches main.** Re-mark every status line in `docs/FORGE_ROADMAP.md` against the code and tests. | No line calls a merged package unmerged; each `[x]` names its test. | `docs/FORGE_ROADMAP.md`, `forge/examples/ext/` |
| T3 | **Browser tests in CI.** Install Playwright and Chrome in `forge.yml` and run a smoke subset on every PR. | The point-and-improve, modelling, assembly and phone tests run in CI and a failure blocks the merge; total CI time stays under the job limit. | `.github/workflows/forge.yml`, `forge/test_ui_point.mjs` |

## Phase 1: the enclosure job to 100%

Nine milestones take Forge from one enclosure architecture on box-shaped parts to any board in any of four architectures, measured on a benchmark. All of them are in `forge/`. The order assumes 3D printing comes before moulding and that the clamshell is the next architecture; both are open questions in the review.

**100% means:** on every benchmark board, a one-line brief returns at least one enclosure in the requested architecture with all hard checks green, within the spend cap, and a pointed follow-up request changes only what was pointed at.

| Id | Milestone | Done when | Start in |
| --- | --- | --- | --- |
| E1 | **Benchmark and a real-model run.** A folder of synthetic reference boards with expected checks, a runner that reports pass rate, rounds and spend, and a path for private boards outside the repo. | `npm run benchmark` prints the table for the rules reader and, when a key is present in the environment, for a real model. The first real-model numbers are recorded in the roadmap, good or bad. | `tools/synth-boards.mjs`, `src/design-loop.js`, `test_loop.mjs` |
| E2 | **Tool registry and CLI** \[F4, F5\]. One registry (read, apply ops, build, check, render, export) used by the in-app agent and a command line. | `alloy-forge run --board b.step --brief brief.md --variants 3 --out out/` writes STEP, 3MF, the scorecard and the report with no browser. The in-app agent calls the same registry. | `src/ai.js`, `src/ext/api.js`, `src/occt/session.js` |
| E3 | **Clamshell architecture.** Two halves split on a parting plane, a lip and groove, screw bosses placed on the board's mounting holes, standoffs under the board. A new `architecture` field on the enclosure; the sleeve stays the default. | "two-part case with screws" by prompt passes the exact scorecard on every benchmark board that has mounting holes; boards without them get edge clamps and the reply says so. New checks: boss wall, screw engagement, lip clearance. | `templates/pcb-enclosure/`, `src/assembly-design.js`, `src/occt/checks.js` |
| E4 | **Snap-fit and slide-lid architectures.** Cantilever snaps sized from the material, and a sliding lid on rails. | Both build by prompt and pass on the benchmark; a snap check reports strain at assembly against the material's limit and labels it an estimate. | as E3, `analysis/materials.json` |
| E5 | **Real part shapes.** Keep B-rep when a STEP is imported, and let a keep-out be the part's own shape grown by the clearance. Boxes stay as the fast default. | The exact interference and wall checks run against part shapes; on a board with a tall angled part the envelope is smaller than the box version; an imported STEP body can take a fillet. Import time for the 200-part test assembly is reported. | `src/io.js`, `src/assembly.js`, `src/occt/session.js`, `templates/pcb-enclosure/generate.js` |
| E6 | **Read the layout tool.** Import IDF (`.emn` and `.emp`): outline, holes, keep-out areas, placements with reference designators and heights. Then a board diff. | An IDF pair becomes the same project a STEP import gives, with mounting holes and keep-outs marked. Re-importing a changed board lists what moved and marks the enclosure out of date; `--watch` in the CLI re-runs the loop. | `src/io.js`, `src/pcb-tags.js`, `src/part-ops.js` |
| E7 | **Parts with meaning.** A component library extension (USB-C, micro-USB, JST-PH, barrel jack, tactile switches, LEDs, coin cells, LiPo pouches) and three features: button cap with travel, light pipe, and engraved or embossed text. | Tagging a part as USB-C produces a requirement the checker verifies (opening size, plug clearance). "Add a button over SW1" and "label this port USB" work by rules and by model. | `src/pcb-ui.js`, `src/local-focus.js`, `src/tools.js`, `docs/EXTENSIONS_SPEC.md` |
| E8 | **Mounts and templates as extensions** \[F6\]. Rail-mount housing, wall and desk mounts, and one style pack, each shipped as an extension. | A template and a style pack install, change the loop's output measurably, and uninstall without breaking a saved project. | `src/ext/`, `examples/ext/sample-rib/` |
| E9 | **Measured on real devices.** Timings for the starter design and one analysis on a mid-range phone and a laptop with a real GPU, recorded in the roadmap. | The numbers exist. The owner runs the devices; the session prepares a one-tap timing page and a place to paste results. | `src/analysis/eta.js`, `tools/demo-drive.mjs` |

E1 and E2 come first because every later milestone reports against the benchmark through the CLI. E3 is the largest single gain in coverage. E5 changes the kernel path for imports and deserves a short design note before code.

## Phase 2: the family, one specialised agent per app

Each app gets one job, one agent built for that job, and one deterministic judge that the agent cannot overrule. The lanes below are independent after CORE-1 and can run in parallel sessions.

| App | Job | Its agent | The agent's tools | Its judge |
| --- | --- | --- | --- | --- |
| Forge | A solid, checked part | Designer and critic in a loop | Typed ops, build, check, render, export | The exact scorecard |
| Draft | Precise 2D and drawings | Drafter: infers constraints, dimensions a sketch, lays out a drawing from a model | Sketch ops, the constraint solver, view and dimension ops | Solver state (fully constrained, no conflict) and drawing rules |
| Slicer | Printable G-code | Print engineer: picks orientation, supports and profile from a goal such as strong, fast or pretty | Profile ops, slice, inspect layers | The parity gates and G-code checks |
| Runner | Physics you can trust | Verifier: sets up the case, meshes, runs a mesh study, compares with the in-browser estimate | The job API | Convergence and reference files |
| Core | One document, one registry | Orchestrator: an outside agent drives board to STEP to G-code through MCP | Every app's registry | Each app's own judge |

### Core lane

| Id | Milestone | Done when |
| --- | --- | --- |
| CORE-1 | **Shared tokens** \[S1\]. `packages/tokens/` with machines, theme and the `alloy.config.json` schema. Licensed MIT once L-1 is merged. | Forge has no literal bed size or theme colour outside the tokens; a script fails when a Slicer profile disagrees with `machines.json`. |
| CORE-2 | **MCP server** \[F5\] over the E2 registry, stdio first. | Claude Code builds, checks and exports an enclosure through MCP alone. |
| CORE-3 | **Core and kernel packages** \[F0, S3, S4\], started when Draft needs them. | Forge imports `packages/core` and `packages/kernel` with no behaviour change and all suites green. |
| CORE-4 | **White-label config** \[F7\]. | A client-branded build comes from the config file alone. |

### Draft lane

| Id | Milestone | Done when |
| --- | --- | --- |
| DR-1 | **2D constraint solver** as a package: coincident, parallel, perpendicular, tangent, equal, horizontal, vertical, distance, angle, radius. Design note first. | A test corpus of sketches solves; over- and under-constrained states are reported with the entities involved; drag keeps constraints. |
| DR-2 | **Draft v1** per `docs/DRAFT_SPEC.md`. | The v1 cut in the spec, on a phone and a desktop. |
| DR-3 | **Forge sketches on the solver.** Constraints, driving dimensions, holes inside profiles, sketch on a picked face. | A dimension edit regenerates the solid; the F8 sketch gaps in the roadmap are closed. |
| DR-4 | **Drawings from a Forge model.** Standard views, sections, driving dimensions, a title block, PDF and DXF export. | A two-part enclosure gives a drawing a machinist can quote from; changing the model updates it. |
| DR-5 | **The drafter agent.** | "Fully dimension this" and "make a drawing of the cap" return ops the solver and drawing rules accept. |

### Slicer lane

| Id | Milestone | Done when |
| --- | --- | --- |
| SL-1 | **Close the engine decision.** Owner decision with a written comparison of the three routes. | One route is chosen and recorded; the rejected trees are removed from the shipping build. |
| SL-2 | **Pass the G-code parity gate** on the chosen engine, thresholds unchanged. | Strict parity passes on all fixtures in CI. |
| SL-3 | **Forge to Slicer handoff.** The 3MF plate opens in the Slicer with the machine and material from the shared tokens. | One tap from Forge's export to a sliced plate; the build-volume and overhang checks in Forge use the same profile the Slicer slices with. |
| SL-4 | **Physical pilot** on the A1 mini. Owner runs the prints. | The no-support PLA fixtures print and are recorded. |
| SL-5 | **The print-engineer agent.** | A goal in words returns profile ops; the estimate of time and filament is shown before slicing. |

### Runner lane

| Id | Milestone | Done when |
| --- | --- | --- |
| RN-1 | **Run against real Elmer** in the container, on a machine you run. | The thermal and structural reference cases run; the skipped validation cases are no longer skipped. |
| RN-2 | **Reference files and the `validated` label.** | One thermal and one structural analysis can return `validated` under the rules already in the spec. |
| RN-3 | **The verifier agent.** | "Check this heat result properly" runs the case with a mesh study, after the consent dialog, and reports agreement with the estimate. |

### Forge lane (general modelling)

| Id | Milestone | Done when |
| --- | --- | --- |
| FG-1 | **Modify tools that are missing:** face draft, face offset, variable-radius fillet, path pattern, shell with per-face thickness. | Each is a feature type on the B-rep kernel with tests and rules words. |
| FG-2 | **Light assemblies.** Mates between bodies (coincident, concentric, distance), an interference check across the assembly, a parts list. | The clamshell with its screws and board is one assembly with a BOM. |
| FG-3 | **Local version history.** Named versions and branches of the project file, with a diff of ops. | A variant can be branched, compared and merged back, with no server. |
| FG-4 | **Surfacing on the B-rep kernel.** Boundary blend and fill surfaces, thicken, and organic forms moved off the mesh kernel. Design note first. | A styled, curved enclosure skin exports as true surfaces in STEP. |

## Phase 3: opening what Creo keeps in its upper tiers

Each row takes a capability Creo reserves for a higher package or a paid extension and ships it as an Alloy extension with a prompt in front of it. Tier placement is from a reseller's feature table read on 9 Dec 2026 ([TriStar](https://www.tristar.com/creo-parametric/software-pricing/)) and PTC's [packages page](https://www.ptc.com/en/products/creo/packages).

These packs are not free. Creo gates the same capabilities by high price and a subscription. Alloy puts them in Forge, the paid app of the family: free for students and discounted for non-commercial use.

| Id | Capability | Where Creo keeps it | Alloy form | The prompt it answers | Lives in |
| --- | --- | --- | --- | --- | --- |
| X-1 | Moulding checks: draft analysis, uniform wall, rib ratio, undercuts, parting line | Mould design from the third package up | Check pack plus fix ops (add draft, thin a rib) | "Make this mouldable" | Forge |
| X-2 | Tolerances: fit classes on mating features, a 1D stack-up, basic GD&T on drawings | GD&T Advisor from the third package up | Ops on dimensions, a stack-up check, drawing symbols | "Will the cap always fit?" | Draft, Forge |
| X-3 | Clearance and creepage between conductors and the enclosure or fasteners | Top package only | A check between conductors and metal parts. It needs conductor and voltage data, which IDF does not carry, so it waits for a richer ECAD import | "Is this safe at 230 V?" | Forge |
| X-4 | Shape optimisation: stiffen or lighten under the Strength loads | Top package only | An optimiser on the voxel core that proposes ribs and wall changes as typed ops | "Lighter, same stiffness" | Forge, Runner |
| X-5 | Fatigue and durability with real confidence | Fatigue Advisor from the fourth package up | The built A6 packages, with datasheet materials and one measured comparison | "Will it survive five years of use?" | Forge, Runner |
| X-6 | ECAD round trip: propose a connector move or a keep-out back to the layout tool | A separate collaboration extension | IDX export of proposed changes | "Move J3 two millimetres and tell the board designer" | Forge |
| X-7 | Thermal and flow you can sign off | Advanced simulation in the upper packages | The built heat and airflow packages, validated through RN-2 | "Does it need a fan?" | Forge, Runner |
| X-8 | Basic sheet metal: base flange, edge flanges, bends with relief, a flat pattern, DXF of the flat for laser cutting | In every package. It is here for coverage, not because Creo gates it | Feature types on the B-rep kernel, plus checks for minimum bend radius, flange length and hole-to-bend distance | "A folded steel lid for this case" | Forge, Draft |

**Order within Phase 3:** X-1 first if the client moulds, otherwise X-2. X-8 comes last and needs DR-4 for the flat-pattern DXF. X-3 is specific to electronics enclosures and sits in Creo's top package, which makes it the clearest single proof of the strategy.

**A caution on X-4, X-5 and X-7.** These are only worth shipping with honest validity labels. The current rule holds: nothing is `validated` until a real solver, a converged mesh study and a reference case say so.

## Decisions only the owner can make

These decisions gate milestones, and an agent should stop at each open one rather than choose. Licensing is settled in the Licensing section, subject to your approval of the texts.

| Decision | Gates | Default if undecided |
| --- | --- | --- |
| Does the client print or mould? | Order of E4, X-1, X-2 | Print first |
| Which architecture follows the sleeve? | E3, E4 | Clamshell, then snap-fit |
| Which Phase 3 packs are free and which belong to the paid Forge licence? | All of Phase 3 | Decided: not free. The packs are part of the paid product, free for students and discounted for non-commercial use. |
| Licence of `packages/tokens/` and the conformance corpus (decision D7 in the family plan) | CORE-1 | Decided: MIT. L-1 puts it in place. |
| The Slicer's engine route | SL-1 to SL-5 | Wait; no Slicer work beyond tooling |
| A model key and a spend cap for benchmark runs | E1's real-model numbers | Rules reader only |
| Where the private client boards live | E1 | Synthetic boards only |
| Approve the licence texts, checked by a lawyer | L-1, and through it everything from step 4 | The current terms stay: Forge free for non-commercial use |
| Prices for the Personal, Commercial and White-label licences | The first sale, not the build | None |
| Whether Forge's source stays public after the switch, and whether paid packs live in a private repo | L-1 and the Phase 3 packs | Public, under the trial licence |
| Whether to restart the public history at the licence switch, or leave today's Forge up as a free non-commercial baseline | L-1 | Leave the history up |

**On model choice.** Sonnet at medium effort with Ultracode fits most of this plan, because the milestones are scoped and the four roles and the cross-review give it a second pair of eyes. Four milestones turn on a design choice that is expensive to reverse: E5 (how imported B-rep is stored and referenced), DR-1 (the solver's architecture), SL-1 (the engine route) and FG-4 (surfacing on Open CASCADE). For those, a short design note from a larger model before the build session is worth its cost.

**On order.** Follow the session schedule, which gives the order step by step. Each lane table says what a session needs first.
