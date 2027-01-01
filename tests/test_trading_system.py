"""Comprehensive tests for NatLang's institutional trading, compression, and delayed-horizon RL stack."""
from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

import numpy as np
import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "training" / "neuralese"))

from natlang_neuralese.rl.tinker_rubrics import score_episode_by_rubric
from natlang_neuralese.trading import (
    AssetClass,
    CandidateTradePlan,
    InstrumentSpec,
    MarketFirehoseCompressor,
    MarketQuote,
    NewsEvent,
    OptionRight,
    Order,
    OrderSide,
    OrderStatus,
    OrderType,
    PaperExecutionEngine,
    PendingHorizonLedger,
    ReadoutSFTDatasetBuilder,
    ReplayFrame,
    RiskLimits,
    ShadowPortfolioGroupManager,
    TemporalFactLedger,
    binomial_american_price,
    black_litterman_weights,
    black_scholes_greeks,
    build_iron_condor,
    build_lag_aware_grpo_batch,
    build_pairs_spread,
    build_vertical_spread,
    evaluate_walk_forward_admission,
    export_settled_to_four_channel,
    factor_attribution_ols,
    fractional_kelly_size,
    generate_multi_regime_market_stream,
    hierarchical_risk_parity,
    implied_volatility,
    load_fnspid_news_csv,
    load_ohlcv_csv,
    mix_continual_readout_rehearsal,
    pairs_spread_zscore,
    parse_gdelt_events_csv,
    parse_rss_or_atom_xml,
    price_option_instrument,
)


def test_black_scholes_put_call_parity_greeks_and_iv_inversion():
    spot, strike, t, r, q, sigma = 150.0, 145.0, 0.5, 0.045, 0.01, 0.28
    call = black_scholes_greeks(spot, strike, t, r, sigma, OptionRight.CALL, q)
    put = black_scholes_greeks(spot, strike, t, r, sigma, OptionRight.PUT, q)

    # Exact put-call parity: C - P = S*e^(-qT) - K*e^(-rT)
    lhs = call.price - put.price
    rhs = spot * math.exp(-q * t) - strike * math.exp(-r * t)
    assert abs(lhs - rhs) < 1e-8

    # Finite-difference delta & gamma verification
    ds = 1e-3
    c_up = black_scholes_greeks(spot + ds, strike, t, r, sigma, OptionRight.CALL, q).price
    c_dn = black_scholes_greeks(spot - ds, strike, t, r, sigma, OptionRight.CALL, q).price
    fd_delta = (c_up - c_dn) / (2 * ds)
    fd_gamma = (c_up - 2 * call.price + c_dn) / (ds * ds)
    assert abs(call.delta - fd_delta) < 1e-5
    assert abs(call.gamma - fd_gamma) < 1e-4

    # Implied volatility round-trip
    iv_back = implied_volatility(call.price, spot, strike, t, r, OptionRight.CALL, q)
    assert abs(iv_back - sigma) < 1e-5

    # American put >= European put (early exercise premium)
    am_put = binomial_american_price(spot, 175.0, 1.0, 0.05, 0.25, OptionRight.PUT, steps=120)
    eu_put = black_scholes_greeks(spot, 175.0, 1.0, 0.05, 0.25, OptionRight.PUT).price
    assert am_put >= eu_put - 1e-6


def test_multileg_strategies_margin_and_combo_execution():
    now_ts = 1_735_689_600.0
    exp_ts = now_ts + 30.0 * 86400.0
    condor = build_iron_condor(
        underlying="NVDA",
        expiry_ts=exp_ts,
        long_put=110.0,
        short_put=120.0,
        short_call=140.0,
        long_call=150.0,
        contracts=2,
    )
    spread = build_vertical_spread(
        underlying="NVDA",
        expiry_ts=exp_ts,
        long_strike=130.0,
        short_strike=140.0,
        right=OptionRight.CALL,
        contracts=2,
    )
    # Wing width 10 * 2 contracts * 100 multiplier = $2,000 defined-risk margin
    assert abs(condor.estimated_initial_margin(spot_by_symbol={"NVDA": 130.0}, now_ts=now_ts) - 2000.0) < 1e-6
    assert abs(spread.estimated_initial_margin(spot_by_symbol={"NVDA": 130.0}, now_ts=now_ts) - 2000.0) < 1e-6

    engine = PaperExecutionEngine(initial_cash=100_000.0)
    engine.register_instrument(InstrumentSpec.equity("NVDA", sector="tech"))
    engine.on_market_update({
        "NVDA": MarketQuote("NVDA", now_ts, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0, daily_vol=0.025)
    })
    orders = engine.submit_multi_leg_strategy(condor)
    assert len(orders) == 4
    assert all(o.status == OrderStatus.FILLED for o in orders)
    greeks = engine.portfolio_greeks()
    assert abs(greeks["dollar_vega"]) > 0.0


