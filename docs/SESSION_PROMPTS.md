# Alloy session prompts

One prompt per session, already filled in. Copy the whole block for the session you are starting and paste it as the first message. Change nothing except a pull request number where one is asked for.

- **Claude Code sessions:** Sonnet, medium effort. Prompts that begin with `ultracode:` turn Ultracode on for that session; CC-1 has none on purpose.
- **Codex sessions:** default model and settings, as a cloud task on the `mbaliga/Alloy` environment, unless the entry says to run it on your own machine.
- **After a session:** when its pull request is open, do the review listed under it, pass the findings back to the same session, then merge.
- **Order:** follow the step table in `docs/BUILD_PLAN.md`. Each prompt also checks its own prerequisites and stops if one is missing.

## Step 1

### CC-1 · T1 · no silent invalid solids

Where: Claude Code · Sonnet · medium effort · Ultracode off

```text
You are the Claude Code lane. Work on session CC-1, milestone T1 (no silent invalid solids), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the T1 row in the plan and the CC-1 row in the Claude Code lane table.
2. Prerequisites. No earlier session is needed. Check that docs/BUILD_PLAN.md is on main.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-1 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-1.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for T1 in docs/BUILD_PLAN.md
```

### CX-1 · T3 · browser tests in CI

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-1, milestone T3 (browser tests in CI), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the T3 row in the plan and the CX-1 row in the Codex lane table.
2. Prerequisites. No earlier session is needed. Check that docs/BUILD_PLAN.md is on main.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-1 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-1.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: AGENTS.md is already in the repo; leave it as it is. In the status file, list the exact setup lines an agent environment needs to run the browser tests. You cannot see the CI run from inside the task; say so, and I will check it on the pull request.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 2

### CC-2 · E1 · benchmark and a real-model run

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-2, milestone E1 (benchmark and a real-model run), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E1 row in the plan and the CC-2 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-1.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-2 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-2.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: If no model key is set in the environment, run the rules reader only and say so in the status file.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E1 in docs/BUILD_PLAN.md
```

### CX-2 · T2 · roadmap matches main

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-2, milestone T2 (roadmap matches main), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the T2 row in the plan and the CX-2 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CC-1.md, docs/status/CX-1.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-2 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-2.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: This session may edit the roadmap files. It changes no code.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 3

### CC-3 · E2 · tool registry and CLI

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-3, milestone E2 (tool registry and CLI), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E2 row in the plan and the CC-3 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-2.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-3 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-3.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E2 in docs/BUILD_PLAN.md
```

### CX-3 · E6 part 1 · the IDF reader

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-3, milestone E6 part 1 (the IDF reader), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the E6 row in the plan and the CX-3 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CC-1.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-3 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-3.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Part 1 is the reader only: the first sentence of E6's Done list. Leave the re-import diff and --watch for CX-4. Put the reader in a new module and add one hook in Forge's import code.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for E6 in docs/BUILD_PLAN.md and docs/status/CX-3.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Before 4: licensing session

### CX-L1 · L-1 · licence switch

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-L1, milestone L-1 (licence switch), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the L-1 row in the plan and the CX-L1 row in the Codex lane table.
2. Prerequisites. No earlier session is needed. Check that docs/BUILD_PLAN.md is on main.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-L1 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-L1.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Use only the licence texts I committed under docs/licences/. Write no licence text of your own. If the text for any directory in the plan's Licensing table is missing from docs/licences/, stop and tell me which.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read every licence file in the pull request yourself and compare it with the text your lawyer approved.

## Step 4

### CC-4 · E3 · clamshell architecture

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-4, milestone E3 (clamshell architecture), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E3 row in the plan and the CC-4 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-3.md, docs/status/CX-3.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-4 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-4.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: Before you start, check that docs/status/CX-L1.md is on main. If it is not, tell me: this work would be published under the old licence terms. Go on only if I say so.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E3 in docs/BUILD_PLAN.md
```

### CX-4 · E6 part 2 · board diff and --watch

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-4, milestone E6 part 2 (board diff and --watch), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the E6 row in the plan and the CX-4 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-3.md, docs/status/CC-3.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-4 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-4.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Part 2 is the second sentence of E6's Done list: the diff on re-import and --watch in the command line.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for E6 in docs/BUILD_PLAN.md and docs/status/CX-4.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Step 5

### CC-5 · E4 · snap-fit and slide-lid architectures

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-5, milestone E4 (snap-fit and slide-lid architectures), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E4 row in the plan and the CC-5 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-4.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-5 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-5.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E4 in docs/BUILD_PLAN.md
```

