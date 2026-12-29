"""End-to-end tests for the Live Differentiable Lattice Memory KB Sidecar."""
from __future__ import annotations

import json
import shutil
import statistics
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO_ROOT / "scripts" / "neuralese_data"))

from serve_lattice_kb_sidecar import (  # noqa: E402
    LATTICE_STATE_RELATIVE_PATH,
    LatticeKbSidecarEngine,
    start_sidecar_server,
)


def _http_json(url: str, method: str = "GET", body: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


@pytest.fixture()
def sidecar_url():
    engine = LatticeKbSidecarEngine(max_banks=8, torch_threads=1)
    httpd, _thread, url = start_sidecar_server(host="127.0.0.1", port=0, engine=engine)
    try:
        yield url
    finally:
        httpd.shutdown()
        httpd.server_close()


def test_health_write_query_hygiene_and_telemetry(sidecar_url: str, tmp_path: Path) -> None:
    status, health = _http_json(f"{sidecar_url}/health")
    assert status == 200
    assert health["ok"] is True
    assert health["rss_mb"] < 2048.0

    dom = tmp_path / "domain-se"
    dom.mkdir()
    entries = [
        {
            "recordId": "kb_apache",
            "scope": "pkg:platform-linux-docker",
            "kind": "repair",
            "text": "Apache HTTP-to-HTTPS redirect: use VirtualHost *:80 with Redirect permanent / https://example.com/ and verify syntax with apachectl -t.",
            "taskIds": ["task_apache_1"],
            "sourceGroups": ["grp_apache"],
            "weight": 1.5,
            "uses": 5,
            "observedLift": 0.4,
        },
        {
            "recordId": "kb_chmod",
            "scope": "pkg:lang-typescript",
            "kind": "repair",
            "text": "TypeScript chmod octal literal error: use 0o755 instead of legacy 0755 when calling fs.chmodSync.",
            "taskIds": ["task_chmod_1"],
            "sourceGroups": ["grp_ts"],
            "weight": 1.2,
            "uses": 3,
            "observedLift": 0.5,
        },
        {
            "recordId": "kb_heldout",
            "scope": "pkg:platform-linux-docker",
            "kind": "repair",
            "text": "Apache HTTP-to-HTTPS heldout secret task lesson that must be excluded by excludeTasks.",
            "taskIds": ["task_heldout_99"],
            "sourceGroups": ["grp_heldout"],
            "weight": 3.0,
            "uses": 10,
            "observedLift": 0.9,
        },
    ]

    status, wres = _http_json(
        f"{sidecar_url}/v1/kb/write",
        method="POST",
        body={"domain_root": str(dom), "entries": entries, "persist": True},
    )
    assert status == 200
    assert wres["ok"] is True
    assert wres["written"] == 3
    assert wres["active_nodes"] > 0
    assert (dom / LATTICE_STATE_RELATIVE_PATH).is_file()

    # Query with strict pre-top-k held-out exclusion
    status, qres = _http_json(
        f"{sidecar_url}/v1/kb/query",
        method="POST",
        body={
            "domain_root": str(dom),
            "query": "Configure Apache HTTP to HTTPS redirect and check syntax with apachectl",
            "activePackages": ["platform-linux-docker"],
            "excludeTasks": ["task_heldout_99"],
            "topK": 5,
        },
    )
    assert status == 200
    assert qres["retrievalMode"] == "lattice"
    hit_ids = [h["recordId"] for h in qres["hits"]]
    assert "kb_heldout" not in hit_ids
    assert hit_ids[0] == "kb_apache"
    assert qres["hits"][0]["latticeScore"] > 0.0
    tel = qres["telemetry"]
    assert tel["lattice_hit"] is True
    assert tel["kb_hit_rate"] > 0.0
    assert tel["active_nodes"] > 0
    assert tel["mean_depth"] >= 1.0
    assert tel["conflict_score"] >= 0.0

    # Stats endpoint reports per-namespace & global metrics
    status, stats = _http_json(f"{sidecar_url}/v1/kb/stats")
    assert status == 200
    assert stats["total_queries"] >= 1
    assert stats["active_nodes_total"] > 0


def test_atomic_save_and_load_roundtrip(tmp_path: Path) -> None:
    dom = tmp_path / "domain-persist"
    dom.mkdir()
    entries = [
        {
            "recordId": "kb_sqlite",
            "scope": "pkg:sql-sqlite",
            "kind": "repair",
            "text": "SQLite WAL mode: run PRAGMA journal_mode=WAL and set busy_timeout to avoid database is locked errors.",
            "taskIds": ["t1"],
            "sourceGroups": ["g1"],
            "weight": 1.4,
            "uses": 4,
            "observedLift": 0.5,
        },
        {
            "recordId": "kb_cmake",
            "scope": "pkg:build-c-cpp",
            "kind": "repair",
            "text": "CMake out-of-source build: configure with cmake -S . -B build -DCMAKE_BUILD_TYPE=Release and build with cmake --build build.",
            "taskIds": ["t2"],
            "sourceGroups": ["g2"],
            "weight": 1.2,
            "uses": 2,
            "observedLift": 0.3,
        },
    ]

    eng1 = LatticeKbSidecarEngine(torch_threads=1)
    eng1.write({"domain_root": str(dom), "entries": entries, "persist": False})
    sres = eng1.save({"domain_root": str(dom)})
    assert sres["ok"] is True
    state_file = Path(sres["saved_path"])
    assert state_file.is_file()
    assert sres["size_bytes"] > 1024
    q1 = eng1.query({"domain_root": str(dom), "query": "SQLite database is locked WAL journal_mode", "topK": 2})

    # Cold restart into a fresh engine and load saved lattice_state.pt
    eng2 = LatticeKbSidecarEngine(torch_threads=1)
    lres = eng2.load({"domain_root": str(dom)})
    assert lres["ok"] is True
    assert lres["rebuilt_for_router"] is False
    assert lres["hydrated_from_store"] is False
    assert lres["entry_count"] == 2
    assert lres["active_nodes"] == sres["active_nodes"]
    q2 = eng2.query({"domain_root": str(dom), "query": "SQLite database is locked WAL journal_mode", "topK": 2})

    assert q1["hits"][0]["recordId"] == "kb_sqlite"
    assert q2["hits"][0]["recordId"] == "kb_sqlite"
    assert abs(q1["hits"][0]["latticeCosine"] - q2["hits"][0]["latticeCosine"]) < 1e-3


def test_multi_arena_vcycle_lattice_merger(sidecar_url: str, tmp_path: Path) -> None:
    target_dir = tmp_path / "target"
    alpha_dir = tmp_path / "arena-alpha"
    beta_dir = tmp_path / "arena-beta"
    gamma_dir = tmp_path / "arena-gamma"
    for d in (target_dir, alpha_dir, beta_dir, gamma_dir):
        d.mkdir()

    def write_arena(d: Path, entries: list[dict]) -> None:
        st, res = _http_json(
            f"{sidecar_url}/v1/kb/write",
            method="POST",
            body={"domain_root": str(d), "entries": entries, "persist": True},
        )
        assert st == 200 and res["ok"]

    write_arena(
        target_dir,
        [
            {
                "recordId": "kb_base_git",
                "scope": "domain:software-engineering",
                "kind": "repair",
                "text": "Git detached HEAD recovery: create a branch with git checkout -b fix-branch before rebasing.",
                "taskIds": ["t_base"],
                "sourceGroups": ["g_base"],
                "weight": 1.0,
                "uses": 3,
                "observedLift": 0.3,
            }
        ],
    )
    write_arena(
        alpha_dir,
        [
            {
                "recordId": "kb_alpha_rust",
                "scope": "domain:software-engineering",
                "kind": "repair",
                "text": "Rust Cargo workspace compilation: run cargo test --workspace --locked to verify pinned lockfile dependencies.",
                "taskIds": ["t_alpha"],
                "sourceGroups": ["g_alpha"],
                "weight": 1.5,
                "uses": 4,
                "observedLift": 0.45,
            }
        ],
    )
    write_arena(
        beta_dir,
        [
            {
                "recordId": "kb_beta_docker",
                "scope": "domain:software-engineering",
                "kind": "repair",
                "text": "Dockerfile layer caching: copy package.json and lockfile before RUN npm ci so source edits do not bust install cache.",
                "taskIds": ["t_beta"],
                "sourceGroups": ["g_beta"],
                "weight": 1.4,
                "uses": 4,
                "observedLift": 0.4,
            }
        ],
    )
    write_arena(
        gamma_dir,
        [
            {
                "recordId": "kb_gamma_pytest",
                "scope": "domain:software-engineering",
                "kind": "repair",
                "text": "Pytest asyncio fixtures: configure asyncio_mode = auto in pytest.ini and isolate tmp_path per test case.",
                "taskIds": ["t_gamma"],
                "sourceGroups": ["g_gamma"],
                "weight": 1.3,
                "uses": 5,
                "observedLift": 0.5,
            },
            {
                "recordId": "kb_gamma_excluded",
                "scope": "domain:software-engineering",
                "kind": "repair",
                "text": "Heldout leak entry that must be filtered out during merge.",
                "taskIds": ["t_heldout"],
                "sourceGroups": ["g_heldout"],
                "weight": 2.0,
                "uses": 6,
                "observedLift": 0.9,
            },
        ],
    )

    # Merge all 3 parallel arenas (alpha, beta, gamma) into target using real VCycleLatticeMerger
    status, mres = _http_json(
        f"{sidecar_url}/v1/kb/merge",
        method="POST",
        body={
            "target": str(target_dir),
            "sources": [str(alpha_dir), str(beta_dir), str(gamma_dir)],
            "merge_mode": "vcycle",
            "exclude_tasks": ["t_heldout"],
            "persist": True,
        },
    )
    assert status == 200
    assert mres["ok"] is True
    assert mres["merge_mode"] == "vcycle"
    assert len(mres["sources_merged"]) == 3
    assert mres["entries_added"] == 3
    assert mres["skipped_excluded"] == 1
    assert mres["entry_count"] == 4
    assert (target_dir / LATTICE_STATE_RELATIVE_PATH).is_file()

    diag = mres["vcycle_diagnostics"]
    assert diag["total_nodes"] > 0
    assert diag["overlap_nodes"] > 0
    assert diag["max_conservation_error"] < 1e-4

    # Verify target's merged DifferentiableLatticeMemory recalls lessons from base + alpha + beta + gamma!
    for query_text, expected_id in [
        ("git detached HEAD branch recovery rebase", "kb_base_git"),
        ("cargo test workspace locked rust dependencies", "kb_alpha_rust"),
        ("dockerfile layer caching npm ci package.json", "kb_beta_docker"),
        ("pytest asyncio_mode auto fixture tmp_path", "kb_gamma_pytest"),
    ]:
        st, qres = _http_json(
            f"{sidecar_url}/v1/kb/query",
            method="POST",
            body={"domain_root": str(target_dir), "query": query_text, "topK": 3},
        )
        assert st == 200
        assert qres["hits"], f"expected hit for {expected_id}"
        assert qres["hits"][0]["recordId"] == expected_id
        assert qres["telemetry"]["lattice_hit"] is True


def test_lru_bank_bounding(tmp_path: Path) -> None:
    eng = LatticeKbSidecarEngine(max_banks=2, torch_threads=1)
    for i in range(4):
        eng.write(
            {
                "namespace": f"ns_{i}",
                "entries": [
                    {
                        "recordId": f"kb_{i}",
                        "scope": "natlang:global",
                        "kind": "repair",
                        "text": f"Lesson number {i} about tool_{i} verification.",
                    }
                ],
                "persist": False,
            }
        )
    st = eng.stats()
    assert st["loaded_banks"] == 2
    assert st["max_banks"] == 2


def test_live_smoke_against_software_engineering_store(sidecar_url: str, tmp_path: Path) -> None:
    """Read-only smoke test against real domains/software-engineering/.natlang/kb/store.json (copied to tmp_path)."""
    real_store = REPO_ROOT / "domains" / "software-engineering" / ".natlang" / "kb" / "store.json"
    if not real_store.is_file():
        pytest.skip("domains/software-engineering/.natlang/kb/store.json not present")

    # Copy read-only into tmp_path so domains/ is never modified
    sandbox_dom = tmp_path / "software-engineering-copy"
    (sandbox_dom / ".natlang" / "kb").mkdir(parents=True)
    shutil.copy2(real_store, sandbox_dom / ".natlang" / "kb" / "store.json")

    status, lres = _http_json(
        f"{sidecar_url}/v1/kb/load",
        method="POST",
        body={
            "domain_root": str(sandbox_dom),
            "hydrate_store_json": True,
            "persist_if_hydrated": True,
        },
    )
    assert status == 200
    assert lres["ok"] is True
    assert lres["hydrated_from_store"] is True
    assert lres["entry_count"] >= 100
    assert lres["active_nodes"] > 0
    assert (sandbox_dom / LATTICE_STATE_RELATIVE_PATH).is_file()

    queries = [
        ("How do I configure Apache HTTP to HTTPS redirect with VirtualHost and apachectl -t?", "apache"),
        ("How to install Android SDK cmdline-tools and platform-tools on Ubuntu with ANDROID_HOME?", "android"),
        ("TypeScript chmod octal literal 0755 error use 0o755", "0o755"),
        ("Bash readline .inputrc arrow key prefix history completion", "inputrc"),
    ]
    latencies_ms: list[float] = []
    # Warmup
    _http_json(
        f"{sidecar_url}/v1/kb/query",
        method="POST",
        body={"domain_root": str(sandbox_dom), "query": queries[0][0], "topK": 5},
    )
    for q_text, needle in queries:
        t0 = time.perf_counter()
        st, qres = _http_json(
            f"{sidecar_url}/v1/kb/query",
            method="POST",
            body={"domain_root": str(sandbox_dom), "query": q_text, "topK": 5},
        )
        latencies_ms.append((time.perf_counter() - t0) * 1000.0)
        assert st == 200
        assert qres["hits"], f"expected hits for query: {q_text}"
        top3_text = " ".join(h["text"].lower() for h in qres["hits"][:3])
        assert needle in top3_text, f"expected {needle!r} in top-3 hits, got: {[h['recordId'] for h in qres['hits'][:3]]}"
        assert qres["telemetry"]["lattice_hit"] is True

    med_ms = statistics.median(latencies_ms)
    assert med_ms < 25.0, f"median end-to-end HTTP+lattice query latency {med_ms:.2f}ms too high"
    _, health = _http_json(f"{sidecar_url}/health")
    assert health["rss_mb"] < 2048.0
