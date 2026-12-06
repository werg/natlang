"""Custody/accounting fixtures; no model, world, reference solution or grader calls."""
from __future__ import annotations

import argparse
from copy import deepcopy
from io import BytesIO
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from scripts import benchmark_appworld_author as author


def program(harness="smolagents-context"):
    if harness == "natlang":
        source = "---\nargs:\n  task: \"{task_id:string;instruction:string;apps:string[]}\"\nreturns: \"{summary:string}\"\n---\nPerform task.instruction."
        entry = "workflow.nl"
    else:
        source = 'def run_workflow(task, call_api, run_agent):\n    return {"summary": "fixture"}\n'
        entry = "workflow.py"
    return {"schema": author.PROGRAM_SCHEMA, "harness": harness,
            "entry": entry, "files": {entry: source}}


def response(artifact=None, reason="stop"):
    return {"choices": [{"finish_reason": reason, "message": {
        "role": "assistant", "content": json.dumps(artifact or program())}}],
            "usage": {"prompt_tokens": 100, "completion_tokens": 30}}


class AppworldAuthorTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.world = self.root / "world"
        datasets = self.world / "data/datasets"
        datasets.mkdir(parents=True)
        (datasets / "train.txt").write_text("82e2fac_1\n692c77d_1\n")
        task = self.world / "data/tasks/82e2fac_1"
        task.mkdir(parents=True)
        (task / "specs.json").write_text(json.dumps({
            "instruction": "Perform a public training task.",
            "supervisor": {"password": "do-not-project"}, "canary_string": "private-marker"}))
        (task / "ground_truth").mkdir()
        (task / "ground_truth/hidden.json").write_text('{"gold":"never-read"}')
        docs = self.world / "data/api_docs/standard"
        docs.mkdir(parents=True)
        for app, names in {
            "api_docs": ["show_app_descriptions", "show_api_descriptions", "show_api_doc", "search_api_docs"],
            "supervisor": ["show_profile", "show_account_passwords", "show_active_task", "complete_task"],
        }.items():
            (docs / (app + ".json")).write_text(json.dumps({
                name: {"app_name": app, "api_name": name, "path": "/" + app + "/" + name,
                       "method": "GET", "description": "A public API.", "parameters": [],
                       "response_schemas": {"success": {}}, "canary_string": "private-marker"}
                for name in names
            }))
        self.support = author.project_support(self.world, ["82e2fac_1"])
        self.support_path = self.root / "support.json"
        author.write(self.support_path, self.support)
        self.usage = self.root / "usage.json"
        self.gate = self.root / "active.json"
        author.write(self.usage, {"requests": []})
        author.write(self.gate, {})
        self.identity = self.root / "identity.json"
        author.write(self.identity, {
            "schema": "natlang.benchmark-backend/1", "label": "fixture-author",
            "model_id": "fixture-no-inference",
            "process": author.process_identity(os.getpid()),
            "limits": {"max_output_tokens": 4096},
            "usage_path": str(self.usage), "active_case_path": str(self.gate),
            "episode_base_url_template": "http://127.0.0.1:1/case/{case_key}/v1",
        })

    def args(self, output="initial", **changes):
        values = dict(name=output, identity=self.identity, support=self.support_path,
                      harness="smolagents-context", output_dir=self.root / output,
                      max_output_tokens=4096, timeout=30.0, repair_from=None, validation=None)
        values.update(changes)
        return argparse.Namespace(**values)

    def fake_request(self, raw):
        def urlopen(request, timeout):
            body = json.loads(request.data)
            self.assertEqual(body["temperature"], 0)
            self.assertEqual(body["max_tokens"], 4096)
            active = author.read(self.gate)
            records = author.read(self.usage)
            records["requests"].append({
                "case_key": active["case_key"], "kind": "sample", "status": "completed",
                "prompt_tokens": 100, "output_token_limit": 4096, "completion_tokens": 30,
            })
            author.write(self.usage, records)
            return BytesIO(json.dumps(raw).encode())
        return urlopen

    def run_author(self, args, raw):
        with patch.object(author.urllib.request, "urlopen", self.fake_request(raw)):
            return author.author(args)

    def validation(self, attempt, status="valid", name="validation"):
        result = author.read(attempt / "result.json")
        path = self.root / (name + ".json")
        author.write(path, {"schema": author.VALIDATION_SCHEMA, "stage": "compile",
                           "artifact_sha256": result["artifact_sha256"], "status": status,
                           "diagnostics": [] if status == "valid" else ["fixture compiler error"],
                           "validator": {"fixture": True}})
        return path

    def test_projector_reads_only_train_and_public_fields(self):
        self.assertEqual(author.validate_support(self.support), self.support)
        serialized = json.dumps(self.support)
        for forbidden in ("do-not-project", "never-read", "private-marker", "ground_truth"):
            self.assertNotIn(forbidden, serialized)
        self.assertEqual(self.support["cases"][0]["family"], "82e2fac")
        with self.assertRaisesRegex(ValueError, "official train"):
            author.project_support(self.world, ["4ec8de5_1"])
        with self.assertRaisesRegex(ValueError, "distinct"):
            author.project_support(self.world, ["82e2fac_1", "82e2fac_1"])

    def test_support_tampering_is_rejected(self):
        changed = deepcopy(self.support)
        changed["cases"][0]["instruction"] += " changed"
        with self.assertRaisesRegex(ValueError, "integrity"):
            author.validate_support(changed)

    def test_program_envelope_limits_and_paths(self):
        for harness in author.HARNESSES:
            self.assertEqual(author.validate_artifact(program(harness), harness), program(harness))
        for bad in ("../escape.ts", "/absolute.ts", "workflow/../escape.ts", "workflow//x.ts",
                    "workflow/./x.ts", "workflow/x.json"):
            candidate = program("natlang")
            candidate["files"][bad] = "export const x = 1;"
            with self.subTest(path=bad), self.assertRaises(ValueError):
                author.validate_artifact(candidate, "natlang")
        candidate = program()
        candidate["files"]["workflow.py"] = "x" * (author.MAX_SOURCE_BYTES + 1)
        with self.assertRaisesRegex(ValueError, "bound"):
            author.validate_artifact(candidate, "smolagents-context")
        with self.assertRaises(ValueError):
            author.validate_artifact(program(), "natlang")

    def test_response_requires_one_complete_exact_artifact(self):
        self.assertEqual(author.artifact_from_response(response(), "smolagents-context"), program())
        invalid = [response(reason="length"), {"choices": []}, {"choices": response()["choices"] * 2}]
        with_tools = response()
        with_tools["choices"][0]["message"]["tool_calls"] = [{"name": "forbidden"}]
        invalid.append(with_tools)
        duplicate = response()
        duplicate["choices"][0]["message"]["content"] = '{"schema":1,"schema":2}'
        invalid.append(duplicate)
        for raw in invalid:
            with self.subTest(raw=raw), self.assertRaises(ValueError):
                author.artifact_from_response(raw, "smolagents-context")

    def test_candidate_accounts_real_native_record_and_keeps_source_unexecuted(self):
        candidate = program()
        candidate["files"]["workflow.py"] = 'raise RuntimeError("never execute author source on host")\n'
        args = self.args()
        self.assertEqual(self.run_author(args, response(candidate)), 0)
        manifest, result = author.attempt_record(args.output_dir)
        self.assertEqual(result["status"], "candidate")
        self.assertEqual(result["cumulative_backend_usage"]["native_requests"], 1)
        self.assertEqual(result["cumulative_backend_usage"]["known_generated_tokens"], 30)
        self.assertEqual(author.read(self.gate), {})
        prompt = author.read(args.output_dir / "prompt.json")
        self.assertNotIn("82e2fac_1", prompt[1]["content"])
        self.assertEqual(manifest["support"]["task_ids"], ["82e2fac_1"])
        with self.assertRaises(FileExistsError):
            self.run_author(args, response(candidate))

    def test_malformed_initial_repair_counts_both_physical_attempts(self):
        initial = self.args()
        self.assertEqual(self.run_author(initial, response(reason="length")), 1)
        first = author.read(initial.output_dir / "result.json")
        self.assertEqual(first["stage"], "artifact-contract")
        repaired = self.args("repair", repair_from=initial.output_dir)
        self.assertEqual(self.run_author(repaired, response()), 0)
        result = author.read(repaired.output_dir / "result.json")
        self.assertEqual(result["cumulative_backend_usage"]["native_requests"], 2)
        receipt = author.freeze_attempt(repaired.output_dir, self.validation(repaired.output_dir),
                                        self.root / "frozen")
        self.assertEqual(receipt["cumulative_backend_usage"]["native_requests"], 2)
        self.assertEqual(receipt["totals"]["known_generated_tokens"], 60)
        self.assertEqual([a["status"] for a in receipt["author_attempts"]], ["error", "candidate"])
        self.assertEqual(author.sha(self.root / "frozen/artifact.json"), result["artifact_sha256"])
        second_repair = self.args("second-repair", repair_from=repaired.output_dir)
        with self.assertRaisesRegex(ValueError, "exactly once"):
            self.run_author(second_repair, response())

    def test_compile_repair_requires_bound_invalid_diagnostic(self):
        initial = self.args()
        self.run_author(initial, response())
        repair = self.args("repair", repair_from=initial.output_dir)
        with self.assertRaisesRegex(ValueError, "invalid compile"):
            self.run_author(repair, response())
        repair.validation = self.validation(initial.output_dir, "valid")
        with self.assertRaisesRegex(ValueError, "does not match"):
            self.run_author(repair, response())
        repair.validation = self.validation(initial.output_dir, "invalid", "invalid")
        self.assertEqual(self.run_author(repair, response()), 0)

    def test_repair_cannot_change_allowance_or_support(self):
        initial = self.args()
        self.run_author(initial, response(reason="length"))
        for changes in ({"max_output_tokens": 2048}, {"harness": "natlang"}, {"timeout": 31}):
            with self.subTest(changes=changes):
                repair = self.args("repair", repair_from=initial.output_dir, **changes)
                with self.assertRaisesRegex(ValueError, "unchanged"):
                    self.run_author(repair, response())

    def test_freeze_requires_valid_matching_compile_and_unchanged_source(self):
        initial = self.args()
        self.run_author(initial, response())
        invalid = self.validation(initial.output_dir, "invalid", "invalid")
        with self.assertRaisesRegex(ValueError, "does not match"):
            author.freeze_attempt(initial.output_dir, invalid, self.root / "frozen")
        valid = self.validation(initial.output_dir)
        receipt = author.read(valid)
        receipt["artifact_sha256"] = "0" * 64
        author.write(valid, receipt)
        with self.assertRaisesRegex(ValueError, "does not match"):
            author.freeze_attempt(initial.output_dir, valid, self.root / "frozen")
        valid = self.validation(initial.output_dir)
        (initial.output_dir / "artifact.json").write_text(json.dumps(program("natlang")))
        with self.assertRaisesRegex(ValueError, "artifact changed"):
            author.freeze_attempt(initial.output_dir, valid, self.root / "frozen")

    def test_exhausted_malformed_authors_freeze_as_unavailable_without_fallback(self):
        initial = self.args()
        self.run_author(initial, response(reason="length"))
        with self.assertRaisesRegex(ValueError, "exhausted"):
            author.freeze_attempt(initial.output_dir, None, self.root / "early", unavailable=True)
        repair = self.args("repair", repair_from=initial.output_dir)
        self.run_author(repair, response(reason="length"))
        receipt = author.freeze_attempt(repair.output_dir, None, self.root / "unavailable", unavailable=True)
        self.assertEqual(receipt["author_status"], "unavailable")
        self.assertIsNone(receipt["artifact_sha256"])
        self.assertFalse((self.root / "unavailable/artifact.json").exists())
        self.assertEqual(receipt["cumulative_backend_usage"]["native_requests"], 2)
        self.assertEqual(receipt["failure"]["stage"], "artifact-contract")
        self.assertEqual([a["status"] for a in receipt["author_attempts"]], ["error", "error"])

    def test_exhausted_compile_failures_keep_all_validation_and_cost(self):
        initial = self.args()
        self.run_author(initial, response())
        first_validation = self.validation(initial.output_dir, "invalid", "first-invalid")
        repair = self.args("repair", repair_from=initial.output_dir, validation=first_validation)
        self.run_author(repair, response())
        second_validation = self.validation(repair.output_dir, "invalid", "second-invalid")
        receipt = author.freeze_attempt(repair.output_dir, second_validation,
                                        self.root / "unavailable", unavailable=True)
        self.assertEqual(len(receipt["compilation_validations"]), 2)
        self.assertEqual(receipt["cumulative_backend_usage"]["known_generated_tokens"], 60)
        self.assertEqual(receipt["failure"]["stage"], "compile")
        self.assertIsNone(receipt["compiler_wall_time_s"])
        self.assertEqual(receipt["candidate_artifact_sha256"],
                         author.sha(repair.output_dir / "artifact.json"))

    def test_validation_cannot_carry_task_or_grade_feedback(self):
        receipt = {"schema": author.VALIDATION_SCHEMA, "artifact_sha256": "a",
                   "status": "invalid", "stage": "compile", "diagnostics": ["compile failed"],
                   "task_grade": {"success": False}}
        with self.assertRaisesRegex(ValueError, "not task or grading"):
            author.validate_compilation(receipt, "a", "invalid")


if __name__ == "__main__":
    unittest.main()