def test_oms_rms_brackets_twap_borrow_funding_and_kill_switch():
    t0 = 1_735_689_600.0
    limits = RiskLimits(
        max_single_position_weight=0.20,
        fat_finger_collar_pct=0.10,
        daily_drawdown_kill_pct=0.05,
        restricted_symbols=frozenset({"BANNED"}),
    )
    engine = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=limits)
    engine.register_instrument(InstrumentSpec.equity("AAPL", sector="tech", short_borrow_bps_annual=365.0))
    engine.register_instrument(InstrumentSpec.crypto_perp("BTC-PERP"))
    engine.register_instrument(InstrumentSpec.equity("BANNED", sector="tech"))

    engine.on_market_update({
        "AAPL": MarketQuote("AAPL", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0),
        "BTC-PERP": MarketQuote("BTC-PERP", t0, 50_000.0, 50_200.0, 49_800.0, 50_000.0, volume=5_000.0, funding_rate=0.001),
        "BANNED": MarketQuote("BANNED", t0, 50.0, 51.0, 49.0, 50.0, volume=100_000.0),
    })

    # RMS blocks restricted symbol, oversized weight (>20%), and fat-finger limit
    rej_restricted = engine.submit_order(Order("BANNED", OrderSide.BUY, 10))
    assert rej_restricted.status == OrderStatus.REJECTED and "restricted_symbol" in rej_restricted.reject_reason

    rej_size = engine.submit_order(Order("AAPL", OrderSide.BUY, 300))  # $30k > 20% of $100k
    assert rej_size.status == OrderStatus.REJECTED and "max_single_position_weight" in rej_size.reject_reason

    rej_collar = engine.submit_order(Order("AAPL", OrderSide.BUY, 50, OrderType.LIMIT, limit_price=130.0))
    assert rej_collar.status == OrderStatus.REJECTED and "fat_finger" in rej_collar.reject_reason

    # Bracket OTO/OCO test: buy 100 AAPL with SL=95, TP=108
    entry, sl, tp = engine.submit_bracket_order(
        symbol="AAPL", side=OrderSide.BUY, qty=100, stop_loss_price=95.0, take_profit_price=108.0
    )
    assert entry.status == OrderStatus.FILLED
    assert sl.status == OrderStatus.OPEN and tp.status == OrderStatus.OPEN

    # Price rallies past TP -> TP fills, SL is cancelled via OCO
    engine.on_market_update({
        "AAPL": MarketQuote("AAPL", t0 + 3600.0, 106.0, 110.0, 105.0, 109.0, volume=500_000.0),
        "BTC-PERP": MarketQuote("BTC-PERP", t0 + 3600.0, 50_000.0, 50_100.0, 49_900.0, 50_000.0, volume=5_000.0, funding_rate=0.001),
    })
    assert tp.status == OrderStatus.FILLED
    assert sl.status == OrderStatus.CANCELLED
    assert abs(engine.positions["AAPL"].qty) < 1e-9

    # Short AAPL + long BTC-PERP to verify borrow cost & funding accrual
    sh_ord = engine.submit_order(Order("AAPL", OrderSide.SELL, 100))
    perp_ord = engine.submit_order(Order("BTC-PERP", OrderSide.BUY, 0.2))
    assert sh_ord.status == OrderStatus.FILLED and perp_ord.status == OrderStatus.FILLED

    engine.on_market_update({
        "AAPL": MarketQuote("AAPL", t0 + 86400.0, 109.0, 110.0, 108.0, 109.0, volume=500_000.0),
        "BTC-PERP": MarketQuote("BTC-PERP", t0 + 86400.0, 50_000.0, 50_100.0, 49_900.0, 50_000.0, volume=5_000.0, funding_rate=0.001),
    })
    assert engine.total_borrow_cost > 0.0
    assert engine.total_funding_pnl < 0.0  # Long perp paid positive funding

    # Point-in-time monotonicity guard
    with pytest.raises(ValueError, match="Point-in-time violation"):
        engine.on_market_update({"AAPL": MarketQuote("AAPL", t0, 100.0, 101.0, 99.0, 100.0)})


def test_hrp_black_litterman_factor_attribution_and_pairs_zscore():
    rng = np.random.default_rng(123)
    # 4 assets: 2 correlated low-vol, 2 higher-vol
    f = rng.normal(0.0, 0.01, size=(120, 1))
    rets = np.hstack([
        0.5 * f + rng.normal(0.0, 0.004, size=(120, 1)),
        0.5 * f + rng.normal(0.0, 0.004, size=(120, 1)),
        1.4 * f + rng.normal(0.0, 0.020, size=(120, 1)),
        1.4 * f + rng.normal(0.0, 0.022, size=(120, 1)),
    ])
    syms = ["A_LOW", "B_LOW", "C_HIGH", "D_HIGH"]
    hrp_w = hierarchical_risk_parity(rets, syms)
    assert abs(sum(hrp_w.values()) - 1.0) < 1e-6
    assert (hrp_w["A_LOW"] + hrp_w["B_LOW"]) > (hrp_w["C_HIGH"] + hrp_w["D_HIGH"])

    cov = np.cov(rets, rowvar=False)
    bl_w = black_litterman_weights(
        symbols=syms,
        cov=cov,
        market_weights=[0.25, 0.25, 0.25, 0.25],
        views=[{"weights": {"A_LOW": 1.0, "C_HIGH": -1.0}, "expected_return": 0.04, "confidence": 0.85}],
    )
    assert bl_w["A_LOW"] > bl_w["C_HIGH"]

    # OLS alpha/beta separation
    bm = rng.normal(0.0005, 0.01, size=100)
    strat = 0.001 + 0.8 * bm + rng.normal(0.0, 0.002, size=100)
    attr = factor_attribution_ols(strat, bm)
    assert 0.65 < attr["betas"][0] < 0.95
    assert attr["alpha_annualized"] > 0.15

    # Pairs cointegration spread z-score
    x = 100.0 * np.exp(np.cumsum(rng.normal(0.0, 0.01, size=60)))
    y = x * 1.2
    y[-1] *= 1.15  # sharp divergence
    pz = pairs_spread_zscore(y, x, lookback=50)
    assert pz["zscore"] > 2.0
    assert abs(fractional_kelly_size(expected_return=0.10, volatility=0.20, max_weight=0.15)) <= 0.15


