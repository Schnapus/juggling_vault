# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

"""Generate local, animated SVG fallbacks for viewing pattern pages in Obsidian."""

import argparse
import copy
import html
import json
from pathlib import Path
import re
import xml.etree.ElementTree as ET

import yaml
from mkdocs.utils.meta import get_data
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
PATTERNS_DIR = DOCS / "assets" / "patterns"
SCRIPT = (DOCS / "javascripts" / "juggle-anim.js").read_text(encoding="utf-8")
SVG_NS = "http://www.w3.org/2000/svg"
ET.register_namespace("", SVG_NS)

STEP_BEATS = 1 / 4
MAX_BEATS = 1000
BEAT_DURATION_SECONDS = 0.6

FAKE_CLOCK = """
Object.defineProperty(performance, "now", { value: () => 0 });
window.requestAnimationFrame = (cb) => { window.__frame = cb; return 1; };
"""

RECORD_CYCLE = """
({ step, maxBeats }) => {
  const container = document.querySelector(".juggle-anim");
  const status = container.querySelector(".juggle-anim__status");
  const initialStatus = status.textContent;
  const frames = [];
  const clubs = [];
  const record = () => {
    frames.push(container.querySelector("svg").outerHTML);
    clubs.push([...container.querySelectorAll("svg .juggle-anim__club")]
      .map((el) => (el.style.display === "none" ? null : el.hands)));
  };
  record();
  [...container.querySelectorAll("button")].find((b) => b.textContent === "Play").click();
  for (let k = 1; k * step <= maxBeats; k++) {
    const beats = k * step;
    window.__frame(beats * 600);
    record();
    if (Number.isInteger(beats) && status.textContent === initialStatus) {
      return { frames, clubs, beats };
    }
  }
  return null;
}
"""

EMBEDDED_STYLE = """
.juggle-anim__floor{fill:#fff;stroke:#888;stroke-width:2}
.juggle-anim__label{font:18px sans-serif;fill:#111;text-anchor:middle;dominant-baseline:central}
.juggle-anim__club-band{fill:none;stroke:#7a5752;stroke-width:3}
.juggle-anim__aim{stroke:#526cfe;stroke-width:4;stroke-dasharray:10 8;stroke-linecap:round}
.juggle-anim__aim-head{fill:#526cfe}
"""


def load_animation(slug):
    data = yaml.safe_load((PATTERNS_DIR / slug / "animation.yml").read_text(encoding="utf-8"))
    markdown = (DOCS / "patterns" / f"{slug}.md").read_text(encoding="utf-8")
    _, meta = get_data(markdown)
    if "<!-- animation -->" not in markdown:
        raise ValueError(f"{slug}.md does not contain an animation marker")
    data.setdefault("count", meta.get("count"))
    data.setdefault("seed", 1)
    return data


def follow_clubs(clubs):
    """For each frame, the player's club element that shows each physical club.

    The player reuses its club elements, so one element can show a different club in the next frame.
    """
    previous = [hands for hands in clubs[0]]
    orders = [list(range(len(previous)))]
    for frame_index, frame in enumerate(clubs[1:], start=1):
        unmatched = {slot: hands for slot, hands in enumerate(frame) if hands}
        order = [None] * len(previous)
        # Same hand or flight as before first, then throws (held to flight) and catches (flight to held).
        for same in (
            lambda old, new: old == new,
            lambda old, new: len(old) == 1 and len(new) == 3 and old[0] == new[0],
            lambda old, new: len(old) == 3 and len(new) == 1 and old[1] == new[0],
        ):
            for club, old in enumerate(previous):
                if old is None or order[club] is not None:
                    continue
                slot = next((slot for slot, new in unmatched.items() if same(old, new)), None)
                if slot is not None:
                    order[club] = slot
                    del unmatched[slot]
        if unmatched or any((old is None) != (slot is None) for old, slot in zip(previous, order)):
            raise ValueError(f"cannot follow the clubs into frame {frame_index}")
        hidden = iter(slot for slot, hands in enumerate(frame) if not hands)
        order = [next(hidden) if slot is None else slot for slot in order]
        previous = [frame[slot] for slot in order]
        orders.append(order)
    return orders


