#!/usr/bin/env python3
"""Fail when a packaged Slicer profile disagrees with the shared machine tokens.

The shared tokens (packages/tokens/machines.json, MIT) are what Forge checks a design against. This script compares each
profile's `printer` block and its support threshold with the machine of the same id, and each material density the tokens
cite with the profile field it names. It never edits a profile: a disagreement is reported, and the fix is a decision
about which side is right.

    python3 ci/validate_machine_tokens.py [--tokens PATH] [--profiles DIR]
"""

import argparse
import json
import math
import sys
from pathlib import Path

ANDROID = Path(__file__).resolve().parents[1]
REPO = ANDROID.parent
DEFAULT_TOKENS = REPO / "packages/tokens/machines.json"
DEFAULT_PROFILES = ANDROID / "app/src/main/assets/profiles"

# printer-block key -> machines.json key. Every key in a printer block must be listed here, so a new one cannot go unchecked.
PRINTER_KEYS = {
    "id": "id",
    "bed_x_mm": "bed_x_mm",
    "bed_y_mm": "bed_y_mm",
    "build_z_mm": "build_z_mm",
    "nozzle_mm": "nozzle_mm",
}
NUMERIC = ("bed_x_mm", "bed_y_mm", "build_z_mm", "nozzle_mm")


def same_number(a, b):
    """Exact for the values these files hold (decimal millimetres and degrees); only float representation noise is ignored."""
    if isinstance(a, bool) or isinstance(b, bool) or not isinstance(a, (int, float)) or not isinstance(b, (int, float)):
        return False
    return math.isfinite(a) and math.isfinite(b) and math.isclose(a, b, rel_tol=0.0, abs_tol=1e-9)


def load_json(path):
    with open(path, encoding="utf-8") as handle:
        return json.load(handle)


def field(document, dotted):
    value = document
    for key in dotted.split("."):
        if not isinstance(value, dict) or key not in value:
            return None
        value = value[key]
    return value


def check(tokens, profiles, repo=REPO):
    """Return a list of disagreements (empty when every profile agrees). `profiles` is [(name, document)]."""
    errors = []
    machines = tokens.get("machines")
    if not isinstance(machines, list) or not machines:
        return ["machines.json: no machines"]
    by_id = {}
    for machine in machines:
        mid = machine.get("id")
        if mid in by_id:
            errors.append(f"machines.json: machine {mid!r} is listed twice")
        by_id[mid] = machine
        for key in NUMERIC + ("support_threshold_degrees",):
            if not isinstance(machine.get(key), (int, float)) or isinstance(machine.get(key), bool):
                errors.append(f"machines.json: machine {mid!r} has no number for {key}")
    if not profiles:
        errors.append("no Slicer profiles found to compare")
    for name, profile in profiles:
        printer = profile.get("printer")
        if not isinstance(printer, dict):
            errors.append(f"{name}: has no printer block")
            continue
        unknown = sorted(set(printer) - set(PRINTER_KEYS))
        if unknown:
            errors.append(f"{name}: printer keys not in machines.json: {', '.join(unknown)}")
        machine = by_id.get(printer.get("id"))
        if machine is None:
            errors.append(f"{name}: printer {printer.get('id')!r} is not in machines.json")
            continue
        for key in NUMERIC:
            if not same_number(printer.get(key), machine.get(PRINTER_KEYS[key])):
                errors.append(f"{name}: printer {key} is {printer.get(key)!r}, machines.json {machine['id']} says {machine.get(key)!r}")
        threshold = field(profile, "process.support_threshold_degrees")
        if not same_number(threshold, machine.get("support_threshold_degrees")):
            errors.append(
                f"{name}: process support_threshold_degrees is {threshold!r}, machines.json {machine['id']} says "
                f"{machine.get('support_threshold_degrees')!r}"
            )
    for material in tokens.get("materials") or []:
        source = material.get("source") or {}
        mid, density = material.get("id"), material.get("density_g_cm3")
        if not isinstance(density, (int, float)) or isinstance(density, bool):
            errors.append(f"machines.json: material {mid!r} has no density")
            continue
        if not source.get("profile") or not source.get("field"):
            errors.append(f"machines.json: material {mid!r} does not cite the profile field its density comes from")
            continue
        path = repo / source["profile"]
        if not path.is_file():
            errors.append(f"machines.json: material {mid!r} cites {source['profile']}, which does not exist")
            continue
        raw = field(load_json(path), source["field"])
        try:
            value = float(raw)
        except (TypeError, ValueError):
            errors.append(f"{source['profile']}: {source['field']} is {raw!r}, not a number")
            continue
        if not same_number(value, density):
            errors.append(f"{source['profile']}: {source['field']} is {raw}, machines.json {mid} density says {density}")
    return errors


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--tokens", type=Path, default=DEFAULT_TOKENS)
    parser.add_argument("--profiles", type=Path, default=DEFAULT_PROFILES)
    parser.add_argument("--repo", type=Path, default=REPO, help="root that material sources are relative to")
    args = parser.parse_args(argv)
    profiles = [(path.name, load_json(path)) for path in sorted(args.profiles.glob("*.json"))]
    errors = check(load_json(args.tokens), profiles, args.repo)
    if errors:
        print("Slicer profiles disagree with packages/tokens/machines.json:", file=sys.stderr)
        for error in errors:
            print(f"  {error}", file=sys.stderr)
        return 1
    print(f"{len(profiles)} Slicer profiles agree with packages/tokens/machines.json.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
