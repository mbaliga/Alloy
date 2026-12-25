"""Acceptance tests for the licence CI command."""
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHECK = ROOT / ".github/workflows/check-licences.py"
FILES = (
    "LICENSE", "alloy-build/LICENSE", "android/LICENSE", "slicer-ports/LICENSE", "forge/LICENSE",
    "draft/LICENSE", "plan/LICENSE", "runner/LICENSE", "docs/LICENSE", "packages/core/LICENSE", "packages/doc/LICENSE",
    "packages/history/LICENSE", "packages/kernel/LICENSE", "packages/solver2d/LICENSE", "packages/survey/LICENSE", "packages/tokens/LICENSE",
    "packages/conformance/step/LICENSE", "forge/src/ext/LICENSE",
    "forge/examples/ext/LICENSE", "docs/licences/alloy-paid-commercial.md",
)


class LicenceCheck(unittest.TestCase):
    def invoke(self, root):
        return subprocess.run(
            [sys.executable, str(CHECK), str(root)],
            capture_output=True, text=True, check=False,
        )

    def copy_licences(self, root):
        for name in FILES:
            copy = root / name
            copy.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, copy)

    def test_complete_repository_passes(self):
        result = self.invoke(ROOT)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_each_missing_or_changed_licence_fails_and_names_the_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.copy_licences(root)
            for name in FILES:
                copy = root / name
                original = copy.read_bytes()
                for failure in ("missing", "changed"):
                    with self.subTest(path=name, failure=failure):
                        if failure == "missing":
                            copy.unlink()
                        else:
                            copy.write_bytes(original + b"\nextra text\n")
                        result = self.invoke(root)
                        self.assertNotEqual(result.returncode, 0)
                        self.assertIn(name, result.stderr)
                        copy.write_bytes(original)

    def test_two_licences_changed_in_the_same_way_still_fail(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.copy_licences(root)
            for name in ("docs/licences/alloy-paid-commercial.md", "LICENSE", "android/LICENSE", "slicer-ports/LICENSE"):
                (root / name).write_bytes(b"Same unapproved text\n")
            result = self.invoke(root)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("android/LICENSE", result.stderr)
            self.assertIn("docs/licences/alloy-paid-commercial.md", result.stderr)

    def test_a_matching_symlink_does_not_replace_a_licence_file(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.copy_licences(root)
            destination = root / "forge/LICENSE"
            destination.unlink()
            destination.symlink_to("../LICENSE")
            result = self.invoke(root)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("forge/LICENSE", result.stderr)

    def test_shared_tokens_carry_mit_and_the_commercial_text_there_fails(self):
        text = (ROOT / "packages/tokens/LICENSE").read_text()
        self.assertTrue(text.startswith("MIT License\n"))
        self.assertIn("Copyright (c) 2026 Madhav Baliga", text)
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            self.copy_licences(root)
            shutil.copyfile(ROOT / "LICENSE", root / "packages/tokens/LICENSE")
            result = self.invoke(root)
            self.assertNotEqual(result.returncode, 0)
            self.assertIn("packages/tokens/LICENSE", result.stderr)
            shutil.copyfile(ROOT / "packages/tokens/LICENSE", root / "packages/core/LICENSE")
            result = self.invoke(root)
            self.assertIn("packages/core/LICENSE", result.stderr)

    def test_current_documentation_describes_the_switch(self):
        for name in ("README.md", "docs/ALLOY_FAMILY.md", "forge/README.md"):
            with self.subTest(path=name):
                document = (ROOT / name).read_text()
                self.assertIn("Alloy Paid Commercial Licence", document)
                self.assertNotIn("PolyForm Noncommercial", document)
        guide = (ROOT / "LICENSING.md").read_text()
        for term in ("one-time", "Madhav Baliga", "AGPL-3.0", "white-label", "packages/tokens", "MIT"):
            self.assertIn(term, guide)
        family = (ROOT / "docs/ALLOY_FAMILY.md").read_text()
        self.assertIn("MIT by the owner's decision of 20 Dec 2026", family)
        readme = (ROOT / "README.md").read_text()
        self.assertIn("[LICENSING.md](LICENSING.md)", readme)
        self.assertIn("[Alloy Paid Commercial Licence](LICENSE)", readme)
        for target in ("android/LICENSE", "slicer-ports/LICENSE"):
            self.assertIn(f"[GNU AGPL-3.0]({target})", readme)

    def test_current_build_and_template_references_name_the_approved_licence(self):
        for name in (
            "forge/build.mjs", "packages/pwa/src/sw.js",
            "forge/templates/pi-zero-2w/SOURCE.md", "runner/Dockerfile",
        ):
            with self.subTest(path=name):
                source = (ROOT / name).read_text()
                self.assertIn("Alloy Paid Commercial Licence", source)
                self.assertNotIn("PolyForm Noncommercial", source)

    def test_bundled_extensions_declare_the_approved_licence(self):
        manifests = list((ROOT / "forge/examples/ext").glob("*/alloy-extension.json"))
        self.assertTrue(manifests, "expected bundled extension manifests")
        for manifest in manifests:
            with self.subTest(path=manifest.relative_to(ROOT)):
                self.assertEqual(
                    json.loads(manifest.read_text())["licence"],
                    "Alloy Paid Commercial Licence",
                )


if __name__ == "__main__":
    unittest.main()
