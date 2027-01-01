"""Regression tests for bugs surfaced during multi-hour NatLang Evolve trading & live-paper runs."""
from __future__ import annotations

import json
import sys
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[1]
for extra in (REPO_ROOT / "training" / "neuralese", REPO_ROOT / "scripts" / "neuralese_data", REPO_ROOT):
    if str(extra) not in sys.path:
        sys.path.insert(0, str(extra))

from natlang_neuralese.trading import (
    ActionLikelihoodScorer,
    CandidateTradePlan,
    InstrumentSpec,
    MarketFirehoseCompressor,
    MarketQuote,
    ModelEndpointConfig,
    ModelTradingPolicyDriver,
    NewsEvent,
    Order,
    OrderSide,
    OrderType,
    PaperExecutionEngine,
    PendingHorizonLedger,
    PointInTimeCatalog,
    PointInTimeResearchSandbox,
    ReplayFrame,
    ShadowPortfolioGroupManager,
    TradingLiveDaemon,
    compute_portfolio_metrics,
    convert_opsd_episode_to_execution_sft_row,
    infer_instrument_spec,
    report_delayed_outcomes_to_lattice,
)
from tinker_segmented_distill import extract_segments_from_trajectory, segment_key


def test_flat_hold_sortino_is_zero_not_negative_138() -> None:
    eq = [100_000.0] * 48
    bm = [720.91] * 48
    m = compute_portfolio_metrics(eq, bm, periods_per_year=19_063.5)
    assert m.sharpe == 0.0
    assert m.sortino == 0.0
    assert m.total_return == 0.0


def test_shadow_group_unanchored_benchmark_and_incremental_costs(tmp_path: Path) -> None:
    eng = PaperExecutionEngine(initial_cash=100_000.0, portfolio_id="primary")
    eng.register_instrument(InstrumentSpec.crypto_perp("ETH-PERP"))
    eng.register_instrument(InstrumentSpec.equity("SPY"))

    # Tick 0: only 24/7 ETH-PERP is quoted (SPY has not printed yet); execute a primary trade that incurs costs
    t0 = 1_798_760_000.0
    eng.on_market_update({"ETH-PERP": MarketQuote("ETH-PERP", t0, 1600.0, 1600.0, 1600.0, 1600.0, 500.0, 1599.5, 1600.5)})
    eng.submit_order(Order(symbol="ETH-PERP", side=OrderSide.BUY, qty=2.0, order_type=OrderType.MARKET))
    assert eng.total_commissions + eng.total_slippage > 0.0

    # Open a shadow group BEFORE SPY has any quote (used to fabricate bm_start=100.0 -> +932% fake benchmark!)
    ledger = PendingHorizonLedger(tmp_path / "pending.jsonl")
    shadows = ShadowPortfolioGroupManager(ledger=ledger, benchmark_symbol="SPY")
    _, decs = shadows.open_shadow_group(
        base_engine=eng,
        candidates=[CandidateTradePlan(horizon_seconds=3600.0, strategy_tag="flat_hold", is_hold=True)],
        policy_version=1,
        regime_tag="live",
        include_hold_anchor=False,
    )
    assert len(decs) == 1
    assert decs[0].benchmark_anchored is False
    assert decs[0].benchmark_start_price == 0.0
    assert decs[0].start_total_costs > 0.0

    # Tick 1 (horizon matures): SPY finally arrives at anonymized price $1,032.59
    t1 = t0 + 3600.0
    settled = shadows.on_market_step(
        {
            "ETH-PERP": MarketQuote("ETH-PERP", t1, 1600.0, 1600.0, 1600.0, 1600.0, 500.0, 1599.5, 1600.5),
            "SPY": MarketQuote("SPY", t1, 1032.59, 1032.59, 1032.59, 1032.59, 10000.0, 1032.5, 1032.68),
        }
    )
    assert len(settled) == 1
    sr = settled[0].settlement_result
    assert sr is not None
    # No fabricated +932% benchmark return!
    assert abs(sr["metrics"]["benchmark_return"]) < 1e-9
    # No lifetime historical cost leaked onto this flat hold!
    assert sr["horizon_costs_usd"] == 0.0
    assert sr["cost_drag_ratio"] == 0.0
    assert sr["metrics"]["sortino"] == 0.0


