# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

import xml.etree.ElementTree as ET

import pytest

from scripts.generate_obsidian_animations import SVG_NS, build_animated_svg, follow_clubs


def frame(x, label):
    lines = "".join(f"<tspan>{word}</tspan>" for word in label.split())
    return (
        f'<svg xmlns="{SVG_NS}" viewBox="0 0 100 100">'
        f'<g transform="translate({x} 0) rotate({x})"><rect x="{x}" y="0" width="10" height="10"/></g>'
        f'<text class="juggle-anim__label" transform="translate({x} 0)">{lines}</text>'
        "</svg>"
    )


FRAMES = [frame(0, "Feeder"), frame(10, "Feedee A"), frame(20, "Feedee A"), frame(30, "Feeder"), frame(0, "Feeder")]


def test_clubs_are_followed_when_the_player_reuses_elements():
    clubs = [
        [["a 1"], ["b 1"]],
        [["b 1"], ["a 1", "b -1", 0]],
        [["b -1"], ["b 1"]],
    ]
    assert follow_clubs(clubs) == [[0, 1], [1, 0], [0, 1]]


def test_generated_svg_animates_positions_and_labels(browser):
    markup = build_animated_svg(FRAMES, [[]] * 5, 1, 100, 100, speed=0.5)
    root = ET.fromstring(markup)
    assert len(root.findall(".//{*}animateTransform")) >= 2
    assert {a.get("dur") for a in root.iter() if a.get("dur")} == {"1.2s"}

    page = browser.new_page()
    try:
        page.set_content(markup)
        states = page.evaluate("""
        () => {
          const svg = document.querySelector("svg");
          const group = svg.querySelector("g");
          const rect = group.querySelector("rect");
          svg.pauseAnimations();
          return [0, 0.36, 0.96].map((time) => {
            svg.setCurrentTime(time);
            const shown = [...svg.querySelectorAll("text")].filter((t) => getComputedStyle(t).display !== "none");
            return [rect.x.animVal.value, shown.map((t) => t.textContent)];
          });
        }
        """)
    finally:
        page.close()
    assert [state[0] for state in states] == pytest.approx([0, 12, 24], abs=0.001)
    assert [state[1] for state in states] == [["Feeder"], ["FeedeeA"], ["Feeder"]]
