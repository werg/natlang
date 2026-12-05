"""Accounting and framing contracts of the bounded benchmark adapters; no models."""
from collections import UserDict
import json
from pathlib import Path
import sys
from types import SimpleNamespace

import pytest

SCRIPTS = Path(__file__).resolve().parents[1] / "scripts"
sys.path.insert(0, str(SCRIPTS))
import benchmark_backends as backends
import benchmark_sglang_proxy as sglang
import benchmark_sglang_launch as launch


def test_native_request_budgets_are_per_case_and_global_without_resets(tmp_path):
    budget = backends.RequestBudget(3, 100, 1, max_case_requests=1,
                                    report_path=tmp_path / "usage.json")
    with budget.case("base__natlang__dev1"):
        record = budget.reserve("score", 10, 0)
        record["status"] = "failed"
        with pytest.raises(RuntimeError, match="case-request-budget"):
            budget.reserve("score", 10, 0)
    for key in ("base__direct__dev1", "trained__natlang__dev1"):
        with budget.case(key):
            budget.reserve("score", 10, 0)
    with budget.case("another"):
        with pytest.raises(RuntimeError, match="request-budget"):
            budget.reserve("score", 10, 0)
    receipt = json.loads((tmp_path / "usage.json").read_text())
    assert len(receipt["requests"]) == 3
    assert receipt["reserved_tokens"] == 30
    assert receipt["requests"][0]["status"] == "failed"


def test_token_and_generation_caps_decline_before_native_dispatch(tmp_path):
    budget = backends.RequestBudget(10, 100, 1, max_case_tokens=30, max_case_output_tokens=8,
                                    report_path=tmp_path / "usage.json")
    with budget.case("case"):
        budget.reserve("sample", 10, 8)
        with pytest.raises(RuntimeError, match="case-output-budget"):
            budget.reserve("sample", 1, 1)
        with pytest.raises(RuntimeError, match="case-token-budget"):
            budget.reserve("score", 13, 0)
    assert len(budget.records) == 1
    assert json.loads((tmp_path / "usage.json").read_text())["requests"][0]["status"] == "dispatched"


def test_failed_future_keeps_native_attempt_and_reserved_tokens(tmp_path):
    class Failed:
        def result(self, timeout=None):
            raise TimeoutError("request may already have reached the server")
    budget = backends.RequestBudget(1, 100, 1, report_path=tmp_path / "usage.json")
    record = budget.reserve("sample", 10, 12)
    with pytest.raises(TimeoutError):
        backends._BoundedFuture(Failed(), budget, record).result()
    receipt = json.loads((tmp_path / "usage.json").read_text())
    assert receipt["requests"][0]["status"] == "failed"
    assert receipt["requests"][0]["error_type"] == "TimeoutError"
    assert receipt["reserved_tokens"] == 22


class Tokenizer:
    def apply_chat_template(self, *args, **kwargs):
        return UserDict({"input_ids": [10, 11], "attention_mask": [1, 1]})

    def encode(self, text, **kwargs):
        return {"A": [101], "BC": [102, 103]}[text]


def bridge(tmp_path):
    return sglang.SGLangBridge(upstream="http://unused", tokenizer=Tokenizer(),
                              identity={"model_id": "fixed"},
                              budget=backends.RequestBudget(10, 100, 1, report_path=tmp_path / "usage.json"),
                              max_output_tokens=8, context_tokens=20, upstream_key="private-upstream-test-key")


