#!/usr/bin/env python3
"""Generate the Slicer's res/values/colors.xml from the shared theme tokens (packages/tokens/theme.json, MIT).

colors.xml is not edited by hand: change theme.json and run this script. `--check` exits 1 when the committed file differs
from what the tokens give (CI and ci/test_generate_android_colors.py run it).

    python3 ci/generate_android_colors.py           # write colors.xml
    python3 ci/generate_android_colors.py --check   # compare only
"""

import argparse
import json
import re
import sys
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[1]
REPO = ANDROID.parent
DEFAULT_THEME = REPO / "packages/tokens/theme.json"
DEFAULT_OUT = ANDROID / "app/src/main/res/values/colors.xml"

HEX = re.compile(r"^#([0-9a-fA-F]{6})$")
RGBA = re.compile(r"^rgba\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*([0-9]*\.?[0-9]+)\s*\)$")
NAME = re.compile(r"^[a-z][a-z0-9_]*$")


def android_colour(value):
    """'#rrggbb' -> '#RRGGBB'; 'rgba(r,g,b,a)' -> '#AARRGGBB' (Android puts alpha first)."""
    match = HEX.match(value)
    if match:
        return "#" + match.group(1).upper()
    match = RGBA.match(value)
    if match:
        r, g, b = (int(match.group(i)) for i in (1, 2, 3))
        a = float(match.group(4))
        if max(r, g, b) > 255 or not 0 <= a <= 1:
            raise ValueError(f"colour out of range: {value}")
        return "#%02X%02X%02X%02X" % (round(a * 255), r, g, b)
    raise ValueError(f"not a #rrggbb or rgba() colour: {value!r}")


def entries(theme):
    """(resource name, Android colour, token path) in a fixed order."""
    out = []

    def add(name, value, where):
        name = name.replace("-", "_")
        if not NAME.match(name):
            raise ValueError(f"{where}: {name!r} is not a valid Android resource name")
        if "--" in where:
            raise ValueError(f"{where}: a token path cannot hold '--' (it goes into an XML comment)")
        out.append((name, android_colour(value), where))

    # The Slicer's own window colours keep their resource names (splash_black is referenced by drawable/splash_screen.xml).
    for key, value in theme["slicer"].items():
        add(key if key == "splash_black" else "slicer_" + key, value, f"slicer.{key}")
    for mode in ("dark", "light"):
        for key, value in theme["ui"][mode].items():
            add(f"alloy_{mode}_{key}", value, f"ui.{mode}.{key}")
    for mode in ("dark", "light"):
        for key, value in theme["viewport"][mode].items():
            if isinstance(value, str):
                add(f"viewport_{mode}_{key}", value, f"viewport.{mode}.{key}")
    for key, value in theme["viewport"]["fixed"].items():
        add(f"viewport_{key}", value, f"viewport.fixed.{key}")
    for key, value in theme["viewport"]["axes"].items():
        add(f"viewport_axis_{key}", value, f"viewport.axes.{key}")
    for i, value in enumerate(theme["viewport"]["body_palette"]):
        add(f"viewport_body_{i + 1}", value, f"viewport.body_palette[{i}]")
    names = [name for name, _, _ in out]
    duplicates = sorted({name for name in names if names.count(name) > 1})
    if duplicates:
        raise ValueError(f"two tokens give the same resource name: {', '.join(duplicates)}")
    return out


def render(theme):
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        "<!-- Generated from packages/tokens/theme.json by android/ci/generate_android_colors.py. Do not edit by hand:",
        "     change theme.json and run the script. ci/test_generate_android_colors.py fails if this file is stale. -->",
        "<resources>",
    ]
    for name, colour, where in entries(theme):
        lines.append(f'    <color name="{name}">{colour}</color> <!-- {where} -->')
    lines.append("</resources>")
    return "\n".join(lines) + "\n"


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--theme", type=Path, default=DEFAULT_THEME)
    parser.add_argument("--out", type=Path, default=DEFAULT_OUT)
    parser.add_argument("--check", action="store_true", help="compare only; exit 1 when the file is stale")
    args = parser.parse_args(argv)
    with open(args.theme, encoding="utf-8") as handle:
        text = render(json.load(handle))
    if args.check:
        current = args.out.read_text(encoding="utf-8") if args.out.is_file() else None
        if current != text:
            print(f"{args.out} is stale: run python3 ci/generate_android_colors.py", file=sys.stderr)
            return 1
        print(f"{args.out.name} matches packages/tokens/theme.json.")
        return 0
    args.out.write_text(text, encoding="utf-8")
    print(f"wrote {args.out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