### CX-5 · CORE-2 · MCP server

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-5, milestone CORE-2 (MCP server), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the CORE-2 row in the plan and the CX-5 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CC-3.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-5 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-5.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 6

### CC-6 · E7 · parts with meaning

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-6, milestone E7 (parts with meaning), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E7 row in the plan and the CC-6 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-5.md, docs/status/CX-3.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-6 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-6.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E7 in docs/BUILD_PLAN.md
```

### CX-6 · E9 · timing page

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-6, milestone E9 (timing page), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the E9 row in the plan and the CX-6 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CC-1.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-6 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-6.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Build the one-tap timing page and the place to paste results. I run it on the real devices afterwards; do not invent timings.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 7

### CC-7 · E5 · real part shapes

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-7, milestone E5 (real part shapes), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E5 row in the plan and the CC-7 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-6.md, docs/status/CX-4.md. This design note must be on main: docs/notes/E5.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-7 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-7.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: Follow the design note docs/notes/E5.md. If you disagree with it, stop and tell me before building.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E5 in docs/BUILD_PLAN.md
```

### CX-7 · DR-1 · 2D constraint solver

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-7, milestone DR-1 (2D constraint solver), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the DR-1 row in the plan and the CX-7 row in the Codex lane table.
2. Prerequisites. This design note must be on main: docs/notes/DR-1.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-7 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-7.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Follow the design note docs/notes/DR-1.md. If you disagree with it, stop and tell me before building.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 8

### CC-8 · E8 · mounts and templates as extensions

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-8, milestone E8 (mounts and templates as extensions), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the E8 row in the plan and the CC-8 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-7.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-8 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-8.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for E8 in docs/BUILD_PLAN.md
```

### CX-8 · RN-1 · Runner against real Elmer

Where: Codex CLI on your own machine with Docker (not a cloud task)

```text
You are the Codex lane. Work on session CX-8, milestone RN-1 (Runner against real Elmer), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the RN-1 row in the plan and the CX-8 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CC-1.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-8 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-8.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: This session needs Docker. If Docker is not available where you are running, stop and tell me; do not simulate the solver.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 9

### CC-9 · Phase 1 close-out · close-out

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-9, the Phase 1 close-out, from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the Phase 1 section of the plan and the CC-9 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-8.md, docs/status/CX-4.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-9 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-9.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: This session builds nothing new. Run the benchmark on every architecture (sleeve, clamshell, snap-fit, slide lid, rail mount). Record pass rate, rounds and spend in docs/status/CC-9.md. Check the device timings from E9 are pasted in; if not, stop and tell me. Update docs/FORGE_ROADMAP.md from the status files (this session may edit the roadmap). End with a plain list of anything short of the plan's definition of 100%.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review: check every number in docs/status/CC-9.md against the benchmark output, and the roadmap marks against the status files
```

### CX-9 · RN-2 · reference files and the validated label

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-9, milestone RN-2 (reference files and the validated label), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the RN-2 row in the plan and the CX-9 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-8.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-9 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-9.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Before 10: licensing session

### CC-L2 · L-2 · licence keys in Forge

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-L2, milestone L-2 (licence keys in Forge), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the L-2 row in the plan and the CC-L2 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-9.md, docs/status/CX-L1.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-L2 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-L2.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: No network call may be added. The key check must work offline.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for L-2 in docs/BUILD_PLAN.md
```

## Step 10

### CC-10 · CORE-1 · shared tokens

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-10, milestone CORE-1 (shared tokens), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the CORE-1 row in the plan and the CC-10 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-9.md, docs/status/CX-L1.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-10 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-10.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: packages/tokens is licensed MIT, as the plan's Licensing section says.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for CORE-1 in docs/BUILD_PLAN.md
```

### CX-10 · X-7 · thermal and flow sign-off

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-10, milestone X-7 (thermal and flow sign-off), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the X-7 row in the plan and the CX-10 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-9.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-10 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-10.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 11

### CC-11 · CORE-3 · core and kernel packages

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-11, milestone CORE-3 (core and kernel packages), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the CORE-3 row in the plan and the CC-11 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-9.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-11 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-11.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: This session moves most of forge/src. Before you start, ask me to confirm that no other session touching forge/ is open.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for CORE-3 in docs/BUILD_PLAN.md
```