def test_sglang_scores_exact_ordered_continuations_with_native_seed(monkeypatch, tmp_path):
    calls = []
    def native(url, body, timeout, *, api_key):
        calls.append(body)
        assert "seed" not in body["sampling_params"]
        assert body["sampling_params"]["sampling_seed"] == 42
        assert body["logprob_start_len"] == 1
        ids = body["input_ids"]
        entries = [[None, ids[1], None]] + [[-value / 100, value, None] for value in ids[2:]]
        return {"meta_info": {"input_token_logprobs": entries,
                             "prompt_tokens": len(ids), "completion_tokens": 1}}
    monkeypatch.setattr(sglang, "post", native)
    adapter = bridge(tmp_path)
    result = adapter.score({"items": [{"messages": [{"role": "user", "content": "Choose A or BC."}],
                                       "continuations": ["A", "BC"], "open_reply": True}]})["results"][0]
    assert result["log_probs"] == pytest.approx([-1.01, -2.05])
    assert result["tokens"] == [1, 2]
    assert result["prompt_tokens"] == 7
    assert result["context_tokens"] == 2
    assert result["physical_completion_tokens"] == 2
    assert result["completion_tokens"] == 0
    assert result["model_requests"] == 2
    assert [row["input_ids"] for row in calls] == [[10, 11, 101], [10, 11, 102, 103]]
    assert len(adapter.budget.records) == 2
    assert all(row["completion_tokens"] == 1 for row in adapter.budget.records)


def test_sglang_rejects_misaligned_logprobs_without_generated_choice(monkeypatch, tmp_path):
    def native(*args, **kwargs):
        return {"meta_info": {"input_token_logprobs": [[None, 11, None], [-0.1, 999, None]],
                             "prompt_tokens": 3, "completion_tokens": 1}}
    monkeypatch.setattr(sglang, "post", native)
    result = bridge(tmp_path).score({"items": [{"messages": [{"role": "user", "content": "Pick."}],
                                               "continuations": ["A", "BC"]}]})["results"][0]
    assert "token-alignment-failed" in result["error"]
    assert "log_probs" not in result


def test_sglang_chat_rejects_context_overflow_without_truncating(monkeypatch, tmp_path):
    adapter = bridge(tmp_path)
    adapter.context_tokens = 1
    def tokenizer_only(url, body, timeout, *, api_key):
        assert url.endswith("/v1/tokenize"), "overflow must be detected before model dispatch"
        return {"tokens": [10, 11], "count": 2}
    monkeypatch.setattr(sglang, "post", tokenizer_only)
    with pytest.raises(ValueError, match="input was not truncated"):
        adapter.chat({"messages": [{"role": "user", "content": "Question"}], "max_tokens": 8})
    assert adapter.budget.records == []


@pytest.mark.parametrize("failure_mode", ["budget", "transport"])
def test_sglang_partial_score_failures_keep_physical_work(monkeypatch, tmp_path, failure_mode):
    native_calls = []
    def native(url, body, timeout, *, api_key):
        native_calls.append(body)
        if len(native_calls) == 2:
            raise OSError("transport failed after dispatch")
        ids = body["input_ids"]
        entries = [[None, ids[1], None]] + [[-0.1, token, None] for token in ids[2:]]
        return {"meta_info": {"input_token_logprobs": entries,
                             "prompt_tokens": len(ids), "completion_tokens": 1}}
    monkeypatch.setattr(sglang, "post", native)
    adapter = bridge(tmp_path)
    if failure_mode == "budget":
        adapter.budget.max_requests = 1
    result = adapter.score({"items": [{"messages": [{"role": "user", "content": "Pick."}],
                                       "continuations": ["A", "BC"]}]})["results"][0]
    assert result["error"].startswith("decision-score-failed")
    assert result["prompt_tokens"] == 3
    assert result["context_tokens"] == 2
    assert result["physical_completion_tokens"] == 1
    assert result["model_requests"] == 1
    assert result["usage_complete"] is False
    assert "log_probs" not in result
    expected_native = 1 if failure_mode == "budget" else 2
    assert len(native_calls) == expected_native
    assert len(adapter.budget.records) == expected_native
    assert adapter.budget.records[0]["completion_tokens"] == 1


def test_case_admission_is_private_and_unknown_keys_cannot_reserve(tmp_path):
    gate = backends.CaseAdmission(tmp_path / "active.json")
    assert gate.path.stat().st_mode & 0o777 == 0o600
    budget = backends.RequestBudget(10, 100, 1, admission=gate)
    for key in ("default", "invented__case", ""):
        with budget.case(key), pytest.raises(PermissionError, match="not-admitted"):
            budget.reserve("sample", 1, 1)
    gate.path.write_text(json.dumps({"case_key": "declared__case", "manifest_id": "frozen-manifest"}))
    with budget.case("foreign__case"), pytest.raises(PermissionError, match="not-admitted"):
        budget.reserve("score", 1, 0)
    with budget.case("declared__case"):
        budget.reserve("score", 1, 0)
    assert len(budget.records) == 1
    assert budget.records[0]["case_key"] == "declared__case"
    with pytest.raises(RuntimeError, match="already-owned"):
        backends.CaseAdmission(gate.path)


