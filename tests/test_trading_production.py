"""Production-grade integration tests for crash-safe OMS, corporate actions, catalog, purged splits, DSR, and live model/Lattice/T3 loops."""
from __future__ import annotations

import json
import sys
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import numpy as np

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "training" / "neuralese"))

from natlang_neuralese.trading import (
    AssetClass,
    CorporateAction,
    DurableTradingStateStore,
    InstrumentSpec,
    infer_instrument_spec,
    LiveSafetyConfig,
    MarketQuote,
    ModelEndpointConfig,
    ModelTradingPolicyDriver,
    NewsEvent,
    OptionRight,
    Order,
    OrderSide,
    OrderStatus,
    OrderType,
    PaperExecutionEngine,
    PointInTimeCatalog,
    ProductionOrderGuard,
    PurgedWalkForwardSplitter,
    ReadoutSFTDatasetBuilder,
    ReplayFrame,
    RiskLimits,
    TradingLiveDaemon,
    apply_corporate_action,
    classify_market_session,
    deflated_sharpe_ratio,
    export_seesaw_lattice_dataset,
    generate_multi_regime_market_stream,
    probabilistic_sharpe_ratio,
    settle_expired_derivatives,
)


def test_corporate_actions_split_dividend_option_expiry_and_sqlite_crash_recovery(tmp_path: Path):
    t0 = 1_735_689_600.0
    engine = PaperExecutionEngine(initial_cash=200_000.0, risk_limits=RiskLimits(daily_drawdown_kill_pct=0.05), portfolio_id="primary")
    eq_spec = InstrumentSpec.equity("NVDA", sector="tech")
    opt_itm = InstrumentSpec.option("NVDA_C_100", underlying="NVDA", strike=100.0, expiry_ts=t0 + 86400.0, right=OptionRight.CALL)
    opt_otm = InstrumentSpec.option("NVDA_P_80", underlying="NVDA", strike=80.0, expiry_ts=t0 + 86400.0, right=OptionRight.PUT)
    for sp in (eq_spec, opt_itm, opt_otm):
        engine.register_instrument(sp)

    engine.on_market_update({
        "NVDA": MarketQuote("NVDA", t0, 1000.0, 1005.0, 995.0, 1000.0, volume=1_000_000.0),
        "NVDA_C_100": MarketQuote("NVDA_C_100", t0, 5.0, 5.2, 4.8, 5.0, volume=50_000.0, underlying_spot=110.0),
        "NVDA_P_80": MarketQuote("NVDA_P_80", t0, 1.0, 1.1, 0.9, 1.0, volume=50_000.0, underlying_spot=110.0),
    })

    # Buy 20 shares at ~$1,000 ($20k) + resting limit order
    assert engine.submit_order(Order("NVDA", OrderSide.BUY, 20)).status == OrderStatus.FILLED
    lim = engine.submit_order(Order("NVDA", OrderSide.BUY, 5, OrderType.LIMIT, limit_price=950.0))
    assert lim.status == OrderStatus.OPEN
    eq_before_split = engine.equity()

    # Apply 10-for-1 forward split: equity MUST stay unchanged and kill-switch MUST NOT trigger!
    apply_corporate_action(engine, CorporateAction("ca_split", "NVDA", t0 + 3600.0, "split", ratio=10.0))
    assert abs(engine.positions["NVDA"].qty - 200.0) < 1e-6
    assert abs(engine.orders[lim.order_id].limit_price - 95.0) < 1e-6
    assert abs(engine.equity() - eq_before_split) < 1e-6
    assert engine.kill_switch_active is False

    # Cash dividend ($0.50/share * 200 shares = +$100 cash)
    cash_before_div = engine.cash
    apply_corporate_action(engine, CorporateAction("ca_div", "NVDA", t0 + 7200.0, "dividend", cash_per_share=0.50))
    assert abs((engine.cash - cash_before_div) - 100.0) < 1e-6

    # Buy 1 ITM call (strike 100) + 1 OTM put (strike 80) when post-split NVDA is ~100, then move to 115 at expiry
    assert engine.submit_order(Order("NVDA_C_100", OrderSide.BUY, 1)).status == OrderStatus.FILLED
    assert engine.submit_order(Order("NVDA_P_80", OrderSide.BUY, 1)).status == OrderStatus.FILLED
    engine.on_market_update({"NVDA": MarketQuote("NVDA", t0 + 86400.0, 114.0, 116.0, 113.0, 115.0, volume=1_000_000.0)})
    cash_before_exp = engine.cash
    settled_opts = settle_expired_derivatives(engine, now_ts=t0 + 86400.0)
    assert len(settled_opts) == 2
    # ITM call settles for (115 - 100) * 100 = $1,500; OTM put expires for $0
    assert abs((engine.cash - cash_before_exp) - 1500.0) < 1e-6
    assert abs(engine.positions["NVDA_C_100"].qty) < 1e-9
    assert abs(engine.positions["NVDA_P_80"].qty) < 1e-9

    # SQLite WAL crash-safe persistence round-trip
    store = DurableTradingStateStore(tmp_path / "oms.sqlite")
    store.save_engine(engine, role="primary")
    restored = store.load_engine("primary")
    assert restored is not None
    assert abs(restored.equity() - engine.equity()) < 1e-6
    assert abs(restored.positions["NVDA"].qty - 200.0) < 1e-6


