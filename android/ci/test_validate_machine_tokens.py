"""Tests for ci/validate_machine_tokens.py. Run from android/: python3 -m unittest -v ci.test_validate_machine_tokens"""

from __future__ import annotations

import copy
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from ci import validate_machine_tokens as v

TOKENS = v.load_json(v.DEFAULT_TOKENS)
PROFILES = [(p.name, v.load_json(p)) for p in sorted(v.DEFAULT_PROFILES.glob("*.json"))]
SCRIPT = Path(v.__file__)


def one(name="a1-mini-0.4-pla-basic.json"):
    return [(n, copy.deepcopy(p)) for n, p in PROFILES if n == name]


class MachineTokenTests(unittest.TestCase):
    def test_the_packaged_profiles_agree_with_the_tokens(self) -> None:
        self.assertGreaterEqual(len(PROFILES), 1)
        self.assertEqual(v.check(TOKENS, PROFILES), [])
        result = subprocess.run([sys.executable, str(SCRIPT)], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_every_profile_printer_is_a_token_machine(self) -> None:
        ids = {m["id"] for m in TOKENS["machines"]}
        for name, profile in PROFILES:
            with self.subTest(profile=name):
                self.assertIn(profile["printer"]["id"], ids)

    def test_each_printer_value_that_differs_fails_and_names_the_profile(self) -> None:
        for key, value in (("bed_x_mm", 181.0), ("bed_y_mm", 179.0), ("build_z_mm", 250.0), ("nozzle_mm", 0.6)):
            with self.subTest(key=key):
                profiles = one()
                profiles[0][1]["printer"][key] = value
                errors = v.check(TOKENS, profiles)
                self.assertEqual(len(errors), 1, errors)
                self.assertIn("a1-mini-0.4-pla-basic.json", errors[0])
                self.assertIn(key, errors[0])

    def test_a_small_difference_is_not_rounded_away(self) -> None:
        profiles = one()
        profiles[0][1]["printer"]["bed_x_mm"] = 180.01
        self.assertTrue(v.check(TOKENS, profiles))

    def test_a_changed_token_fails_against_the_unchanged_profiles(self) -> None:
        tokens = copy.deepcopy(TOKENS)
        next(m for m in tokens["machines"] if m["id"] == "bambu.a1-mini")["build_z_mm"] = 200.0
        errors = v.check(tokens, PROFILES)
        a1mini = [n for n, p in PROFILES if p["printer"]["id"] == "bambu.a1-mini"]
        self.assertEqual(len(errors), len(a1mini))

    def test_unknown_printer_missing_block_missing_value_and_extra_key_fail(self) -> None:
        cases = {
            "unknown printer": lambda p: p["printer"].__setitem__("id", "bambu.x1c"),
            "no printer block": lambda p: p.pop("printer"),
            "missing value": lambda p: p["printer"].pop("nozzle_mm"),
            "string value": lambda p: p["printer"].__setitem__("bed_x_mm", "180"),
            "boolean value": lambda p: p["printer"].__setitem__("nozzle_mm", True),
            "extra key": lambda p: p["printer"].__setitem__("bed_shape", "rect"),
            "support threshold": lambda p: p["process"].__setitem__("support_threshold_degrees", 45.0),
            "no support threshold": lambda p: p["process"].pop("support_threshold_degrees"),
        }
        for label, change in cases.items():
            with self.subTest(case=label):
                profiles = one()
                change(profiles[0][1])
                self.assertTrue(v.check(TOKENS, profiles), label)

    def test_no_profiles_at_all_fails(self) -> None:
        self.assertTrue(v.check(TOKENS, []))

    def test_a_density_that_differs_from_its_cited_profile_fails(self) -> None:
        tokens = copy.deepcopy(TOKENS)
        next(m for m in tokens["materials"] if m["id"] == "pla")["density_g_cm3"] = 1.24
        errors = v.check(tokens, PROFILES)
        self.assertEqual(len(errors), 1, errors)
        self.assertIn("filament_density", errors[0])

    def test_a_density_without_a_source_or_with_a_missing_source_fails(self) -> None:
        for label, change in {
            "no source": lambda m: m.pop("source"),
            "missing file": lambda m: m["source"].__setitem__("profile", "android/app/src/main/assets/profiles/none.json"),
            "missing field": lambda m: m["source"].__setitem__("field", "native_settings.no_such_field"),
        }.items():
            with self.subTest(case=label):
                tokens = copy.deepcopy(TOKENS)
                change(tokens["materials"][0])
                self.assertTrue(v.check(tokens, PROFILES))

    def test_the_command_exits_1_and_says_which_profile(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            name, profile = one()[0]
            profile["printer"]["bed_y_mm"] = 256.0
            (folder / name).write_text(json.dumps(profile), encoding="utf-8")
            result = subprocess.run([sys.executable, str(SCRIPT), "--profiles", str(folder)], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertIn(name, result.stderr)
            self.assertIn("bed_y_mm", result.stderr)


if __name__ == "__main__":
    unittest.main()