def test_tinker_budgeted_sampler_stops_dispatch_after_lease_is_cleared(tmp_path):
    gate = backends.CaseAdmission(tmp_path / "active.json")
    gate.path.write_text(json.dumps({"case_key": "active", "manifest_id": "manifest"}))
    budget = backends.RequestBudget(10, 100, 1, admission=gate)
    native_calls = []

    class Future:
        def result(self, timeout=None):
            gate.path.write_text("{}")
            return [-0.1]

    class Client:
        def compute_logprobs(self, prompt, **kwargs):
            native_calls.append(prompt)
            return Future()

    wrapped = backends.BudgetedSampler(Client(), budget)
    prompt = SimpleNamespace(to_ints=lambda: [10, 11, 12])
    with budget.case("active"):
        wrapped.compute_logprobs(prompt, prompt_logprobs_last_n=1).result()
        with pytest.raises(PermissionError, match="not-admitted"):
            wrapped.compute_logprobs(prompt, prompt_logprobs_last_n=1)
    assert len(native_calls) == len(budget.records) == 1
    assert budget.records[0]["status"] == "completed"


def test_sglang_score_stops_remaining_options_when_case_lease_changes(monkeypatch, tmp_path):
    gate = backends.CaseAdmission(tmp_path / "active.json")
    gate.path.write_text(json.dumps({"case_key": "first", "manifest_id": "manifest"}))
    adapter = bridge(tmp_path)
    adapter.budget.admission = gate
    native_calls = []
    def native(url, body, timeout, *, api_key):
        native_calls.append(body)
        gate.path.write_text(json.dumps({"case_key": "next", "manifest_id": "manifest"}))
        ids = body["input_ids"]
        entries = [[None, ids[1], None]] + [[-0.1, token, None] for token in ids[2:]]
        return {"meta_info": {"input_token_logprobs": entries,
                             "prompt_tokens": len(ids), "completion_tokens": 1}}
    monkeypatch.setattr(sglang, "post", native)
    with adapter.budget.case("first"):
        result = adapter.score({"items": [{"messages": [{"role": "user", "content": "Pick."}],
                                           "continuations": ["A", "BC"]}]})["results"][0]
    assert result["error"].startswith("decision-score-failed:")
    assert "not-admitted" in result["error"]
    assert result["model_requests"] == 1
    assert len(native_calls) == len(adapter.budget.records) == 1



def test_upstream_key_file_requires_owner_only_permissions(tmp_path):
    path = tmp_path / "upstream.key"
    secret = "private-test-token-" + "7" * 48
    path.write_text(secret + "\n")
    path.chmod(0o644)
    with pytest.raises(ValueError, match="owner-only"):
        launch.private_api_key(path)
    path.chmod(0o600)
    assert launch.private_api_key(path) == secret
    path.write_text("invalid short token")
    with pytest.raises(ValueError, match="private ASCII token"):
        launch.private_api_key(path)


def test_launcher_redacts_upstream_key_from_child_stdout_and_stderr(capsys):
    secret = "private-test-token-" + "8" * 48
    command = [sys.executable, "-c",
               "import sys; print('api_key=' + sys.argv[1]); print('stderr=' + sys.argv[1], file=sys.stderr)",
               secret]
    assert launch.run_private_server(command, secret) == 0
    captured = capsys.readouterr()
    assert secret not in captured.out + captured.err
    assert captured.out.count("<redacted-upstream-key>") == 2


