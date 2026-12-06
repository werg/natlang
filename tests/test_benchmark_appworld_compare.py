"""Custody, failure-denominator, and physical-cost regression fixtures."""
import json
from pathlib import Path
from types import SimpleNamespace

import pytest

from scripts import benchmark_appworld_compare as compare


def manifest():
    return {"manifest_id": "fixture", "cases": [{"id": "one_1", "source_family": "one"},
                                                {"id": "two_1", "source_family": "two"}],
            "models": [{"id": "model", "identity": {}}],
            "physical_case_limits": {"per_case_requests": 2, "per_case_reserved_tokens": 30,
                                     "per_case_generated_tokens": 10},
            "configuration": {"phase": "development", "split": "dev", "name": "fixture",
                              "limits": dict(compare.DEFAULT_LIMITS),
                              "arms": [{"id": "direct", "harness": "natlang-executor"},
                                       {"id": "authored", "harness": "natlang-executor", "program_file": "program"}],
                              "contrasts": [["authored", "direct"]]}}


def test_source_family_split_custody(tmp_path):
    datasets = tmp_path / "data/datasets"
    datasets.mkdir(parents=True)
    (datasets / "dev.txt").write_text("one_1\none_2\ntwo_1\n")
    config = {"world_root": str(tmp_path), "split": "dev", "phase": "development",
              "task_ids": ["one_1", "two_1"],
              "family_roles": {"support": ["train"], "development": ["one", "two"], "confirmation": ["final"]}}
    assert len(compare.declared_tasks(config)) == 2
    config["task_ids"] = ["one_1", "one_2"]
    with pytest.raises(ValueError, match="one instance per source family"):
        compare.declared_tasks(config)
    config["task_ids"] = ["one_1"]
    config["family_roles"]["support"].append("one")
    with pytest.raises(ValueError, match="crosses experiment roles"):
        compare.declared_tasks(config)


def test_failure_costs_remain_in_accuracy_and_amortization(monkeypatch):
    fixture = manifest()
    monkeypatch.setattr(compare, "author_usage", lambda arm: {**compare.empty_usage(), "native_requests": 8 if arm["id"] == "authored" else 0})
    rows = []
    for arm in ("direct", "authored"):
        for index, case in enumerate(fixture["cases"]):
            success = index == 0
            rows.append({**case, "model": "model", "arm": arm, "success": success,
                         "state_success": success, "status": "completed" if success else "error",
                         "backend_usage": {**compare.empty_usage(), "native_requests": 2 if success else 5}})
    result = compare.aggregate(fixture, rows)
    group = next(row for row in result["groups"] if row["arm"] == "authored")
    assert group["n"] == 2 and group["successes"] == 1 and group["valid_terminal_results"] == 1
    assert group["execution_totals"]["native_requests"] == 7
    assert group["amortized_per_task"][0]["native_requests"] == 11.5
    assert group["amortized_per_task"][1]["native_requests"] == 4.3
    assert result["paired_contrasts"][0]["difference_pp"] == 0


def test_unknown_native_generation_keeps_reservation(monkeypatch):
    fixture = manifest()
    fixture["configuration"]["limits"]["session_generated_tokens"] = 15
    monkeypatch.setattr(compare, "native_records", lambda _: [
        {"status": "failed", "prompt_tokens": 3, "output_token_limit": 10}])
    assert compare.session_room(fixture) == (False, "session_budget")
    monkeypatch.setattr(compare, "native_records", lambda _: [
        {"status": "completed", "prompt_tokens": 3, "output_token_limit": 10, "completion_tokens": 4}])
    assert compare.session_room(fixture)[0]
    monkeypatch.setattr(compare, "native_records", lambda _: [
        {"status": "dispatched", "prompt_tokens": 3, "output_token_limit": 10}])
    assert compare.session_room(fixture) == (False, "unsettled_native_work")


