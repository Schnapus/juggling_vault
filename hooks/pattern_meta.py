# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

"""MkDocs hook: shows pattern front matter on pattern pages and builds the pattern index."""

import html
import json
import logging
import posixpath
from pathlib import Path

import yaml
from mkdocs.utils.meta import get_data

INDEX_PAGE = "patterns/index.md"
INDEX_MARKER = "<!-- pattern-index -->"
ANIMATION_MARKER = "<!-- animation -->"

log = logging.getLogger("mkdocs.hooks.pattern_meta")

_patterns = {}  # src_uri -> front matter
_analyses = {}  # family slug -> (src_uri, title)


def on_files(files, config):
    _patterns.clear()
    _analyses.clear()
    for f in files.documentation_pages():
        _, meta = get_data(Path(f.abs_src_path).read_text(encoding="utf-8"))
        if meta.get("type") == "pattern":
            _patterns[f.src_uri] = meta
        elif meta.get("type") == "analysis" and meta.get("family"):
            _analyses[meta["family"]] = (f.src_uri, meta.get("title") or meta["family"])
    return files


def on_page_markdown(markdown, page, config, files):
    if page.file.src_uri == INDEX_PAGE:
        return markdown.replace(INDEX_MARKER, _pattern_table(page))
    if page.meta.get("type") == "pattern":
        if ANIMATION_MARKER in markdown:
            slug = posixpath.splitext(posixpath.basename(page.file.src_uri))[0]
            markdown = markdown.replace(ANIMATION_MARKER, _animation(page, config))
            markdown = markdown.replace(
                f"![Animation](../assets/patterns/{slug}/animation.svg)",
                "",
            )
        return _insert_after_h1(markdown, _details(page))
    return markdown


def _animation(page, config):
    slug = posixpath.splitext(posixpath.basename(page.file.src_uri))[0]
    path = Path(config["docs_dir"]) / "assets" / "patterns" / slug / "animation.yml"
    if not path.exists():
        log.warning("%s has an animation marker but %s does not exist", page.file.src_uri, path)
        return ""
    data = yaml.safe_load(path.read_text(encoding="utf-8"))
    data.setdefault("count", page.meta.get("count"))
    return f'<div class="juggle-anim" data-animation="{html.escape(json.dumps(data))}"></div>'


def _rel(page, target_uri):
    return posixpath.relpath(target_uri, posixpath.dirname(page.file.src_uri) or ".")


def _yes_no(value):
    return None if value is None else ("Yes" if value else "No")


def _join(values):
    return ", ".join(str(v) for v in values or [])


def _family_link(page, family):
    if not family:
        return None
    if family in _analyses:
        uri, title = _analyses[family]
        return f"[{title}]({_rel(page, uri)})"
    return family


def _details(page):
    m = page.meta
    rows = []

    def add(label, value):
        if value not in (None, ""):
            rows.append(f"    - **{label}:** {value}")

    count, subcounts = m.get("count"), m.get("subcounts")
    add("Jugglers", m.get("jugglers"))
    add("Count", f"{count} ({' + '.join(map(str, subcounts))})" if count and subcounts else count)
    add("Feeder passes", _join(m.get("feeder_passes")))
    add("Moving", _yes_no(m.get("moving")))
    add("Physically doable", _yes_no(m.get("physically_doable")))
    add("Also known as", _join(m.get("aliases")))
    add("Family", _family_link(page, m.get("family")))
    add("Sources", ", ".join(f"<{url}>" for url in m.get("sources") or []))
    return '!!! info "Pattern details"\n\n' + "\n".join(rows) + "\n"


def _insert_after_h1(markdown, block):
    lines = markdown.split("\n")
    for i, line in enumerate(lines):
        if line.startswith("# "):
            lines[i + 1:i + 1] = ["", block]
            return "\n".join(lines)
    return block + "\n" + markdown


def _pattern_table(page):
    rows = [
        "| Pattern | Jugglers | Count | Feeder passes | Doable |",
        "|---|---|---|---|---|",
    ]
    ordered = sorted(
        _patterns.items(),
        key=lambda kv: (kv[1].get("family") or "", -(kv[1].get("count") or 0), kv[1].get("title") or ""),
    )
    for uri, m in ordered:
        rows.append(
            f"| [{m.get('title') or uri}]({_rel(page, uri)}) "
            f"| {m.get('jugglers') or ''} "
            f"| {m.get('count') or ''} "
            f"| {_join(m.get('feeder_passes'))} "
            f"| {_yes_no(m.get('physically_doable')) or ''} |"
        )
    return "\n".join(rows)
