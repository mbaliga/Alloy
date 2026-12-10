# CX-L1 · L-1 · Licence switch

The owner approved the [Alloy Paid Commercial Licence](../licences/alloy-paid-commercial.md) with Madhav Baliga as copyright holder and governing law set in the accepted order. That approval supersedes the proposed trial, PolyForm, and MIT split for Alloy-owned projects outside the Slicer. Android and the AGPL-marked iOS and Ubuntu Touch Slicer ports use GNU AGPL-3.0. The repository's licensing overview is [LICENSING.md](../../LICENSING.md).

| L-1 Done item | Status | Evidence |
| --- | --- | --- |
| Every directory in the Licensing table carries its licence file. | MET | `python3 .github/workflows/check-licences.py` verifies each required file against the approved text. The Draft solver is covered by `draft/LICENSE`. Draft and the planned shared directories contain licence files only. |
| The root README licence table, Alloy family editions and decision 1, and Forge README agree with the directory licences, with existing references updated. | NOT MET | `test_current_documentation_describes_the_switch` passes for the named documents. The reference inventory still finds old labels in Forge's service-worker header, build metadata, bundled extension manifests and template attribution, plus a Runner Dockerfile comment. These files require a path exception. Generated extension documentation still uses PolyForm as a third-party manifest example. |
| Plain-language `LICENSING.md` says who pays for what. | MET | `test_current_documentation_describes_the_switch` checks the main README link and the guide's one-time fee, paid terms, Slicer exception, and separate white-label agreement. |
| CI fails when a required directory licence is missing or differs. | MET | The `Licences` workflow runs the checker and its tests. The negative tests remove and alter each file in turn, change the source and copies together, and substitute a matching symlink. |
| The last commit under the old terms is tagged. | NOT MET | `git rev-parse pre-commercial-licence^{}` resolves the local candidate tag to `2dd4b77e`, the PR base used to prepare the switch. The tag can be published once the final pre-switch commit on `main` is known. |

The specified documentation and licence files are ready for review in one change set. No application behavior, third-party licence, or roadmap changed. This session leaves licence enforcement, orders, and keys to separate work.
