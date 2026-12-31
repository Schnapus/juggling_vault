# Copyright (c) 2026 Matthew Thornley
# SPDX-License-Identifier: MIT

import pytest
from playwright.sync_api import Error as PlaywrightError
from playwright.sync_api import sync_playwright


def pytest_addoption(parser):
    parser.addoption("--update-snapshots", action="store_true", help="Rewrite stored animation snapshots.")


@pytest.fixture(scope="session")
def update_snapshots(request):
    return request.config.getoption("--update-snapshots")


@pytest.fixture(scope="session")
def browser():
    with sync_playwright() as p:
        try:
            browser = p.chromium.launch()
        except PlaywrightError:
            # Playwright's own Chromium isn't installed; use the Edge that ships with Windows.
            browser = p.chromium.launch(channel="msedge")
        yield browser
        browser.close()
