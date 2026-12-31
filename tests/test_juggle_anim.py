# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

"""Snapshot tests for docs/javascripts/juggle-anim.js.

Every frame of every pattern's animation is compared with a stored hash.
Run `pytest --update-snapshots` to accept intended changes.
"""

import base64
import hashlib
import html
import json
import os
from pathlib import Path

import pytest
import yaml
from mkdocs.utils.meta import get_data

from scripts.generate_obsidian_animations import RECORD_CYCLE as RECORD_EXPORT_CYCLE, follow_clubs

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
    const lines = [...container.querySelector("svg").querySelectorAll("*")].map((el) => {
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
    // At 1x speed one beat takes 600 milliseconds.
    window.__frame(beats * 600);
    if (Number.isInteger(beats) && status.textContent === "Beat 1, iteration 1") return frames;
    frames.push(frame());
  }
  return null;
}
"""

# Returns each still diagram as [caption, markup], with numbers rounded to 2 decimals.
RECORD_STILLS = """
() => {
  const round = (text) => text.replace(/-?\\d+(\\.\\d+)?(e-?\\d+)?/g, (n) => {
    const r = Number(n).toFixed(2);
    return r === "-0.00" ? "0.00" : r;
  });
  return [...document.querySelectorAll(".juggle-anim__stills figure")].map((f) => [
    f.querySelector("figcaption").textContent,
    round(f.innerHTML),
  ]);
}
"""


def load_animation(slug):
    """Same data the MkDocs hook puts on the page: the count comes from the pattern page unless the YAML sets it."""
    data = yaml.safe_load((PATTERNS_DIR / slug / "animation.yml").read_text(encoding="utf-8"))
    _, meta = get_data((DOCS / "patterns" / f"{slug}.md").read_text(encoding="utf-8"))
    data.setdefault("count", meta.get("count"))
    # Improvised sequences are random; a fixed seed makes them repeatable.
    data.setdefault("seed", 1)
    return data


def open_player(browser, data):
    page = browser.new_page()
    page.set_content(
        f'<div class="juggle-anim" data-animation="{html.escape(json.dumps(data))}"></div>'
    )
    page.add_script_tag(content=FAKE_CLOCK)
    page.add_script_tag(content=SCRIPT)
    return page


def record_cycle(browser, data):
    page = open_player(browser, data)
    try:
        frames = page.evaluate(RECORD_CYCLE, {"step": STEP_BEATS, "maxBeats": MAX_BEATS})
    finally:
        page.close()
    assert frames is not None, f"animation did not return to its start within {MAX_BEATS} beats"
    return {
        f"{k * STEP_BEATS:.3f}": hashlib.sha1(text.encode()).hexdigest()[:16]
        for k, text in enumerate(frames)
    }


def record_stills(browser, data):
    page = open_player(browser, data)
    try:
        stills = page.evaluate(RECORD_STILLS)
    finally:
        page.close()
    return {
        f"{k + 1:02d} {caption}": hashlib.sha1(markup.encode()).hexdigest()[:16]
        for k, (caption, markup) in enumerate(stills)
    }


def test_speed_selector_includes_quarter_speed(browser):
    data = load_animation("brunos_nightmare_1_count_late_turn")
    page = open_player(browser, data)
    try:
        result = page.evaluate("""
        () => {
          const container = document.querySelector(".juggle-anim");
          const select = container.querySelector("select");
          return [...select.options].map((option) => option.value);
        }
        """)
    finally:
        page.close()
    assert "0.25" in result


@pytest.mark.parametrize("speed, expected_beat", [("0.5", 1), ("1", 2), ("2", 3)])
def test_playback_speed_uses_100_bpm_baseline(browser, speed, expected_beat):
    page = open_player(browser, load_animation("brunos_nightmare_7_count_early_turn"))
    try:
        page.locator("select").select_option(speed)
        page.get_by_role("button", name="Play").click()
        page.evaluate("window.__frame(600)")
        assert page.locator(".juggle-anim__status").inner_text() == f"Beat {expected_beat}, iteration 1"
    finally:
        page.close()


def test_two_beat_flights_keep_four_clubs_and_catch_in_throwing_hand(browser):
    data = load_animation("brunos_nightmare_1_count_early_turn")
    data["flight_beats"] = 2
    page = open_player(browser, data)
    try:
        frames = page.evaluate("""
        () => {
          const container = document.querySelector('.juggle-anim');
          const capture = () => [...container.querySelectorAll('.juggle-anim__club')]
            .filter((club) => club.style.display !== 'none')
            .map((club) => club.hands);
          const frames = [capture()];
          [...container.querySelectorAll('button')].find((button) => button.textContent === 'Play').click();
          for (let time = 500; time <= 4000; time += 500) {
            window.__frame(time);
            frames.push(capture());
          }
          return frames;
        }
        """)
    finally:
        page.close()
    for clubs in frames:
        assert len(clubs) == 4 * len(data["jugglers"])
        for hands in clubs:
            if len(hands) == 3:
                assert hands[0].rsplit(" ", 1)[-1] == hands[1].rsplit(" ", 1)[-1]


def test_two_beat_flights_have_a_higher_3d_arc(browser):
    data = load_animation("brunos_nightmare_1_count_early_turn")
    heights = []
    for flight_beats in (1, 2):
        data["flight_beats"] = flight_beats
        page = open_player(browser, data)
        try:
            heights.append(page.evaluate("""
            () => {
              const container = document.querySelector('.juggle-anim');
              let frame;
              container.juggleAnim3D.setListener((value) => { frame = value; });
              [...container.querySelectorAll('button')].find((button) => button.textContent === 'Play').click();
              window.__frame(600);
              return Math.max(...frame.clubs.map((club) => club.height));
            }
            """))
        finally:
            page.close()
    assert heights[1] > heights[0] * 1.5


def test_two_beat_flights_can_be_followed_by_svg_exporter(browser):
    data = load_animation("brunos_nightmare_1_count_early_turn")
    data["flight_beats"] = 2
    page = open_player(browser, data)
    try:
        cycle = page.evaluate(RECORD_EXPORT_CYCLE, {"step": 0.25, "maxBeats": MAX_BEATS})
    finally:
        page.close()
    assert cycle is not None
    assert len(follow_clubs(cycle["clubs"])) == len(cycle["frames"])


@pytest.mark.parametrize("flight_beats", [1, 2])
@pytest.mark.parametrize("viewport", [{"width": 1200, "height": 800}, {"width": 375, "height": 700}])
def test_3d_view_camera_and_beat_controls(browser, viewport, flight_beats):
    data = load_animation("brunos_nightmare_1_count_early_turn")
    data["flight_beats"] = flight_beats
    page = browser.new_page(viewport=viewport)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    assets = DOCS / "javascripts"

    def serve_module(route):
        name = route.request.url.rsplit("/", 1)[-1]
        route.fulfill(
            content_type="text/javascript",
            headers={"Access-Control-Allow-Origin": "*"},
            body=(assets / name).read_bytes(),
        )

    try:
        page.route("https://player.test/**", serve_module)
        page.set_content(
            f'<div class="juggle-anim" data-animation="{html.escape(json.dumps(data))}"></div>'
        )
        page.add_style_tag(content=(DOCS / "stylesheets" / "juggle-anim.css").read_text(encoding="utf-8"))
        page.add_script_tag(content=FAKE_CLOCK)
        page.add_script_tag(content=SCRIPT)
        page.add_script_tag(url="https://player.test/juggle-anim-3d.js", type="module")
        page.get_by_role("button", name="3D view").click()
        canvas = page.locator(".juggle-anim__scene")
        assert canvas.is_visible()
        assert not page.locator(".juggle-anim > svg").is_visible()
        assert canvas.bounding_box()["width"] <= viewport["width"]
        first = canvas.screenshot()
        count_colors = """
        async (encoded) => {
          const image = new Image();
          image.src = `data:image/png;base64,${encoded}`;
          await image.decode();
          const canvas = document.createElement('canvas');
          canvas.width = image.width;
          canvas.height = image.height;
          const context = canvas.getContext('2d');
          context.drawImage(image, 0, 0);
          const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
          const colors = new Set();
          for (let index = 0; index < pixels.length; index += 160) {
            colors.add(`${pixels[index]},${pixels[index + 1]},${pixels[index + 2]}`);
          }
          return colors.size;
        }
        """
        colors = page.evaluate(count_colors, base64.b64encode(first).decode("ascii"))
        assert colors > 20
        canvas.focus()
        page.keyboard.press("ArrowRight")
        rotated = canvas.screenshot()
        assert rotated != first
        perspective = page.get_by_role("combobox", name="3D perspective")
        assert perspective.is_visible()
        assert perspective.locator("option").all_text_contents() == [
            "Orbit view", *[f"{juggler['name']}'s view" for juggler in data["jugglers"]]
        ]
        orbit_height = canvas.bounding_box()["height"]
        perspective.select_option(data["jugglers"][0]["name"])
        first_person = canvas.screenshot()
        first_person_height = canvas.bounding_box()["height"]
        assert first_person_height < orbit_height if flight_beats == 1 else first_person_height == orbit_height
        assert first_person != rotated
        assert page.evaluate(count_colors, base64.b64encode(first_person).decode("ascii")) > 20
        count_jugglers = """
    async (encoded) => {
        const image = new Image();
        image.src = `data:image/png;base64,${encoded}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        let green = 0;
        let yellow = 0;
        for (let index = 0; index < pixels.length; index += 4) {
            const [red, greenChannel, blue] = pixels.slice(index, index + 3);
            if (greenChannel > 1.25 * red && greenChannel > 1.25 * blue) green++;
            if (red > 80 && greenChannel > 80 && blue < 0.65 * Math.min(red, greenChannel)) yellow++;
        }
        return { green, yellow };
    }
    """
        visible_jugglers = page.evaluate(count_jugglers, base64.b64encode(first_person).decode("ascii"))
        for _ in range(3):
            if visible_jugglers["green"] > 10 and visible_jugglers["yellow"] > 10:
                break
            page.get_by_role("button", name="Beat >").click()
            visible_jugglers = page.evaluate(count_jugglers, base64.b64encode(canvas.screenshot()).decode("ascii"))
        assert visible_jugglers["green"] > 10
        assert visible_jugglers["yellow"] > 10
        assert data["jugglers"][0]["name"] in canvas.get_attribute("aria-label")
        perspective.select_option(data["jugglers"][1]["name"])
        second_person = canvas.screenshot()
        assert second_person != first_person
        page.get_by_role("button", name="Beat >").click()
        assert canvas.screenshot() != second_person
        perspective.select_option("")
        assert canvas.bounding_box()["height"] == orbit_height
        assert "arrow keys" in canvas.get_attribute("aria-label")
        orbit = canvas.screenshot()
        canvas.focus()
        page.keyboard.press("ArrowRight")
        assert canvas.screenshot() != orbit
        page.get_by_role("button", name="Top view").click()
        assert not canvas.is_visible(), canvas.evaluate(
            "element => ({hidden: element.hidden, display: getComputedStyle(element).display, html: element.outerHTML.slice(0, 300)})"
        )
        assert not perspective.is_visible()
        assert page.locator(".juggle-anim > svg").is_visible()
        assert not errors
    finally:
        page.close()


def check_snapshot(file, actual, update_snapshots):
    """Returns the stored snapshot, or None after writing a new one."""
    if update_snapshots or not file.exists():
        assert not os.environ.get("CI"), f"missing snapshot {file.relative_to(ROOT)}"
        SNAPSHOT_DIR.mkdir(exist_ok=True)
        file.write_text(json.dumps(actual, indent=0, ensure_ascii=False) + "\n", encoding="utf-8")
        return None
    return json.loads(file.read_text(encoding="utf-8"))


@pytest.mark.parametrize("slug", SLUGS)
def test_animation_matches_snapshot(slug, browser, update_snapshots):
    actual = record_cycle(browser, load_animation(slug))
    expected = check_snapshot(SNAPSHOT_DIR / f"{slug}.json", actual, update_snapshots)
    if expected is None:
        return
    assert len(actual) == len(expected), (
        f"cycle length changed: {len(expected) * STEP_BEATS} -> {len(actual) * STEP_BEATS} beats"
    )
    changed = [time for time in expected if actual.get(time) != expected[time]]
    assert not changed, f"{len(changed)} frame(s) changed, first at beat {changed[0]}"


@pytest.mark.parametrize("slug", SLUGS)
def test_stills_match_snapshot(slug, browser, update_snapshots):
    data = load_animation(slug)
    if "improvise" in data:
        pytest.skip("improvised sequences have no still diagrams")
    actual = record_stills(browser, data)
    assert actual, "no still diagrams were drawn"
    expected = check_snapshot(SNAPSHOT_DIR / f"{slug}.stills.json", actual, update_snapshots)
    if expected is None:
        return
    assert list(actual) == list(expected), f"panels changed: {list(expected)} -> {list(actual)}"
    changed = [panel for panel in expected if actual[panel] != expected[panel]]
    assert not changed, f"{len(changed)} panel(s) changed, first: {changed[0]}"
