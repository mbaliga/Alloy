#!/usr/bin/env python3
"""Regenerate the native app icons and splash images from brand/icon-512.png (the Alloy mark).

  npm run native:icons

Writes into android/app/src/main/res and ios/App/App/Assets.xcassets (both created by `npx cap add`). The source is 512 px, so the
1024 px App Store icon is an upscale: replace brand/icon-512.png with a larger master when there is one and run this again.
The ground is the Forge dark ground (#0e1215); the App Store icon must have no transparency, so it is flattened onto it.
"""
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, 'brand', 'icon-512.png')
GROUND = (14, 18, 21)
GROUND_HEX = '#0e1215'

mark = Image.open(SRC).convert('RGBA')


def on_ground(size, scale):
    """The mark at `scale` of the canvas, centred on the dark ground."""
    img = Image.new('RGBA', (size, size), GROUND + (255,))
    m = mark.resize((int(size * scale), int(size * scale)), Image.LANCZOS)
    img.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return img


def transparent(size, scale):
    img = Image.new('RGBA', (size, size), (0, 0, 0, 0))
    m = mark.resize((int(size * scale), int(size * scale)), Image.LANCZOS)
    img.alpha_composite(m, ((size - m.width) // 2, (size - m.height) // 2))
    return img


def round_mask(img):
    mask = Image.new('L', img.size, 0)
    ImageDraw.Draw(mask).ellipse((0, 0, img.width - 1, img.height - 1), fill=255)
    out = Image.new('RGBA', img.size, (0, 0, 0, 0)); out.paste(img, (0, 0), mask); return out


def save(img, path, flatten=False):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    if flatten:
        bg = Image.new('RGB', img.size, GROUND); bg.paste(img, mask=img.split()[3]); img = bg
    img.save(path, optimize=True)
    print('wrote', os.path.relpath(path, ROOT), img.size)


res = os.path.join(ROOT, 'android', 'app', 'src', 'main', 'res')
if os.path.isdir(res):
    # legacy launcher icons (48 dp) and the adaptive-icon foreground (108 dp, the mark inside the 66 dp safe zone)
    for d, px in (('mdpi', 48), ('hdpi', 72), ('xhdpi', 96), ('xxhdpi', 144), ('xxxhdpi', 192)):
        sq = on_ground(px, 0.86)
        save(sq, os.path.join(res, f'mipmap-{d}', 'ic_launcher.png'))
        save(round_mask(sq), os.path.join(res, f'mipmap-{d}', 'ic_launcher_round.png'))
        save(transparent(px * 9 // 4, 0.60), os.path.join(res, f'mipmap-{d}', 'ic_launcher_foreground.png'))
    with open(os.path.join(res, 'values', 'ic_launcher_background.xml'), 'w') as f:
        f.write(f'<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="ic_launcher_background">{GROUND_HEX}</color>\n</resources>\n')
    with open(os.path.join(res, 'drawable', 'ic_launcher_background.xml'), 'w') as f:
        f.write(f'<?xml version="1.0" encoding="utf-8"?>\n<vector xmlns:android="http://schemas.android.com/apk/res/android"\n    android:width="108dp"\n    android:height="108dp"\n    android:viewportHeight="108"\n    android:viewportWidth="108">\n    <path\n        android:fillColor="{GROUND_HEX}"\n        android:pathData="M0,0h108v108h-108z" />\n</vector>\n')
    # splash: the existing files keep their sizes (portrait and landscape per density)
    for dirpath, _, files in os.walk(res):
        for fn in files:
            if fn == 'splash.png':
                p = os.path.join(dirpath, fn); w, h = Image.open(p).size
                img = Image.new('RGB', (w, h), GROUND); m = mark.resize((min(w, h) // 3,) * 2, Image.LANCZOS)
                img.paste(m, ((w - m.width) // 2, (h - m.height) // 2), m); save(img.convert('RGBA'), p)

ios = os.path.join(ROOT, 'ios', 'App', 'App', 'Assets.xcassets')
if os.path.isdir(ios):
    save(on_ground(1024, 0.86), os.path.join(ios, 'AppIcon.appiconset', 'AppIcon-512@2x.png'), flatten=True)
    for fn in ('splash-2732x2732.png', 'splash-2732x2732-1.png', 'splash-2732x2732-2.png'):
        save(on_ground(2732, 0.2), os.path.join(ios, 'Splash.imageset', fn), flatten=True)
