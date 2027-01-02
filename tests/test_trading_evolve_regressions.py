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


def test_natlang_pipeline_passes_market_quant_signals_to_triage_and_construct_plan() -> None:
    captured_inputs: dict[str, dict[str, Any]] = {}

    class _Handler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            msgs = body.get("messages") or []
            sys_msg = str(msgs[0].get("content") or "") if msgs else ""
            user_obj = json.loads(str(msgs[1].get("content") or "{}")) if len(msgs) > 1 else {}
            if "classifyMarketRegime.nl" in sys_msg:
                captured_inputs["regime"] = user_obj
                content = json.dumps({"regime": "bull_trend", "confidence": 0.85, "recommendedGrossCap": 1.5, "recommendedNetRange": [-0.3, 1.0], "favoredStrategies": ["pairs_spread"], "riskNotes": "normal"})
            elif "triageNewsFirehose.nl" in sys_msg:
                captured_inputs["triage"] = user_obj
                content = json.dumps({"catalysts": [], "filteredNoiseCount": 1, "supersededClaimsIgnored": 0})
            else:
                captured_inputs["plan"] = user_obj
                content = json.dumps({
                    "action": "trade",
                    "strategyTag": "pairs_spread",
                    "horizonSeconds": 3600,
                    "orders": [],
                    "multiLegStrategies": [{"strategyType": "pairs_spread", "symbols": ["NVDA", "AMD"], "ratios": [1, -1], "rationale": "RS divergence"}],
                    "expectedNetAlphaBps": 65.0,
                    "thesis": "Long NVDA / short AMD based on QUANT_SIGNALS",
                    "invalidationCondition": "Spread widens past 3.5z",
                })
            raw = json.dumps({"choices": [{"message": {"role": "assistant", "content": content}}]}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: Any) -> None:
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _Handler)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    try:
        port = srv.server_address[1]
        driver = ModelTradingPolicyDriver(
            ModelEndpointConfig(base_url=f"http://127.0.0.1:{port}/v1", model="test-model", temperature=0.2)
        )
        eng = PaperExecutionEngine(initial_cash=100_000.0)
        insts = {
            "SPY": infer_instrument_spec("SPY", sector="macro_etf"),
            "NVDA": infer_instrument_spec("NVDA", sector="tech"),
            "AMD": infer_instrument_spec("AMD", sector="tech"),
        }
        for sp in insts.values():
            eng.register_instrument(sp)
        comp = MarketFirehoseCompressor()
        t0 = 1_735_689_600.0
        last_frame = None
        for step in range(18):
            ts = t0 + step * 3600.0
            spy_px = 500.0 * (1.0 + 0.001 * step)
            nvda_px = 120.0 * (1.0 + 0.004 * step)
            amd_px = 150.0 * (1.0 - 0.002 * step)
            qs = {
                "SPY": MarketQuote("SPY", ts, spy_px, spy_px * 1.005, spy_px * 0.995, spy_px, 1_000_000.0),
                "NVDA": MarketQuote("NVDA", ts, nvda_px, nvda_px * 1.01, nvda_px * 0.99, nvda_px, 800_000.0),
                "AMD": MarketQuote("AMD", ts, amd_px, amd_px * 1.01, amd_px * 0.99, amd_px, 600_000.0),
            }
            evs = (NewsEvent(f"ev_{step}", ts, "wire", "Tech sector flow update", "Routine commentary", ("NVDA",)),) if step == 17 else ()
            eng.on_market_update(qs)
            last_frame = ReplayFrame(step, ts, qs, evs, "SPY", "bull_trend")
            cstate = comp.compress_decision_state(frame=last_frame, engine=eng, instruments=insts)

        assert last_frame is not None
        plans = driver.sample_candidates(
            num_candidates=1,
            compressed_state=cstate,
            engine=eng,
            quotes=last_frame.quotes,
            instruments=insts,
            default_horizon_seconds=3600.0,
        )
        # Even when classifyMarketRegime and triageNewsFirehose both succeed with empty catalysts,
        # constructTradePlan.nl MUST still receive the full compressedMarketSummary + QUANT_SIGNALS!
        assert "compressedMarketSummary" in captured_inputs["triage"]
        assert "compressedMarketSummary" in captured_inputs["plan"]
        assert "QUANT_SIGNALS" in captured_inputs["plan"]["compressedMarketSummary"]
        assert "NVDA|" in captured_inputs["plan"]["compressedMarketSummary"]
        assert "latticeRecallHits" in captured_inputs["plan"]
        assert plans[0].is_hold is False
        assert len(plans[0].strategies) == 1
    finally:
        srv.shutdown()
        srv.server_close()


