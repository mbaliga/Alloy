#!/usr/bin/env python3
"""Generate the Slicer's res/values/colors.xml and res/values-night/colors.xml from the shared theme tokens (packages/tokens/theme.json, MIT).

The app itself uses the look_ names only. They stand for the light theme in values/ and for the dark one in values-night/, so Android
picks the right ones and no class has to know which theme is on.

The files are not edited by hand: change theme.json and run this script. `--check` exits 1 when a committed file differs
from what the tokens give (CI and ci/test_generate_android_colors.py run it).

    python3 ci/generate_android_colors.py           # write both files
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
DEFAULT_NIGHT = ANDROID / "app/src/main/res/values-night/colors.xml"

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


def over(top, ground):
    """A translucent colour on a solid one, as the solid colour that is seen."""
    top, ground = android_colour(top), android_colour(ground)
    alpha = int(top[1:3], 16) / 255 if len(top) == 9 else 1
    above, below = (tuple(int(c[i:i + 2], 16) for i in (len(c) - 6, len(c) - 4, len(c) - 2)) for c in (top, ground))
    return "#%02X%02X%02X" % tuple(round(a * alpha + b * (1 - alpha)) for a, b in zip(above, below))


def look(theme, mode):
    """(name, colour, where it is from) of everything the app's own screens use, for one theme."""
    ui, palette = theme["ui"][mode], theme["palette"]
    dark = mode == "dark"
    # A phone does not blur what lies behind a panel, so a panel is the solid colour that Forge's glass comes to on the ground.
    panel = over(ui["glass2"] if dark else ui["glass"], ui["ground"])
    ink = android_colour(ui["ink"])[1:]
    out = [("look_ground", android_colour(ui["ground"]), f"ui.{mode}.ground"),
           ("look_panel", panel, f"ui.{mode}.{'glass2' if dark else 'glass'} on the ground"),
           ("look_control", over(f"rgba({','.join(str(int(ink[i:i + 2], 16)) for i in (0, 2, 4))},{'.12' if dark else '.09'})", panel), "ink, faint, on a panel"),
           ("look_glass", "#F2" + panel[1:], "a panel over the 3D view")]
    out += [(f"look_{name}", android_colour(ui[key]), f"ui.{mode}.{key}")
            for name, key in (("ink", "ink"), ("dim", "dim"), ("accent", "acc"), ("ok", "v-ok"), ("warn", "warn"), ("bad", "bad"))]
    out.append(("look_on_accent", android_colour(palette["chip-ink" if dark else "paper"]), f"palette.{'chip-ink' if dark else 'paper'}"))
    view = theme["viewport"][mode]
    return out + [(f"look_view_{key}", android_colour(view[key]), f"viewport.{mode}.{key}") for key in ("bg", "edge", "grey")]


def document(rows):
    lines = [
        '<?xml version="1.0" encoding="utf-8"?>',
        "<!-- Generated from packages/tokens/theme.json by android/ci/generate_android_colors.py. Do not edit by hand:",
        "     change theme.json and run the script. ci/test_generate_android_colors.py fails if this file is stale. -->",
        "<resources>",
    ]
    for name, colour, where in rows:
        lines.append(f'    <color name="{name}">{colour}</color> <!-- {where} -->')
    lines.append("</resources>")
    return "\n".join(lines) + "\n"


def render(theme):
    """values/colors.xml: every token, and the look_ colours of the light theme."""
    return document(entries(theme) + look(theme, "light"))


def render_night(theme):
    """values-night/colors.xml: the same look_ names for the dark theme."""
    return document(look(theme, "dark"))


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--theme", type=Path, default=DEFAULT_THEME)
    parser.add_argument("--out", type=Path, help="write or compare this light file only")
    parser.add_argument("--check", action="store_true", help="compare only; exit 1 when a file is stale")
    args = parser.parse_args(argv)
    with open(args.theme, encoding="utf-8") as handle:
        theme = json.load(handle)
    files = [(args.out, render(theme))] if args.out else [(DEFAULT_OUT, render(theme)), (DEFAULT_NIGHT, render_night(theme))]
    for out, text in files:
        if args.check:
            current = out.read_text(encoding="utf-8") if out.is_file() else None
            if current != text:
                print(f"{out} is stale: run python3 ci/generate_android_colors.py", file=sys.stderr)
                return 1
            print(f"{out.parent.name}/{out.name} matches packages/tokens/theme.json.")
        else:
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_text(text, encoding="utf-8")
            print(f"wrote {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