### CX-11 · SL-2 · G-code parity gate

Where: Codex · cloud task, or the Codex CLI on your own machine if the engine build is too heavy

```text
You are the Codex lane. Work on session CX-11, milestone SL-2 (G-code parity gate), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the SL-2 row in the plan and the CX-11 row in the Codex lane table.
2. Prerequisites. Ask me to confirm the Slicer engine route (SL-1) before you build. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-11 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-11.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: Thresholds stay as they are. If the engine build cannot run where you are, stop and tell me.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 12

### CC-12 · CORE-4 · white-label config

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-12, milestone CORE-4 (white-label config), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the CORE-4 row in the plan and the CC-12 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-10.md, docs/status/CC-11.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-12 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-12.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for CORE-4 in docs/BUILD_PLAN.md
```

### CX-12 · DR-2 · Draft v1

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-12, milestone DR-2 (Draft v1), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the DR-2 row in the plan and the CX-12 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-7.md, docs/status/CC-11.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-12 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-12.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 13

### CC-13 · FG-1 · missing modify tools

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-13, milestone FG-1 (missing modify tools), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the FG-1 row in the plan and the CC-13 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-11.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-13 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-13.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for FG-1 in docs/BUILD_PLAN.md
```

### CX-13 · X-5 · fatigue with confidence

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-13, milestone X-5 (fatigue with confidence), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the X-5 row in the plan and the CX-13 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-9.md. Ask me to confirm the measured result to compare against before you build. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-13 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-13.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 14

### CC-14 · DR-3 · Forge sketches on the solver

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-14, milestone DR-3 (Forge sketches on the solver), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the DR-3 row in the plan and the CC-14 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-11.md, docs/status/CX-12.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-14 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-14.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for DR-3 in docs/BUILD_PLAN.md
```

### CX-14 · SL-3 · Forge to Slicer handoff

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-14, milestone SL-3 (Forge to Slicer handoff), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the SL-3 row in the plan and the CX-14 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-11.md, docs/status/CC-10.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-14 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-14.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: You may make one change in Forge's export code. Keep it as small as the handoff needs.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for SL-3 in docs/BUILD_PLAN.md and docs/status/CX-14.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Step 15

### CC-15 · X-1 · moulding checks

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-15, milestone X-1 (moulding checks), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the X-1 row in the plan and the CC-15 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-13.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-15 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-15.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for X-1 in docs/BUILD_PLAN.md
```

### CX-15 · DR-4 · drawings from a Forge model

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-15, milestone DR-4 (drawings from a Forge model), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the DR-4 row in the plan and the CX-15 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-12.md, docs/status/CC-14.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-15 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-15.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 16

### CC-16 · FG-2 · light assemblies

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-16, milestone FG-2 (light assemblies), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the FG-2 row in the plan and the CC-16 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-13.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-16 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-16.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for FG-2 in docs/BUILD_PLAN.md
```

### CX-16 · DR-5 · the drafter agent

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-16, milestone DR-5 (the drafter agent), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the DR-5 row in the plan and the CX-16 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-15.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-16 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-16.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 17

### CC-17 · FG-4 · surfacing on the B-rep kernel

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-17, milestone FG-4 (surfacing on the B-rep kernel), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the FG-4 row in the plan and the CC-17 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-16.md. This design note must be on main: docs/notes/FG-4.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-17 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-17.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

For this session: Follow the design note docs/notes/FG-4.md. If you disagree with it, stop and tell me before building.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for FG-4 in docs/BUILD_PLAN.md
```

### CX-17 · X-2 · tolerances

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-17, milestone X-2 (tolerances), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the X-2 row in the plan and the CX-17 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-15.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-17 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-17.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: You may add dimension ops in Forge. Keep everything else in the Draft app.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for X-2 in docs/BUILD_PLAN.md and docs/status/CX-17.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Step 18

### CC-18 · FG-3 · local version history

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-18, milestone FG-3 (local version history), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the FG-3 row in the plan and the CC-18 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-11.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-18 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-18.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for FG-3 in docs/BUILD_PLAN.md
```

