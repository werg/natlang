#!/usr/bin/env python3
"""Publish completed development diagnostics without private routes or raw texts.

Export reads immutable local receipts; plot reads only the resulting public JSON.
Neither command makes model calls. The main v2 matrix has three models, six arms,
eight development source groups and one repetition; confirmation is a separate
registered experiment and is deliberately not accepted here.
"""
from __future__ import annotations

import argparse
from collections import Counter
import itertools
import json
import math
from pathlib import Path
import sys

REPO = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO))
sys.path.insert(0, str(REPO / "training/neuralese"))
from scripts.benchmark_compare import SOURCE_FILES, aggregate_rows, read_json
from scripts.benchmark_contractnli import grade_rows
from natlang_neuralese.common.hashing import canonical_json_sha256_hex, sha256_file_hex, sha256_hex
from natlang_neuralese.common.jsonio import json_line, read_jsonl, write_bytes_durable

MODEL_NAMES = {
    "lfm3-stock": "LFM3-1.7B stock",
    "inkling-base": "Inkling-2-Mini base",
    "inkling-trained": "Inkling-2-Mini trained, step 300",
}
ARM_NAMES = {
    "direct": "Direct",
    "smolagents": "CodeAgent (inline)",
    "rlm": "Official RLM",
    "flat-scored": "Flat scored",
    "natlang-instant": "NatLang instant",
    "natlang-reasoned": "NatLang reasoned",
}
VALUES = ("entailed", "contradicted", "not_mentioned")
METRIC_FIELDS = (
    "model", "arm", "expected", "completed", "exact", "exact_rate", "clause_accuracy",
    "disposition_accuracy", "failures", "native_requests", "reserved_tokens",
    "known_generated_tokens", "unsettled_requests", "wall_time_s",
)
USAGE_FIELDS = (
    "native_requests", "reserved_prompt_tokens", "reserved_tokens",
    "known_generated_tokens", "failed_requests", "unsettled_requests",
)
PAIR_FIELDS = (
    "model", "left", "right", "source_groups", "exact_difference",
    "exact_bootstrap_95", "clause_difference", "clause_bootstrap_95",
)
LIMIT_FIELDS = (
    "max_steps", "max_output_tokens", "max_score_options", "context_tokens",
    "timeout_s", "request_timeout_s", "temperature",
)
GRAPH_FIELDS = (
    "max_output_tokens", "per_case_generated_tokens", "per_case_requests",
    "per_case_reserved_tokens", "max_requests", "max_reserved_tokens",
)
INSTRUCTIONS = {
    "inkling-base": "31ffffbb3b8d2a1acaf3797ea2332ee03d38f24d8fd571c113d2ae412fd7a4ad",
    "inkling-trained": "35fb4d506e6d11e97d9cd549a5c4a74df9cb60c22051e4fe183adba502664d92",
}


def failure_category(prediction: dict, orchestration_error: str | None = None) -> str | None:
    if prediction.get("status") == "success" and not orchestration_error:
        return None
    error = prediction.get("error") or {}
    message = str(error.get("message", "")).lower()
    if "benchmark-input-truncated" in message:
        return "input-rendering"
    if "context-capacity" in message or "exceeds max_prompt_tokens" in message:
        return "input-context-capacity"
    if "budget" in message:
        return "graph-budget"
    if "deadline" in message or "timeout" in str(orchestration_error or "").lower():
        return "wall-deadline"
    if error.get("type") == "JSONDecodeError" or "result must contain" in message or "six-clause" in message:
        return "invalid-output"
    if orchestration_error:
        return "orchestration"
    return "model-or-tool-error"