@pytest.mark.parametrize("unprotected_status", [200, 422])
def test_sglang_bridge_refuses_unprotected_upstream(monkeypatch, unprotected_status):
    import io
    import urllib.error

    def request(req, timeout):
        assert req.get_header("Authorization") is None
        if unprotected_status == 422:
            raise urllib.error.HTTPError(req.full_url, 422, "validation error", {}, io.BytesIO(b"{}"))
        return io.BytesIO(b"{}")

    monkeypatch.setattr(sglang.urllib.request, "urlopen", request)
    with pytest.raises(RuntimeError, match="not authentication protected"):
        sglang.verify_upstream_auth("http://upstream", "private-test-key")


def test_sglang_bridge_checks_raw_routes_and_authenticates_model_info(monkeypatch):
    import io
    import urllib.error
    seen = []

    def request(req, timeout):
        seen.append((req.full_url, req.get_header("Authorization"), req.data))
        if not req.full_url.endswith("/model_info"):
            assert req.get_header("Authorization") is None
            raise urllib.error.HTTPError(req.full_url, 401, "unauthorized", {}, io.BytesIO(b"{}"))
        assert req.get_header("Authorization") == "Bearer private-test-key"
        return io.BytesIO(b'{"model_path":"frozen-model"}')

    monkeypatch.setattr(sglang.urllib.request, "urlopen", request)
    live, denied = sglang.verify_upstream_auth("http://upstream", "private-test-key")
    assert live == {"model_path": "frozen-model"}
    assert denied == {"/generate": 401, "/v1/chat/completions": 401}
    assert [row[0] for row in seen] == [
        "http://upstream/generate", "http://upstream/v1/chat/completions", "http://upstream/model_info"]


def test_sglang_transport_keeps_private_auth_out_of_model_body_and_errors(monkeypatch):
    import io
    import urllib.error
    secret = "private-test-key"

    def request(req, timeout):
        assert req.get_header("Authorization") == "Bearer " + secret
        assert json.loads(req.data) == {"input_ids": [1, 2]}
        raise urllib.error.HTTPError(req.full_url, 503, "failed", {},
                                     io.BytesIO(("unexpected server echo: " + secret).encode()))

    monkeypatch.setattr(sglang.urllib.request, "urlopen", request)
    with pytest.raises(RuntimeError, match="SGLang HTTP 503") as caught:
        sglang.post("http://upstream/generate", {"input_ids": [1, 2]}, 1, api_key=secret)
    assert secret not in str(caught.value)
    assert "<redacted-upstream-key>" in str(caught.value)



def test_sampling_output_clamp_is_atomic_for_concurrent_requests(tmp_path):
    from concurrent.futures import ThreadPoolExecutor
    import threading
    budget = backends.RequestBudget(10, 100, 1, max_case_output_tokens=10,
                                    report_path=tmp_path / "usage.json")
    barrier = threading.Barrier(2)

    def reserve():
        with budget.case("shared"):
            barrier.wait(timeout=5)
            return budget.reserve("sample", 1, 8)

    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = [pool.submit(reserve) for _ in range(2)]
        records = [future.result(timeout=5) for future in futures]
    assert sorted(row["output_token_limit"] for row in records) == [2, 8]
    assert all(row["requested_output_token_limit"] == 8 for row in records)
    assert budget.reserved_tokens == 12
    with budget.case("shared"):
        with pytest.raises(RuntimeError, match="case-output-budget"):
            budget.reserve("sample", 1, 8)
        with pytest.raises(RuntimeError, match="case-output-budget"):
            budget.reserve("score", 1, 1)
    assert len(budget.records) == 2


@pytest.mark.parametrize("global_limit,case_limit,expected", [(14, 100, 4), (100, 16, 6)])
def test_sampling_clamp_respects_reserved_token_limits(global_limit, case_limit, expected):
    budget = backends.RequestBudget(10, global_limit, 1, max_case_tokens=case_limit)
    with budget.case("case"):
        record = budget.reserve("sample", 10, 8)
    assert record["requested_output_token_limit"] == 8
    assert record["output_token_limit"] == expected
    assert budget.reserved_tokens == 10 + expected


