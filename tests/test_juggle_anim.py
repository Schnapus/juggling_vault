"""Snapshot tests for docs/javascripts/juggle-anim.js.

Every frame of every pattern's animation is compared with a stored hash.
Run `pytest --update-snapshots` to accept intended changes.
"""

import hashlib
import html
import json
import os
from pathlib import Path

import pytest
import yaml
from mkdocs.utils.meta import get_data

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
SCRIPT = (DOCS / "javascripts" / "juggle-anim.js").read_text(encoding="utf-8")
PATTERNS_DIR = DOCS / "assets" / "patterns"
SNAPSHOT_DIR = Path(__file__).resolve().parent / "snapshots"
# A power of two, so the accumulated time is exact and frames never land just either side of a beat.
STEP_BEATS = 1 / 8
MAX_BEATS = 1000

SLUGS = sorted(p.parent.name for p in PATTERNS_DIR.glob("*/animation.yml"))

# Replaces the browser clock so the test decides when each frame is drawn.
FAKE_CLOCK = """
Object.defineProperty(performance, "now", { value: () => 0 });
window.requestAnimationFrame = (cb) => { window.__frame = cb; return 1; };
"""

# Plays one full cycle and returns every frame as text, with numbers rounded to 2 decimals.
RECORD_CYCLE = """
({ step, maxBeats }) => {
  const container = document.querySelector(".juggle-anim");
  const status = container.querySelector(".juggle-anim__status");
  const round = (text) => text.replace(/-?\\d+(\\.\\d+)?(e-?\\d+)?/g, (n) => {
    const r = Number(n).toFixed(2);
    return r === "-0.00" ? "0.00" : r;
  });
  const frame = () => {
    const lines = [...container.querySelectorAll("svg *")].map((el) => {
      const attrs = [...el.attributes].map((a) => `${a.name}=${a.value}`).join(" ");
      return `${el.tagName} ${attrs} ${el.children.length ? "" : el.textContent}`;
    });
    lines.push(status.textContent);
    return round(lines.join("\\n"));
  };
  const frames = [frame()];
  [...container.querySelectorAll("button")].find((b) => b.textContent === "Play").click();
  for (let k = 1; k * step <= maxBeats; k++) {
    const beats = k * step;
    // At 1x speed one beat takes one second.
    window.__frame(beats * 1000);
    if (Number.isInteger(beats) && status.textContent === "Beat 1, iteration 1") return frames;
    frames.push(frame());
  }
  return null;
}
"""


def load_animation(slug):
    """Same data the MkDocs hook puts on the page: the count comes from the pattern page unless the YAML sets it."""
    data = yaml.safe_load((PATTERNS_DIR / slug / "animation.yml").read_text(encoding="utf-8"))
    _, meta = get_data((DOCS / "patterns" / f"{slug}.md").read_text(encoding="utf-8"))
    data.setdefault("count", meta.get("count"))
    return data


def record_cycle(browser, data):
    page = browser.new_page()
    try:
        page.set_content(
            f'<div class="juggle-anim" data-animation="{html.escape(json.dumps(data))}"></div>'
        )
        page.add_script_tag(content=FAKE_CLOCK)
        page.add_script_tag(content=SCRIPT)
        frames = page.evaluate(RECORD_CYCLE, {"step": STEP_BEATS, "maxBeats": MAX_BEATS})
    finally:
        page.close()
    assert frames is not None, f"animation did not return to its start within {MAX_BEATS} beats"
    return {
        f"{k * STEP_BEATS:.3f}": hashlib.sha1(text.encode()).hexdigest()[:16]
        for k, text in enumerate(frames)
    }


@pytest.mark.parametrize("slug", SLUGS)
def test_animation_matches_snapshot(slug, browser, update_snapshots):
    actual = record_cycle(browser, load_animation(slug))
    file = SNAPSHOT_DIR / f"{slug}.json"
    if update_snapshots or not file.exists():
        assert not os.environ.get("CI"), f"missing snapshot {file.relative_to(ROOT)}"
        SNAPSHOT_DIR.mkdir(exist_ok=True)
        file.write_text(json.dumps(actual, indent=0) + "\n", encoding="utf-8")
        return
    expected = json.loads(file.read_text(encoding="utf-8"))
    assert len(actual) == len(expected), (
        f"cycle length changed: {len(expected) * STEP_BEATS} -> {len(actual) * STEP_BEATS} beats"
    )
    changed = [time for time in expected if actual.get(time) != expected[time]]
    assert not changed, f"{len(changed)} frame(s) changed, first at beat {changed[0]}"