def model_profile(model: dict) -> dict:
    key, identity = model["id"], model["identity"]
    result = {
        "id": key, "display_name": MODEL_NAMES[key], "backend": identity["backend"],
        "identity_sha256": model["identity_sha256"],
        "graph_limits": {name: identity["limits"][name] for name in GRAPH_FIELDS},
        "scoring_accounting": identity["scoring_accounting"],
    }
    # An explicit field allowlist excludes account, model_path, command and routes.
    fields = (
        "model_id", "revision", "weight_dtype", "quantization", "server_commit",
        "server_python_tree_sha256", "bridge_sha256", "budget_adapter_sha256",
        "enable_thinking", "sdk_version", "renderer", "renderer_version",
        "scoring_frame", "adapter_sha256", "proxy_sha256", "scorer_sha256",
    )
    result.update({name: identity[name] for name in fields if name in identity})
    if key.startswith("inkling-"):
        result["public_base_model"] = "thinkingmachines/Inkling-2-Mini:peft:65536:free"
        result["reproduction"] = ("Requires the private trained sampler, which is not distributed."
                                  if key == "inkling-trained" else "Requires compatible hosted model access.")
    else:
        result["reproduction"] = "Stock snapshot, BF16 GPU serving; no CPU/GGUF measurement."
    return result