def test_production_order_guard_idempotency_staleness_throttle_and_reconciliation():
    ny_day = 1_735_743_000.0  # 2025-01-01 14:50 UTC (New Year's Day -> HOLIDAY_CLOSED)
    assert classify_market_session(ny_day, AssetClass.EQUITY) == "HOLIDAY_CLOSED"
    t0 = 1_735_830_600.0  # Thu 2025-01-02 15:10 UTC (Regular US market hours)
    assert classify_market_session(t0, AssetClass.EQUITY) == "REGULAR"
    assert classify_market_session(t0, AssetClass.CRYPTO_PERP) == "24_7_OPEN"

    engine = PaperExecutionEngine(initial_cash=100_000.0)
    engine.register_instrument(InstrumentSpec.equity("MSFT", sector="tech"))
    engine.on_market_update({"MSFT": MarketQuote("MSFT", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0)})

    guard = ProductionOrderGuard(
        engine,
        config=LiveSafetyConfig(
            max_quote_staleness_seconds=60.0,
            max_orders_per_minute=2,
            max_notional_per_minute_ratio=0.50,
            enforce_market_hours=True,
        ),
    )

    # Idempotent client_order_id returns the exact same order without double-buying
    o1 = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_dup", wall_now_ts=t0 + 5.0)
    o2 = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_dup", wall_now_ts=t0 + 6.0)
    assert o1.order_id == o2.order_id
    assert abs(engine.positions["MSFT"].qty - 10.0) < 1e-9

    # Order-rate throttle triggers after max_orders_per_minute=2 (monotonic timestamps)
    assert guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_2", wall_now_ts=t0 + 10.0).status == OrderStatus.FILLED
    o_rate = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_3", wall_now_ts=t0 + 12.0)
    assert o_rate.status == OrderStatus.REJECTED and "order_rate_throttle" in o_rate.reject_reason

    # Stale quote circuit-breaker blocks entries when quote is >60s old
    o_stale = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_stale", wall_now_ts=t0 + 200.0)
    assert o_stale.status == OrderStatus.REJECTED and "stale_quote" in o_stale.reject_reason

    # Broker reconciliation drift halts new entries until reconciled
    rec = guard.reconcile_with_broker_snapshot(broker_cash=engine.cash, broker_positions={"MSFT": 999.0})
    assert rec.ok is False and guard.reconciliation_halted is True
    o_halted = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 5), client_order_id="cid_halt", wall_now_ts=t0 + 210.0)
    assert o_halted.status == OrderStatus.REJECTED and "broker_reconciliation_halted" in o_halted.reject_reason


