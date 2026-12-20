"""Production wiring ratchet: prevents built superpowers from silently falling out of production.

Validates:
1. ``training/production-pipeline.json`` manifest completeness and file existence for every canonical pillar.
2. Telemetry event alignment: every event kind checked in ``ts-host/src/evolution/agent-runner.ts``
   must match an actually emitted event kind in ``ts-host/src/`` (blocking bugs like ``jit_compile``
   vs ``jit_compile_bound`` or stale ``adaptationProvenance`` field access).
3. Fail-closed Public 10x benchmark exclusion wiring across ``load_held_exclusions`` and all
   canonical training pipelines.
4. Verified oracle JIT support wiring (``recordDelayedOutcome`` / ``recordVerifiedJitSupport``)
   between ``ts-host/src/evolution/agent-runner.ts`` and ``ts-host/src/evolution/loop.ts``.
5. Live Chunky ``rolling.codes.v1`` wire protocol compatibility (optional ``pooled_b64`` / ``pooled_shape``)
   across ``chunky-hook.ts``, ``chunky-client.ts``, and ``chunky-megachunk-bridge.ts``.
6. Unified CLI ``scripts/natlang_pipeline.py`` (``list-pillars``, ``status``, ``check``, ``run --dry-run``).
"""
from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[1]
SCRIPTS_DIR = REPO_ROOT / "scripts"
if str(SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(SCRIPTS_DIR))

import natlang_pipeline as np_cli  # noqa: E402


def test_production_pipeline_manifest_and_all_files_exist() -> None:
    manifest = np_cli.load_manifest(REPO_ROOT)
    assert manifest["schema"] == "natlang.production-pipeline/v1"
    pillars = manifest["pillars"]
    for required in np_cli.REQUIRED_PILLARS:
        assert required in pillars, f"missing canonical pillar: {required}"
        spec = pillars[required]
        assert spec.get("entrypoint"), f"pillar {required} missing entrypoint"
        assert spec.get("serving_consumer"), f"pillar {required} missing serving_consumer"
        assert spec.get("role"), f"pillar {required} missing role"
        assert spec.get("integration_checks"), f"pillar {required} missing integration_checks"

    status = np_cli.inspect_pillars(REPO_ROOT)
    assert status["missing_top_level"] == [], f"missing top-level files: {status['missing_top_level']}"
    for pid, pinfo in status["pillars"].items():
        assert pinfo["missing_files"] == [], f"pillar {pid} has missing files: {pinfo['missing_files']}"
    assert status["ok"] is True


def test_agent_runner_telemetry_events_match_emitted_runtime_events() -> None:
    manifest = np_cli.load_manifest(REPO_ROOT)
    inv = manifest["invariants"]
    runner_path = REPO_ROOT / inv["telemetry_consumer"]
    runner_text = runner_path.read_text(encoding="utf-8")

    consumed = np_cli.extract_consumed_agent_runner_events(runner_text)
    emitted = np_cli.extract_emitted_runtime_events(REPO_ROOT, inv["telemetry_emit_roots"])

    assert "jit_compile_bound" in consumed, "agent-runner.ts must consume 'jit_compile_bound'"
    assert "jit_compile_bound" in emitted, "ts-host runtime must emit 'jit_compile_bound'"
    assert "experience_kb" in consumed and "experience_kb" in emitted
    assert "crisp_fast_path" in consumed and "crisp_fast_path" in emitted

    phantom = sorted(consumed - emitted)
    assert not phantom, (
        f"agent-runner.ts checks event kind(s) never emitted by ts-host runtime: {phantom}"
    )
    assert "adaptationProvenance" not in runner_text, (
        "agent-runner.ts must read InvocationTrace.adaptation (not non-existent adaptationProvenance)"
    )


def test_public_10x_benchmark_exclusions_wired_into_load_held_exclusions() -> None:
    excl_path = REPO_ROOT / "training" / "public-10x-benchmark-exclusions.json"
    assert excl_path.is_file()
    excl_data = json.loads(excl_path.read_text(encoding="utf-8"))
    assert isinstance(excl_data, dict) and len(excl_data) > 0

    loader_text = (REPO_ROOT / "scripts" / "ingest_evolve_tasks.py").read_text(encoding="utf-8")
    assert "def load_held_exclusions(" in loader_text
    assert "public-10x-benchmark-exclusions.json" in loader_text

    manifest = np_cli.load_manifest(REPO_ROOT)
    for rel in manifest["invariants"]["public_10x_exclusions"]["training_consumers"]:
        text = (REPO_ROOT / rel).read_text(encoding="utf-8", errors="replace")
        assert "load_held_exclusions" in text, f"{rel} must enforce load_held_exclusions"


def test_jit_oracle_support_and_chunky_wire_protocol_invariants() -> None:
    errors = np_cli.validate_production_wiring(REPO_ROOT)
    assert errors == [], f"production wiring invariant failures: {errors}"


def test_unified_pipeline_cli_commands() -> None:
    cli = str(REPO_ROOT / "scripts" / "natlang_pipeline.py")

    res_list = subprocess.run(
        [sys.executable, cli, "list-pillars", "--json"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_list.returncode == 0, res_list.stderr
    listed = json.loads(res_list.stdout)
    assert set(np_cli.REQUIRED_PILLARS).issubset(set(listed.keys()))

    res_status = subprocess.run(
        [sys.executable, cli, "status", "--json"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_status.returncode == 0, res_status.stdout + res_status.stderr
    st = json.loads(res_status.stdout)
    assert st["ok"] is True

    res_check = subprocess.run(
        [sys.executable, cli, "check", "--json"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_check.returncode == 0, res_check.stdout + res_check.stderr
    chk = json.loads(res_check.stdout)
    assert chk["ok"] is True
    assert chk["errors"] == []

    res_dry = subprocess.run(
        [sys.executable, cli, "run", "--dry-run", "public_10x_benchmark", "--", "--help"],
        cwd=REPO_ROOT,
        capture_output=True,
        text=True,
        check=False,
    )
    assert res_dry.returncode == 0, res_dry.stderr
    cmd = json.loads(res_dry.stdout)["command"]
    assert cmd[1].endswith("scripts/neuralese_data/eval_public_10x_benchmark.py")
    assert cmd[-1] == "--help"
