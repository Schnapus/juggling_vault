# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

from scripts.update_copyright_year import update_copyright_year


def test_updates_project_notices_only(tmp_path):
    (tmp_path / "LICENSE").write_text("Copyright (c) 2026 Matthew Thornley\n", encoding="utf-8")
    source_dir = tmp_path / "docs"
    source_dir.mkdir()
    (source_dir / "source.js").write_text("// Copyright (c) 2026 Matthew Thornley\n", encoding="utf-8")
    (source_dir / "vendor.js").write_text("// Copyright (c) 2020 Someone Else\n", encoding="utf-8")
    generated_dir = tmp_path / "site"
    generated_dir.mkdir()
    generated = generated_dir / "generated.js"
    generated.write_text("// Copyright (c) 2026 Matthew Thornley\n", encoding="utf-8")

    assert update_copyright_year(tmp_path, 2099) == (2, 2)
    assert (tmp_path / "LICENSE").read_text(encoding="utf-8") == "Copyright (c) 2099 Matthew Thornley\n"
    assert (source_dir / "source.js").read_text(encoding="utf-8") == "// Copyright (c) 2099 Matthew Thornley\n"
    assert (source_dir / "vendor.js").read_text(encoding="utf-8") == "// Copyright (c) 2020 Someone Else\n"
    assert generated.read_text(encoding="utf-8") == "// Copyright (c) 2026 Matthew Thornley\n"
    assert update_copyright_year(tmp_path, 2099) == (0, 0)