def test_tinker_sampling_receives_effective_limit_without_mutating_request(tmp_path):
    budget = backends.RequestBudget(10, 100, 1, max_case_output_tokens=3,
                                    report_path=tmp_path / "usage.json")
    seen = []

    class Future:
        def result(self, timeout=None):
            return SimpleNamespace(sequences=[SimpleNamespace(tokens=[7, 8, 9])])

    class Client:
        def sample(self, prompt, *, num_samples, sampling_params):
            seen.append(sampling_params.max_tokens)
            return Future()

    wrapped = backends.BudgetedSampler(Client(), budget)
    tinker = pytest.importorskip("tinker")
    params = tinker.types.SamplingParams(max_tokens=8, temperature=0.0)
    with budget.case("case"):
        wrapped.sample(SimpleNamespace(to_ints=lambda: [10, 11]),
                       num_samples=1, sampling_params=params).result()
    assert seen == [3]
    assert params.max_tokens == 8
    assert budget.records[0]["requested_output_token_limit"] == 8
    assert budget.records[0]["output_token_limit"] == 3
    assert budget.records[0]["completion_tokens"] == 3


def test_sglang_chat_uses_canonical_tokenization_and_effective_generation_limit(monkeypatch, tmp_path):
    adapter = bridge(tmp_path)
    adapter.budget.max_case_output_tokens = 5
    calls = []
    messages = [{"role": "user", "content": "Question"},
                {"role": "assistant", "content": "Please provide a final answer."}]

    def native(url, body, timeout, *, api_key):
        calls.append((url, body))
        assert api_key == "private-upstream-test-key"
        assert body["messages"] == messages
        if url.endswith("/v1/tokenize"):
            assert adapter.budget.records == []
            return {"tokens": [20, 21, 22, 23], "count": 4}
        assert url.endswith("/v1/chat/completions")
        assert body["max_tokens"] == 5
        return {"usage": {"prompt_tokens": 4, "completion_tokens": 5},
                "choices": [{"finish_reason": "length", "message": {"content": "partial"}}]}

    monkeypatch.setattr(sglang, "post", native)
    result = adapter.chat({"messages": messages, "max_completion_tokens": 8})
    assert result["choices"][0]["finish_reason"] == "length"
    assert len(calls) == 2
    assert len(adapter.budget.records) == 1
    record = adapter.budget.records[0]
    assert record["prompt_tokens"] == record["observed_prompt_tokens"] == 4
    assert record["requested_output_token_limit"] == 8
    assert record["output_token_limit"] == record["completion_tokens"] == 5


def test_sglang_chat_clamps_output_to_context_without_truncating_input(monkeypatch, tmp_path):
    adapter = bridge(tmp_path)
    adapter.context_tokens = 5

    def native(url, body, timeout, *, api_key):
        if url.endswith("/v1/tokenize"):
            return {"tokens": [20, 21, 22, 23], "count": 4}
        assert body["messages"] == [{"role": "user", "content": "Full input"}]
        assert body["max_tokens"] == 1
        return {"usage": {"prompt_tokens": 4, "completion_tokens": 1}}

    monkeypatch.setattr(sglang, "post", native)
    adapter.chat({"messages": [{"role": "user", "content": "Full input"}], "max_tokens": 8})
    assert adapter.budget.records[0]["requested_output_token_limit"] == 8
    assert adapter.budget.records[0]["output_token_limit"] == 1


def test_sglang_chat_keeps_post_dispatch_template_check_and_cost(monkeypatch, tmp_path):
    adapter = bridge(tmp_path)

    def native(url, body, timeout, *, api_key):
        if url.endswith("/v1/tokenize"):
            return {"tokens": [20, 21, 22, 23], "count": 4}
        return {"usage": {"prompt_tokens": 3, "completion_tokens": 1}}

    monkeypatch.setattr(sglang, "post", native)
    with pytest.raises(RuntimeError, match="token-accounting-mismatch"):
        adapter.chat({"messages": [{"role": "user", "content": "Question"}], "max_tokens": 8})
    assert len(adapter.budget.records) == 1
    assert adapter.budget.records[0]["status"] == "completed"
    assert adapter.budget.records[0]["observed_prompt_tokens"] == 3
    assert adapter.budget.records[0]["completion_tokens"] == 1
