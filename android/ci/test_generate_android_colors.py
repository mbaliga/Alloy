"""Tests for ci/generate_android_colors.py. Run from android/: python3 -m unittest -v ci.test_generate_android_colors"""

from __future__ import annotations

import copy
import json
import re
import subprocess
import sys
import tempfile
import unittest
import xml.dom.minidom
from pathlib import Path

from ci import generate_android_colors as g

THEME = json.loads(g.DEFAULT_THEME.read_text(encoding="utf-8"))
SCRIPT = Path(g.__file__)
RES = g.ANDROID / "app/src/main/res"


class AndroidColourTests(unittest.TestCase):
    def test_the_committed_colours_file_is_what_the_tokens_generate(self) -> None:
        self.assertEqual(g.DEFAULT_OUT.read_text(encoding="utf-8"), g.render(THEME), "run python3 ci/generate_android_colors.py")
        result = subprocess.run([sys.executable, str(SCRIPT), "--check"], capture_output=True, text=True, check=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        xml.dom.minidom.parse(str(g.DEFAULT_OUT))

    def test_both_themes_have_the_same_look_and_read_well(self) -> None:
        self.assertEqual(g.DEFAULT_NIGHT.read_text(encoding="utf-8"), g.render_night(THEME), "run python3 ci/generate_android_colors.py")

        def light(colour):
            parts = [int(colour[-6:][i:i + 2], 16) / 255 for i in (0, 2, 4)]
            parts = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in parts]
            return 0.2126 * parts[0] + 0.7152 * parts[1] + 0.0722 * parts[2]

        def contrast(one, other):
            high, low = sorted((light(one), light(other)), reverse=True)
            return (high + 0.05) / (low + 0.05)

        names = []
        for mode in ("light", "dark"):
            look = {name[5:]: colour for name, colour, _ in g.look(THEME, mode)}
            names.append(sorted(look))
            for text in ("ink", "dim", "accent", "ok", "warn", "bad"):
                for ground in ("ground", "panel", "control", "glass"):
                    if (text, ground) == ("ok", "control"): continue  # it marks a state and never stands on a button
                    with self.subTest(theme=mode, text=text, ground=ground):
                        self.assertGreaterEqual(contrast(look[text], look[ground]), 4.5)
            self.assertGreaterEqual(contrast(look["on_accent"], look["accent"]), 4.5)
            self.assertGreaterEqual(contrast(look["accent"], look["panel"]), 3)
        self.assertEqual(names[0], names[1])

    def test_the_existing_resource_keeps_its_name_and_value(self) -> None:
        text = g.render(THEME)
        self.assertIn('<color name="splash_black">#000000</color>', text)

    def test_every_theme_colour_is_in_the_file(self) -> None:
        text = g.render(THEME)
        for mode in ("dark", "light"):
            for key, value in THEME["ui"][mode].items():
                with self.subTest(token=f"ui.{mode}.{key}"):
                    self.assertIn(f'<color name="alloy_{mode}_{key.replace("-", "_")}">{g.android_colour(value)}</color>', text)

    def test_colour_conversion(self) -> None:
        self.assertEqual(g.android_colour("#8ff0c4"), "#8FF0C4")
        self.assertEqual(g.android_colour("rgba(13,18,21,.66)"), "#A80D1215")
        self.assertEqual(g.android_colour("rgba(0,0,0,.05)"), "#0D000000")
        for bad in ("#fff", "red", "rgba(256,0,0,.5)", "rgba(0,0,0,1.5)", "rgb(1,2,3)"):
            with self.subTest(value=bad):
                with self.assertRaises(ValueError):
                    g.android_colour(bad)

    def test_a_changed_token_makes_the_check_fail(self) -> None:
        theme = copy.deepcopy(THEME)
        theme["slicer"]["accent"] = "#123456"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "theme.json"
            path.write_text(json.dumps(theme), encoding="utf-8")
            result = subprocess.run([sys.executable, str(SCRIPT), "--check", "--theme", str(path)], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)
            self.assertIn("stale", result.stderr)

    def test_a_hand_edit_makes_the_check_fail(self) -> None:
        with tempfile.TemporaryDirectory() as directory:
            out = Path(directory) / "colors.xml"
            out.write_text(g.render(THEME).replace("#E8B86A", "#E8B86B"), encoding="utf-8")
            result = subprocess.run([sys.executable, str(SCRIPT), "--check", "--out", str(out)], capture_output=True, text=True, check=False)
            self.assertEqual(result.returncode, 1)

    def test_clashing_resource_names_are_refused(self) -> None:
        theme = copy.deepcopy(THEME)
        theme["ui"]["dark"]["c_cut"] = "#000001"  # c-cut and c_cut both become alloy_dark_c_cut
        with self.assertRaises(ValueError):
            g.render(theme)

    def test_styles_take_their_colours_from_the_generated_file(self) -> None:
        names = set(re.findall(r'<color name="([\w]+)">', g.render(THEME)))
        for path in sorted(RES.glob("values*/styles.xml")):
            with self.subTest(file=str(path.relative_to(g.ANDROID))):
                text = path.read_text(encoding="utf-8")
                self.assertIsNone(re.search(r">#[0-9A-Fa-f]{6,8}<", text), "a literal colour in a style: add it to theme.json instead")
                for ref in re.findall(r"@color/(\w+)", text):
                    self.assertIn(ref, names)


if __name__ == "__main__":
    unittest.main()