def test_exposure_adjusted_alpha_reward_anti_hack_and_stale_quote_sizing_guards() -> None:
    from natlang_neuralese.trading.horizon_ledger import score_trading_horizon_outcome

    # 1. Profitable market-neutral pairs spread in a +1.5% bull market beats HOLD decisively!
    pairs_win = score_trading_horizon_outcome(
        portfolio_return=0.0035,
        benchmark_return=0.015,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.001,
        cost_drag_ratio=0.0002,
        net_exposure=0.0,
        gross_exposure=0.20,
    )
    hold_bull = score_trading_horizon_outcome(
        portfolio_return=0.0,
        benchmark_return=0.015,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.0,
        cost_drag_ratio=0.0,
        is_hold_action=True,
    )
    assert pairs_win["passed"] is True
    assert pairs_win["reward"] > 0.35
    assert pairs_win["reward"] > hold_bull["reward"]

    # 2. Risk-sized 20% single-name winner (+0.90% portfolio = +4.5% stock return vs +1.46% SPY) wins!
    single_win = score_trading_horizon_outcome(
        portfolio_return=0.0090,
        benchmark_return=0.0146,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.002,
        cost_drag_ratio=0.0002,
        net_exposure=0.20,
        gross_exposure=0.20,
    )
    assert single_win["passed"] is True
    assert single_win["reward"] > 0.60

    # 3. Passive beta (long 20% SPY or 100% SPY in bull market) STILL scores <= 0 (unhackable!)
    passive_20 = score_trading_horizon_outcome(
        portfolio_return=0.0029,
        benchmark_return=0.015,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.001,
        cost_drag_ratio=0.0001,
        net_exposure=0.20,
        gross_exposure=0.20,
    )
    assert passive_20["passed"] is False
    assert passive_20["reward"] <= 0.0

    # 4. Money-losing short in bull market STILL scores < 0 (unhackable!)
    losing_short = score_trading_horizon_outcome(
        portfolio_return=-0.0010,
        benchmark_return=0.020,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.002,
        cost_drag_ratio=0.0002,
        net_exposure=-0.10,
        gross_exposure=0.10,
    )
    assert losing_short["passed"] is False
    assert losing_short["reward"] < 0.0

    # 5. Stale/closed-market quote guard + thin-bar liquidity cap + NatLang OPSD contract parity
    eng = PaperExecutionEngine(initial_cash=100_000.0)
    insts = {
        "SPY": infer_instrument_spec("SPY"),
        "BTC-PERP": infer_instrument_spec("BTC-PERP"),
        "THIN": infer_instrument_spec("THIN"),
    }
    for sp in insts.values():
        eng.register_instrument(sp)
    now_ts = 1_798_888_000.0
    quotes = {
        "SPY": MarketQuote("SPY", now_ts - 86400.0, 500.0, 501.0, 499.0, 500.0, 1_000_000.0),  # weekend stale!
        "BTC-PERP": MarketQuote("BTC-PERP", now_ts, 50_000.0, 50_100.0, 49_900.0, 50_000.0, 500.0),
        "THIN": MarketQuote("THIN", now_ts, 10.0, 10.1, 9.9, 10.0, 500.0),  # 9% cap = 45 shares
    }
    eng.on_market_update(quotes)
    driver = ModelTradingPolicyDriver(ModelEndpointConfig(base_url="http://127.0.0.1:9/v1"))
    parsed = {
        "action": "trade",
        "strategyTag": "weekend_test",
        "horizonSeconds": 3600,
        "orders": [
            {"symbol": "SPY", "side": "buy", "targetWeightDelta": 0.10, "orderType": "market"},
            {"symbol": "BTC-PERP", "side": "buy", "targetWeightDelta": 0.35, "orderType": "market"},  # clamped to <=20%
            {"symbol": "THIN", "side": "buy", "targetWeightDelta": 0.15, "orderType": "market"},  # capped by bar volume
        ],
    }
    plan = driver._parse_plan_json(
        parsed=parsed,
        engine=eng,
        quotes=quotes,
        instruments=insts,
        default_horizon_seconds=3600.0,
        reject_stale_quotes=True,
    )
    syms = {o.symbol: o.qty for o in plan.orders}
    assert "SPY" not in syms  # stale weekend equity rejected!
    assert "BTC-PERP" in syms and syms["BTC-PERP"] * 50_000.0 <= 20_000.0
    assert "THIN" in syms and syms["THIN"] <= 45.0

    # 6. OPSD execution SFT supports exact NatLang constructTradePlan.nl contract
    nl_row = convert_opsd_episode_to_execution_sft_row(
        {
            "episode_id": "opsd_nl_1",
            "opsd_mode": "positive_best_trades",
            "student_view": {"prompt": "PORTFOLIO_ANCHOR ts=1\nMARKET_BREADTH adv=5\nNVDA|100.00\nNEWS_FIREHOSE count=1"},
            "teacher_view": {
                "reasoning": "Verified filing + RS leader.",
                "cited_source_ids": ["sec_1"],
                "proposed_actions": [{"symbol": "NVDA", "side": "buy", "target_weight": 0.08}],
            },
        },
        horizon_seconds=86400.0,
        use_natlang_contract=True,
    )
    assert nl_row["natlang_contract"] is True
    assert "kernel/constructTradePlan.nl" in nl_row["messages"][0]["content"]
    user_payload = json.loads(nl_row["messages"][1]["content"])
    assert "compressedMarketSummary" in user_payload
    assert "NVDA|100.00" in user_payload["compressedMarketSummary"]

    # 7. Futures dollar-liquidity spread must NOT apply 15 bps thin-share spread to $100M+ futures bars,
    #    and negative stopLossPct (-0.04) must still produce a valid bracket stop-loss!
    es_spec = infer_instrument_spec("ES.C.0")
    es_quote = MarketQuote("ES.C.0", now_ts, 6000.0, 6005.0, 5995.0, 6000.0, volume=2_000.0)  # $600M bar notional!
    exec_px, _comm, slip = eng.cost_model.estimate_fill(
        order=Order("ES.C.0", OrderSide.BUY, 1.0),
        quote=es_quote,
        spec=es_spec,
        qty=1.0,
    )
    one_way_bps = ((exec_px - 6000.0) / 6000.0) * 1e4
    assert one_way_bps < 6.0  # institutional spread (~1.5 bps + small impact), not fake 15+ bps!

    parsed_neg_sl = {
        "action": "trade",
        "strategyTag": "neg_sl_test",
        "horizonSeconds": 3600,
        "orders": [
            {"symbol": "BTC-PERP", "side": "buy", "targetWeightDelta": 0.08, "orderType": "bracket", "stopLossPct": -0.04, "takeProfitPct": 0.08},
        ],
    }
    plan_sl = driver._parse_plan_json(
        parsed=parsed_neg_sl,
        engine=eng,
        quotes=quotes,
        instruments=insts,
        default_horizon_seconds=3600.0,
    )
    assert len(plan_sl.bracket_specs) == 1
    assert abs(plan_sl.bracket_specs[0].stop_loss_price - 48_000.0) < 5.0
    assert infer_instrument_spec("NVDA").sector == "tech"
    assert infer_instrument_spec("JPM").sector == "financials"
    assert infer_instrument_spec("XOM").sector == "energy"


