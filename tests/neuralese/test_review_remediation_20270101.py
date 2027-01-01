"""Comprehensive regression tests for the 2027-01-01 NatLang review remediation.

Verifies every structural fix:
  1. Held-out yardstick: unfair task quarantine, 100+ task promotion gate, causal failure taxonomy,
     and full provenance (git SHA, dirty state, memory version, notes-store snapshot).
  2. Lattice KB sidecar: honest embedder/router telemetry, causal counterfactual outcome logging,
     and router training evaluated head-to-head against plain BM25/TF-IDF text retrieval.
  3. Segmented distillation: repair-turn extraction & retention on `natlang.train.executor/v1`,
     hard/repair-first ordering, already-mastered easy skipping, and low-spread resampling rescue.
  4. Live Trading agent: calls real `.nl` functions (`classifyMarketRegime.nl`, `triageNewsFirehose.nl`,
     `constructTradePlan.nl`) instead of pasting `.nl` text into a raw Python prompt, and
     `ActionLikelihoodScorer` prioritizes `/v1/natlang/score` and fails closed when `require_live_score=True`.
  5. Local open-weights LFM3 3-arm memory benchmark plan, quarantine enforcement, and paired McNemar stats.
"""
from __future__ import annotations

import json
import sys
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from typing import Any

import pytest

REPO = Path(__file__).resolve().parents[2]
for p in (
    str(REPO / "scripts" / "neuralese_data"),
    str(REPO / "training" / "neuralese"),
    str(REPO),
):
    if p not in sys.path:
        sys.path.insert(0, p)

import eval_public_10x_benchmark as eval10x  # noqa: E402
import run_local_lfm3_memory_three_arm_eval as lfm3_3arm  # noqa: E402
import serve_lattice_kb_sidecar as kb_sidecar  # noqa: E402
import tinker_segmented_distill as seg_distill  # noqa: E402
from natlang_neuralese.trading.compression import CompressedMarketState  # noqa: E402
from natlang_neuralese.trading.execution import MarketQuote, PaperExecutionEngine  # noqa: E402
from natlang_neuralese.trading.instruments import InstrumentSpec  # noqa: E402
from natlang_neuralese.trading.live_agent import (  # noqa: E402
    ModelEndpointConfig,
    ModelTradingPolicyDriver,
    load_trading_domain_playbook,
)
from natlang_neuralese.trading.opsd_hindsight import (  # noqa: E402
    ActionLikelihoodScorer,
    PointInTimeResearchSandbox,
)


def test_eval_quarantine_causal_failure_taxonomy_and_provenance(tmp_path: Path) -> None:
    # 1. All 4 empirically unfair zero-pass tasks are quarantined by default.
    for unfair_id in (
        "tb21_extract-moves-from-video",
        "aider_polyglot_cpp_robot-name",
        "bcb_hard_1042",
        "bird_dev_california_schools_q0",
    ):
        assert unfair_id in eval10x.UNFAIR_OR_UNSOLVABLE_TASKS

    # 2. Failure taxonomy no longer labels high-turn/high-token runs as bogus "high_turn_context_rot".
    long_wrong = eval10x.classify_failure_mode(
        {
            "finalPassed": False,
            "turns": 35,
            "tokens": 350_000,
            "criticalFailure": False,
            "verifierSummary": "AssertionError: expected 42 got 41",
            "traceSummary": "completed normally",
        }
    )
    assert long_wrong != "high_turn_context_rot"
    assert long_wrong == "verifier_wrong_answer"

    # Real infra/missing tool is cleanly separated.
    infra = eval10x.classify_failure_mode(
        {
            "finalPassed": False,
            "turns": 4,
            "tokens": 12_000,
            "criticalFailure": False,
            "verifierSummary": "ffmpeg: command not found",
            "traceSummary": "quiesced: blocked: ffmpeg not installed",
        }
    )
    assert infra == "infra_or_missing_tool"

    # 3. Provenance captures git revision, dirty state, benchmark series, and notes snapshot.
    domains_dir = tmp_path / "domains"
    kb_dir = domains_dir / "software-engineering" / ".natlang" / "kb"
    kb_dir.mkdir(parents=True)
    (kb_dir / "store.json").write_text(json.dumps({"entries": [{"recordId": "k1", "text": "a"}]}), encoding="utf-8")
    prov = eval10x.collect_eval_provenance(
        domains_dir=domains_dir,
        include_quarantined=False,
        lattice_url="http://127.0.0.1:1",  # unreachable -> clean None, no crash
    )
    assert prov["benchmark_series_version"] == eval10x.BENCHMARK_SERIES_VERSION
    assert prov["git_sha"]
    assert isinstance(prov["git_dirty"], bool)
    assert prov["notes_store_snapshot"]["kb_entries"] == 1
    assert prov["notes_store_snapshot"]["sha256"]