def test_point_in_time_replay_anonymization_and_dataset_parsers(tmp_path: Path):
    stream_raw, _inst_raw, _ = generate_multi_regime_market_stream(seed=9, num_steps=30, anonymize=False)
    stream_anon, inst_anon, anon = generate_multi_regime_market_stream(seed=9, num_steps=30, anonymize=True)
    assert anon is not None
    assert "NVDA" not in inst_anon
    assert all(s.startswith("CORP_") for s in inst_anon)

    # Verify exact percentage returns are preserved after anonymization!
    f0_raw, f1_raw = stream_raw.step(), stream_raw.step()
    f0_an, f1_an = stream_anon.step(), stream_anon.step()
    for real_sym, alias in anon.symbol_map.items():
        r_raw = f1_raw.quotes[real_sym].close / f0_raw.quotes[real_sym].close - 1.0
        r_an = f1_an.quotes[alias].close / f0_an.quotes[alias].close - 1.0
        assert abs(r_raw - r_an) < 1e-12

    # Strict look-ahead barrier test
    with pytest.raises(ValueError, match="Look-ahead violation"):
        stream_raw.peek_news_up_to(f1_raw.timestamp + 3600.0)

    # Test FNSPID CSV, OHLCV CSV, GDELT CSV, and SEC EDGAR Atom parsers
    fnspid_csv = tmp_path / "fnspid.csv"
    fnspid_csv.write_text(
        "Date,Article_title,Stock_symbol,Publisher,Lsa_summary\n"
        "2024-05-01T14:30:00Z,NVDA beats guidance by 12%,NVDA,Reuters,Strong datacenter demand.\n",
        encoding="utf-8",
    )
    fn_events = load_fnspid_news_csv(fnspid_csv)
    assert len(fn_events) == 1 and fn_events[0].symbols == ("NVDA",)

    ohlcv_csv = tmp_path / "ohlcv.csv"
    ohlcv_csv.write_text("Date,Open,High,Low,Close,Volume\n2024-05-01,100,105,99,104,500000\n", encoding="utf-8")
    bars = load_ohlcv_csv(ohlcv_csv, symbol="NVDA")
    assert len(bars) == 1 and bars[0].close == 104.0

    gdelt_csv = tmp_path / "gdelt.csv"
    gdelt_csv.write_text("timestamp,Actor1Name,Actor2Name,Themes,AvgTone,GoldsteinScale\n1714573800,FED,US,ECON_RATES,-3.5,-4.0\n", encoding="utf-8")
    g_evs = parse_gdelt_events_csv(gdelt_csv)
    assert len(g_evs) == 1 and g_evs[0].category == "gdelt"

    atom_xml = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<feed xmlns="http://www.w3.org/2005/Atom">'
        '<entry><id>urn:sec:1</id><title>8-K - ACME CORP</title>'
        '<summary>Item 2.02 Results of Operations</summary>'
        '<updated>2024-05-01T16:05:00Z</updated></entry></feed>'
    )
    sec_evs = parse_rss_or_atom_xml(atom_xml, source="sec_edgar", category="filing_8k")
    assert len(sec_evs) == 1 and "8-K" in sec_evs[0].headline


def test_compression_sft_shadow_grpo_lag_hindsight_clusters_and_walk_forward(tmp_path: Path):
    stream, instruments, _ = generate_multi_regime_market_stream(seed=21, num_steps=48, anonymize=True)
    engine = PaperExecutionEngine(initial_cash=500_000.0)
    for sp in instruments.values():
        engine.register_instrument(sp)

    compressor = MarketFirehoseCompressor(market_view_budget_tokens=96, news_view_budget_tokens=128)
    sft_builder = ReadoutSFTDatasetBuilder(seed=21)
    ledger = PendingHorizonLedger(tmp_path / "ledger.jsonl")
    shadows = ShadowPortfolioGroupManager(ledger=ledger, benchmark_symbol=stream.benchmark_symbol)

    sft_rows = []
    policy_ver = 1
    while stream.has_next():
        frame = stream.step()
        engine.on_market_update(frame.quotes)
        newly_settled = shadows.on_market_step(frame.quotes, frame.new_events)
        if newly_settled:
            policy_ver += 1

        cstate = compressor.compress_decision_state(frame=frame, engine=engine, instruments=instruments)
        assert cstate.token_estimate_compressed > 0
        assert "PORTFOLIO_ANCHOR" in cstate.crisp_portfolio_anchor

        if frame.step_index in (6, 12, 18, 24, 30):
            ticker_text, feats = compressor.format_full_market_ticker(frame.quotes, instruments)
            news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)
            sft_rows.extend(
                sft_builder.generate_rows_for_snapshot(
                    timestamp=frame.timestamp,
                    ticker_text=ticker_text,
                    features=feats,
                    news_text=news_text,
                    news_events=news_items,
                    instruments=instruments,
                )
            )
            non_bm = [s for s in frame.quotes if s != stream.benchmark_symbol]
            s_a, s_b = non_bm[0], non_bm[1]
            q_a, q_b = frame.quotes[s_a], frame.quotes[s_b]
            cands = [
                CandidateTradePlan(
                    orders=[Order(s_a, OrderSide.BUY, max(1.0, round(40_000.0 / q_a.mid)))],
                    horizon_seconds=4.0 * 3600.0,
                    strategy_tag="long_alpha",
                ),
                CandidateTradePlan(
                    orders=[Order(s_b, OrderSide.SELL, max(1.0, round(40_000.0 / q_b.mid)))],
                    horizon_seconds=4.0 * 3600.0,
                    strategy_tag="short_alpha",
                ),
            ]
            shadows.open_shadow_group(
                base_engine=engine,
                candidates=cands,
                policy_version=policy_ver,
                regime_tag=frame.regime_label,
                compressed_state_ref=cstate.to_dict(),
                include_hold_anchor=True,
            )

    # Persistence reload check
    reloaded = PendingHorizonLedger(tmp_path / "ledger.jsonl")
    settled = reloaded.settled()
    assert len(settled) >= 12  # >= 4 groups * 3 candidates (2 directional + HOLD anchor)
    assert any(r.is_anchor_hold for r in settled)
    assert all("<|natlang_privileged_hindsight|>" in r.settlement_result["privileged_hindsight_block"] for r in settled)

    # Horizon-stratified lag-aware Dr. GRPO batch
    batch = build_lag_aware_grpo_batch(settled, current_policy_version=policy_ver + 2, max_policy_lag=10)
    assert batch["datum_count"] > 0
    # Verify per-group centered advantages sum to ~0
    by_grp: dict[str, list[float]] = {}
    for d in batch["datums"]:
        by_grp.setdefault(d["shadow_group_id"], []).append(d["advantage"])
        assert 0.0 < d["lag_weight"] <= 1.0
        assert d["clip_low"] >= 0.2 and d["clip_high"] <= 5.0
    for grp_advs in by_grp.values():
        assert abs(sum(grp_advs)) < 1e-6

    # Four-channel export & continual SFT rehearsal mix
    fc_path = export_settled_to_four_channel(settled, tmp_path / "four_channel")
    assert fc_path.is_file()
    mixed = mix_continual_readout_rehearsal(batch["datums"], [r.to_jsonl_record() for r in sft_rows], sft_share=0.2)
    assert any(x["channel"] == "sft_readout_rehearsal" for x in mixed)
    assert any(x["channel"] == "rl_settled" for x in mixed)

    # Tinker evolve_trading rubric dispatch check
    _outcome, rscore = score_episode_by_rubric(
        "evolve_trading",
        scored_row={
            "passed": True,
            "trading_report": {
                "portfolio_return": 0.035,
                "benchmark_return": 0.010,
                "window_volatility": 0.015,
                "max_drawdown": 0.005,
                "cost_drag_ratio": 0.001,
                "rms_rejections": 0,
            },
        },
    )
    assert rscore.family == "evolve_trading" and rscore.reward > 0.5 and rscore.passed

    # Walk-forward multi-regime admission gate check
    wf = evaluate_walk_forward_admission(
        baseline_policy_fn=lambda _s, _i: 0.10,
        candidate_policy_fn=lambda _s, _i: 0.25,
        regimes=("bull_trend", "bear_drawdown", "macro_rate_shock"),
        num_steps_per_regime=12,
    )
    assert wf["admitted"] is True and wf["aggregate_lift"] > 0.1

    wf_bad = evaluate_walk_forward_admission(
        baseline_policy_fn=lambda _s, _i: 0.20,
        candidate_policy_fn=lambda s, _i: -0.50 if s.step().regime_label == "bear_drawdown" else 0.30,
        regimes=("bull_trend", "bear_drawdown"),
        num_steps_per_regime=12,
        max_single_regime_regression=0.15,
    )
    assert wf_bad["admitted"] is False


