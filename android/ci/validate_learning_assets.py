#!/usr/bin/env python3
"""Validate that offline learning artwork is packaged and matches its manifest, and that the words are plain and written down in step.

With --write the copy of the articles in docs/LEARNING_CONTENT_FINAL.md is made anew from the catalogue.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "app/src/main/assets/learn/catalog-v1.json"
MANIFEST = ROOT / "docs/LEARNING_ASSET_MANIFEST.md"
ASSET_RE = re.compile(r"learn/[a-z0-9][a-z0-9-]{0,63}\.webp\Z")
SECTION_RE = re.compile(r"^## `(?P<path>learn/[^`]+)`\s*$", re.MULTILINE)
HASH_RE = re.compile(r"^- \*\*SHA-256:\*\* `(?P<sha>[0-9a-f]{64})`\s*$", re.MULTILINE)


COPY = ROOT / "docs/LEARNING_CONTENT_FINAL.md"
COPY_START, COPY_END = "<!-- articles: made from the catalogue -->", "<!-- end of the articles -->"
KINDS = {"start": "Start here", "cheatsheet": "The basics", "faq": "Questions", "troubleshoot": "Something went wrong"}
# Words of a test bench. They mean nothing to somebody whose print has just come loose.
WORKSHOP = ("direct-send", "direct send", "qualified", "qualification", "parity", "fail-closed", "artifact", "hash", "telemetry", "transaction",
            "symptom:", "evidence", "provenance", "gate", "envelope", "manifold", "toolpath", "feed route", "feed-route", "recovery record", "amber",
            "highlighted", "compatibility guide", "remote diagnosis", "contract")


def copy_of(articles: list) -> str:
    """The articles as they stand in the app, for reading and correcting."""
    lines = [COPY_START, ""]
    for kind, name in KINDS.items():
        lines += [f"## {name}", ""]
        for article in articles:
            if article.get("kind") != kind:
                continue
            stop = "  \n**Stop first.**" if article["safety"] == "Hard stop" else ""
            lines += [f"### {article['title']}", "", f"`{article['id']}`{stop}", "", article["summary"], ""]
            if article.get("visual_note"):
                lines += [f"*Picture:* {article['visual_note']}", ""]
            lines += [f"{number}. {step}" for number, step in enumerate(article["steps"], 1)]
            lines += ["", article["scope"], ""]
    return "\n".join(lines + [COPY_END])


def check_words(articles: list, write: bool) -> None:
    for article in articles:
        shown = " ".join([article["title"], article["summary"], article["scope"], article.get("visual_note", ""), *article["steps"]]).lower()
        found = [word for word in WORKSHOP if re.search(rf"(?<![a-z]){re.escape(word)}(?![a-z])", shown)]
        if found:
            fail(f"{article['id']} speaks the makers' own language: {', '.join(found)}")
        if len(article["steps"]) < 3:
            fail(f"{article['id']} says too little about what to do")
    text, wanted = COPY.read_text(encoding="utf-8"), copy_of(articles)
    if text.count(COPY_START) != 1 or text.count(COPY_END) != 1:
        fail(f"{COPY.name} has no place for the articles")
    before, rest = text.split(COPY_START)
    after = rest.split(COPY_END)[1]
    if write:
        COPY.write_text(before + wanted + after, encoding="utf-8")
    elif before + wanted + after != text:
        fail(f"{COPY.name} is not what the app says; run this with --write")


def fail(message: str) -> None:
    raise SystemExit(f"learning assets: {message}")


def main() -> None:
    try:
        catalog = json.loads(CATALOG.read_text(encoding="utf-8"))
        manifest_text = MANIFEST.read_text(encoding="utf-8")
    except (OSError, json.JSONDecodeError) as error:
        fail(str(error))

    articles = catalog.get("articles") if isinstance(catalog, dict) else None
    if not isinstance(articles, list):
        fail("catalog must contain an articles array")

    check_words(articles, "--write" in sys.argv[1:])

    referenced: set[str] = set()
    article_ids_by_asset: dict[str, set[str]] = {}
    for article in articles:
        if not isinstance(article, dict):
            fail("catalog article must be an object")
        artwork = article.get("artwork", "")
        if not artwork:
            continue
        if not isinstance(artwork, str) or not ASSET_RE.fullmatch(artwork):
            fail(f"unsafe or unsupported artwork path for {article.get('id', '<unknown>')}")
        article_id = article.get("id")
        if not isinstance(article_id, str) or not article_id:
            fail("every illustrated article must have a stable id")
        referenced.add(artwork)
        article_ids_by_asset.setdefault(artwork, set()).add(article_id)

    sections = list(SECTION_RE.finditer(manifest_text))
    manifest_assets: dict[str, str] = {}
    for index, match in enumerate(sections):
        section_end = sections[index + 1].start() if index + 1 < len(sections) else len(manifest_text)
        body = manifest_text[match.end():section_end]
        relative = match.group("path")
        digest_match = HASH_RE.search(body)
        if not digest_match:
            fail(f"manifest section for {relative} has no SHA-256")
        used_match = re.search(
            r"^- \*\*Used by:\*\*\s*(.*?)\n- \*\*Type:\*\*",
            body,
            re.MULTILINE | re.DOTALL,
        )
        if not used_match:
            fail(f"manifest section for {relative} has no Used by list")
        used_text = " ".join(used_match.group(1).split())
        mentioned = {
            article_id
            for article in articles
            if isinstance(article, dict)
            for article_id in [article.get("id")]
            if isinstance(article_id, str)
            and re.search(rf"(?<![a-z0-9-]){re.escape(article_id)}(?![a-z0-9-])", used_text)
        }
        expected_articles = article_ids_by_asset.get(relative, set())
        if mentioned != expected_articles:
            fail(
                f"Used by list for {relative} differs from catalog; "
                f"missing={sorted(expected_articles - mentioned)}, stale={sorted(mentioned - expected_articles)}"
            )
        manifest_assets[relative] = digest_match.group("sha")

    if referenced != set(manifest_assets):
        missing = sorted(referenced - set(manifest_assets))
        unreferenced = sorted(set(manifest_assets) - referenced)
        fail(f"catalog/manifest mismatch; undocumented={missing}, unused={unreferenced}")

    for relative, expected_hash in sorted(manifest_assets.items()):
        path = ROOT / "app/src/main/assets" / relative
        if not path.is_file():
            fail(f"catalog artwork is missing: {relative}")
        data = path.read_bytes()
        actual_hash = hashlib.sha256(data).hexdigest()
        if actual_hash != expected_hash:
            fail(f"SHA-256 mismatch for {relative}: expected {expected_hash}, got {actual_hash}")
        if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            fail(f"file extension does not match WebP data: {relative}")

    print(f"validated {len(referenced)} offline learning illustrations and manifest hashes")


if __name__ == "__main__":
    main()