def _reorder_clubs(root, order):
    positions = [i for i, child in enumerate(root) if child.get("class") == "juggle-anim__club"]
    elements = [root[i] for i in positions]
    for position, slot in zip(positions, order):
        root[position] = elements[slot]


def _label_lines(text):
    return tuple(line.text or "" for line in text)


def _split_labels(frames):
    """Gives every juggler one label element per role, showing only the current one.

    Labels differ in their number of lines, so one element can't be animated from role to role.
    """
    def labels(frame):
        return [(i, child) for i, child in enumerate(frame) if child.get("class") == "juggle-anim__label"]

    columns = list(zip(*(labels(frame) for frame in frames)))
    variants = [{_label_lines(text): text for _, text in column} for column in columns]
    for frame in frames:
        for (position, current), choices in reversed(list(zip(labels(frame), variants))):
            replacements = []
            for lines, template in choices.items():
                text = copy.deepcopy(template)
                text.set("transform", current.get("transform"))
                text.set("display", "inline" if lines == _label_lines(current) else "none")
                replacements.append(text)
            frame[position:position + 1] = replacements


def build_animated_svg(frames, clubs, cycle_beats, width, height, speed=1):
    """frames covers one whole cycle, including the frame that returns to the start."""
    if (len(frames) - 1) * STEP_BEATS != cycle_beats:
        raise ValueError("frame count does not match the animation cycle length")
    parsed = [ET.fromstring(markup) for markup in frames]
    for frame, order in zip(parsed, follow_clubs(clubs)):
        for element in frame.iter():
            if not element.tag.startswith("{"):
                element.tag = f"{{{SVG_NS}}}{element.tag}"
        _reorder_clubs(frame, order)
        for element in frame.iter():
            styles = element.attrib.pop("style", "").split(";")
            for declaration in styles:
                if ":" in declaration:
                    name, value = declaration.split(":", 1)
                    if name.strip() in {"display", "opacity"}:
                        element.set(name.strip(), value.strip())
    _split_labels(parsed)

    first = parsed[0]
    nodes = [list(frame.iter()) for frame in parsed]
    structure = [node.tag for node in nodes[0]]
    if any([node.tag for node in frame] != structure for frame in nodes[1:]):
        raise ValueError("animation frames have inconsistent SVG structures")
    duration = cycle_beats * BEAT_DURATION_SECONDS / speed

    root = first
    root.set("width", str(width))
    root.set("height", str(height))
    root.set("role", "img")
    root.set("aria-label", "Looping top-down animation of the pattern")
    style = ET.Element(f"{{{SVG_NS}}}style")
    style.text = EMBEDDED_STYLE
    root.insert(0, style)

    def in_defs(element, parents):
        current = element
        while current is not None:
            if current.tag == f"{{{SVG_NS}}}defs":
                return True
            current = parents.get(current)
        return False

    parents = {child: parent for parent in root.iter() for child in parent}
    for index, element in enumerate(nodes[0][1:], start=1):
        if in_defs(element, parents):
            continue
        attributes = set().union(*(frame[index].attrib.keys() for frame in nodes))
        for name in attributes:
            values = [frame[index].get(name) for frame in nodes]
            default = {
                "display": "inline",
                "opacity": "1",
                "cx": "0",
                "cy": "0",
                "rx": "0",
                "ry": "0",
                "x": "0",
                "y": "0",
                "x1": "0",
                "y1": "0",
                "x2": "0",
                "y2": "0",
            }.get(name)
            values = [value if value is not None else default for value in values]
            if any(value is None for value in values):
                raise ValueError(f"cannot animate {name!r} without a value or default")
            if all(value == values[0] for value in values):
                continue
            if name == "transform":
                _add_transform_animations(element, values, duration)
                continue
            element.set(name, values[0])
            animation = ET.SubElement(
                element,
                f"{{{SVG_NS}}}animate",
                {
                    "attributeName": name,
                    "values": ";".join(values),
                    "dur": f"{duration:g}s",
                    "repeatCount": "indefinite",
                    "calcMode": "linear",
                },
            )
            if name == "display":
                # Without keyTimes, discrete values would drift out of step with the linear ones.
                steps = len(values) - 1
                animation.set("calcMode", "discrete")
                animation.set("keyTimes", ";".join(f"{k / steps:.8g}" for k in range(steps + 1)))

    return ET.tostring(root, encoding="unicode", xml_declaration=True)