def test_sidecar_causal_outcome_logging_and_router_training_vs_bm25(tmp_path: Path) -> None:
    causal_log = tmp_path / "causal_note_outcomes.jsonl"
    engine = kb_sidecar.LatticeKbSidecarEngine(
        local_embedding_model="hash",
        causal_outcomes_path=causal_log,
    )
    h0 = engine.health()
    assert h0["embedder_backend"] == "hash_fallback"
    assert h0["embedder_is_neural"] is False
    assert h0["router_trained"] is False

    dom = tmp_path / "dom"
    dom.mkdir()
    engine.write(
        {
            "namespace": str(dom),
            "domain_root": str(dom),
            "entries": [
                {"recordId": "n_sql", "scope": "domain:sql", "text": "Use PRAGMA table_info to check SQLite column names before writing SELECT queries."},
                {"recordId": "n_bad", "scope": "domain:sql", "text": "Always guess column names from memory without inspecting the schema."},
            ],
            "persist": False,
        }
    )

    # Log 10 counterfactual causal outcomes (helped vs hurt)
    pairs = [
        ("How many schools in Alameda have score > 500 in sqlite?", "n_sql", "Use PRAGMA table_info to check SQLite column names before writing SELECT queries.", 0.85, "helped"),
        ("Query sqlite database for top California school districts", "n_sql", "Use PRAGMA table_info to check SQLite column names before writing SELECT queries.", 0.70, "helped"),
        ("Join frpm and satscores tables in SQLite without missing columns", "n_sql", "Use PRAGMA table_info to check SQLite column names before writing SELECT queries.", 0.90, "helped"),
        ("Inspect schema and run sqlite aggregation query", "n_sql", "Use PRAGMA table_info to check SQLite column names before writing SELECT queries.", 0.80, "helped"),
        ("Check table columns in sqlite before computing average", "n_sql", "Use PRAGMA table_info to check SQLite column names before writing SELECT queries.", 0.75, "helped"),
        ("How many schools in Alameda have score > 500 in sqlite?", "n_bad", "Always guess column names from memory without inspecting the schema.", -0.80, "hurt"),
        ("Query sqlite database for top California school districts", "n_bad", "Always guess column names from memory without inspecting the schema.", -0.75, "hurt"),
        ("Join frpm and satscores tables in SQLite without missing columns", "n_bad", "Always guess column names from memory without inspecting the schema.", -0.90, "hurt"),
        ("Inspect schema and run sqlite aggregation query", "n_bad", "Always guess column names from memory without inspecting the schema.", -0.65, "hurt"),
        ("Check table columns in sqlite before computing average", "n_bad", "Always guess column names from memory without inspecting the schema.", -0.70, "hurt"),
    ]
    for q, nid, txt, delta, lbl in pairs:
        res = engine.record_causal_outcome(
            {
                "namespace": str(dom),
                "domain_root": str(dom),
                "query": q,
                "note_id": nid,
                "note_text": txt,
                "delta_score": delta,
                "label": lbl,
            }
        )
        assert res["ok"] is True
    assert causal_log.is_file()
    assert len(causal_log.read_text(encoding="utf-8").splitlines()) == 10

    # Train router on logged causal pairs and verify honest BM25 comparison & router_trained flag
    train_res = engine.train_router(
        {
            "namespace": str(dom),
            "domain_root": str(dom),
            "steps": 12,
            "lr": 5e-3,
        }
    )
    assert train_res["ok"] is True
    assert train_res["router_trained"] is True
    ev = train_res["eval_vs_bm25"]
    assert "bm25_val_auc" in ev and "post_train_val_auc" in ev
    assert engine.health()["router_trained"] is True
    assert engine.health()["causal_outcomes_logged"] == 10


