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
    parse_args,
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
    import gc

    engine = LatticeKbSidecarEngine(max_banks=8, torch_threads=1)
    httpd, _thread, url = start_sidecar_server(host="127.0.0.1", port=0, engine=engine)
    try:
        yield url
    finally:
        httpd.shutdown()
        httpd.server_close()
        engine._banks.clear()
        engine._ephemeral_banks.clear()
        gc.collect()


def test_health_write_query_hygiene_and_telemetry(sidecar_url: str, tmp_path: Path) -> None:
    status, health = _http_json(f"{sidecar_url}/health")
    assert status == 200
    assert health["ok"] is True
    assert health["version"] == "4.7.0"
    assert health["key_dim"] == 256
    assert health["simplex_dim"] == 16
    assert health["depths"] == [2, 3, 4, 5, 6, 7]
    assert health["router_num_layers"] == 2
    assert health["neural_walker"] is True
    assert health["scratchpad_dim"] == 128
    assert health["consecutive_dag"] is True
    assert health["rss_mb"] < 2048.0

    cli_args = parse_args(["--dtype", "int4"])
    assert cli_args.dtype == "int4"
    assert cli_args.key_dim == 256
    assert cli_args.depths == "2,3,4,5,6,7"
    assert cli_args.router_num_layers == 2
    assert cli_args.nav_logit_bound == 3.0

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
    assert tel["occupancy"] > 0.0
    assert tel["lattice_confidence"] > 0.0
    assert tel["schema"] == "shared_graded_lattice_v4"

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


def test_multi_arena_pushdown_and_residual_lattice_merger(sidecar_url: str, tmp_path: Path) -> None:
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

    # Merge all 3 parallel arenas (alpha, beta, gamma) into target using analytical dyadic pushdown merge
    status, mres = _http_json(
        f"{sidecar_url}/v1/kb/merge",
        method="POST",
        body={
            "target": str(target_dir),
            "sources": [str(alpha_dir), str(beta_dir), str(gamma_dir)],
            "merge_mode": "pushdown",
            "exclude_tasks": ["t_heldout"],
            "persist": True,
        },
    )
    assert status == 200
    assert mres["ok"] is True
    assert mres["merge_mode"] == "pushdown"
    assert len(mres["sources_merged"]) == 3
    assert mres["entries_added"] == 3
    assert mres["skipped_excluded"] == 1
    assert mres["entry_count"] == 4
    assert (target_dir / LATTICE_STATE_RELATIVE_PATH).is_file()

    diag = mres["merge_diagnostics"]
    assert diag["active_slots_after"] > 0
    assert diag["total_slots"] > 0
    assert diag["pushed_levels"] >= 1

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

    raw_entries = json.loads((sandbox_dom / ".natlang" / "kb" / "store.json").read_text(encoding="utf-8")).get("entries", [])
    corpus_lower = " ".join(
        str(e.get("text", "")).lower()
        for e in raw_entries
        if float(e.get("observedLift", 0.0) or 0.0) >= 0.0
    )
    candidate_queries = [
        ("How do I configure Apache HTTP to HTTPS redirect with VirtualHost and apachectl -t?", "apache"),
        ("How to install Android SDK cmdline-tools and platform-tools on Ubuntu with ANDROID_HOME?", "android"),
        ("TypeScript chmod octal literal 0755 error use 0o755", "0o755"),
        ("Bash readline .inputrc arrow key prefix history completion", "inputrc"),
        ("MongoDB badvalue invalid or no user locale set UTF-8 C.UTF-8", "mongodb"),
        ("SSH_CONNECTION SSH_CLIENT client IP extraction whitespace field", "ssh_connection"),
    ]
    queries = [(q, needle) for q, needle in candidate_queries if needle in corpus_lower][:4]
    assert len(queries) >= 3, "expected at least 3 live anchor queries to exist in software-engineering store.json"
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
    _, health = _http_json(f"{sidecar_url}/health")
    max_med_ms = 250.0 if health.get("embedder_is_neural") else 75.0
    assert med_ms < max_med_ms, f"median end-to-end HTTP+lattice query latency {med_ms:.2f}ms too high (limit {max_med_ms:.1f}ms)"
    assert health["rss_mb"] < 2048.0


