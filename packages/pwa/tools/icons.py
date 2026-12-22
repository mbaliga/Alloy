#!/usr/bin/env python3
"""The home-screen icons of an Alloy web app, from a transparent master (the Alloy wordmark or an app's own mark).

    python3 packages/pwa/tools/icons.py forge/brand/icon-512.png forge/brand --ground '#0e1215'

Writes apple-touch-icon.png (180 px, iPhone and iPad) and icon-maskable-512.png (Android cuts it to the phone's own shape). Both are opaque:
iOS fills transparency with black and Android with white. On the maskable one the mark stays inside the safe circle (80 % of the width), so no
shape cuts it. The plain icons (icon-192.png, icon-512.png, favicon-32.png) stay transparent and are not touched. Needs Pillow.
"""
import argparse
import math
from pathlib import Path

from PIL import Image


def icon(master, size, ground, span=None, diagonal=None):
    mark = master.crop(master.getchannel("A").point(lambda a: 255 if a > 96 else 0).getbbox())  # the mark itself, not a soft shadow around it
    w, h = mark.size
    scale = size * span / max(w, h) if span else size * diagonal / math.hypot(w, h)
    mark = mark.resize((round(w * scale), round(h * scale)), Image.LANCZOS)
    out = Image.new("RGBA", (size, size), ground)
    out.alpha_composite(mark, ((size - mark.width) // 2, (size - mark.height) // 2))
    return out.convert("RGB")


def main():
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    p.add_argument("master")
    p.add_argument("out")
    p.add_argument("--ground", default="#0e1215", help="the app's ground colour (packages/tokens/theme.json ui.dark.ground)")
    a = p.parse_args()
    master, out = Image.open(a.master).convert("RGBA"), Path(a.out)
    icon(master, 180, a.ground, span=0.82).save(out / "apple-touch-icon.png", optimize=True)
    icon(master, 512, a.ground, diagonal=0.78).save(out / "icon-maskable-512.png", optimize=True)


if __name__ == "__main__":
    main()