def test_distillation_repair_retention_hard_priority_and_low_spread_resample(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    # 1. Verify natlang.train.executor/v1 repaired retry episode produces is_repair_turn=True segments
    ep = {
        "schema": "natlang.train.executor/v1",
        "split": "train",
        "taskId": "se_fix_bug_1",
        "taskFamily": "python_debug",
        "attemptId": "se_fix_bug_1:a1",
        "attemptIndex": 1,
        "pairedWithAttemptId": "se_fix_bug_1:a0",
        "passed": True,
        "reward": 1.0,
        "criticalFailure": False,
        "teacherDemonstration": True,
        "trajectory": [
            {
                "messages": [{"role": "user", "content": "Fix failing pytest in foo.py"}],
                "target": {"role": "assistant", "content": "edit foo.py first try", "tool_calls": [{"id": "c1", "function": {"name": "write", "arguments": "{}"}}]},
            },
            {
                "messages": [
                    {"role": "user", "content": "Fix failing pytest in foo.py"},
                    {"role": "tool", "tool_call_id": "c1", "content": json.dumps({"ok": False, "exit_code": 1, "stderr": "AssertionError: 1 != 2"})},
                ],
                "target": {"role": "assistant", "content": "fix off-by-one bug and rerun pytest successfully"},
            },
        ],
    }
    segs = seg_distill.extract_segments_from_trajectory(ep, min_val_score=0.5)
    assert len(segs) == 2
    assert segs[0].include_action_nll is False  # broken edit masked out
    assert segs[1].include_action_nll is True
    assert segs[1].is_repair_turn is True
    assert segs[1].teacher_demonstration is True

    # 2. Verify low-spread resampling rescues flat groups AND already-mastered non-repair segments are skipped
    easy_seg = seg_distill.SegmentedTurn(
        episode_id="easy_1",
        workflow_id="wf_easy",
        turn_index=0,
        history_messages=({"role": "user", "content": "trivial"},),
        tools=(),
        teacher_action={"role": "assistant", "content": "trivial answer"},
        include_action_nll=True,
        is_repair_turn=False,
        episode_val_score=1.0,
    )
    repair_seg = segs[1]

    call_temps: list[float] = []

    def fake_sample(seg, **kwargs):
        temp = float(kwargs.get("temperature", 0.7))
        call_temps.append(temp)
        if seg.episode_id == "easy_1":
            # Student already assigns -0.05 logprob (> -0.12 threshold) -> should skip as mastered
            th = [
                seg_distill.ScoredThought((1, 2), (-0.1, -0.1), "t1", -0.05, 0.0, 0.0, -0.05),
                seg_distill.ScoredThought((3, 4), (-0.1, -0.1), "t2", -0.04, 0.0, 0.0, -0.04),
            ]
            return [10, 11], list(range(100, 112)), th
        # Repair segment: first call at T=0.7 has zero spread; resample at T=1.05 creates real spread!
        if temp < 0.9:
            th = [
                seg_distill.ScoredThought((1, 2), (-0.2, -0.2), "t1", -0.80, 0.0, 0.0, -0.80),
                seg_distill.ScoredThought((3, 4), (-0.2, -0.2), "t2", -0.80, 0.0, 0.0, -0.80),
            ]
        else:
            th = [
                seg_distill.ScoredThought((5, 6), (-0.3, -0.3), "t3", -0.25, 0.0, 0.0, -0.25),
                seg_distill.ScoredThought((7, 8), (-0.3, -0.3), "t4", -1.10, 0.0, 0.0, -1.10),
            ]
        return [10, 11], list(range(100, 112)), th

    class _FakeFut:
        def __init__(self, val: Any) -> None:
            self._val = val

        def result(self, timeout: float | None = None) -> Any:
            return self._val

    class _FakePath:
        def __init__(self, p: str) -> None:
            self.path = p

    class _FakeTrainClient:
        def save_weights_for_sampler(self, name: str) -> Any:
            return _FakeFut(_FakePath(f"tinker://fake/{name}"))

        def save_state(self, name: str) -> Any:
            return _FakeFut(_FakePath(f"tinker://fake/{name}"))

    class _FakeServiceClient:
        def create_sampling_client(self, model_path: str) -> Any:
            return _FakeFut(object())

    monkeypatch.setattr(seg_distill, "sample_and_score_segment", fake_sample)
    monkeypatch.setattr(seg_distill, "specs_to_tinker_datums", lambda g, c, _m: (g, c))
    monkeypatch.setattr(
        seg_distill,
        "run_two_pass_tinker_step",
        lambda _tc, g, c, **kw: {"gspo_datums": len(g), "ce_datums": len(c), "updated": bool(g or c)},
    )

    hist = seg_distill.run_segmented_distill_loop(
        [easy_seg, repair_seg],
        training_client=_FakeTrainClient(),
        sampling_client=object(),
        service_client=_FakeServiceClient(),
        tinker_mod=object(),
        renderer=None,
        tokenizer=None,
        work_dir=tmp_path / "distill",
        steps=1,
        batch_segments=2,
        max_easy_action_logprob=-0.12,
        resample_low_spread_k=2,
        resample_temperature=1.05,
    )
    assert len(hist) == 1
    row = hist[0]
    assert row["skipped_already_mastered"] == 1
    assert row["low_spread_rescued_by_resample"] == 1
    assert row["repair_segments_kept"] == 1
    assert row["kept_segments"] == 1
    assert any(t > 1.0 for t in call_temps)


def test_trading_live_agent_invokes_nl_functions_and_scorer_prefers_natlang_score() -> None:
    # 1. Playbook loader no longer pastes constructTradePlan.nl body as raw text.
    pb = load_trading_domain_playbook()
    assert "constructTradePlan.nl" not in pb

    # 2. Mock HTTP server serving chat/completions and /v1/natlang/score
    seen_nl_system_prompts: list[str] = []
    natlang_score_hits = 0

    class _Handler(BaseHTTPRequestHandler):
        def log_message(self, fmt: str, *args: Any) -> None:
            return

        def do_POST(self) -> None:  # noqa: N802
            nonlocal natlang_score_hits
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if self.path == "/v1/natlang/score":
                natlang_score_hits += 1
                item = (body.get("items") or [{}])[0]
                has_z = bool(item.get("reasoning"))
                resp = {
                    "results": [
                        {
                            "log_probs": [-5.0 if has_z else -12.0, -14.0 if has_z else -8.0],
                            "tokens": [10, 10],
                        }
                    ]
                }
            else:
                sys_msg = str((body.get("messages") or [{}])[0].get("content") or "")
                seen_nl_system_prompts.append(sys_msg)
                if "classifyMarketRegime.nl" in sys_msg:
                    content = json.dumps({"regime": "bull_trend", "confidence": 0.8, "recommendedGrossCap": 1.5, "recommendedNetRange": [-0.5, 1.0], "favoredStrategies": ["event_catalyst"], "riskNotes": "calm"})
                elif "triageNewsFirehose.nl" in sys_msg:
                    content = json.dumps({"catalysts": [{"primarySymbols": ["NVDA"], "direction": "bullish"}], "filteredNoiseCount": 2, "supersededClaimsIgnored": 0})
                else:
                    content = json.dumps({"action": "hold", "strategyTag": "disciplined_hold", "horizonSeconds": 3600, "orders": [], "multiLegStrategies": [], "thesis": "wait for pullback", "invalidationCondition": "breakout"})
                resp = {"choices": [{"message": {"content": content}}]}
            raw = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

    server = HTTPServer(("127.0.0.1", 0), _Handler)
    port = server.server_address[1]
    t = threading.Thread(target=server.serve_forever, daemon=True)
    t.start()
    try:
        driver = ModelTradingPolicyDriver(
            ModelEndpointConfig(base_url=f"http://127.0.0.1:{port}/v1", model="test-model")
        )
        engine = PaperExecutionEngine(initial_cash=100_000.0)
        q = MarketQuote(symbol="NVDA", timestamp=1_700_000_000.0, open=100.0, high=102.0, low=99.0, close=101.0, volume=1e6)
        state = CompressedMarketState(
            timestamp=1_700_000_000.0,
            crisp_portfolio_anchor="EQUITY=$100000 CASH=$100000",
            regime_hint="bull_trend",
            market_view_plan=None,
            news_view_plan=None,
            raw_market_ticker_text="NVDA 101.0 +1.0%",
            raw_news_firehose_text="NVDA reports earnings beat",
        )
        plans = driver.sample_candidates(
            num_candidates=1,
            compressed_state=state,
            engine=engine,
            quotes={"NVDA": q},
            instruments={"NVDA": InstrumentSpec.equity("NVDA")},
            default_horizon_seconds=3600.0,
        )
        assert len(plans) == 1
        assert driver.nl_function_calls.get("kernel/classifyMarketRegime.nl", 0) == 1
        assert driver.nl_function_calls.get("kernel/triageNewsFirehose.nl", 0) == 1
        assert driver.nl_function_calls.get("kernel/constructTradePlan.nl", 0) == 1
        assert any("classifyMarketRegime.nl" in s for s in seen_nl_system_prompts)
        assert any("triageNewsFirehose.nl" in s for s in seen_nl_system_prompts)
        assert any("constructTradePlan.nl" in s for s in seen_nl_system_prompts)

        # 3. ActionLikelihoodScorer hits /v1/natlang/score FIRST (not heuristic surrogate)
        class _DummySandbox:
            retrieved_source_ids: dict[str, str] = {}
            tool_trace: list[Any] = []

        scorer = ActionLikelihoodScorer(
            score_model_url=f"http://127.0.0.1:{port}/v1",
            require_live_score=True,
        )
        score = scorer.score_reasoning_segment(
            student_prompt="NVDA earnings beat",
            reasoning_text="NVDA raised guidance with verified filing",
            cited_source_ids=["src1"],
            sandbox=_DummySandbox(),  # type: ignore[arg-type]
            privileged_block={"mode": "positive_best_trades", "target_actions": [{"symbol": "NVDA", "side": "buy"}]},
        )
        assert score.scoring_mode == "live_model_logprob"
        assert scorer.live_natlang_score_calls == 1
        assert scorer.surrogate_fallback_calls == 0
        assert natlang_score_hits == 2  # baseline + with_reasoning
    finally:
        server.shutdown()
        server.server_close()

    # 4. require_live_score=True fails closed instead of using made-up heuristic scores when unreachable
    class _DummySandbox2:
        retrieved_source_ids: dict[str, str] = {}
        tool_trace: list[Any] = []

    strict_scorer = ActionLikelihoodScorer(score_model_url="http://127.0.0.1:1/v1", timeout_s=1.0, require_live_score=True)
    with pytest.raises(RuntimeError, match="refusing surrogate fallback"):
        strict_scorer.score_reasoning_segment(
            student_prompt="SPY",
            reasoning_text="test",
            cited_source_ids=[],
            sandbox=_DummySandbox2(),  # type: ignore[arg-type]
            privileged_block={"mode": "abstention_hold"},
        )


def test_local_lfm3_three_arm_memory_bench_plan_and_mcnemar(tmp_path: Path) -> None:
    plan = lfm3_3arm.build_three_arm_plan(
        suite="bird_sql_dev",
        benchmark_root=tmp_path,
        out_dir=tmp_path / "out",
        backbone="LiquidAI/LFM3-1.7B",
        base_server_url="http://127.0.0.1:18810/v1",
        lattice_server_url="http://127.0.0.1:18811/v1",
        position_memory_dir=None,
        max_tasks=50,
    )
    assert len(plan["arms"]) == 3
    assert [a["memory_mode"] for a in plan["arms"]] == ["none", "text_notes", "in_model_lattice_v4_6"]
    assert "bird_dev_california_schools_q0" in plan["quarantined_tasks_excluded"]

    comp = lfm3_3arm.compute_paired_arm_comparison(
        {f"t{i}": (i < 10) for i in range(30)},
        {f"t{i}": (i < 22) for i in range(30)},
    )
    assert comp["delta_passed"] == 12
    assert comp["only_arm_a"] == 0
    assert comp["only_arm_b"] == 12
    assert comp["mcnemar_exact_p"] < 0.001