def test_harness_cli_end_to_end(tmp_path: Path):
    script = REPO_ROOT / "scripts" / "neuralese_data" / "run_trading_evolve_harness.py"
    sft_out = tmp_path / "sft.jsonl"
    res_sft = subprocess.run(
        [sys.executable, str(script), "sft-readout", "--out", str(sft_out), "--steps", "24", "--stride", "4"],
        capture_output=True,
        text=True,
        check=True,
    )
    sft_info = json.loads(res_sft.stdout)
    assert sft_info["ok"] is True and sft_info["rows"] > 0 and sft_out.is_file()

    rl_dir = tmp_path / "replay_rl"
    res_rl = subprocess.run(
        [sys.executable, str(script), "replay-rl", "--out-dir", str(rl_dir), "--steps", "36", "--horizon-bars", "4", "--decision-every", "4"],
        capture_output=True,
        text=True,
        check=True,
    )
    rl_info = json.loads(res_rl.stdout)
    assert rl_info["ok"] is True
    assert rl_info["settled_decisions"] > 0
    assert rl_info["grpo_datums"] > 0
    assert Path(rl_info["four_channel_executor_path"]).is_file()


def test_bitemporal_supersession_authority_pyramid_and_all_temporal_sft_families():
    # 1. Verify authority-aware supersession, rumor non-supersession, and expiry in TemporalFactLedger
    t0 = 1_735_689_600.0
    ledger = TemporalFactLedger()
    ev_init = NewsEvent(
        event_id="ev_8k_1",
        timestamp=t0,
        source="sec_edgar",
        headline="8-K: CORP_001 sets FY guidance to $12.0B",
        symbols=("CORP_001",),
        category="filing_8k",
        claim_key="CORP_001:fy_guidance",
        claim_value="$12.0B",
        authority_tier=4,
        expires_at_ts=t0 + 86400.0 * 10,
    )
    ev_rumor = NewsEvent(
        event_id="ev_rumor_2",
        timestamp=t0 + 3600.0,
        source="chatter",
        headline="Unconfirmed chatter claims CORP_001 cutting guidance to $9.5B",
        symbols=("CORP_001",),
        category="rumor",
        claim_key="CORP_001:fy_guidance",
        claim_value="$9.5B",
        authority_tier=1,
        expires_at_ts=t0 + 3600.0 * 6,
    )
    ev_amend = NewsEvent(
        event_id="ev_8k_3",
        timestamp=t0 + 7200.0,
        source="sec_edgar",
        headline="8-K Amendment: CORP_001 revises FY guidance to $11.2B",
        symbols=("CORP_001",),
        category="filing_8k",
        claim_key="CORP_001:fy_guidance",
        claim_value="$11.2B",
        supersedes_event_id="ev_8k_1",
        authority_tier=4,
        expires_at_ts=t0 + 86400.0 * 10,
    )
    sup_1 = ledger.ingest([ev_init, ev_rumor])
    assert sup_1 == []  # Lower-authority rumor MUST NOT supersede official 8-K!
    res_mid = ledger.resolve_claim("CORP_001:fy_guidance", as_of_ts=t0 + 4000.0)
    assert res_mid.authoritative_event is not None and res_mid.authoritative_event.event_id == "ev_8k_1"
    assert len(res_mid.contested_rumors) == 1 and res_mid.contested_rumors[0].event_id == "ev_rumor_2"

    # Official amendment supersedes BOTH the old 8-K and the lower-authority rumor
    sup_2 = ledger.ingest([ev_amend])
    assert "ev_8k_1" in sup_2 and "ev_rumor_2" in sup_2
    res_after = ledger.resolve_claim("CORP_001:fy_guidance", as_of_ts=t0 + 8000.0)
    assert res_after.authoritative_event is not None and res_after.authoritative_event.claim_value == "$11.2B"
    assert "ev_8k_1" in res_after.superseded_event_ids
    assert ledger.event_status("ev_8k_1", as_of_ts=t0 + 8000.0) == "SUPERSEDED"
    assert ledger.event_status("ev_8k_3", as_of_ts=t0 + 8000.0) == "ACTIVE"

    # After valid-time expiry, claim is no longer active
    res_exp = ledger.resolve_claim("CORP_001:fy_guidance", as_of_ts=t0 + 86400.0 * 20)
    assert res_exp.is_active is False and res_exp.authoritative_event is None

    # 2. Verify multi-regime stream generates all 8 temporal & supersession SFT families + time-swap pairs
    stream, instruments, _ = generate_multi_regime_market_stream(seed=77, num_steps=72, anonymize=True)
    engine = PaperExecutionEngine(initial_cash=500_000.0)
    for sp in instruments.values():
        engine.register_instrument(sp)
    compressor = MarketFirehoseCompressor()
    builder = ReadoutSFTDatasetBuilder(seed=77)
    seen_kinds: set[str] = set()
    swap_pairs: dict[str, list[dict[str, object]]] = {}

    while stream.has_next():
        frame = stream.step()
        engine.on_market_update(frame.quotes)
        cstate = compressor.compress_decision_state(frame=frame, engine=engine, instruments=instruments)
        assert len(cstate.lattice_level_decays) == 7
        assert cstate.lattice_level_decays[0] < cstate.lattice_level_decays[-1]
        if frame.step_index >= 8 and frame.step_index % 3 == 0:
            ticker_text, feats = compressor.format_full_market_ticker(frame.quotes, instruments)
            news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)
            if news_items:
                assert "TIER_" in news_text and "AUTHORITATIVE_CLAIM_STATE" in news_text
            rows = builder.generate_rows_for_snapshot(
                timestamp=frame.timestamp,
                ticker_text=ticker_text,
                features=feats,
                news_text=news_text,
                news_events=news_items,
                instruments=instruments,
                fact_ledger=compressor.fact_ledger,
                compressor=compressor,
            )
            for r in rows:
                seen_kinds.add(r.task_kind)
                if r.task_kind == "temporal_swap_counterfactual" and r.counterfactual_pair_id:
                    swap_pairs.setdefault(r.counterfactual_pair_id, []).append(r.target_json)

    expected_temporal = {
        "supersession_current_truth",
        "authority_conflict_resolution",
        "temporal_ordering",
        "price_news_causality",
        "window_diff_what_changed",
        "validity_and_expiry",
        "stale_vs_fresh_regime",
        "temporal_swap_counterfactual",
    }
    assert expected_temporal.issubset(seen_kinds), f"Missing temporal SFT kinds: {expected_temporal - seen_kinds}"
    # Verify temporal-swap counterfactual pairs actually flip current vs superseded truth!
    assert len(swap_pairs) >= 1
    for targets in swap_pairs.values():
        assert len(targets) == 2
        assert targets[0]["current_value"] == targets[1]["superseded_value"]
        assert targets[0]["superseded_value"] == targets[1]["current_value"]

    # 3. Verify explicit price-before-news vs news-before-price alignment detection
    comp_causal = MarketFirehoseCompressor()
    sym = "CORP_009"
    # Spike happens at t0 + 2h, news breaks at t0 + 4h -> price_moved_before_news
    for i, px in enumerate([100.0, 100.2, 104.5, 104.6, 104.7]):
        ts_i = t0 + i * 3600.0
        evs = (
            (
                NewsEvent(
                    event_id="ev_late_news",
                    timestamp=ts_i,
                    source="sec_edgar",
                    headline="8-K: CORP_009 announces contract win",
                    symbols=(sym,),
                    category="filing_8k",
                ),
            )
            if i == 4
            else ()
        )
        fr = ReplayFrame(
            step_index=i,
            timestamp=ts_i,
            quotes={sym: MarketQuote(sym, ts_i, px, px * 1.005, px * 0.995, px, volume=1_000_000.0 if i == 2 else 200_000.0)},
            new_events=evs,
            benchmark_symbol=sym,
        )
        comp_causal.observe_frame(fr)
    t_txt, f_map = comp_causal.format_full_market_ticker(fr.quotes)
    n_txt, n_evs = comp_causal.format_news_firehose(now_ts=t0 + 4 * 3600.0)
    c_rows = builder.generate_rows_for_snapshot(
        timestamp=t0 + 4 * 3600.0,
        ticker_text=t_txt,
        features=f_map,
        news_text=n_txt,
        news_events=n_evs,
        fact_ledger=comp_causal.fact_ledger,
        compressor=comp_causal,
    )
    causality_rows = [r for r in c_rows if r.task_kind == "price_news_causality"]
    assert len(causality_rows) == 1
    assert causality_rows[0].target_json["causal_relation"] == "price_moved_before_news"
    assert causality_rows[0].target_json["spike_minus_news_minutes"] < 0.0