def test_out_of_core_catalog_purged_walk_forward_and_deflated_sharpe(tmp_path: Path):
    # Out-of-core SQLite PIT catalog streaming
    catalog = PointInTimeCatalog(tmp_path / "hist.sqlite")
    t0 = 1_735_689_600.0
    quotes = [
        MarketQuote("SPY", t0 + i * 3600.0, 500 + i, 501 + i, 499 + i, 500 + i, volume=1_000_000.0)
        for i in range(10)
    ]
    news = [
        NewsEvent(f"ev_{i}", t0 + i * 3600.0, "sec_edgar", f"Headline {i}", symbols=("SPY",), category="filing_8k")
        for i in range(0, 10, 2)
    ]
    catalog.ingest_quotes(quotes)
    catalog.ingest_news(news)
    catalog.ingest_corporate_actions([CorporateAction("div_1", "SPY", t0 + 5 * 3600.0, "dividend", cash_per_share=1.5)])

    streamed = list(catalog.iter_frames(benchmark_symbol="SPY"))
    assert len(streamed) == 10
    assert sum(len(fr.new_events) for fr, _ in streamed) == 5
    assert sum(len(cas) for _, cas in streamed) == 1

    # Purged & embargoed walk-forward splitter guarantees ZERO overlapping horizon leakage
    splitter = PurgedWalkForwardSplitter(num_folds=3, max_horizon_seconds=5 * 86400.0, embargo_seconds=2 * 86400.0)
    folds = splitter.build_folds(t0, t0 + 120 * 86400.0)
    assert len(folds) == 3
    f0 = folds[0]
    decisions = [
        {"decision_ts": f0.train_start_ts + 86400.0, "settle_ts": f0.train_start_ts + 6 * 86400.0},  # clean train
        {"decision_ts": f0.val_start_ts - 2 * 86400.0, "settle_ts": f0.val_start_ts + 3 * 86400.0},  # LEAKY overlap!
    ]
    purged = splitter.filter_purged_train_decisions(decisions, f0)
    assert len(purged) == 1  # Leaky overlapping trade strictly purged!

    # Deflated Sharpe Ratio strictly penalizes high multiple-testing trial counts
    rng = np.random.default_rng(7)
    modest_rets = rng.normal(0.0012, 0.01, size=80)
    psr_1 = probabilistic_sharpe_ratio(modest_rets)["psr"]
    dsr_1 = deflated_sharpe_ratio(modest_rets, num_trials=1)["dsr"]
    dsr_100 = deflated_sharpe_ratio(modest_rets, num_trials=100)["dsr"]
    assert abs(psr_1 - dsr_1) < 1e-9
    assert dsr_100 < dsr_1