def test_ts_digest_mismatch_does_not_thrash_and_newer_store_refreshes_stale_state(tmp_path: Path) -> None:
    """Regression test for two live production bugs:
    1. TS 64-char entriesDigest vs Python 24-char entries_digest must not force disk re-reads/rebuilds.
    2. Loading a stale lattice_state.pt after eviction must not mask a newer store.json on disk.
    """
    dom = tmp_path / "domain-fresh"
    kb_dir = dom / ".natlang" / "kb"
    kb_dir.mkdir(parents=True)

    entry1 = {
        "recordId": "kb_one",
        "scope": "domain:software-engineering",
        "kind": "repair",
        "text": "Pin pytest asyncio_mode=auto in pyproject.toml for async fixtures.",
        "taskIds": ["t1"],
        "sourceGroups": ["g1"],
    }
    entry2 = {
        "recordId": "kb_two",
        "scope": "domain:software-engineering",
        "kind": "repair",
        "text": "Use sqlite3 PRAGMA foreign_keys=ON when enforcing referential constraints.",
        "taskIds": ["t2"],
        "sourceGroups": ["g2"],
    }

    # Save lattice_state.pt with only entry1 at an older timestamp.
    eng1 = LatticeKbSidecarEngine(torch_threads=1)
    eng1.write({"domain_root": str(dom), "entries": [entry1], "persist": True})
    state_path = dom / LATTICE_STATE_RELATIVE_PATH
    assert state_path.is_file()
    old_mtime = time.time() - 600.0
    import os
    os.utime(state_path, (old_mtime, old_mtime))

    # Write a NEWER store.json with both entry1 and entry2 (simulating live evolve run writing store.json).
    store_path = kb_dir / "store.json"
    store_path.write_text(
        json.dumps({"schema": "natlang.project-kb/1", "updatedAt": "2026-12-31T12:00:00Z", "entries": [entry1, entry2]}),
        encoding="utf-8",
    )

    # Fresh engine queries with a TS-style 64-char entriesDigest: must load stale state, notice
    # newer store.json, refresh to 2 entries, and NOT thrash on subsequent queries with the same TS digest.
    eng2 = LatticeKbSidecarEngine(torch_threads=1)
    ts_digest = "a" * 64
    q1 = eng2.query({
        "domain_root": str(dom),
        "query": "sqlite3 PRAGMA foreign_keys referential constraints",
        "entriesDigest": ts_digest,
        "topK": 3,
    })
    assert q1["telemetry"]["entry_count"] == 2
    assert q1["hits"][0]["recordId"] == "kb_two"
    resyncs_after_first = eng2.stats(str(dom))["store_resyncs"]
    assert resyncs_after_first == 1

    # Repeating the query with the same 64-char TS digest must hit cache (0 additional resyncs).
    for _ in range(5):
        q_next = eng2.query({
            "domain_root": str(dom),
            "query": "sqlite3 PRAGMA foreign_keys referential constraints",
            "entriesDigest": ts_digest,
            "topK": 3,
        })
        assert q_next["telemetry"]["entry_count"] == 2
    assert eng2.stats(str(dom))["store_resyncs"] == resyncs_after_first