def test_short_cover_to_flat_allowed_by_rms_under_breached_limits():
    t0 = 1_735_830_600.0  # 2025-01-02 10:10 ET
    limits = RiskLimits(max_single_position_weight=0.20, max_gross_leverage=0.25, daily_drawdown_kill_pct=0.05)
    engine = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=limits)
    engine.register_instrument(InstrumentSpec.equity("AAPL", sector="tech"))
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0)})

    # 1. Breached weight limit WITHOUT kill-switch: short 180 shares ($18k), rally to $120 ($21.6k > 20% weight)
    sh = engine.submit_order(Order("AAPL", OrderSide.SELL, 180))
    assert sh.status == OrderStatus.FILLED
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0 + 1800.0, 120.0, 121.0, 119.0, 120.0, volume=500_000.0)})
    assert engine.kill_switch_active is False

    # Flipping to net long (+250 shares) is NOT risk-reducing -> rejected
    flip_over = engine.submit_order(Order("AAPL", OrderSide.BUY, 430))
    assert flip_over.status == OrderStatus.REJECTED

    # Covering exact short to flat (new_qty == 0.0) MUST succeed!
    cover = engine.submit_order(Order("AAPL", OrderSide.BUY, 180))
    assert cover.status == OrderStatus.FILLED
    assert abs(engine.positions["AAPL"].qty) < 1e-9

    # 2. Even after daily-drawdown kill-switch triggers, new entries are blocked while short-cover to flat is allowed
    sh2 = engine.submit_order(Order("AAPL", OrderSide.SELL, 150))
    assert sh2.status == OrderStatus.FILLED
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0 + 3600.0, 145.0, 146.0, 144.0, 145.0, volume=500_000.0)})
    assert engine.kill_switch_active is True
    add_short = engine.submit_order(Order("AAPL", OrderSide.SELL, 10))
    assert add_short.status == OrderStatus.REJECTED and "kill_switch_active" in add_short.reject_reason
    cover2 = engine.submit_order(Order("AAPL", OrderSide.BUY, 150))
    assert cover2.status == OrderStatus.FILLED
    assert abs(engine.positions["AAPL"].qty) < 1e-9