def test_model_driver_rl_capture_horizon_clamping_and_gibberish_retry() -> None:
    calls: list[dict[str, Any]] = []

    class _MockHandler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            calls.append(body)
            # First call simulates multilingual token degeneration; retry returns clean JSON echoing 14400s
            if len(calls) == 1:
                content = "The user wants我ableপ্রিம்பRFAAB gibberish without braces"
            else:
                content = json.dumps(
                    {
                        "action": "trade",
                        "strategyTag": "swing_momentum",
                        "horizonSeconds": 14400,
                        "orders": [
                            {
                                "symbol": "SPY",
                                "side": "buy",
                                "targetWeightDelta": 0.10,
                                "orderType": "market",
                            }
                        ],
                        "multiLegStrategies": [],
                        "thesis": "Strong trend",
                        "invalidationCondition": "Trend break",
                    }
                )
            resp = {
                "id": "chatcmpl-test",
                "choices": [{"index": 0, "message": {"role": "assistant", "content": content}, "finish_reason": "stop"}],
                "x_natlang_rl_capture": {
                    "prompt_ids": [1, 2, 3, 4],
                    "completion_ids": [10, 11, 12],
                    "sampling_logprobs": [-0.1, -0.2, -0.3],
                },
            }
            raw = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: Any) -> None:
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _MockHandler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        port = srv.server_address[1]
        driver = ModelTradingPolicyDriver(
            ModelEndpointConfig(base_url=f"http://127.0.0.1:{port}/v1", model="test-model", temperature=0.3)
        )
        eng = PaperExecutionEngine(initial_cash=100_000.0)
        insts = {"SPY": infer_instrument_spec("SPY")}
        q = {"SPY": MarketQuote("SPY", 1_700_000_000.0, 500.0, 501.0, 499.0, 500.0, 1e6, 499.9, 500.1)}
        eng.register_instrument(insts["SPY"])
        eng.on_market_update(q)
        comp = MarketFirehoseCompressor()
        state = comp.compress_decision_state(
            frame=ReplayFrame(0, 1_700_000_000.0, q, (), "SPY", "bull"),
            engine=eng,
            instruments=insts,
        )
        # 5-day swing horizon (432,000s) with strict_horizon=True must NOT collapse to 14400s!
        plans = driver.sample_candidates(
            num_candidates=1,
            compressed_state=state,
            engine=eng,
            quotes=q,
            instruments=insts,
            default_horizon_seconds=432_000.0,
            strict_horizon=True,
        )
        assert len(calls) == 2  # 1 gibberish + 1 clean low-temp retry
        assert calls[0].get("x_natlang_rl_capture") is True
        assert plans[0].is_hold is False
        assert plans[0].horizon_seconds == 432_000.0
        assert plans[0].sampling_logprobs == [-0.1, -0.2, -0.3]
        assert plans[0].trajectory[0]["rl_capture"]["prompt_ids"] == [1, 2, 3, 4]
        assert plans[0].trajectory[0]["rl_capture"]["completion_ids"] == [10, 11, 12]
        assert driver.parse_failures == 0
    finally:
        srv.shutdown()
        srv.server_close()


