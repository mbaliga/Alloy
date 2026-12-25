"""Verify the approved Alloy licences and their locations."""
import hashlib
import sys
from pathlib import Path

COMMERCIAL = (
    "b2a48edfae30c26f988f4953086e42785989baae093ea5d85d037ba6593f93f5",
    (
        "docs/licences/alloy-paid-commercial.md",
        "LICENSE",
        "alloy-build/LICENSE",
        "docs/LICENSE",
        "draft/LICENSE",
        "forge/LICENSE",
        "forge/examples/ext/LICENSE",
        "forge/src/ext/LICENSE",
        "packages/conformance/step/LICENSE",
        "packages/core/LICENSE",
        "packages/doc/LICENSE",
        "packages/kernel/LICENSE",
        "packages/pwa/LICENSE",
        "packages/solver2d/LICENSE",
        "packages/survey/LICENSE",
        "plan/LICENSE",
        "runner/LICENSE",
    ),
)
SLICER = (
    "57c8ff33c9c0cfc3ef00e650a1cc910d7ee479a8bc509f6c9209a7c2a11399d6",
    ("android/LICENSE", "slicer-ports/LICENSE"),
)
# The shared tokens are MIT by the owner's decision of 20 Dec 2026 (decision D7), so the AGPL Slicer can read them.
TOKENS_MIT = (
    "13d6b38854c57bfd154706ca4b95993fe2e875f440a74b988901d2957b50cfb8",
    ("packages/tokens/LICENSE",),
)

# The version history is Apache 2.0 by the owner's decision of 25 Dec 2026, so any asoc app can use it.
HISTORY_APACHE = (
    "c71d239df91726fc519c6eb72d318ec65820627232b2f796219e87dcf35d0ab4",
    ("packages/history/LICENSE",),
)


def main(root):
    errors = []
    for expected, paths in (COMMERCIAL, SLICER, TOKENS_MIT, HISTORY_APACHE):
        for name in paths:
            licence = root / name
            if not licence.is_file() or licence.is_symlink():
                errors.append(f"{name}: expected a licence file")
            elif hashlib.sha256(licence.read_bytes()).hexdigest() != expected:
                errors.append(f"{name}: differs from the approved licence")
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print("All licence files match the approved text.")
    return 0


if __name__ == "__main__":
    repository = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parents[2]
    sys.exit(main(repository))