def test_no_intrabar_lookahead_fills_on_submission():
    t0 = 1_735_830_600.0
    engine = PaperExecutionEngine(initial_cash=100_000.0)
    engine.register_instrument(InstrumentSpec.equity("AAPL", sector="tech"))
    # Wide intrabar range [95, 105], close at 100
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0, 100.0, 105.0, 95.0, 100.0, volume=500_000.0)})

    # Passive limits inside bar t's historical low/high MUST NOT retroactively fill at submission!
    passive_buy = engine.submit_order(Order("AAPL", OrderSide.BUY, 10, OrderType.LIMIT, limit_price=96.0))
    passive_sell = engine.submit_order(Order("AAPL", OrderSide.SELL, 10, OrderType.LIMIT, limit_price=104.0))
    passive_po = engine.submit_order(Order("AAPL", OrderSide.BUY, 10, OrderType.POST_ONLY, limit_price=97.0))
    assert passive_buy.status == OrderStatus.OPEN and passive_buy.filled_qty == 0.0
    assert passive_sell.status == OrderStatus.OPEN and passive_sell.filled_qty == 0.0
    assert passive_po.status == OrderStatus.OPEN and passive_po.filled_qty == 0.0

    # Marketable POST_ONLY at submission MUST be cancelled (never take liquidity)
    bad_po = engine.submit_order(Order("AAPL", OrderSide.BUY, 10, OrderType.POST_ONLY, limit_price=101.0))
    assert bad_po.status == OrderStatus.CANCELLED and "post_only_would_cross" in bad_po.reject_reason

    # Strictly marketable LIMIT at submission fills immediately as TAKER (not retroactive maker)
    mkt_lim = engine.submit_order(Order("AAPL", OrderSide.BUY, 10, OrderType.LIMIT, limit_price=101.0))
    assert mkt_lim.status == OrderStatus.FILLED
    mkt_fills = [f for f in engine.fills if f.order_id == mkt_lim.order_id]
    assert len(mkt_fills) == 1 and mkt_fills[0].liquidity_role == "taker"

    # On bar t+1 whose range touches the resting passive orders, they fill as MAKER
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0 + 3600.0, 100.0, 104.5, 95.5, 100.0, volume=500_000.0)})
    assert passive_buy.status == OrderStatus.FILLED
    assert passive_sell.status == OrderStatus.FILLED
    assert passive_po.status == OrderStatus.FILLED
    for oid in (passive_buy.order_id, passive_sell.order_id, passive_po.order_id):
        fls = [f for f in engine.fills if f.order_id == oid]
        assert len(fls) == 1 and fls[0].liquidity_role == "maker"


def test_multileg_combo_rms_and_stacked_margin_enforcement():
    t0 = 1_735_830_600.0
    exp_ts = t0 + 30.0 * 86400.0
    nvda_spec = InstrumentSpec.equity("NVDA", sector="tech")
    amd_spec = InstrumentSpec.equity("AMD", sector="tech")
    condor = build_iron_condor(
        underlying="NVDA", expiry_ts=exp_ts, long_put=110.0, short_put=120.0, short_call=140.0, long_call=150.0, contracts=2
    )
    pair = build_pairs_spread(long_spec=nvda_spec, short_spec=amd_spec, long_qty=50, short_qty=50)

    # 1. allow_options=False blocks option combo atomically
    eng_no_opt = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=RiskLimits(allow_options=False))
    eng_no_opt.register_instrument(nvda_spec)
    eng_no_opt.on_market_update({"NVDA": MarketQuote("NVDA", t0, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0)})
    res = eng_no_opt.submit_multi_leg_strategy(condor)
    assert all(o.status == OrderStatus.REJECTED and "options_disabled" in o.reject_reason for o in res)
    assert eng_no_opt.rms_rejections == 1

    # 2. restricted_symbols blocks combo on restricted underlying
    eng_rest = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=RiskLimits(restricted_symbols=frozenset({"NVDA"})))
    eng_rest.register_instrument(nvda_spec)
    eng_rest.on_market_update({"NVDA": MarketQuote("NVDA", t0, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0)})
    res = eng_rest.submit_multi_leg_strategy(condor)
    assert all(o.status == OrderStatus.REJECTED and "restricted_symbol" in o.reject_reason for o in res)

    # 3. allow_shorting=False blocks equity pairs spread with short leg
    eng_no_sh = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=RiskLimits(allow_shorting=False))
    eng_no_sh.register_instrument(nvda_spec)
    eng_no_sh.register_instrument(amd_spec)
    eng_no_sh.on_market_update({
        "NVDA": MarketQuote("NVDA", t0, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0),
        "AMD": MarketQuote("AMD", t0, 120.0, 121.0, 119.0, 120.0, volume=1_000_000.0),
    })
    res = eng_no_sh.submit_multi_leg_strategy(pair)
    assert all(o.status == OrderStatus.REJECTED and "shorting_disallowed" in o.reject_reason for o in res)

    # 4. Stacked margin check: existing positions consume almost all margin so adding combo breaches buffer
    eng_m = PaperExecutionEngine(
        initial_cash=10_000.0,
        risk_limits=RiskLimits(
            max_single_position_weight=2.0,
            max_sector_weight=2.0,
            max_gross_leverage=3.0,
            max_net_leverage=3.0,
            max_portfolio_delta_ratio=3.0,
            min_cash_buffer_ratio=0.05,
        ),
    )
    eng_m.register_instrument(nvda_spec)
    eng_m.on_market_update({"NVDA": MarketQuote("NVDA", t0, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0)})
    # Buy 130 shares ($16.9k notional -> $8,450 initial margin on $10k equity, leaving $1,050 free below 5% buffer)
    assert eng_m.submit_order(Order("NVDA", OrderSide.BUY, 130)).status == OrderStatus.FILLED
    # Condor combo_margin alone is $2,000 (which < $9,500), but stacked margin ($8,450 + $2,000 = $10,450) > $9,500!
    res = eng_m.submit_multi_leg_strategy(condor)
    assert all(o.status == OrderStatus.REJECTED and "insufficient_margin" in o.reject_reason for o in res)

    # 5. Portfolio Greeks guardrail blocks combo that breaches max_portfolio_vega_ratio
    eng_g = PaperExecutionEngine(initial_cash=100_000.0, risk_limits=RiskLimits(max_portfolio_vega_ratio=1e-6))
    eng_g.register_instrument(nvda_spec)
    eng_g.on_market_update({"NVDA": MarketQuote("NVDA", t0, 130.0, 131.0, 129.0, 130.0, volume=1_000_000.0)})
    res = eng_g.submit_multi_leg_strategy(condor)
    assert all(o.status == OrderStatus.REJECTED and "max_portfolio_vega" in o.reject_reason for o in res)


