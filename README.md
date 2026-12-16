# Juggling Vault

A reference for juggling passing patterns, with one file per pattern and essays on pattern families.

## Layout

```text
patterns/     One Markdown file per pattern (flat, no subfolders)
analyses/     Essays on families of patterns and techniques
assets/
  patterns/<pattern_slug>/     Images for a pattern page
  analyses/<analysis_slug>/    Images used only by an analysis
templates/    Starting point for new files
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
| `feeder_passes`     | Beats on which the feeder passes               |
| `feeder_hands`      | Hand used for each pass in the first iteration |
| `turn`              | `early` or `late` (moving patterns)            |
| `physically_doable` | `false` for mental-only patterns               |
| `aliases`           | Other names for the pattern                    |
| `sources`           | Reference URLs                                 |
| `tags`              | Free-form tags                                 |

## Conventions

- File and folder names are lowercase with underscores between words, e.g. `brunos_nightmare_9_count_late_turn.md`. The human-readable name goes in `title`.
- Pattern images go in `assets/patterns/<pattern_slug>/`, where the slug matches the pattern's file name.
- Use relative links, e.g. `../assets/patterns/<slug>/iter_1.png` or `../analyses/brunos_nightmare.md`.
