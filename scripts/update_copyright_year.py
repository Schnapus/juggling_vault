# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

"""Update this project's copyright notices to the current year."""

import argparse
from datetime import date
import re
from pathlib import Path

NOTICE = re.compile(rb"(?m)^((?:# |// |/\* | \* )?Copyright \(c\) )\d{4}( Matthew Thornley)")
TEXT_SUFFIXES = {".css", ".html", ".js", ".json", ".md", ".py", ".txt", ".xml", ".yaml", ".yml"}
IGNORED_DIRS = {".git", ".pytest_cache", ".venv", "__pycache__", "node_modules", "site"}


def update_copyright_year(root: Path, year: int) -> tuple[int, int]:
    if not 1000 <= year <= 9999:
        raise ValueError("year must be a four-digit year")

    updated_files = 0
    updated_notices = 0
    for path in root.rglob("*"):
        relative_path = path.relative_to(root)
        if not path.is_file() or any(part in IGNORED_DIRS for part in relative_path.parts[:-1]):
            continue
        if path.name != "LICENSE" and path.suffix.lower() not in TEXT_SUFFIXES:
            continue

        original = path.read_bytes()
        updated, count = NOTICE.subn(
            lambda match: match.group(1) + str(year).encode("ascii") + match.group(2),
            original,
        )
        if updated != original:
            path.write_bytes(updated)
            updated_files += 1
            updated_notices += count

    return updated_files, updated_notices


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--year", type=int, default=date.today().year, help="year to write (defaults to the current year)")
    args = parser.parse_args()

    root = Path(__file__).resolve().parent.parent
    try:
        updated_files, updated_notices = update_copyright_year(root, args.year)
    except ValueError as error:
        parser.error(str(error))
    print(f"Updated {updated_notices} copyright notice(s) in {updated_files} file(s) to {args.year}.")


if __name__ == "__main__":
    main()