### CX-18 · X-6 · ECAD round trip

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-18, milestone X-6 (ECAD round trip), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the X-6 row in the plan and the CX-18 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-4.md, docs/status/CC-11.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-18 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-18.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for X-6 in docs/BUILD_PLAN.md and docs/status/CX-18.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Step 19

### CC-19 · RN-3 · the verifier agent

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-19, milestone RN-3 (the verifier agent), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the RN-3 row in the plan and the CC-19 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-11.md, docs/status/CX-9.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-19 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-19.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for RN-3 in docs/BUILD_PLAN.md
```

### CX-19 · X-3 · clearance and creepage

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-19, milestone X-3 (clearance and creepage), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the X-3 row in the plan and the CX-19 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-18.md. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-19 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-19.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

For this session: You may add one new check in Forge.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging. This session edits Forge's core, so start a short Claude Code session (Ultracode off) with this, putting the pull request number in place of N:

```text
Review pull request #N in mbaliga/Alloy. Do not change any code. Read the Done list for X-3 in docs/BUILD_PLAN.md and docs/status/CX-19.md in the pull request. Check out the branch, run the tests it names, and try to break the change. Report each Done item as MET or NOT MET with evidence, any edit outside the Codex lane's paths, and anything that will conflict with the Claude Code session open in this step.
```

## Step 20

### CC-20 · X-4 · shape optimisation

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-20, milestone X-4 (shape optimisation), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the X-4 row in the plan and the CC-20 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CX-13.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-20 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-20.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for X-4 in docs/BUILD_PLAN.md
```

### CX-20 · SL-5 · the print-engineer agent

Where: Codex · cloud task

```text
You are the Codex lane. Work on session CX-20, milestone SL-5 (the print-engineer agent), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read AGENTS.md and CLAUDE.md (both apply to you), docs/ALLOY_FAMILY.md, the SL-5 row in the plan and the CX-20 row in the Codex lane table.
2. Prerequisites. These files must be on main: docs/status/CX-14.md. Ask me to confirm that the print pilot (SL-4) is recorded before you build. If anything is missing, stop and tell me.
3. Write a short plan first: what you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Build it. Write the tests from the Done list, not from your implementation. Then try to break your own work (an invalid result, a silent failure, a wrong check) and turn every break into a test.
5. Stay inside the paths in the CX-20 row. forge/src and forge/templates belong to the Claude Code lane. If you need more there than your row allows, stop and ask.
6. Keep everything in one change set for one pull request. Add docs/status/CX-20.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is T2.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance or validity label, or anything the Done list does not cover.
```

Review before merging: read the status file and check CI. No cross-review is needed; it does not touch Forge's core.

## Step 21

### CC-21 · X-8 · basic sheet metal

Where: Claude Code · Sonnet · medium effort · Ultracode on

```text
ultracode: You are the Claude Code lane. Work on session CC-21, milestone X-8 (basic sheet metal), from docs/BUILD_PLAN.md in mbaliga/Alloy.

1. Read CLAUDE.md, AGENTS.md, docs/ALLOY_FAMILY.md, the roadmap for this app, the X-8 row in the plan and the CC-21 row in the Claude Code lane table.
2. Prerequisites. These files must be on main: docs/status/CC-13.md, docs/status/CX-15.md. If anything is missing, stop and tell me.
3. Write a short plan: the ops, checks, AI tools and rules words you will add, the tests you will write, and anything in the Done list you expect to miss.
4. Run the four roles (build, test, break, verify). Verify must be a fresh agent working only from the Done list.
5. Stay inside the paths in the CC-21 row. If you need a file the Codex lane owns, stop and ask.
6. Open one PR from one branch. Add docs/status/CC-21.md: every Done item as MET or NOT MET with the test that proves it, and what you did not do. Do not edit the roadmap files unless this session is a close-out.

Stop and ask me before: an owner decision, a licence change, a dependency over 1 MB, loosening any tolerance, or touching forge/src/loop/.
```

Review before merging. Comment this on the pull request:

```text
@codex review against the Done list for X-8 in docs/BUILD_PLAN.md
```

## If a pull request no longer merges cleanly

Paste this into the session that opened it:

```text
Main has moved. Rebase your branch on main, resolve the conflicts without dropping anyone else's changes, re-run the tests, and update docs/status for this session if anything changed.
```
