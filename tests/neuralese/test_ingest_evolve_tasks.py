"""Unit tests for offline-sandbox task filtering in scripts/ingest_evolve_tasks.py."""
from __future__ import annotations

import importlib.util
from pathlib import Path

_SCRIPT_PATH = Path(__file__).resolve().parents[2] / 'scripts' / 'ingest_evolve_tasks.py'
_SPEC = importlib.util.spec_from_file_location('ingest_evolve_tasks', _SCRIPT_PATH)
assert _SPEC and _SPEC.loader
_MOD = importlib.util.module_from_spec(_SPEC)
_SPEC.loader.exec_module(_MOD)

detect_offline_network_requirement = _MOD.detect_offline_network_requirement


def test_flags_live_wikipedia_and_httpbin_scraping_tasks() -> None:
    wiki_inst = (
        "# Task: Fix SSL Certificate Verification Error for Web Scraping\n"
        "Scrape Wikipedia pages from https://en.wikipedia.org and write discovered_pages.txt."
    )
    wiki_test = (
        "import subprocess\n"
        "def test_run():\n"
        "    subprocess.run(['python3', '/app/task_file/scraper.py'], capture_output=True)\n"
    )
    reason = detect_offline_network_requirement(wiki_inst, wiki_test)
    assert reason is not None
    assert 'wikipedia.org' in reason

    httpbin_inst = "# Task: Measure HTTP Request Times Using cURL against https://httpbin.org/get"
    httpbin_test = (
        "import subprocess\n"
        "def test_curl():\n"
        "    res = subprocess.run(['bash', '/app/task_file/measure.sh'], capture_output=True)\n"
        "    assert res.returncode == 0\n"
    )
    reason2 = detect_offline_network_requirement(httpbin_inst, httpbin_test)
    assert reason2 is not None
    assert 'httpbin.org' in reason2


def test_allows_offline_config_and_localhost_mock_tasks() -> None:
    npm_inst = "# Task: Configure npm to Install Packages Without SSL (HTTP Only)\nPoint registry to http://registry.npmjs.org"
    npm_test = (
        "import subprocess\n"
        "def test_cfg():\n"
        "    res = subprocess.run(['npm', 'config', 'get', 'registry'], capture_output=True)\n"
        "    assert 'http://' in res.stdout\n"
    )
    assert detect_offline_network_requirement(npm_inst, npm_test) is None

    mock_inst = "# Task: Fetch from https://httpbin.org/get using a local mock HTTPServer on localhost"
    mock_test = (
        "from http.server import HTTPServer\n"
        "import subprocess\n"
        "def test_local():\n"
        "    subprocess.run(['python3', '/app/task_file/client.py'])\n"
    )
    assert detect_offline_network_requirement(mock_inst, mock_test) is None

    htaccess_inst = "# Task: Configure HTTP to HTTPS Redirect Using .htaccess for https://www.python.org"
    htaccess_test = (
        "import subprocess\n"
        "def test_rules():\n"
        "    subprocess.run(['grep', 'RewriteRule', '/app/task_file/.htaccess'])\n"
    )
    assert detect_offline_network_requirement(htaccess_inst, htaccess_test) is None