def collect_run(directory: Path) -> dict:
    manifest_path, summary_path = directory / "manifest.json", directory / "summary.json"
    manifest, summary = read_json(manifest_path), read_json(summary_path)
    payload = {key: value for key, value in manifest.items() if key != "manifest_id"}
    if canonical_json_sha256_hex(payload, allow_nan=False) != manifest["manifest_id"]:
        raise ValueError("run manifest identity mismatch")
    config = manifest["configuration"]
    if (not summary["complete"] or summary["completed_cells"] != summary["expected_cells"]
            or summary["completed_cells"] != 48 or len(manifest["models"]) != 1
            or config["case_indices"] != list(range(8)) or config["repetitions"] != 1
            or [arm["id"] for arm in config["arms"]] != list(ARM_NAMES)):
        raise ValueError("publish only the complete fixed main development matrix")
    if summary["manifest_id"] != manifest["manifest_id"]:
        raise ValueError("run identity mismatch")
    permitted_untracked = {".natlang-pin.json", ".venv", ".venv-decider-systempython",
                           ".venv-neuralese", ".venv-neuralese-audit"}
    operational_entries = []
    for line in manifest["initial_dirty_state"].splitlines():
        if not line.startswith("?? ") or line[3:] not in permitted_untracked:
            raise ValueError("source pin has an unapproved tracked or untracked change")
        operational_entries.append(line[3:])
    projection = Path(config["projection_dir"])
    projection_manifest = read_json(projection / "manifest.json")
    if projection_manifest["split"] != "dev":
        raise ValueError("confirmation/support are not accepted by the main development publisher")
    if sha256_file_hex(projection / "manifest.json") != manifest["projection_manifest_sha256"]:
        raise ValueError("projection receipt changed")
    if sha256_file_hex(projection / "gold.jsonl") != manifest["gold_sha256"]:
        raise ValueError("source gold bytes changed")
    original_gold = {row["id"]: row for row in read_jsonl(projection / "gold.jsonl")}
    gold = read_json(directory / "grader/gold.json")
    if gold != [original_gold[case["id"]] for case in manifest["cases"]]:
        raise ValueError("grader copy differs from the frozen source")
    gold_by_id = {row["id"]: row for row in gold}
    actor_hashes, documents = {}, []
    for position, case in enumerate(manifest["cases"]):
        actor = directory / "actors" / f"{position:03d}.json"
        if sha256_file_hex(actor) != case["sha256"]:
            raise ValueError("actor copy changed")
        actor_hashes[case["id"]] = case["sha256"]
        data = read_json(actor)
        if data["split"] != "dev":
            raise ValueError("wrong actor split")
        documents.append({
            "index": position, "id": case["id"], "nda_id": data["nda_id"],
            "source_groups": gold_by_id[case["id"]]["source_groups"],
            "actor_sha256": case["sha256"],
            "document_characters": sum(len(section["text"]) for section in data["sections"]),
            "expected": {key: gold_by_id[case["id"]]["expected"][key]
                         for key in ("nda_id", "verdicts", "disposition")},
        })
    model = manifest["models"][0]
    if model["id"] not in MODEL_NAMES:
        raise ValueError("unrecognized main-series model")
    if (sha256_file_hex(Path(model["identity_file"])) != model["identity_sha256"]
            or read_json(Path(model["identity_file"])) != model["identity"]):
        raise ValueError("backend identity bytes changed")
    rows, verified_rows, seen = [], [], set()
    for item in summary["cases"]:
        key = (item["model"], item["arm"], item["id"], item["repetition"])
        if key in seen or key[0] != model["id"] or key[1] not in ARM_NAMES or key[2] not in gold_by_id or key[3] != 0:
            raise ValueError("duplicate or foreign result cell")
        seen.add(key)
        relative = Path(item["receipt"])
        if relative.is_absolute() or ".." in relative.parts:
            raise ValueError("receipt path escapes run")
        receipt_path = directory / relative
        record = read_json(receipt_path)
        prediction = record["prediction"]
        binding = {"model": key[0], "arm": key[1], "id": key[2], "repetition": key[3],
                   "manifest_id": manifest["manifest_id"]}
        if any(record.get(name) != value for name, value in binding.items()):
            raise ValueError("cell identity mismatch")
        if prediction.get("id") != key[2]:
            raise ValueError("prediction case identity mismatch")
        supplied_hash = prediction.get("case_sha256")
        if ((prediction.get("status") == "success" and supplied_hash is None)
                or (supplied_hash is not None and supplied_hash != actor_hashes[key[2]])):
            raise ValueError("prediction actor hash mismatch")
        if (record["status"] != item["status"] or record["status"] != prediction.get("status")
                or record["foreign_native_requests"]):
            raise ValueError("cell status or foreign work mismatch")
        grade = grade_rows([gold_by_id[item["id"]]], [prediction])["records"][0]
        if grade != item["grade"]:
            raise ValueError("saved grade differs from the current unchanged oracle")
        usage = record["backend_usage"]
        summarized_usage = {**usage, "foreign_requests": record["foreign_native_requests"]}
        if summarized_usage != item["backend_usage"] or usage["unsettled_requests"]:
            raise ValueError("unsettled or inconsistent native work")
        verified_rows.append({
            "model": key[0], "arm": key[1], "id": key[2], "repetition": key[3],
            "status": record["status"], "wall_time_s": record["wall_time_s"],
            "grade": grade, "backend_usage": summarized_usage,
        })
        limited = any(
            request.get("kind") == "sample" and request.get("status") == "completed"
            and request.get("completion_tokens") == request.get("output_token_limit")
            for request in usage["requests"]
        )
        answer = prediction.get("prediction") if record["status"] == "success" else None
        if answer is not None:
            if set(answer["verdicts"]) != set(gold_by_id[key[2]]["expected"]["verdicts"]):
                raise ValueError("unexpected published clause keys")
            if any(value not in VALUES for value in answer["verdicts"].values()):
                raise ValueError("unexpected published verdict")
            if answer["disposition"] not in ("approve", "redline", "reject"):
                raise ValueError("unexpected published disposition")
        public_answer = None if answer is None else {
            "nda_id_correct": answer["nda_id"] == gold_by_id[key[2]]["expected"]["nda_id"],
            "verdicts": answer["verdicts"], "disposition": answer["disposition"],
        }
        rows.append({
            "model": key[0], "arm": key[1], "id": key[2], "repetition": 0,
            "status": record["status"], "valid_output": record["status"] == "success",
            "prediction": public_answer,
            "grade": {name: grade[name] for name in
                      ("exact", "clause_matches", "clause_total", "disposition_correct")},
            "failure_category": failure_category(prediction, record.get("orchestration_error")),
            "generation_reached_call_limit": limited,
            "native_work": {name: usage[name] for name in USAGE_FIELDS},
            "wall_time_s": record["wall_time_s"],
            "receipt_sha256": sha256_file_hex(receipt_path),
        })
    if len(rows) != 48:
        raise ValueError("wrong terminal cell count")
    metrics, paired = aggregate_rows(manifest, verified_rows, len(gold))
    if len(metrics) != 6 or len(paired) != 15:
        raise ValueError("incomplete aggregate arm or pair coverage")
    if summary["metrics"] != metrics or summary["pairwise"] != paired:
        raise ValueError("saved aggregate, work total, or paired interval mismatch")
    metrics = [{key: metric[key] for key in METRIC_FIELDS} for metric in metrics]
    provenance = {
        "model": model["id"], "manifest_id": manifest["manifest_id"],
        "manifest_sha256": sha256_file_hex(manifest_path), "summary_sha256": sha256_file_hex(summary_path),
        "private_configuration_sha256": canonical_json_sha256_hex(config, allow_nan=False),
        "code_revision": manifest["code_revision"],
        "checkout_state": {
            "tracked_changes": False, "untracked_operational_entries": operational_entries,
            "recorded_status_sha256": sha256_hex(manifest["initial_dirty_state"].encode()),
        },
        "projection_manifest_sha256": manifest["projection_manifest_sha256"],
        "source_split_manifest_sha256": projection_manifest["source_manifest_sha256"],
        "gold_sha256": manifest["gold_sha256"],
        "source_hashes": {key: manifest["source_hashes"][key] for key in SOURCE_FILES},
        "runtime_javascript_sha256": manifest["runtime_javascript_sha256"],
        "node_version": manifest["node_version"], "node_sha256": manifest["node_sha256"],
        "dependency_receipts": {key: manifest["dependency_receipts"][key] for key in
                                ("install-report.json", "frozen-requirements.txt", "python-image.json")},
        "image": {key: manifest["image"][key] for key in ("id", "architecture")},
    }
    return {
        "model": model_profile(model), "documents": documents, "rows": rows, "metrics": metrics,
        "pairwise": [{key: pair[key] for key in PAIR_FIELDS} for pair in paired],
        "provenance": provenance,
        "limits": {key: config["limits"][key] for key in LIMIT_FIELDS},
        "arms": [{key: arm[key] for key in ("id", "harness", "decision_access", "decision_samples")
                  if key in arm} for arm in config["arms"]],
        "source_data": {
            "file_sha256": {key: projection_manifest["source_data"]["file_sha256"][key]
                            for key in ("train.json", "dev.json", "test.json")},
            "raw_counts": {key: projection_manifest["source_data"]["raw_counts"][key]
                           for key in ("train", "dev", "test")},
            "total_raw_documents": projection_manifest["source_data"]["total_raw_documents"],
        },
    }


