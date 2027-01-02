"""Which differences between the settings the app approves and the shipped profile are faults."""
import json
import unittest
from pathlib import Path

import validate_native_wiring as wiring
from verify_profile_snapshot import LEFT_OUT_WHEN_EMPTY, NATIVE_PROJECTIONS

PROFILES = Path(__file__).resolve().parents[1] / "app/src/main/assets/profiles"


class SettingsDriftTest(unittest.TestCase):
    def test_a_field_the_preset_leaves_empty_may_be_missing_from_the_profile(self):
        self.assertEqual(wiring.settings_drift({"a", "bed_exclude_area"}, {"a"}, set()), ([], []))
        self.assertEqual(wiring.settings_drift({"a", "bed_exclude_area"}, {"a", "bed_exclude_area"}, set()), ([], []))

    def test_every_other_difference_is_named(self):
        self.assertEqual(wiring.settings_drift({"a", "b", "c"}, {"a", "d"}, {"c"}), (["d"], ["b"]))

    def test_the_fields_that_may_be_missing_are_checked_against_their_source_where_a_profile_has_them(self):
        self.assertLessEqual(LEFT_OUT_WHEN_EMPTY, set(NATIVE_PROJECTIONS))
        for name in LEFT_OUT_WHEN_EMPTY:
            values = [json.loads(path.read_text(encoding="utf-8"))["native_settings"].get(name) for path in PROFILES.glob("*.json")]
            self.assertTrue(any(values), f"no shipped profile has {name}")
            self.assertNotIn("", values)


if __name__ == "__main__":
    unittest.main()
