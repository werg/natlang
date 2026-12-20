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
detect_offline_sandbox_incompatibility = _MOD.detect_offline_sandbox_incompatibility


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


def test_flags_missing_ml_frameworks_cuda_and_octave() -> None:
    base_pkgs = {'python3', 'bash', 'coreutils'}
    base_py = {'numpy', 'pandas', 'scikit-learn', 'scipy', 'pytest'}

    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Run TensorFlow Unit Tests Manually\nDemonstrate TensorFlow unit tests.",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_python_framework:tensorflow'
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Use Keras ImageDataGenerator.flow_from_directory",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_python_framework:tensorflow'
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Fix TensorFlow GPU Detection with CUDA 12 on Linux\nNVIDIA GPU (GeForce RTX 3050)",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_runtime:cuda-toolkit'
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Implement and Compare fminunc and fmincg for Logistic Regression in Octave",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_runtime:octave'
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Build an image resize pipeline using OpenCV and import cv2",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_python_framework:opencv-python'
    )
    # Pure NumPy from-scratch tasks mentioning TensorFlow/PyTorch by negation stay allowed.
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Implement Backpropagation from scratch in pure NumPy without TensorFlow or PyTorch",
            "import numpy as np\nassert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        is None
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Implement Immutable Queue in Clojure with deps.edn and immutable_queue.clj",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_runtime:clojure'
    )
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Fix Scala build.sbt compilation error in App.scala",
            "assert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        == 'missing_runtime:scala'
    )
    # Standard scikit-learn tasks stay allowed.
    assert (
        detect_offline_sandbox_incompatibility(
            "# Task: Implement a Custom Scikit-learn Transformer Demonstrating fit() vs transform()",
            "import sklearn\nassert True",
            installed_packages=base_pkgs,
            installed_python_packages=base_py,
        )
        is None
    )


def test_from_jsonl_maps_non_train_splits_fail_closed_to_holdout(tmp_path: Path) -> None:
    import argparse
    import json

    in_jsonl = tmp_path / 'in.jsonl'
    out_json = tmp_path / 'out.json'
    rows = [
        {'id': 't_train', 'split': 'train', 'prompt': 'ok'},
        {'id': 't_confirm', 'split': 'confirm', 'prompt': 'must stay holdout'},
        {'id': 't_ctrl', 'split': 'ctrl_val_pool', 'prompt': 'must stay holdout'},
        {'id': 't_test', 'split': 'test', 'prompt': 'must stay holdout'},
        {'id': 't_held', 'split': 'held', 'prompt': 'must stay holdout'},
        {'id': 't_eval', 'split': 'eval', 'prompt': 'must stay holdout'},
        {'id': 't_val', 'split': 'val', 'prompt': 'must stay holdout'},
    ]
    in_jsonl.write_text('\n'.join(json.dumps(r) for r in rows) + '\n', encoding='utf-8')
    args = argparse.Namespace(
        input=str(in_jsonl),
        out=str(out_json),
        domain='software-engineering',
        manifest=[],
        sanity_ratio=0.0,
        holdout_ratio=0.0,
    )
    assert _MOD.cmd_from_jsonl(args) == 0
    out_rows = {r['id']: r['split'] for r in json.loads(out_json.read_text(encoding='utf-8'))}
    assert out_rows == {
        't_train': 'train',
        't_confirm': 'holdout',
        't_ctrl': 'holdout',
        't_test': 'holdout',
        't_held': 'holdout',
        't_eval': 'holdout',
        't_val': 'holdout',
    }


def test_load_held_exclusions_parses_reservations_and_fails_closed(tmp_path: Path) -> None:
    import json
    import pytest

    # 1. Parses source-split-reservations.json AND natlang.rl-held-reservations/1 (groups/design_briefs/applications)
    res_json = tmp_path / 'source-split-reservations.json'
    res_json.write_text(
        json.dumps({
            'schema': 'natlang.source-split-reservations/1',
            'records': [
                {'id': 'hash_test_1', 'split': 'test', 'source_ids': ['jeff/test/emotion-1/q']},
                {'id': 'hash_omitted_split', 'source_groups': ['sg_reserved_1']},
                {'id': 'hash_train_only', 'split': 'train', 'source_ids': ['should_not_exclude']},
            ],
        }),
        encoding='utf-8',
    )
    pub_json = tmp_path / 'public-10x.json'
    pub_json.write_text(json.dumps({'excludedIds': ['pub_1'], 'benchmarks': {'s1': {'excluded_ids': ['pub_1']}}}), encoding='utf-8')
    v4_res = tmp_path / 'reservations.json'
    v4_res.write_text(
        json.dumps({
            'schema': 'natlang.rl-held-reservations/1',
            'groups': ['design-brief-app-004', 'design-brief-app-005'],
            'patterns': ['design-briefs-v3:004:'],
            'design_briefs': {'chosen': ['brief_chosen_004']},
            'applications': {'chosen': ['app_chosen_004']},
        }),
        encoding='utf-8',
    )
    ids, _ = _MOD.load_held_exclusions([str(v4_res)], reservations_path=res_json, pub_excl_path=pub_json)
    assert 'hash_test_1' in ids
    assert 'jeff/test/emotion-1/q' in ids
    assert 'hash_omitted_split' in ids
    assert 'sg_reserved_1' in ids
    assert 'hash_train_only' not in ids
    assert 'design-brief-app-004' in ids
    assert 'brief_chosen_004' in ids
    assert 'app_chosen_004' in ids
    assert 'pub_1' in ids

    # 2. Fail-closed on missing or corrupt exclusion files!
    with pytest.raises(FileNotFoundError):
        _MOD.load_held_exclusions([], reservations_path=tmp_path / 'missing.json', pub_excl_path=pub_json)
    corrupt = tmp_path / 'corrupt.json'
    corrupt.write_text('{bad json', encoding='utf-8')
    with pytest.raises(ValueError):
        _MOD.load_held_exclusions([], reservations_path=corrupt, pub_excl_path=pub_json)
    with pytest.raises(FileNotFoundError):
        _MOD.load_held_exclusions([], reservations_path=res_json, pub_excl_path=tmp_path / 'missing_pub.json')
    with pytest.raises(ValueError):
        _MOD.load_held_exclusions([], reservations_path=res_json, pub_excl_path=corrupt)