def public_matrix(directories: list[Path]) -> dict:
    runs = [collect_run(directory) for directory in directories]
    if len(runs) != 3 or {run["model"]["id"] for run in runs} != set(MODEL_NAMES):
        raise ValueError("require the three completed main-series models exactly once")
    runs.sort(key=lambda run: list(MODEL_NAMES).index(run["model"]["id"]))
    first = runs[0]
    for run in runs[1:]:
        if any(run[key] != first[key] for key in ("documents", "limits", "arms", "source_data")):
            raise ValueError("models did not receive the same frozen inputs and configuration")
        if run["provenance"]["code_revision"] != first["provenance"]["code_revision"]:
            raise ValueError("mixed execution revisions")
    rows = [row for run in runs for row in run["rows"]]
    gold = {case["id"]: case["expected"] for case in first["documents"]}
    balance = Counter(value for expected in gold.values() for value in expected["verdicts"].values())
    confusion = []
    for model, arm in itertools.product(MODEL_NAMES, ARM_NAMES):
        counts = {actual: {predicted: 0 for predicted in (*VALUES, "failed")} for actual in VALUES}
        for row in rows:
            if (row["model"], row["arm"]) != (model, arm):
                continue
            predicted = (row["prediction"] or {}).get("verdicts", {})
            for clause, value in gold[row["id"]]["verdicts"].items():
                counts[value][predicted.get(clause, "failed")] += 1
        confusion.append({"model": model, "arm": arm, "counts": counts})
    instructions = []
    for model, expected_hash in INSTRUCTIONS.items():
        relative = "author-instructions/" + model + ".txt"
        path = REPO / "docs/benchmarks/contractnli-v2" / relative
        if sha256_file_hex(path) != expected_hash:
            raise ValueError("published generic author instruction changed")
        instructions.append({"author": model, "file": relative, "sha256": expected_hash})
    return {
        "schema": "natlang.public-harness-results/1",
        "study": "ContractNLI text workflow: fixed eight-document development diagnostic",
        "official_contractnli_score": False, "split": "dev", "source_groups": 8,
        "source": {"url": "https://github.com/stanfordnlp/contract-nli", "license": "CC-BY-4.0",
                   "data": first["source_data"]},
        "configuration": {"case_indices": list(range(8)), "repetitions": 1,
                          "arms": first["arms"], "limits": first["limits"]},
        "models": [run["model"] for run in runs], "documents": first["documents"],
        "class_balance": {key: balance[key] for key in VALUES},
        "disposition_balance": dict(Counter(case["disposition"] for case in gold.values())),
        "metrics": [metric for run in runs for metric in run["metrics"]],
        "paired_diagnostics": [pair for run in runs for pair in run["pairwise"]],
        "confusion": confusion, "cases": rows,
        "provenance": [run["provenance"] for run in runs],
        "exporter_sha256": sha256_file_hex(Path(__file__)),
        "related_author_instructions": instructions,
        "author_instruction_scope": "These files belong to the separate author experiment; the main matrix uses its common clause instruction.",
        "limitations": [
            "Custom six-hypothesis projection plus intake policy; not the official benchmark score.",
            "Eight source groups per arm; clause judgments within a document are correlated.",
            "All selected failures count. Zero-width empirical bootstrap intervals do not establish equivalence.",
            "Direct has one 4096-token call; other arms can use the shared multi-call allowance.",
            "Frozen CodeAgent uses inline text, not additional_args or section-reading tools.",
            "Actual RLM's code protocol and all agents' context growth constrain this configuration.",
            "NatLang NDA7 rendering failures were caught before scoring clipped evidence and retained.",
            "Prior local ContractNLI training exposure is known; complete pretraining contamination is unknown.",
            "LFM is a BF16 GPU run. Cross-backend timing is not a hardware-normalized speed comparison.",
            "Private trained sampler, routes and full local receipts are not distributed.",
        ],
    }