def test_risk_audit_corr_clusters_funding_options_thesis_audit_and_cohort_reflection(tmp_path: Path) -> None:
    from natlang_neuralese.trading import (
        OptionChainQuote,
        run_cohort_reflection_cycle,
    )
    from natlang_neuralese.trading.horizon_ledger import PendingHorizonDecision

    # 1. Verify CORR_CLUSTERS, FUNDING_CARRY, OPTIONS_VOL_SURFACE, and smooth risk_scale throttle
    cat = PointInTimeCatalog(tmp_path / "opt_pit.sqlite")
    t0 = 1_798_000_000.0
    cat.ingest_option_chains([
        OptionChainQuote(t0 + 17 * 3600.0, "NVDA", "NVDA_C_130", t0 + 35 * 86400.0, 130.0, "call", 5.0, 5.3, 5.15, implied_vol=0.48),
        OptionChainQuote(t0 + 17 * 3600.0, "NVDA", "NVDA_P_120", t0 + 35 * 86400.0, 120.0, "put", 3.0, 3.3, 3.15, implied_vol=0.56),
        OptionChainQuote(t0 + 17 * 3600.0, "NVDA", "NVDA_C_140", t0 + 35 * 86400.0, 140.0, "call", 2.0, 2.2, 2.10, implied_vol=0.45),
    ])

    eng = PaperExecutionEngine(initial_cash=100_000.0)
    insts = {
        "SPY": infer_instrument_spec("SPY"),
        "NVDA": infer_instrument_spec("NVDA"),
        "AMD": infer_instrument_spec("AMD"),
        "BTC-PERP": infer_instrument_spec("BTC-PERP"),
    }
    for sp in insts.values():
        eng.register_instrument(sp)

    comp = MarketFirehoseCompressor()
    last_frame = None
    for step in range(18):
        ts = t0 + step * 3600.0
        # Make NVDA and AMD strongly co-move (high correlation cluster!)
        shock = 0.012 if step % 3 == 0 else (-0.008 if step % 3 == 1 else 0.005)
        spy_px = 500.0 * (1.0 + 0.001 * step)
        nvda_px = 128.0 * (1.0 + 0.002 * step + shock)
        amd_px = 150.0 * (1.0 + 0.002 * step + shock * 0.95)
        btc_px = 50_000.0 * (1.0 + 0.001 * step)
        qs = {
            "SPY": MarketQuote("SPY", ts, spy_px, spy_px * 1.003, spy_px * 0.997, spy_px, 1_000_000.0),
            "NVDA": MarketQuote("NVDA", ts, nvda_px, nvda_px * 1.01, nvda_px * 0.99, nvda_px, 800_000.0),
            "AMD": MarketQuote("AMD", ts, amd_px, amd_px * 1.01, amd_px * 0.99, amd_px, 700_000.0),
            "BTC-PERP": MarketQuote("BTC-PERP", ts, btc_px, btc_px * 1.005, btc_px * 0.995, btc_px, 500.0, funding_rate=0.0003),
        }
        eng.on_market_update(qs)
        last_frame = ReplayFrame(step, ts, qs, (), "SPY", "unknown")
        cstate = comp.compress_decision_state(frame=last_frame, engine=eng, instruments=insts, option_catalog=cat)

    assert last_frame is not None
    assert "PORTFOLIO_RISK_AUDIT" in cstate.crisp_portfolio_anchor
    assert "CORR_CLUSTERS=" in cstate.crisp_portfolio_anchor
    assert "FUNDING_CARRY:" in cstate.raw_market_ticker_text
    assert "OPTIONS_VOL_SURFACE:" in cstate.raw_market_ticker_text

    # 2. Correlation anti-pile-up + smooth risk_scale + auto_vol_brackets in _parse_plan_json
    eng.submit_order(Order("NVDA", OrderSide.BUY, 80.0))  # open long NVDA
    _, feats = comp.format_full_market_ticker(last_frame.quotes, insts, benchmark_symbol="SPY")
    risk_audit = comp.compute_portfolio_risk_audit(engine=eng, features=feats, benchmark_symbol="SPY")
    driver_plain = ModelTradingPolicyDriver(ModelEndpointConfig(base_url="http://127.0.0.1:9/v1"))
    plan_corr = driver_plain._parse_plan_json(
        parsed={
            "action": "trade",
            "strategyTag": "corr_test",
            "horizonSeconds": 3600,
            "orders": [{"symbol": "AMD", "side": "buy", "targetWeightDelta": 0.12, "orderType": "market"}],
        },
        engine=eng,
        quotes=last_frame.quotes,
        instruments=insts,
        default_horizon_seconds=3600.0,
        risk_scale=0.60,
        pair_correlations=risk_audit["pair_correlations"],
        auto_vol_brackets=True,
    )
    # Auto vol-calibrated bracket created AND scaled down by risk_scale (0.60) * corr_damp (0.60)!
    assert len(plan_corr.bracket_specs) == 1
    amd_notional = plan_corr.bracket_specs[0].qty * last_frame.quotes["AMD"].mid
    assert amd_notional < 0.12 * eng.equity() * 0.55

    # 3. Stage 2.5 auditThesisInvalidation.nl runs when positions are open + diagnoseSettledCohort.nl reflection writes lessons
    seen_fns: list[str] = []

    class _MockNLHandler(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            sys_msg = str((body.get("messages") or [{}])[0].get("content") or "")
            if "classifyMarketRegime.nl" in sys_msg:
                seen_fns.append("regime")
                out = {"regime": "bull_trend", "confidence": 0.8, "recommendedGrossCap": 1.5, "recommendedNetRange": [-0.3, 1.0], "favoredStrategies": ["event_catalyst"], "riskNotes": "ok"}
            elif "auditThesisInvalidation.nl" in sys_msg:
                seen_fns.append("audit")
                out = {"actions": [{"symbol": "NVDA", "decision": "hold", "thesisIntact": True, "reason": "trend intact"}], "portfolioRiskSummary": "healthy"}
            elif "diagnoseSettledCohort.nl" in sys_msg:
                seen_fns.append("diagnose")
                out = {
                    "rootCauseCategory": "execution_slippage",
                    "concreteFindings": ["Pairs edge eroded in low-vol regime"],
                    "playbookEdits": ["Require z >= 2.2 in vol_crush"],
                    "crispHelperChanges": [],
                    "regimeKbLessons": [{"regime": "vol_crush", "horizonBucket": "swing_1d", "lesson": "Require z >= 2.2 before entering pairs in vol_crush."}],
                }
            else:
                seen_fns.append("plan")
                out = {"action": "hold", "strategyTag": "hold_after_audit", "horizonSeconds": 3600, "orders": [], "multiLegStrategies": [], "expectedNetAlphaBps": 0.0, "thesis": "ok", "invalidationCondition": "none"}
            raw = json.dumps({"choices": [{"message": {"role": "assistant", "content": json.dumps(out)}}]}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: Any) -> None:
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _MockNLHandler)
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        driver = ModelTradingPolicyDriver(ModelEndpointConfig(base_url=f"http://127.0.0.1:{srv.server_address[1]}/v1", model="mock"))
        driver.sample_candidates(
            num_candidates=1,
            compressed_state=cstate,
            engine=eng,
            quotes=last_frame.quotes,
            instruments=insts,
            default_horizon_seconds=3600.0,
            open_theses={"NVDA": {"entry_ts": t0, "settle_ts": t0 + 86400.0, "strategy_tag": "catalyst", "thesis": "AI demand"}},
        )
        assert "audit" in seen_fns
        assert driver.nl_function_calls.get("kernel/auditThesisInvalidation.nl", 0) == 1

        # Closed-loop cohort reflection on both a failure cluster and a winning cluster
        settled_recs: list[PendingHorizonDecision] = []
        for i in range(6):
            settled_recs.append(
                PendingHorizonDecision(
                    decision_id=f"fail_{i}", shadow_group_id=f"gf_{i}", candidate_index=0, is_anchor_hold=False,
                    decision_ts=t0 + i * 3600.0, horizon_seconds=86400.0, settle_ts=t0 + (i + 24) * 3600.0,
                    horizon_bucket="swing_1d", policy_version=1, regime_tag="vol_crush", split="train",
                    strategy_tag="cointegrated_pairs", settled=True, settled_ts=t0 + (i + 24) * 3600.0,
                    settlement_result={"reward": -0.25 - 0.02 * (i % 3), "passed": False, "excess_return": -0.004, "cost_drag_ratio": 0.0005, "metrics": {"max_drawdown": 0.01}},
                )
            )
            settled_recs.append(
                PendingHorizonDecision(
                    decision_id=f"win_{i}", shadow_group_id=f"gw_{i}", candidate_index=0, is_anchor_hold=False,
                    decision_ts=t0 + i * 3600.0, horizon_seconds=86400.0, settle_ts=t0 + (i + 24) * 3600.0,
                    horizon_bucket="swing_1d", policy_version=1, regime_tag="bull_trend", split="train",
                    strategy_tag="event_catalyst", settled=True, settled_ts=t0 + (i + 24) * 3600.0,
                    settlement_result={"reward": 0.42 + 0.03 * (i % 3), "passed": True, "excess_return": 0.008, "cost_drag_ratio": 0.0002, "metrics": {"max_drawdown": 0.003}},
                )
            )
        proposals_file = tmp_path / "proposals.jsonl"
        ref = run_cohort_reflection_cycle(
            settled_recs,
            compressor=comp,
            policy_driver=driver,
            proposals_path=proposals_file,
            as_of_ts=t0 + 100_000.0,
            min_samples=6,
        )
        assert "diagnose" in seen_fns
        assert ref["failure_clusters_diagnosed"] == 1
        assert ref["winning_clusters_distilled"] == 1
        assert ref["lessons_generated"] >= 2
        assert ref["proposals_written"] == 1
        assert proposals_file.is_file()
    finally:
        srv.shutdown()
        srv.server_close()


