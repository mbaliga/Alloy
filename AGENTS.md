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