def plot_matrix(artifact: Path, output: Path) -> dict:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt

    data = read_json(artifact)
    if data["schema"] != "natlang.public-harness-results/1" or len(data["cases"]) != 144:
        raise ValueError("plot requires a complete exported main matrix")
    plt.rcParams.update({"font.family": "DejaVu Sans", "font.size": 10,
                         "svg.hashsalt": "natlang-contractnli-main-v2", "axes.spines.top": False,
                         "axes.spines.right": False})
    figure, axes = plt.subplots(3, 2, figsize=(12.5, 11), sharex=True, constrained_layout=False)
    colors = ("#25618b", "#497b66", "#775c91")
    for model_index, model in enumerate(MODEL_NAMES):
        selected = {metric["arm"]: metric for metric in data["metrics"] if metric["model"] == model}
        for column, metric_name in enumerate(("exact", "valid")):
            ax = axes[model_index, column]
            counts = [selected[arm]["exact"] if metric_name == "exact"
                      else selected[arm]["completed"] - selected[arm]["failures"] for arm in ARM_NAMES]
            n = 8
            rates = [value / n for value in counts]
            z = 1.959963984540054
            bounds = []
            for rate in rates:
                center = (rate + z * z / (2 * n)) / (1 + z * z / n)
                half = z * math.sqrt(rate * (1 - rate) / n + z * z / (4 * n * n)) / (1 + z * z / n)
                bounds.append((max(0.0, center - half), min(1.0, center + half)))
            ax.barh(range(6), rates, color=colors[model_index], alpha=0.85, height=0.64)
            ax.errorbar(rates, range(6),
                        xerr=[[max(0.0, rate - lo) for rate, (lo, hi) in zip(rates, bounds)],
                              [max(0.0, hi - rate) for rate, (lo, hi) in zip(rates, bounds)]],
                        fmt="none", ecolor="#333333", capsize=3, linewidth=1)
            for position, (count, rate) in enumerate(zip(counts, rates)):
                ax.text(max(0.025, rate - 0.045) if rate > 0 else 0.025, position - 0.18, f"{count}/8",
                        va="center", ha="right" if rate > 0 else "left",
                        color="white" if rate > 0 else "#222222", fontweight="bold")
            ax.set_yticks(range(6), list(ARM_NAMES.values()))
            ax.invert_yaxis()
            ax.set_xlim(0, 1.04)
            ax.set_xticks([0, .25, .5, .75, 1], ["0%", "25%", "50%", "75%", "100%"])
            ax.grid(axis="x", alpha=0.18)
            ax.set_axisbelow(True)
            title = "Exact document success" if column == 0 else "Valid output"
            ax.set_title(MODEL_NAMES[model] + "\n" + title, loc="left", fontweight="bold", pad=10)
    figure.suptitle("Eight-document development diagnostic", fontsize=18, fontweight="bold", x=.055, ha="left")
    figure.subplots_adjust(left=.18, right=.97, top=.91, bottom=.12, hspace=.45, wspace=.55)
    figure.text(.055, .045,
                "Same eight source groups per arm; all failures retained. Valid output does not imply correctness.\n"
                "Whiskers: nominal 95% Wilson intervals. This small, fixed development slice is exploratory.\n"
                "Custom six-hypothesis ContractNLI workflow; inline agent interfaces and input/output limits apply.",
                fontsize=10, color="#444444", va="bottom")
    output.mkdir(parents=True, exist_ok=True)
    png, svg = output / "main-v2-diagnostic.png", output / "main-v2-diagnostic.svg"
    figure.savefig(png, dpi=180, metadata={"Software": "NatLang benchmark_report.py"})
    figure.savefig(svg, metadata={"Date": None, "Creator": "NatLang benchmark_report.py"})
    plt.close(figure)
    receipt = {"schema": "natlang.benchmark-plot/1", "artifact_sha256": sha256_file_hex(artifact),
               "plotter_sha256": sha256_file_hex(Path(__file__)), "matplotlib_version": matplotlib.__version__,
               "files": {png.name: sha256_file_hex(png), svg.name: sha256_file_hex(svg)}}
    write_bytes_durable(output / "plot-receipt.json", json_line(receipt, indent=2, allow_nan=False).encode())
    return receipt


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command", required=True)
    export = sub.add_parser("export")
    export.add_argument("--run", type=Path, action="append", required=True)
    export.add_argument("--output", type=Path, required=True)
    plot = sub.add_parser("plot")
    plot.add_argument("--artifact", type=Path, required=True)
    plot.add_argument("--output-dir", type=Path, required=True)
    args = parser.parse_args()
    if args.command == "export":
        data = public_matrix(args.run)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        write_bytes_durable(args.output, json_line(data, indent=2, allow_nan=False).encode())
        print(json.dumps({"cases": len(data["cases"]), "models": len(data["models"]),
                          "output_sha256": sha256_file_hex(args.output)}))
    else:
        print(json.dumps(plot_matrix(args.artifact, args.output_dir)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