def test_pinned_banks_survive_ephemeral_burst_and_share_by_digest(tmp_path: Path) -> None:
    """Ephemeral candidate/RL rollout domains must not evict pinned primary banks and should reuse
    matching already-loaded lattices read-only via canonical entries_digest."""
    primary = tmp_path / "domains" / "software-engineering"
    (primary / ".natlang" / "kb").mkdir(parents=True)
    entries = [
        {
            "recordId": "kb_docker",
            "scope": "domain:software-engineering",
            "kind": "repair",
            "text": "Copy package-lock.json before npm ci in Dockerfile for layer caching.",
            "taskIds": ["t_dock"],
            "sourceGroups": ["g_dock"],
        }
    ]
    (primary / ".natlang" / "kb" / "store.json").write_text(
        json.dumps({"schema": "natlang.project-kb/1", "updatedAt": "2026-12-31T12:00:00Z", "entries": entries}),
        encoding="utf-8",
    )

    eng = LatticeKbSidecarEngine(max_banks=4, max_ephemeral_banks=2, torch_threads=1)
    eng.load({"domain_root": str(primary), "hydrate_store_json": True, "pin": True})

    # 1. Identical ephemeral candidate copies reuse the pinned primary bank read-only (0 new banks!).
    for i in range(4):
        cand_ns = f"/tmp/natlang-candidate-domain-test{i}"
        q = eng.query({
            "namespace": cand_ns,
            "query": "Dockerfile npm ci layer caching",
            "entries": entries,
            "topK": 2,
        })
        assert q["telemetry"]["shared_bank"] is True
        assert q["hits"][0]["recordId"] == "kb_docker"

    st_shared = eng.stats()
    assert st_shared["persistent_banks"] == 1
    assert st_shared["ephemeral_banks"] == 0
    assert st_shared["shared_bank_hits"] == 4

    # 2. Divergent ephemeral rollouts stay bounded inside max_ephemeral_banks=2 and NEVER evict pinned primary.
    for i in range(5):
        roll_ns = f"/tmp/natlang-candidate-domain-unique-{i}"
        q = eng.query({
            "namespace": roll_ns,
            "query": f"unique rollout lesson {i} verification",
            "entries": [
                {
                    "recordId": f"kb_u_{i}",
                    "scope": "domain:software-engineering",
                    "kind": "repair",
                    "text": f"Unique rollout lesson {i} verification protocol for isolated worker.",
                }
            ],
            "topK": 2,
        })
        assert q["telemetry"]["shared_bank"] is False
        assert q["hits"][0]["recordId"] == f"kb_u_{i}"

    st_after = eng.stats()
    assert st_after["persistent_banks"] == 1
    assert st_after["ephemeral_banks"] == 2
    assert eng.stats(str(primary))["loaded"] is True
    assert eng.stats(str(primary))["pinned"] is True


def test_ephemeral_namespace_classifier_catches_subpackages_hindsight_and_gold():
    import serve_lattice_kb_sidecar as sidecar

    assert sidecar._is_ephemeral_namespace("/workspace/data/ops/groups/s0041-t05/evolve-s01/domain/packages/data-spreadsheet-finance")
    assert sidecar._is_ephemeral_namespace("/workspace/data/ops/hindsight_opsd_async/s0041-t02/evolve-hindsight-s04/domain")
    assert sidecar._is_ephemeral_namespace("/workspace/data/evolve-single-epoch-stream/free-nim-nemotron550b-gold-21/data-analytics/domain/packages/math-verification")
    assert sidecar._is_ephemeral_namespace("/workspace/data/arms/fast-pulse/oolong/domain_work/packages/long-context-aggregation")
    assert not sidecar._is_ephemeral_namespace("/workspace/natlang/domains/software-engineering")
    assert not sidecar._is_ephemeral_namespace("/workspace/data/evolve-arenas/data-analytics/gamma")


