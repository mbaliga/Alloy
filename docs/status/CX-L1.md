# CX-L1 · L-1 · Licence switch

The owner approved the [Alloy Paid Commercial Licence](../licences/alloy-paid-commercial.md) with Madhav Baliga as copyright holder and governing law set in the accepted order. That approval supersedes the proposed trial, PolyForm, and MIT split for Alloy-owned projects outside the Slicer. Android and the AGPL-marked iOS and Ubuntu Touch Slicer ports use GNU AGPL-3.0. The repository's licensing overview is [LICENSING.md](../../LICENSING.md).

| L-1 Done item | Status | Evidence |
| --- | --- | --- |
| Every directory in the Licensing table carries its licence file. | MET | `python3 .github/workflows/check-licences.py` verifies each required file against the approved text. The Draft solver is covered by `draft/LICENSE`. Draft and the planned shared directories contain licence files only. |
| The root README licence table, Alloy family editions and decision 1, and Forge README agree with the directory licences, with existing references updated. | MET | `test_current_documentation_describes_the_switch` covers the named documents. Two additional tests verify the approved references in Forge's build, service worker, bundled extension manifests, and template attribution, and in the Runner Dockerfile. The production build emitted three updated notices and all 12 bundled extension manifests with the approved licence. |
| Plain-language `LICENSING.md` says who pays for what. | MET | `test_current_documentation_describes_the_switch` checks the main README link and the guide's one-time fee, paid terms, Slicer exception, and separate white-label agreement. |
| CI fails when a required directory licence is missing or differs. | MET | The `Licences` workflow runs the checker and its tests. The negative tests remove and alter each file in turn, change the source and copies together, and substitute a matching symlink. |
| The last commit under the old terms is tagged. | NOT MET | `git rev-parse pre-commercial-licence^{}` resolves the local candidate tag to `2dd4b77e`, the PR base used to prepare the switch. The tag can be published once the final pre-switch commit on `main` is known. |

The licence checker and all seven acceptance tests passed locally. Forge's production build and all 32 tests in `test_build_dist.mjs` and `test_ext.mjs` passed. The previous PR revision passed the GitHub licence check and failed the separate Forge headless test job.

Third-party notices and generic extension licence examples retain their own terms. Licence enforcement, orders, keys, and roadmap updates are outside this session.