def test_option_margin_and_live_mtm_repricing():
    t0 = 1_735_830_600.0
    exp_ts = t0 + 30.0 * 86400.0
    engine = PaperExecutionEngine(initial_cash=200_000.0)
    und = InstrumentSpec.equity("NVDA", sector="tech")
    call_atm = InstrumentSpec.option("NVDA_C100", underlying="NVDA", strike=100.0, expiry_ts=exp_ts, right=OptionRight.CALL)
    call_otm = InstrumentSpec.option("NVDA_C120", underlying="NVDA", strike=120.0, expiry_ts=exp_ts, right=OptionRight.CALL)
    for sp in (und, call_atm, call_otm):
        engine.register_instrument(sp)

    engine.on_market_update({
        "NVDA": MarketQuote("NVDA", t0, 100.0, 101.0, 99.0, 100.0, volume=1_000_000.0, daily_vol=0.02),
        "NVDA_C100": MarketQuote("NVDA_C100", t0, 5.0, 5.1, 4.9, 5.0, volume=10_000.0, implied_vol=0.30, underlying_spot=100.0),
        "NVDA_C120": MarketQuote("NVDA_C120", t0, 1.0, 1.1, 0.9, 1.0, volume=10_000.0, implied_vol=0.30, underlying_spot=100.0),
    })

    # Long option: 100% paid-in premium = 2 * 5.0 * 100 = $1,000
    assert abs(engine.projected_initial_margin("NVDA_C100", 2.0, 5.0) - 1000.0) < 1e-6
    # Short naked ATM call: max(5 + 0.20*100 - 0, 5 + 0.10*100, 5) * 100 = $2,500
    assert abs(engine.projected_initial_margin("NVDA_C100", -1.0, 5.0) - 2500.0) < 1e-6
    # Short naked deep-OTM call (strike 120, spot 100 -> otm=20): max(1 + 20 - 20, 1 + 12, 1) * 100 = $1,300
    assert abs(engine.projected_initial_margin("NVDA_C120", -1.0, 1.0) - 1300.0) < 1e-6

    # Buy 2 ATM calls, then update ONLY underlying NVDA to $120 -> option must reprice live!
    assert engine.submit_order(Order("NVDA_C100", OrderSide.BUY, 2)).status == OrderStatus.FILLED
    eq_before = engine.equity()
    t1 = t0 + 3600.0
    engine.on_market_update({"NVDA": MarketQuote("NVDA", t1, 119.0, 121.0, 118.0, 120.0, volume=1_000_000.0, daily_vol=0.02)})

    expected_px = price_option_instrument(call_atm, spot=120.0, now_ts=t1, sigma=0.30, rate=engine.rate).price
    assert abs(engine.quotes["NVDA_C100"].close - expected_px) < 1e-6
    assert abs(engine.positions["NVDA_C100"].last_price - expected_px) < 1e-6
    assert engine.equity() > eq_before + 2500.0  # 2 contracts * ~$15+ gain * 100