def test_live_model_driver_lattice_kb_t3_outcomes_seesaw_export_and_daemon_restart(tmp_path: Path):
    # Spin up a tiny local mock server simulating:
    #   POST /v1/chat/completions (with exact token IDs & sampling logprobs)
    #   POST /v1/kb/write & /v1/kb/query (Lattice KB sidecar)
    #   POST /v1/natlang/compile-site/outcome (T3 delayed KB outcome RL)
    calls_seen = {"chat": 0, "kb_write": 0, "kb_query": 0, "t3_outcome": 0}

    class _MockServices(BaseHTTPRequestHandler):
        def do_POST(self) -> None:
            length = int(self.headers.get("Content-Length", "0"))
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if self.path == "/v1/chat/completions":
                calls_seen["chat"] += 1
                if calls_seen["chat"] % 2 == 1:
                    reply = json.dumps({
                        "action": "trade",
                        "strategyTag": "model_catalyst",
                        "horizonSeconds": 14400,
                        "orders": [{"symbol": "CORP_001", "side": "buy", "targetWeightDelta": 0.08, "orderType": "market"}],
                        "thesis": "Positive 8-K guidance revision",
                    })
                else:
                    reply = json.dumps({
                        "action": "trade",
                        "strategyTag": "model_pairs",
                        "horizonSeconds": 14400,
                        "multiLegStrategies": [{"strategyType": "pairs_spread", "symbols": ["CORP_001", "CORP_002"]}],
                        "thesis": "Sector relative value",
                    })
                resp = {
                    "prompt_token_ids": [1, 2, 3, 4],
                    "choices": [
                        {
                            "message": {"role": "assistant", "content": reply},
                            "token_ids": [10, 11, 12],
                            "logprobs": {"content": [{"logprob": -0.2}, {"logprob": -0.3}, {"logprob": -0.1}]},
                        }
                    ],
                }
            elif self.path == "/v1/kb/write":
                calls_seen["kb_write"] += 1
                resp = {"ok": True, "written": len(body.get("entries") or []), "removed": len(body.get("removeIds") or [])}
            elif self.path == "/v1/kb/query":
                calls_seen["kb_query"] += 1
                resp = {"ok": True, "hits": [{"recordId": "kb_prior_1", "text": "Prior 8-K context for CORP_001"}]}
            elif self.path == "/v1/natlang/compile-site/outcome":
                calls_seen["t3_outcome"] += 1
                resp = {"ok": True, "logged": 1}
            else:
                self.send_response(404)
                self.end_headers()
                return
            raw = json.dumps(resp).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(raw)))
            self.end_headers()
            self.wfile.write(raw)

        def log_message(self, format: str, *args: object) -> None:
            return

    srv = ThreadingHTTPServer(("127.0.0.1", 0), _MockServices)
    port = srv.server_address[1]
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base_url = f"http://127.0.0.1:{port}"

    try:
        stream, instruments, _ = generate_multi_regime_market_stream(seed=5, num_steps=10, bar_seconds=3600.0, anonymize=True)
        driver = ModelTradingPolicyDriver(ModelEndpointConfig(base_url=base_url, model="mock-lfm3"))
        daemon_dir = tmp_path / "live_daemon"

        daemon = TradingLiveDaemon(
            work_dir=daemon_dir,
            benchmark_symbol=stream.benchmark_symbol,
            initial_cash=500_000.0,
            policy_driver=driver,
            lattice_sidecar_url=base_url,
            t3_server_url=base_url,
            num_shadow_candidates=2,
            default_horizon_seconds=7200.0,
        )
        health_port = daemon.start_health_server()
        try:
            # Step 0..3 -> opens shadow groups, queries Lattice KB, saves primary + shadows to SQLite
            for i in range(4):
                fr = stream.step()
                rep = daemon.process_tick(frame=fr, instruments=instruments, open_new_group=(i == 1))
                assert rep["lattice_hits"] == 1

            # Verify /health endpoint responds cleanly
            with urllib.request.urlopen(f"http://127.0.0.1:{health_port}/health", timeout=5.0) as hresp:
                health = json.loads(hresp.read().decode("utf-8"))
                assert health["ok"] is True and health["telemetry"]["groups_opened"] == 1
        finally:
            daemon.stop_health_server()

        # Simulate a full process crash & restart: instantiate a brand-new daemon pointing at the same work_dir!
        daemon_restarted = TradingLiveDaemon(
            work_dir=daemon_dir,
            benchmark_symbol=stream.benchmark_symbol,
            policy_driver=driver,
            lattice_sidecar_url=base_url,
            t3_server_url=base_url,
            num_shadow_candidates=2,
            default_horizon_seconds=7200.0,
        )
        assert len(daemon_restarted.shadows._shadows) >= 1
        while stream.has_next():
            fr = stream.step()
            daemon_restarted.process_tick(frame=fr, instruments=instruments, open_new_group=False)

        # Verify model calls (classifyMarketRegime + triageNewsFirehose + 2 constructTradePlan candidates),
        # Lattice KB queries, T3 delayed outcomes, and Disaggregated RL packets all fired!
        assert calls_seen["chat"] >= 2
        assert driver.nl_function_calls.get("kernel/constructTradePlan.nl", 0) == 2
        assert calls_seen["kb_query"] >= 4
        assert calls_seen["t3_outcome"] >= 3
        rl_packets = list((daemon_dir / "rl_packets").glob("step_*.json"))
        assert len(rl_packets) >= 1
        pkt = json.loads(rl_packets[0].read_text(encoding="utf-8"))
        assert pkt["schema"] == "natlang.disaggregated-rl-batch/1"
        assert any(c["actor_logprobs"] == [-0.2, -0.3, -0.1] for c in pkt["chains"])
        assert any(c["prompt_ids"] == [1, 2, 3, 4] for c in pkt["chains"])

        # Verify Seesaw / Lattice Position-Memory source-group-disjoint dataset export
        sft_builder = ReadoutSFTDatasetBuilder(seed=5)
        fr_last = ReplayFrame(0, 1_735_689_600.0, daemon_restarted.engine.quotes, (), stream.benchmark_symbol)
        t_txt, f_map = daemon_restarted.compressor.format_full_market_ticker(fr_last.quotes, instruments)
        n_txt, n_evs = daemon_restarted.compressor.format_news_firehose(now_ts=daemon_restarted.engine.now_ts)
        rows = []
        for k in range(15):
            rows.extend(
                sft_builder.generate_rows_for_snapshot(
                    timestamp=1_735_689_600.0 + k * 3600.0,
                    ticker_text=t_txt,
                    features=f_map,
                    news_text=n_txt,
                    news_events=n_evs,
                )
            )
        seesaw = export_seesaw_lattice_dataset(rows, tmp_path / "seesaw_ds")
        assert seesaw["sources"] > 0 and seesaw["consumers"] > 0
        assert Path(seesaw["sources_path"]).is_file() and Path(seesaw["consumers_path"]).is_file()
    finally:
        srv.shutdown()
        srv.server_close()