def test_empty_trade_anti_hack_and_default_natlang_opsd_contract() -> None:
    """Empty action='trade' with zero deployed capital must NEVER beat HOLD, and OPSD exec SFT must default to NatLang."""
    from natlang_neuralese.trading.horizon_ledger import score_trading_horizon_outcome
    from natlang_neuralese.trading.opsd_hindsight import convert_opsd_episode_to_execution_sft_row

    hold_bull = score_trading_horizon_outcome(
        portfolio_return=0.0,
        benchmark_return=0.02,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.0,
        cost_drag_ratio=0.0,
        is_hold_action=True,
    )
    empty_trade_bull = score_trading_horizon_outcome(
        portfolio_return=0.0,
        benchmark_return=0.02,
        window_volatility=0.015,
        max_intra_horizon_drawdown=0.0,
        cost_drag_ratio=0.0,
        is_hold_action=False,
        net_exposure=0.0,
        gross_exposure=0.0,
    )
    assert empty_trade_bull["passed"] is False
    assert empty_trade_bull["reward"] < hold_bull["reward"]
    assert empty_trade_bull["reward"] <= -0.05

    ep = {
        "episode_id": "ep_default_nl",
        "opsd_mode": "positive_best_trades",
        "regime_tag": "bull_trend",
        "oracle_trade": {"idiosyncratic_alpha": 0.0125},
        "student_view": {"prompt": "MARKET_BREADTH +0.6%\nNVDA|100.00|+2.1%"},
        "teacher_view": {
            "reasoning": "Pre-entry momentum breakout with confirmed volume.",
            "cited_source_ids": ["news_1"],
            "proposed_actions": [{"symbol": "NVDA", "side": "buy", "target_weight": 0.12}],
            "verification": {"reward": 0.95},
        },
    }
    row = convert_opsd_episode_to_execution_sft_row(ep, horizon_seconds=3600.0)
    assert row["natlang_contract"] is True
    assert "kernel/constructTradePlan.nl" in row["messages"][0]["content"]
    payload = json.loads(row["messages"][-1]["content"])
    assert payload["expectedNetAlphaBps"] == 125.0
