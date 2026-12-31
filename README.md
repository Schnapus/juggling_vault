# Juggling Vault

A reference for juggling passing patterns, with one file per pattern and essays on pattern families.

## Layout

```text
docs/
  patterns/     One Markdown file per pattern (flat, no subfolders)
  analyses/     Essays on families of patterns and techniques
  assets/
    patterns/<pattern_slug>/     Animation data and generated SVGs for a pattern page
    analyses/<analysis_slug>/    Images used only by an analysis
templates/      Starting point for new files
hooks/          MkDocs build hooks
tests/          Tests for the animation player
mkdocs.yml      Website configuration
```

Patterns are grouped by their front-matter attributes, not by folder, so a pattern can be found by any combination of attributes without moving files or breaking links.

## Pattern Attributes

Each pattern file starts with YAML front matter (see [templates/pattern.md](templates/pattern.md)):

| Field               | Description                                    |
| ------------------- | ---------------------------------------------- |
| `title`             | Display name                                   |
| `type`              | `pattern`                                      |
| `family`            | Slug of the related file in `analyses/`        |
| `jugglers`          | Number of jugglers                             |
| `moving`            | `true` if jugglers change position             |
| `count`             | Length of one iteration in beats               |
| `subcounts`         | How the count breaks down into smaller counts  |
| `feeder_passes`     | Beats on which the feeder passes               |
| `physically_doable` | `false` for mental-only patterns               |
| `aliases`           | Other names for the pattern                    |
| `sources`           | Reference URLs                                 |
| `tags`              | Free-form tags                                 |

## Analysis Attributes

| Field    | Description                                                  |
| -------- | ------------------------------------------------------------ |
| `title`  | Display name                                                 |
| `type`   | `analysis`                                                   |
| `family` | Slug of this family (matches the file name)                  |
| `parent` | Slug of the broader family this one belongs to, if any       |
| `tags`   | Free-form tags; include each ancestor family's slug for filtering |

## Conventions

- File and folder names are lowercase with underscores between words, e.g. `brunos_nightmare_9_count_late_turn.md`. The human-readable name goes in `title`.
- A pattern's animation data and any images go in `assets/patterns/<pattern_slug>/`, where the slug matches the pattern's file name.
- Use relative links, e.g. `../assets/analyses/<slug>/image.png` or `../analyses/brunos_nightmare.md`.
- To animate a pattern, add `assets/patterns/<slug>/animation.yml` (see the 7-count 1-2, 5-6 one for the format), put `<!-- animation -->` where the player should appear, and add an `Animation` image link to `../assets/patterns/<slug>/animation.svg` immediately below it for Obsidian. The website hook replaces the marker with its interactive player and removes the static-image link.
- Animation throws normally spend one beat in flight. Set `flight_beats: 2` in the animation data for a pattern in which every throw spends two beats in flight; this uses double spins and same-hand catches. Mixing flight durations within one pattern is not supported.
- Use the player's 3D view to rotate the scene by dragging or with the arrow keys, and zoom by scrolling or pinching. Choose a juggler from the perspective selector to follow their first-person view. The top view and pass diagrams remain available.

## Setup

The Python environment lives in `.venv`, which is not in git. To create it after cloning, run this in the repo folder:

```text
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt -r requirements-dev.txt
.venv\Scripts\python -m playwright install chromium
```

The last line installs Chromium for tests and animation generation.

## Website
The public website is available here: https://schnapus.github.io/juggling_vault/

The site is built with [MkDocs](https://www.mkdocs.org/) and the [Material](https://squidfunk.github.io/mkdocs-material/) theme, and is deployed to GitHub Pages on every push to `main`.

To preview it locally (after [Setup](#setup)):

```text
.venv\Scripts\python -m mkdocs serve
```

Then open <http://127.0.0.1:8000/juggling_vault/>. The site rebuilds whenever a file is saved. The pattern index and the details box on each pattern page are generated from front matter by [hooks/pattern_meta.py](hooks/pattern_meta.py).

To view it inside VS Code, run `.venv\Scripts\python -m mkdocs serve` in a VS Code terminal, then run **Simple Browser: Show** from the Command Palette (`Ctrl+Shift+P`) and enter the address above. The page opens in an editor tab, which can be dragged beside the files being edited.

If changes to [docs/javascripts/juggle-anim.js](docs/javascripts/juggle-anim.js) don't show up, the browser may be using an old copy of the script: reload the Simple Browser page, or open the address in a normal browser and press `Ctrl+F5`.

## Tests

The animation player ([docs/javascripts/juggle-anim.js](docs/javascripts/juggle-anim.js)) is tested by playing every pattern's animation in a headless browser and comparing each frame with snapshots stored in `tests/snapshots/`. The tests also run on GitHub before each deploy.

If Chromium isn't available, the tests and generator use Microsoft Edge instead.

Obsidian cannot run the website's JavaScript animation player. Generate a standalone animated SVG for every pattern with animation data after setup:

```text
.venv\Scripts\python scripts\generate_obsidian_animations.py
```

The SVGs are generated locally and ignored by Git. Regenerate them after changing animation data or the animation player. You can also pass one or more pattern slugs to generate only selected animations. An SVG shown as an image has no speed control, so the speed is set when it is generated: 100 beats per minute by default, or for example half that with `--speed 0.5`.

To run the tests locally (after [Setup](#setup)):

```text
.venv\Scripts\python -m pytest
```

A failing test reports the first beat whose frame changed. If the change is intended, or a new pattern has been animated, update the snapshots and commit them:

```text
.venv\Scripts\python -m pytest --update-snapshots
```

## Public Repository
Repository page: https://github.com/Schnapus/juggling_vault
Clone link: https://github.com/Schnapus/juggling_vault.git