def test_action_likelihood_scorer_uses_natlang_score_when_completions_missing(tmp_path: Path) -> None:
    seen_paths: list[str] = []

    class _ScoreHandler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            seen_paths.append(self.path)
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if self.path.endswith("/completions"):
                self.send_response(404)
                self.end_headers()
                return
            if self.path.endswith("/v1/natlang/score"):
                item = body["items"][0]
                has_z = bool(item.get("reasoning"))
                # Higher target logprob when pre-entry reasoning z is provided
                lps = [-2.0, -8.0] if has_z else [-6.0, -4.0]
                resp = {"results": [{"log_probs": lps, "tokens": [10, 10]}]}
                raw = json.dumps(resp).encode("utf-8")
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                self.wfile.write(raw)
                return
            self.send_response(404)
            self.end_headers()

        def log_message(self, format: str, *args: Any) -> None:
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _ScoreHandler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        port = srv.server_address[1]
        scorer = ActionLikelihoodScorer(score_model_url=f"http://127.0.0.1:{port}/v1", model_name="tinker-test")
        priv = {
            "mode": "positive_best_trades",
            "target_actions": [{"symbol": "NVDA", "side": "buy", "target_weight": 0.10}],
            "verified_pre_entry_source_ids": ["sec_nvda_8k"],
        }
        sandbox = PointInTimeResearchSandbox(
            catalog=PointInTimeCatalog(tmp_path / "pit.sqlite"),
            t_entry=1_700_000_000.0,
        )
        res = scorer.score_reasoning_segment(
            student_prompt="TICKER NVDA",
            reasoning_text="NVDA 8-K beat guidance.",
            cited_source_ids=["sec_nvda_8k"],
            sandbox=sandbox,
            privileged_block=priv,
        )
        assert res.scoring_mode == "live_model_logprob"
        assert res.likelihood_lift_nats > 0.3
        assert res.contrast_margin_nats > 0.5
        assert any(p.endswith("/v1/natlang/score") for p in seen_paths)
    finally:
        srv.shutdown()
        srv.server_close()


def test_tinker_segmented_distill_preserves_unique_trading_ids_and_opsd_exec_sft() -> None:
    # 1. Stage-10-style rows carrying task_id + source (no episode_id) must NOT collapse onto 'ep#t0'
    stage10_rows = [
        {
            "task_id": f"trading_stage10_replay_v2_swing5d_{i:04d}",
            "source": "replay_v2_swing5d",
            "reward": 0.05 + 0.01 * i,
            "passed": True,
            "messages": [
                {"role": "system", "content": "sys"},
                {"role": "user", "content": f"state {i}"},
                {"role": "assistant", "content": '{"action":"hold","orders":[]}'},
            ],
        }
        for i in range(6)
    ]
    # 2. Completely id-less SFT rows (like stage9) must ALSO hash to unique keys
    idless_rows = [
        {
            "source": "exact_exec_verified",
            "reward": 0.12,
            "passed": True,
            "messages": [
                {"role": "system", "content": "sys"},
                {"role": "user", "content": f"unique prompt {i}"},
                {"role": "assistant", "content": '{"action":"hold","orders":[]}'},
            ],
        }
        for i in range(4)
    ]
    # 3. OPSD execution-schema SFT row
    exec_row = convert_opsd_episode_to_execution_sft_row(
        {
            "episode_id": "opsd_2025-01-10_abcd",
            "opsd_mode": "positive_best_trades",
            "student_view": {"prompt": "PORTFOLIO_ANCHOR ts=1736500000"},
            "teacher_view": {
                "reasoning": "Pre-entry 8-K shows strong datacenter backlog.",
                "cited_source_ids": ["sec_8k_1"],
                "proposed_actions": [{"symbol": "NVDA", "side": "buy", "target_weight": 0.10}],
                "verification": {"reward": 0.92},
            },
        },
        horizon_seconds=86400.0,
    )
    assert exec_row["schema"] == "natlang.trading.opsd-execution-sft/1"
    asst_json = json.loads(exec_row["messages"][-1]["content"])
    assert asst_json["action"] == "trade"
    assert asst_json["orders"][0]["symbol"] == "NVDA"
    assert asst_json["horizonSeconds"] == 86400

    all_segs = []
    for row in [*stage10_rows, *idless_rows, exec_row]:
        all_segs.extend(extract_segments_from_trajectory(row))
    keys = [segment_key(s) for s in all_segs]
    assert len(all_segs) == 11
    assert len(set(keys)) == 11  # Zero silent collisions!
    assert "ep#t0" not in keys