def test_stale_v3_lattice_state_file_upgrades_gracefully_from_store_json(tmp_path: Path) -> None:
    """Stale v3 or unreadable lattice_state.pt files on disk never crash load(); sidecar hydrates from store.json."""
    dom = tmp_path / "domain-v3-upgrade"
    kb_dir = dom / ".natlang" / "kb"
    kb_dir.mkdir(parents=True)
    # Write a stale/legacy v3 state file that fails v4 schema/weights_only=True
    (kb_dir / "lattice_state.pt").write_bytes(b"legacy-v3-pickled-state-garbage")
    (kb_dir / "store.json").write_text(
        json.dumps(
            {
                "schema": "natlang.project-kb/1",
                "entries": [
                    {
                        "recordId": "kb_upgrade_1",
                        "scope": "domain:software-engineering",
                        "kind": "repair",
                        "text": "Always pin torch threads to 1 in CPU sidecars for deterministic low-latency reads.",
                    }
                ],
            }
        ),
        encoding="utf-8",
    )

    eng = LatticeKbSidecarEngine(torch_threads=1)
    lres = eng.load({"domain_root": str(dom), "hydrate_store_json": True, "persist_if_hydrated": True})
    assert lres["ok"] is True
    assert lres["rebuilt_from_v3"] is True
    assert lres["hydrated_from_store"] is True
    assert lres["entry_count"] == 1
    assert lres["active_nodes"] > 0

    # Subsequent cold restart loads the upgraded v4 weights_only=True checkpoint cleanly!
    eng2 = LatticeKbSidecarEngine(torch_threads=1)
    lres2 = eng2.load({"domain_root": str(dom), "hydrate_store_json": True})
    assert lres2["ok"] is True
    assert lres2["rebuilt_from_v3"] is False
    assert lres2["hydrated_from_store"] is False
    assert lres2["entry_count"] == 1


@pytest.mark.parametrize("dtype", ["float32", "bfloat16", "int8", "int4"])
def test_sparse_pushdown_merge_matches_core_merge_memories(dtype: str) -> None:
    """Verify `_sparse_pushdown_merge` matches `lattice_memory.merger.merge_memories(..., pushdown=True)`
    accurately across float32/bfloat16/int8/int4 and consecutive depths d=2..7."""
    import torch
    import torch.nn.functional as F
    from lattice_memory import DifferentiableLatticeMemory, LatticeConfig, SharedSimplexRouter, merge_memories
    import serve_lattice_kb_sidecar as sidecar

    cfg = LatticeConfig(
        key_dim=32,
        value_dim=32,
        simplex_dim=8,
        num_paths=4,
        dyadic_depths=(2, 3, 4, 5, 6, 7),
        alpha=0.05,
        router_hidden_dim=64,
        router_num_layers=2,
        step_top_k=2,
        dtype=dtype,
        seed=901,
    )
    router = SharedSimplexRouter(cfg).eval()
    mem_a = DifferentiableLatticeMemory(cfg, router=router).eval()
    mem_b = DifferentiableLatticeMemory(cfg, router=router, walker=mem_a.walker).eval()

    g = torch.Generator().manual_seed(902)
    ka = F.normalize(torch.randn(16, 32, generator=g), dim=-1)
    va = F.normalize(torch.randn(16, 32, generator=g), dim=-1)
    kb = F.normalize(torch.randn(16, 32, generator=g), dim=-1)
    vb = F.normalize(torch.randn(16, 32, generator=g), dim=-1)
    with torch.no_grad():
        mem_a.write(ka, va)
        mem_b.write(kb, vb)
        ref = merge_memories(mem_a, mem_b, pushdown=True)
        sparse = sidecar._sparse_pushdown_merge(mem_a, mem_b, router=router, walker=mem_a.walker)

        queries = torch.cat([ka, kb], dim=0)
        ro_ref = ref.read(queries).values.float()
        ro_sp = sparse.read(queries).values.float()
        max_diff = float((ro_ref - ro_sp).abs().max().item())
        cos = float(F.cosine_similarity(ro_ref, ro_sp, dim=-1).mean().item())
        tol = 1e-5 if dtype == "float32" else (2e-2 if dtype in ("bfloat16", "int8") else 5e-2)
        assert max_diff <= tol, f"dtype={dtype}: max_diff={max_diff} > {tol}"
        assert cos >= 0.999, f"dtype={dtype}: cosine={cos}"