def _add_transform_animations(element, values, duration):
    values = _unwrap_rotation(values)
    components = [re.findall(r"([a-zA-Z]+)\(([^)]*)\)", value) for value in values]
    signature = [name for name, _ in components[0]]
    if any([name for name, _ in frame] != signature for frame in components):
        raise ValueError("transform components changed between animation frames")

    element.attrib.pop("transform", None)
    for component_index, name in enumerate(signature):
        component_values = [
            components[frame_index][component_index][1] for frame_index in range(len(components))
        ]
        animation = ET.SubElement(
            element,
            f"{{{SVG_NS}}}animateTransform",
            {
                "attributeName": "transform",
                "type": name,
                "values": ";".join(component_values),
                "dur": f"{duration:g}s",
                "repeatCount": "indefinite",
                "calcMode": "linear",
            },
        )
        if component_index:
            animation.set("additive", "sum")


def _unwrap_rotation(values):
    previous = None
    result = []
    for value in values:
        def unwrap(match):
            nonlocal previous
            angle = float(match.group(1))
            if previous is not None:
                angle = previous + (angle - previous + 180) % 360 - 180
            previous = angle
            return f"rotate({angle:g}"

        result.append(re.sub(r"rotate\((-?\d+(?:\.\d+)?)", unwrap, value))
    return result


def generate(browser, slug, speed):
    data = load_animation(slug)
    page = browser.new_page()
    try:
        page.set_content(
            f'<div class="juggle-anim" data-animation="{html.escape(json.dumps(data))}"></div>'
        )
        page.add_script_tag(content=FAKE_CLOCK)
        page.add_script_tag(content=SCRIPT)
        result = page.evaluate(RECORD_CYCLE, {"step": STEP_BEATS, "maxBeats": MAX_BEATS})
    finally:
        page.close()
    if result is None:
        raise RuntimeError(f"{slug}: animation did not loop within {MAX_BEATS} beats")
    svg = build_animated_svg(
        result["frames"], result["clubs"], result["beats"], data["width"], data["height"], speed
    )
    output = PATTERNS_DIR / slug / "animation.svg"
    output.write_text(svg, encoding="utf-8")
    print(f"{slug}: {result['beats'] * BEAT_DURATION_SECONDS / speed:g} s loop, {output.stat().st_size:,} bytes")


def main():
    slugs = sorted(path.parent.name for path in PATTERNS_DIR.glob("*/animation.yml"))
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("slugs", nargs="*", help="pattern slugs to generate (default: all)")
    parser.add_argument(
        "--speed", type=float, default=1,
        help="playback speed; 1 is 100 beats per minute, 0.5 is half as fast (default: 1)",
    )
    args = parser.parse_args()
    if not 0 < args.speed < float("inf"):
        parser.error("--speed must be a positive number")
    requested = args.slugs or slugs
    unknown = sorted(set(requested) - set(slugs))
    if unknown:
        parser.error(f"no animation data found for: {', '.join(unknown)}")

    with sync_playwright() as playwright:
        try:
            browser = playwright.chromium.launch()
        except PlaywrightError:
            browser = playwright.chromium.launch(channel="msedge")
        try:
            for slug in requested:
                generate(browser, slug, args.speed)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