def test_lattice_sidecar_pit_scopes_as_of_ts_and_outcome_feedback(tmp_path: Path) -> None:
    import pytest

    try:
        from serve_lattice_kb_sidecar import (
            LatticeKbSidecarEngine,
            start_sidecar_server,
        )
    except (ImportError, OSError) as exc:  # pragma: no cover - venv-trading without torch
        pytest.skip(f"Lattice sidecar requires torch/neuralese env: {exc}")

    eng = LatticeKbSidecarEngine(max_banks=4, max_ephemeral_banks=2)
    httpd, _thread, url = start_sidecar_server(host="127.0.0.1", port=0, engine=eng)
    try:
        comp = MarketFirehoseCompressor(lattice_sidecar_url=url, namespace="trading-firehose-test")
        ev_past = NewsEvent(
            event_id="ev_nvda_past",
            timestamp=1_700_000_000.0,
            source="sec_edgar",
            headline="NVDA 8-K raises datacenter revenue guidance by 15%",
            body="Official SEC filing confirming strong hyperscaler orders.",
            symbols=("NVDA",),
            category="sec_filing",
            importance=0.95,
        )
        ev_future = NewsEvent(
            event_id="ev_nvda_future",
            timestamp=1_700_050_000.0,
            source="sec_edgar",
            headline="NVDA future release that must not leak before its timestamp",
            body="Future event.",
            symbols=("NVDA",),
            category="sec_filing",
            importance=0.95,
        )
        w1 = comp.sync_news_to_lattice_sidecar([ev_past], pit_scope="pit:1700000000")
        w2 = comp.sync_news_to_lattice_sidecar([ev_future], pit_scope="pit:1700050000")
        assert w1.get("ok") is True and w1.get("written") == 1
        assert w2.get("ok") is True and w2.get("written") == 1

        # Strict PIT query at 1_700_000_100 must return ev_past and NEVER ev_future
        hits = comp.query_lattice_sidecar(
            query="NVDA datacenter guidance SEC filing",
            allowed_scopes=["pit:1700000000", "pit:1700050000"],
            as_of_ts=1_700_000_100.0,
            top_k=5,
        )
        hit_ids = [h["recordId"] for h in hits]
        assert "ev_nvda_past" in hit_ids
        assert "ev_nvda_future" not in hit_ids

        # Delayed outcome feedback must update uses & observedLift in the sidecar
        daemon = TradingLiveDaemon(
            work_dir=tmp_path / "daemon",
            benchmark_symbol="SPY",
            initial_cash=100_000.0,
            lattice_sidecar_url=url,
        )
        # Create a settled decision referencing ev_nvda_past
        ledger = daemon.ledger
        from natlang_neuralese.trading.horizon_ledger import PendingHorizonDecision

        dec = PendingHorizonDecision(
            decision_id="dec_kb_1",
            shadow_group_id="grp_1",
            candidate_index=0,
            is_anchor_hold=False,
            decision_ts=1_700_000_000.0,
            horizon_seconds=3600.0,
            settle_ts=1_700_003_600.0,
            horizon_bucket="intraday_1h",
            policy_version=1,
            regime_tag="live",
            retrieved_kb_ids=["ev_nvda_past"],
            settled=True,
            settled_ts=1_700_003_600.0,
            settlement_result={"reward": 0.42, "passed": True},
        )
        ledger.register(dec)
        res = report_delayed_outcomes_to_lattice([dec], lattice_sidecar_url=url, namespace="trading-firehose-test")
        assert res["posted"] == 1
        assert res["updated_entries"] == 1
        bank = eng._banks["trading-firehose-test"]
        assert bank.entries["ev_nvda_past"]["uses"] == 1
        assert bank.entries["ev_nvda_past"]["observedLift"] == 0.42
    finally:
        httpd.shutdown()
        httpd.server_close()
