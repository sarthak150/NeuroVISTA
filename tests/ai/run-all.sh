#!/usr/bin/env bash
# Runs every AI check: the FDTD solver tests (Python), the engine suite (Node)
# and the end-to-end page tests (headless Chromium through Playwright).
set -euo pipefail
cd "$(dirname "$0")/../.."
python3 tools/ai/tests/test_fdtd.py
node tests/ai/run-tests.js
node tests/ai/browser-test.js --cycles "${CYCLES:-60}"
