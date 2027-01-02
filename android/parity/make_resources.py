"""Turns res/ into the two classes that the screens of parity/screens need: R, and the values behind its numbers in both themes.

What Android's own tool would refuse is refused here too: a name that nothing defines, a drawable or a colour that is not there, and a
look_ colour that only one theme has. Usage: make_resources.py <folder for the Java files>
"""
import re
import sys
import xml.etree.ElementTree as ElementTree
from pathlib import Path

RES = Path(__file__).resolve().parents[1] / "app/src/main/res"
KINDS = ("color", "bool", "string", "style", "drawable", "mipmap")


def read(res):
    values, files = {"values": {}, "values-night": {}}, {kind: set() for kind in KINDS}
    for path in sorted(res.glob("*/*")):
        folder = path.parent.name
        if path.suffix == ".xml":
            root = ElementTree.parse(path).getroot()
            if folder.startswith("values"):
                for item in root:
                    files[item.tag].add(item.get("name"))
                    if folder in values and item.tag in ("color", "bool"):
                        values[folder][item.tag, item.get("name")] = item.text.strip()
        if not folder.startswith("values"):
            files[folder.split("-")[0]].add(path.name.split(".")[0])
    for path in sorted(res.glob("*/*.xml")) + [res.parent / "AndroidManifest.xml"]:
        for kind, name in re.findall(r"@(%s)/([\w.]+)" % "|".join(KINDS), path.read_text(encoding="utf-8")):
            if name not in files[kind]:
                raise SystemExit(f"{path}: there is no @{kind}/{name}")
    for key in values["values"]:
        if key[1].startswith("look_") and key not in values["values-night"]:
            raise SystemExit(f"{key[1]} has no value for the dark theme")
    return values, files


def write(folder, res=RES):
    values, files = read(res)
    numbers, lines = {}, ["package com.mbaliga.alloy;", "", "public class R {"]
    for number, kind in enumerate(KINDS, 1):
        names = sorted(files[kind])
        numbers.update({(kind, name): 0x7F000000 + (number << 16) + index for index, name in enumerate(names)})
        lines.append(f"    public static class {kind} {{ " + " ".join(f"public static final int {name.replace('.', '_')} = {numbers[kind, name]};" for name in names) + " }")
    lines.append("}")
    table = ["package android.content.res;", "", "/** What the resources of the app hold, for a light and for a dark phone. */", "class Values {",
             "    static final java.util.HashMap<Integer, int[]> OF = new java.util.HashMap<>();",
             "    static final java.util.HashMap<Integer, String> DRAWABLES = new java.util.HashMap<>();", "    static {"]
    for (kind, name), text in values["values"].items():
        both = []
        for value in (text, values["values-night"].get((kind, name), text)):
            both.append(str(int(value == "true")) if kind == "bool" else "0x" + ("FF" + value[1:] if len(value) == 7 else value[1:]))
        table.append(f"        OF.put({numbers[kind, name]}, new int[]{{{', '.join(both)}}});")
    for path in sorted(res.glob("drawable*/*")):
        table.append(f'        DRAWABLES.put({numbers["drawable", path.stem]}, "{path.parent.name}/{path.name}");')
    table += ["    }", "}"]
    for name, text in (("com/mbaliga/alloy/R.java", lines), ("android/content/res/Values.java", table)):
        path = Path(folder) / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text("\n".join(text) + "\n", encoding="utf-8")


if __name__ == "__main__":
    write(sys.argv[1])