def test_production_oms_dst_holidays_short_cover_adoption_and_idempotency_persistence(tmp_path: Path):
    from datetime import datetime
    from zoneinfo import ZoneInfo

    et = ZoneInfo("America/New_York")

    # 1. Exact DST-aware market sessions (winter EST vs summer EDT)
    assert classify_market_session(datetime(2025, 1, 2, 9, 29, tzinfo=et).timestamp(), AssetClass.EQUITY) == "PRE_MARKET"
    assert classify_market_session(datetime(2025, 1, 2, 9, 30, tzinfo=et).timestamp(), AssetClass.EQUITY) == "REGULAR"
    assert classify_market_session(datetime(2025, 1, 2, 16, 0, tzinfo=et).timestamp(), AssetClass.EQUITY) == "AFTER_HOURS"
    assert classify_market_session(datetime(2025, 1, 2, 20, 0, tzinfo=et).timestamp(), AssetClass.EQUITY) == "OVERNIGHT_CLOSED"
    # Summer EDT (UTC-4): 13:30 UTC is 09:30 EDT (REGULAR), 20:00 UTC is 16:00 EDT (AFTER_HOURS)
    assert classify_market_session(datetime(2025, 7, 2, 9, 30, tzinfo=et).timestamp(), AssetClass.EQUITY) == "REGULAR"
    assert classify_market_session(datetime(2025, 7, 2, 16, 0, tzinfo=et).timestamp(), AssetClass.EQUITY) == "AFTER_HOURS"

    # All 9 major US market holidays in 2025
    holidays_2025 = [
        (2025, 1, 1),   # New Year's Day
        (2025, 1, 20),  # MLK Day
        (2025, 2, 17),  # Presidents' Day
        (2025, 5, 26),  # Memorial Day
        (2025, 6, 19),  # Juneteenth
        (2025, 7, 4),   # Independence Day
        (2025, 9, 1),   # Labor Day
        (2025, 11, 27), # Thanksgiving
        (2025, 12, 25), # Christmas Day
    ]
    for y, m, d in holidays_2025:
        ts = datetime(y, m, d, 11, 0, tzinfo=et).timestamp()
        assert classify_market_session(ts, AssetClass.EQUITY) == "HOLIDAY_CLOSED", f"Expected holiday for {y}-{m}-{d}"

    # 2. Short-cover to flat allowed by ProductionOrderGuard even while halted & quote is stale
    t0 = datetime(2025, 1, 2, 10, 30, tzinfo=et).timestamp()
    store = DurableTradingStateStore(tmp_path / "oms_guard.sqlite")
    engine = PaperExecutionEngine(initial_cash=100_000.0, portfolio_id="pf_guard")
    engine.register_instrument(InstrumentSpec.equity("MSFT", sector="tech"))
    engine.on_market_update({
        "MSFT": MarketQuote("MSFT", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0),
        "SPY": MarketQuote("SPY", t0, 500.0, 501.0, 499.0, 500.0, volume=1_000_000.0),
    })
    guard = ProductionOrderGuard(
        engine,
        config=LiveSafetyConfig(max_quote_staleness_seconds=60.0, enforce_market_hours=True),
        state_store=store,
    )
    sh = guard.submit_idempotent(Order("MSFT", OrderSide.SELL, 15), client_order_id="cid_short_1", wall_now_ts=t0 + 5.0)
    assert sh.status == OrderStatus.FILLED and abs(engine.positions["MSFT"].qty + 15.0) < 1e-9

    # Halt guard via drift + advance wall clock past staleness window; short-cover to flat MUST still succeed!
    guard.reconcile_with_broker_snapshot(broker_cash=engine.cash, broker_positions={"MSFT": -99.0})
    assert guard.reconciliation_halted is True
    cover = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 15), client_order_id="cid_cover_1", wall_now_ts=t0 + 500.0)
    assert cover.status == OrderStatus.FILLED and abs(engine.positions["MSFT"].qty) < 1e-9

    # 3. auto_adopt_on_drift=True creates missing broker position & registers inferred InstrumentSpec
    rec = guard.reconcile_with_broker_snapshot(
        broker_cash=engine.cash,
        broker_positions={"MSFT": 0.0, "SPY": 25.0},
        auto_adopt_on_drift=True,
    )
    assert rec.ok is False and guard.reconciliation_halted is False
    assert "SPY" in engine.positions and abs(engine.positions["SPY"].qty - 25.0) < 1e-9
    assert abs(engine.positions["SPY"].avg_cost - 500.0) < 1e-6
    assert engine.instruments["SPY"].asset_class == AssetClass.ETF

    # 4. Persisted _client_order_ids survive engine/guard restart without double-ordering
    o_entry = guard.submit_idempotent(Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_persist_buy", wall_now_ts=t0 + 10.0)
    assert o_entry.status == OrderStatus.FILLED
    store.save_engine(engine, role="primary")

    restored_engine = store.load_engine("pf_guard")
    assert restored_engine is not None
    guard_restarted = ProductionOrderGuard(restored_engine, state_store=store)
    o_dup = guard_restarted.submit_idempotent(
        Order("MSFT", OrderSide.BUY, 10), client_order_id="cid_persist_buy", wall_now_ts=t0 + 15.0
    )
    assert o_dup.order_id == o_entry.order_id
    assert abs(restored_engine.positions["MSFT"].qty - 10.0) < 1e-9

    # 5. Multi-venue scoped reconciliation (Alpaca equities vs local simulated crypto perps):
    #    ETH-PERP position and local cash must NOT be clobbered by an equity-only broker snapshot.
    eth_spec = infer_instrument_spec("ETH-PERP")
    restored_engine.register_instrument(eth_spec)
    restored_engine.on_market_update({
        "ETH-PERP": MarketQuote("ETH-PERP", t0 + 20.0, 2000.0, 2010.0, 1990.0, 2000.0, volume=100_000.0),
    })
    eth_ord = guard_restarted.submit_idempotent(
        Order("ETH-PERP", OrderSide.BUY, 2.5), client_order_id="cid_eth_perp_1", wall_now_ts=t0 + 21.0
    )
    assert eth_ord.status == OrderStatus.FILLED
    cash_after_eth = restored_engine.cash
    rec_scoped = guard_restarted.reconcile_with_broker_snapshot(
        broker_cash=100_000.0,
        broker_positions={"MSFT": 10.0, "SPY": 25.0},
        auto_adopt_on_drift=True,
        reconciled_symbols=("MSFT", "SPY"),
    )
    assert rec_scoped.ok is True
    assert guard_restarted.reconciliation_halted is False
    assert abs(restored_engine.positions["ETH-PERP"].qty - 2.5) < 1e-9
    assert abs(restored_engine.cash - cash_after_eth) < 1e-6