def test_interrupted_attempt_reconciles_real_native_cost(tmp_path, monkeypatch):
    fixture = manifest()
    first = next(compare.cells(fixture))
    directory = tmp_path / "runs" / first[-1]
    directory.mkdir(parents=True)
    (directory / "started.json").write_text(json.dumps({
        "id": first[1]["id"], "source_family": first[1]["source_family"],
        "model": first[2]["id"], "arm": first[3]["id"], "case_key": "interrupted",
        "backend_usage": compare.empty_usage()}))
    monkeypatch.setattr(compare, "backend_usage", lambda model, key: {**compare.empty_usage(), "native_requests": 7})
    rows = compare.collect(fixture, tmp_path)
    row = next(row for row in rows if row.get("case_key") == "interrupted")
    assert row["status"] == "interrupted" and row["success"] is False
    assert row["backend_usage"]["native_requests"] == 7


def test_actor_mount_has_no_world_or_trusted_receipts(tmp_path):
    fixture = manifest()
    fixture["configuration"].update(python_image_id="sha256:fixture", node="/node")
    fixture["dependency_bundle"] = {"directory": "/frozen-deps", "mount": "/deps"}
    model = {"identity": {"label": "fixed"}, "identity_sha256": "hash"}
    worker = tmp_path / "runs/cell/worker-output"
    argv = compare.actor_command(fixture, fixture["configuration"]["arms"][0], model, worker,
                                 SimpleNamespace(directory="/private-relay"),
                                 "http://127.0.0.1:123/episode/case/v1", "http://127.0.0.1:123/episode/case/score", "actor")
    mounts = [argv[i + 1] for i, value in enumerate(argv) if value == "--mount"]
    writable = [value for value in mounts if not value.endswith(",readonly")]
    assert writable == [f"type=bind,src={worker},dst=/output"]
    assert not any("dst=/world" in value for value in mounts)
    assert "/runner/benchmark_appworld_worker.py" in argv
    assert argv[argv.index("--network") + 1] == "none"


def test_foreign_attempt_receipt_is_rejected(tmp_path):
    fixture = manifest()
    first = next(compare.cells(fixture))
    directory = tmp_path / "runs" / first[-1]
    directory.mkdir(parents=True)
    (directory / "receipt.json").write_text(json.dumps({"manifest_id": "other"}))
    with pytest.raises(ValueError, match="receipt identity mismatch"):
        compare.collect(fixture, tmp_path)


def test_paired_contrast_preserves_discordances():
    value = compare.paired([True, False, False], [False, True, False])
    assert value["n"] == 3 and value["left_only"] == value["right_only"] == 1
    assert value["neither"] == 1 and value["mcnemar_exact_p"] == 1
    with pytest.raises(ValueError):
        compare.paired([], [])


def test_actor_receipt_cannot_read_host_symlink_or_unbounded_file(tmp_path):
    private = tmp_path / "host.json"
    private.write_text('{"private":"not actor input"}')
    actor = tmp_path / "actor.json"
    actor.symlink_to(private)
    with pytest.raises(OSError):
        compare.read_actor_output(actor)
    actor.unlink()
    actor.write_text('{"value":"too long"}')
    with pytest.raises(ValueError, match="bounded regular file"):
        compare.read_actor_output(actor, max_bytes=4)
    actor.write_text('{"status":"valid"}')
    assert compare.read_actor_output(actor) == {"status": "valid"}


def test_opaque_inventory_detects_change_without_interpreting_data(tmp_path):
    task = tmp_path / "task"
    task.mkdir()
    (task / "opaque.bin").write_bytes(b"not-json\x00\xff")
    inventory = compare.opaque_inventory(tmp_path, ["task"])
    compare.verify_inventory(inventory, full=True)
    (task / "opaque.bin").write_bytes(b"changed")
    with pytest.raises(RuntimeError, match="file changed"):
        compare.verify_inventory(inventory)