def test_bracket_partial_fill_cancel_gap_stop_and_et_daily_drawdown():
    # 1. Bracket child activation on PARTIALLY_FILLED, qty scaling on subsequent partial fill, and cancel on parent cancel
    t0 = 1_735_830_600.0  # Thu 2025-01-02 10:10 ET
    engine = PaperExecutionEngine(initial_cash=200_000.0)
    engine.register_instrument(InstrumentSpec.equity("AAPL", sector="tech"))
    # Bar volume=400 with default 10% participation -> max 40 shares per bar!
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0, 100.0, 101.0, 99.0, 100.0, volume=400.0)})

    entry, sl, tp = engine.submit_bracket_order(
        symbol="AAPL", side=OrderSide.BUY, qty=100, stop_loss_price=95.0, take_profit_price=110.0
    )
    assert entry.status == OrderStatus.PARTIALLY_FILLED and abs(entry.filled_qty - 40.0) < 1e-9
    assert sl.status == OrderStatus.OPEN and abs(sl.qty - 40.0) < 1e-9
    assert tp.status == OrderStatus.OPEN and abs(tp.qty - 40.0) < 1e-9

    # Next bar fills another 40 shares -> child qty updates to 80
    engine.on_market_update({"AAPL": MarketQuote("AAPL", t0 + 60.0, 100.0, 101.0, 99.0, 100.0, volume=400.0)})
    assert entry.status == OrderStatus.PARTIALLY_FILLED and abs(entry.filled_qty - 80.0) < 1e-9
    assert abs(sl.qty - 80.0) < 1e-9 and abs(tp.qty - 80.0) < 1e-9

    # Separate passive limit bracket cancelled before any fill -> children cancelled
    entry2, sl2, tp2 = engine.submit_bracket_order(
        symbol="AAPL", side=OrderSide.BUY, qty=20, stop_loss_price=90.0, take_profit_price=112.0, entry_limit_price=95.0
    )
    assert entry2.status == OrderStatus.OPEN and sl2.status == OrderStatus.PENDING and tp2.status == OrderStatus.PENDING
    assert engine.cancel_order(entry2.order_id) is True
    assert sl2.status == OrderStatus.CANCELLED and tp2.status == OrderStatus.CANCELLED

    # 2. Gap-aware stop execution (SELL stop gaps down; BUY stop gaps up)
    eng_stop = PaperExecutionEngine(initial_cash=200_000.0)
    eng_stop.register_instrument(InstrumentSpec.equity("AAPL", sector="tech"))
    eng_stop.register_instrument(InstrumentSpec.equity("MSFT", sector="tech"))
    eng_stop.on_market_update({
        "AAPL": MarketQuote("AAPL", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0),
        "MSFT": MarketQuote("MSFT", t0, 100.0, 101.0, 99.0, 100.0, volume=500_000.0),
    })
    assert eng_stop.submit_order(Order("AAPL", OrderSide.BUY, 100)).status == OrderStatus.FILLED
    assert eng_stop.submit_order(Order("MSFT", OrderSide.SELL, 100)).status == OrderStatus.FILLED
    sell_stop = eng_stop.submit_order(Order("AAPL", OrderSide.SELL, 100, OrderType.STOP, stop_price=95.0))
    buy_stop = eng_stop.submit_order(Order("MSFT", OrderSide.BUY, 100, OrderType.STOP, stop_price=105.0))
    # AAPL gaps down to open=80 (closes 88); MSFT gaps up to open=120 (closes 112)
    eng_stop.on_market_update({
        "AAPL": MarketQuote("AAPL", t0 + 3600.0, 80.0, 90.0, 79.0, 88.0, volume=500_000.0),
        "MSFT": MarketQuote("MSFT", t0 + 3600.0, 120.0, 122.0, 110.0, 112.0, volume=500_000.0),
    })
    assert sell_stop.status == OrderStatus.FILLED and sell_stop.avg_fill_price <= 80.0
    assert buy_stop.status == OrderStatus.FILLED and buy_stop.avg_fill_price >= 120.0

    # 3. US Eastern daily drawdown reset uses prior-close equity (catches overnight gaps & ignores UTC midnight)
    eng_dd = PaperExecutionEngine(
        initial_cash=100_000.0,
        risk_limits=RiskLimits(max_single_position_weight=0.90, max_sector_weight=0.90, daily_drawdown_kill_pct=0.05),
    )
    eng_dd.register_instrument(InstrumentSpec.equity("AAPL", sector="tech"))
    ts_d1_close = 1_735_851_600.0   # 2025-01-02 16:00 ET (21:00 UTC)
    ts_d1_eve = 1_735_866_000.0     # 2025-01-02 20:00 ET (2025-01-03 01:00 UTC - SAME ET day!)
    ts_d2_open = 1_735_914_600.0    # 2025-01-03 09:30 ET (NEW ET day!)
    eng_dd.on_market_update({"AAPL": MarketQuote("AAPL", ts_d1_close, 100.0, 101.0, 99.0, 100.0, volume=500_000.0)})
    assert eng_dd.submit_order(Order("AAPL", OrderSide.BUY, 800)).status == OrderStatus.FILLED  # $80k position
    eq_d1_close = eng_dd.equity()
    # Cross UTC midnight while still on 2025-01-02 ET: day_start_equity must NOT reset
    eng_dd.on_market_update({"AAPL": MarketQuote("AAPL", ts_d1_eve, 98.0, 99.0, 97.5, 98.0, volume=500_000.0)})
    assert abs(eng_dd.day_start_equity - 100_000.0) < 1e-6
    prior_close_before_d2 = eng_dd.equity()  # ~$98,400

    # Day 2 opens with an overnight gap down from 98 to 90 (-$6,400 = -6.5% daily drawdown vs prior close!)
    eng_dd.on_market_update({"AAPL": MarketQuote("AAPL", ts_d2_open, 90.0, 91.0, 89.0, 90.0, volume=500_000.0)})
    assert abs(eng_dd.day_start_equity - prior_close_before_d2) < 1e-6
    assert eng_dd.kill_switch_active is True and "daily_drawdown" in eng_dd.kill_switch_reason


def test_hrp_max_weight_iterative_projection():
    rng = np.random.default_rng(42)
    # Asset A has tiny variance so raw HRP allocates >70% to A, B moderate, C/D high variance
    rets = np.column_stack([
        rng.normal(0.0, 0.001, size=200),
        rng.normal(0.0, 0.005, size=200),
        rng.normal(0.0, 0.025, size=200),
        rng.normal(0.0, 0.030, size=200),
    ])
    syms = ["A", "B", "C", "D"]
    for cap in (0.40, 0.30, 0.26):
        w = hierarchical_risk_parity(rets, syms, max_weight=cap)
        assert abs(sum(w.values()) - 1.0) < 1e-9
        assert max(w.values()) <= cap + 1e-9
        assert min(w.values()) >= 0.0


