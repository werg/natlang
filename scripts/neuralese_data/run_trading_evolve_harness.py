#!/usr/bin/env python3
"""Production CLI harness for NatLang Evolve Trading (SFT Readout Compression, Historical Replay RL, Live Paper Trading).

Subcommands:
  - ``bridges``: Report installed off-the-shelf institutional adapters (NautilusTrader, IBKR, CCXT, QuantLib, etc.).
  - ``sft-readout``: Generate prompted-readout SFT + counterfactual abstention JSONL from historical or multi-regime replay feeds.
  - ``replay-rl``: Run anonymized point-in-time historical replay with compressed market/news state, parallel shadow-portfolio
    GRPO groups, asynchronous multi-horizon settlement, privileged hindsight blocks, and FourChannelExporter output.
  - ``live-paper``: Run live paper-trading tick + asynchronous horizon settlement against Alpaca Paper + SEC EDGAR feeds.
"""
from __future__ import annotations

import argparse
import inspect
import json
import sqlite3
import sys
from collections.abc import Iterator, Mapping
from dataclasses import replace
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

REPO_ROOT = Path(__file__).resolve().parents[2]
for _p in (str(REPO_ROOT / "training" / "neuralese"), str(REPO_ROOT)):
    if _p not in sys.path:
        sys.path.insert(0, _p)

from natlang_neuralese.trading import (
    AlpacaPaperClient,
    CandidateTradePlan,
    CorporateAction,
    DeterministicAnonymizer,
    MarketFirehoseCompressor,
    ModelEndpointConfig,
    ModelTradingPolicyDriver,
    Order,
    OrderSide,
    OrderType,
    PaperExecutionEngine,
    PendingHorizonLedger,
    PointInTimeCatalog,
    ReadoutSFTDatasetBuilder,
    ReplayFrame,
    RiskLimits,
    SECEdgarLiveFeed,
    ShadowPortfolioGroupManager,
    TradingLiveDaemon,
    build_lag_aware_grpo_batch,
    build_pairs_spread,
    detect_failure_clusters,
    discover_off_the_shelf_bridges,
    export_disaggregated_rl_packet,
    export_seesaw_lattice_dataset,
    export_settled_to_four_channel,
    generate_multi_regime_market_stream,
    mix_continual_readout_rehearsal,
    report_delayed_outcomes_to_t3,
)
from natlang_neuralese.trading.instruments import InstrumentSpec, infer_instrument_spec


def _parse_date_ts(date_str: str | None, *, end_of_day: bool = False) -> float | None:
    if not date_str:
        return None
    s = str(date_str).strip()
    if not s:
        return None
    try:
        return float(s)
    except ValueError:
        pass
    dt = datetime.fromisoformat(s)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=UTC)
    if end_of_day and len(s) <= 10:
        dt = dt.replace(hour=23, minute=59, second=59)
    return dt.timestamp()


def _catalog_distinct_symbols(
    catalog: PointInTimeCatalog,
    *,
    start_ts: float | None = None,
    end_ts: float | None = None,
) -> list[str]:
    lo = -float("inf") if start_ts is None else float(start_ts)
    hi = float("inf") if end_ts is None else float(end_ts)
    with sqlite3.connect(str(catalog.db_path), timeout=30.0) as conn:
        rows = conn.execute(
            "SELECT DISTINCT symbol FROM market_bars WHERE ts >= ? AND ts <= ? ORDER BY symbol ASC",
            (lo, hi),
        ).fetchall()
    return [str(r[0]) for r in rows]


def _anonymize_instrument_spec(spec: InstrumentSpec, anon: DeterministicAnonymizer) -> InstrumentSpec:
    alias = anon.symbol_map.get(spec.symbol, spec.symbol)
    und = anon.symbol_map.get(spec.underlying, spec.underlying) if spec.underlying else None
    return replace(spec, symbol=alias, underlying=und)


def _anonymize_catalog_step(
    frame: ReplayFrame,
    cas: list[CorporateAction],
    anon: DeterministicAnonymizer,
) -> tuple[ReplayFrame, list[CorporateAction]]:
    anon_quotes = {
        anon.symbol_map.get(sym, sym): anon.anonymize_quote(q)
        for sym, q in frame.quotes.items()
    }
    anon_events = tuple(anon.anonymize_news(ev) for ev in frame.new_events)
    anon_bm = anon.symbol_map.get(frame.benchmark_symbol, frame.benchmark_symbol)
    anon_frame = ReplayFrame(
        step_index=frame.step_index,
        timestamp=frame.timestamp + anon.time_shift_seconds,
        quotes=anon_quotes,
        new_events=anon_events,
        benchmark_symbol=anon_bm,
        regime_label=frame.regime_label,
    )
    anon_cas: list[CorporateAction] = []
    for ca in cas:
        scale = anon.price_scale.get(ca.symbol, 1.0)
        anon_cas.append(
            CorporateAction(
                action_id=ca.action_id,
                symbol=anon.symbol_map.get(ca.symbol, ca.symbol),
                effective_ts=ca.effective_ts + anon.time_shift_seconds,
                kind=ca.kind,
                ratio=ca.ratio,
                cash_per_share=ca.cash_per_share * scale if ca.kind in ("dividend", "delist") else ca.cash_per_share,
            )
        )
    return anon_frame, anon_cas


def _propose_candidate_group(
    *,
    frame_quotes: Mapping[str, Any],
    features: Mapping[str, Mapping[str, float]],
    news_events: list[Any],
    instruments: Mapping[str, Any],
    engine: PaperExecutionEngine,
    benchmark_symbol: str,
    horizon_seconds: float,
    cointegrated_pairs: list[dict[str, Any]] | None = None,
) -> list[CandidateTradePlan]:
    """Generate a diverse set of institutional candidate plans (cointegrated pairs, catalyst+hedge, and vol-targeted mean-reversion/momentum)."""
    eq = max(1.0, engine.equity())
    max_single_w = float(engine.rms.limits.max_single_position_weight)
    max_sector_w = float(engine.rms.limits.max_sector_weight)
    plans: list[CandidateTradePlan] = []

    sector_used: dict[str, float] = {}
    for sym, pos in engine.positions.items():
        if abs(pos.qty) <= 1e-12:
            continue
        sp = engine.instruments.get(sym) or instruments.get(sym)
        if sp is None:
            continue
        w = abs(pos.qty) * engine.mark_price(sym) * sp.multiplier / eq
        sector_used[sp.sector] = sector_used.get(sp.sector, 0.0) + w

    def _safe_qty(sym: str, weight: float, side: OrderSide) -> float:
        q = frame_quotes.get(sym)
        spec = instruments.get(sym) or infer_instrument_spec(sym)
        if q is None or q.mid <= 0.0:
            return 0.0
        cur_pos = engine.positions.get(sym)
        cur_qty = cur_pos.qty if cur_pos else 0.0
        is_reducing = (cur_qty > 0.0 and side == OrderSide.SELL) or (cur_qty < 0.0 and side == OrderSide.BUY)
        eff_w = weight
        if not is_reducing:
            cur_w = abs(cur_qty) * q.mid * spec.multiplier / eq
            sec_room = max(0.0, max_sector_w * 0.90 - sector_used.get(spec.sector, 0.0))
            sym_room = max(0.0, max_single_w * 0.90 - cur_w)
            eff_w = min(eff_w, sym_room, sec_room)
            if eff_w < 0.015:
                return 0.0
        unit_notional = max(1e-6, q.mid * spec.multiplier)
        qty = spec.round_qty((eq * eff_w) / unit_notional)
        if q.volume > 0.0:
            qty = min(qty, spec.round_qty(max(spec.lot_size, q.volume * 0.08)))
        return max(0.0, qty)

    live_liquid = [
        (s, f)
        for s, f in features.items()
        if s != benchmark_symbol
        and s in frame_quotes
        and s in instruments
        and f.get("is_stale", 0.0) < 0.5
        and f.get("dollar_vol", 1e6) >= 50_000.0
    ]

    # Candidate 0: Cointegrated intra-sector mean-reversion pair (best short-horizon market-neutral alpha!)
    if cointegrated_pairs:
        top_p = cointegrated_pairs[0]
        ls, ss = top_p["long_symbol"], top_p["short_symbol"]
        if ls in instruments and ss in instruments and ls in frame_quotes and ss in frame_quotes:
            leg_w = min(0.08, max(0.04, float(top_p.get("vt_weight", 0.06))))
            l_qty = _safe_qty(ls, leg_w, OrderSide.BUY)
            s_qty = _safe_qty(ss, leg_w, OrderSide.SELL)
            if l_qty > 0.0 and s_qty > 0.0:
                strat = build_pairs_spread(
                    long_spec=instruments[ls],
                    short_spec=instruments[ss],
                    long_qty=l_qty,
                    short_qty=s_qty,
                    horizon_seconds=horizon_seconds,
                    thesis=f"Cointegrated {top_p['sector']} pair LONG {ls}/SHORT {ss} (z={top_p['abs_z']:.2f}, hl={top_p['half_life']:.1f}b)",
                )
                plans.append(
                    CandidateTradePlan(
                        strategies=[strat],
                        horizon_seconds=horizon_seconds,
                        strategy_tag="cointegrated_pairs",
                        catalyst_category="stat_arb",
                        thesis=strat.thesis,
                    )
                )

    # Candidate 1: Catalyst-driven non-rumor directional + beta hedge
    actionable = [
        e for e in news_events
        if e.category != "rumor" and e.symbols and e.symbols[0] in frame_quotes and features.get(e.symbols[0], {}).get("is_stale", 0.0) < 0.5
    ]
    if actionable:
        top_ev = max(actionable, key=lambda e: (e.importance, e.timestamp))
        sym = top_ev.symbols[0]
        q = frame_quotes.get(sym)
        bm_q = frame_quotes.get(benchmark_symbol)
        if q is not None and sym != benchmark_symbol:
            bullish = (top_ev.sentiment_hint or 0.0) >= 0.0
            vt_w = min(0.10, max(0.04, float(features.get(sym, {}).get("vt_weight", 0.07))))
            side = OrderSide.BUY if bullish else OrderSide.SELL
            qty = _safe_qty(sym, vt_w, side)
            if qty > 0.0:
                orders = [
                    Order(
                        symbol=sym,
                        side=side,
                        qty=qty,
                        order_type=OrderType.MARKET,
                        strategy_tag="event_catalyst",
                        thesis=top_ev.headline,
                    )
                ]
                if bm_q is not None and features.get(benchmark_symbol, {}).get("is_stale", 0.0) < 0.5:
                    h_side = OrderSide.SELL if bullish else OrderSide.BUY
                    hedge_qty = _safe_qty(benchmark_symbol, vt_w * 0.75, h_side)
                    if hedge_qty > 0.0:
                        orders.append(
                            Order(
                                symbol=benchmark_symbol,
                                side=h_side,
                                qty=hedge_qty,
                                order_type=OrderType.MARKET,
                                strategy_tag="event_catalyst",
                                thesis="Beta hedge against macro benchmark",
                            )
                        )
                plans.append(
                    CandidateTradePlan(
                        orders=orders,
                        horizon_seconds=horizon_seconds,
                        strategy_tag="event_catalyst",
                        catalyst_category=top_ev.category,
                        thesis=top_ev.headline,
                    )
                )

    # Candidate 2: Horizon-aware cross-sectional pair (short-horizon reversal <= 3d vs multi-day momentum >= 5d)
    ranked_mom = sorted(live_liquid, key=lambda kv: kv[1].get("mom_z", kv[1].get("ret_5", 0.0)), reverse=True)
    if len(ranked_mom) >= 2:
        if horizon_seconds <= 86400.0 * 3.0:
            # Short-horizon cross-sectional reversal (long oversold / short overbought)
            by_z_pair = sorted(live_liquid, key=lambda kv: kv[1].get("zscore_20", 0.0))
            long_sym, f_long = by_z_pair[0]
            short_sym, f_short = by_z_pair[-1]
            tag = "short_horizon_reversal_pair"
        else:
            long_sym, f_long = ranked_mom[0]
            short_sym, f_short = ranked_mom[-1]
            tag = "pairs_spread"
        leg_w = min(0.08, max(0.04, min(f_long.get("vt_weight", 0.06), f_short.get("vt_weight", 0.06))))
        l_qty = _safe_qty(long_sym, leg_w, OrderSide.BUY)
        s_qty = _safe_qty(short_sym, leg_w, OrderSide.SELL)
        if l_qty > 0.0 and s_qty > 0.0 and long_sym != short_sym:
            strat = build_pairs_spread(
                long_spec=instruments[long_sym],
                short_spec=instruments[short_sym],
                long_qty=l_qty,
                short_qty=s_qty,
                horizon_seconds=horizon_seconds,
                thesis=f"{tag} long {long_sym} / short {short_sym}",
            )
            plans.append(
                CandidateTradePlan(
                    strategies=[strat],
                    horizon_seconds=horizon_seconds,
                    strategy_tag=tag,
                    catalyst_category="cross_sectional",
                    thesis=strat.thesis,
                )
            )

    # Candidate 3: Mean-reversion fade on most oversold liquid live name with liquidity-safe TWAP
    by_z = sorted(live_liquid, key=lambda kv: kv[1].get("zscore_20", 0.0))
    if by_z:
        sym, f = by_z[0]
        vt_w = min(0.09, max(0.03, float(f.get("vt_weight", 0.06))))
        side = OrderSide.BUY if f["zscore_20"] <= 0.0 else OrderSide.SELL
        qty = _safe_qty(sym, vt_w, side)
        if qty > 0.0:
            plans.append(
                CandidateTradePlan(
                    orders=[
                        Order(
                            symbol=sym,
                            side=side,
                            qty=qty,
                            order_type=OrderType.TWAP,
                            slices_total=2,
                            strategy_tag="mean_reversion_twap",
                            thesis=f"Bollinger z={f['zscore_20']:.2f} reversion via 2-slice TWAP",
                        )
                    ],
                    horizon_seconds=horizon_seconds,
                    strategy_tag="mean_reversion_twap",
                    catalyst_category="technical",
                    thesis=f"Mean-reversion TWAP on {sym}",
                )
            )

    return plans[:3]


def cmd_bridges(_args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import venue_sdk_status

    report = {
        "installed_bridges": discover_off_the_shelf_bridges(),
        "venue_sdks": venue_sdk_status(),
        "alpaca_configured": AlpacaPaperClient().configured(),
    }
    print(json.dumps(report, indent=2))
    return 0


def cmd_acquire_real(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import (
        NautilusTraderBridge,
        PointInTimeCatalog,
        build_real_historical_catalog,
    )

    symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]
    report = build_real_historical_catalog(
        args.db,
        symbols=symbols,
        start_date=args.start_date,
        include_options=not args.no_options,
        include_sec=not args.no_sec,
        include_gdelt=not args.no_gdelt,
        include_fnspid_hf=args.include_fnspid_hf,
        max_sec_per_symbol=args.max_sec_per_symbol,
        max_gdelt_events=args.max_gdelt_events,
    )
    if args.export_parquet_dir:
        report["parquet_export"] = NautilusTraderBridge.export_catalog_bars_to_parquet(
            PointInTimeCatalog(args.db), args.export_parquet_dir
        )
    print(json.dumps(report, indent=2))
    return 0


def cmd_sft_readout(args: argparse.Namespace) -> int:
    catalog_db = getattr(args, "catalog_db", None)
    compressor = MarketFirehoseCompressor(
        native_server_url=args.native_server_url,
        lattice_sidecar_url=args.lattice_url,
    )
    builder = ReadoutSFTDatasetBuilder(seed=args.seed)
    all_rows = []
    frames_processed = 0

    if catalog_db:
        cat = PointInTimeCatalog(catalog_db)
        start_ts = _parse_date_ts(getattr(args, "start_date", None))
        end_ts = _parse_date_ts(getattr(args, "end_date", None), end_of_day=True)
        all_syms = _catalog_distinct_symbols(cat, start_ts=start_ts, end_ts=end_ts)
        raw_instruments = {s: infer_instrument_spec(s) for s in all_syms}
        anon = (
            DeterministicAnonymizer(seed=args.seed, symbols=all_syms)
            if (not args.no_anonymize and all_syms)
            else None
        )
        instruments = (
            {anon.symbol_map.get(s, s): _anonymize_instrument_spec(spec, anon) for s, spec in raw_instruments.items()}
            if anon is not None
            else raw_instruments
        )
        max_steps = int(args.steps) if args.steps is not None and int(args.steps) > 0 else 0
        for frame, _cas in cat.iter_frames(
            start_ts=start_ts,
            end_ts=end_ts,
            benchmark_symbol=args.benchmark_symbol,
        ):
            if anon is not None:
                frame, _ = _anonymize_catalog_step(frame, [], anon)
            compressor.observe_frame(frame)
            frames_processed += 1
            if frame.step_index >= 5 and frame.step_index % max(1, args.stride) == 0:
                ticker_text, feats = compressor.format_full_market_ticker(frame.quotes, instruments)
                news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)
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
                all_rows.extend(rows)
            if max_steps > 0 and frames_processed >= max_steps:
                break
    else:
        num_steps = int(args.steps) if args.steps is not None else 80
        stream, instruments, anon = generate_multi_regime_market_stream(
            seed=args.seed,
            num_steps=num_steps,
            anonymize=not args.no_anonymize,
        )
        while stream.has_next():
            frame = stream.step()
            compressor.observe_frame(frame)
            frames_processed += 1
            if frame.step_index >= 5 and frame.step_index % max(1, args.stride) == 0:
                ticker_text, feats = compressor.format_full_market_ticker(frame.quotes, instruments)
                news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)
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
                all_rows.extend(rows)

    out_path = builder.export_jsonl(all_rows, args.out)
    seesaw_info = (
        export_seesaw_lattice_dataset(all_rows, args.seesaw_out_dir)
        if getattr(args, "seesaw_out_dir", None)
        else None
    )
    print(
        json.dumps(
            {
                "ok": True,
                "out": str(out_path),
                "rows": len(all_rows),
                "frames_processed": frames_processed,
                "catalog_db": str(catalog_db) if catalog_db else None,
                "anonymized": anon is not None,
                **({"seesaw_dataset": seesaw_info} if seesaw_info else {}),
            },
            indent=2,
        )
    )
    return 0


def cmd_ingest_catalog(args: argparse.Namespace) -> int:
    catalog = PointInTimeCatalog(args.db)
    bars_added = 0
    news_added = 0
    for spec in args.ohlcv or []:
        if ":" not in spec:
            raise ValueError(f"--ohlcv requires SYMBOL:PATH, got {spec!r}")
        sym, path = spec.split(":", 1)
        bars_added += catalog.ingest_ohlcv_csv(path, symbol=sym.strip().upper())
    for p in args.fnspid or []:
        news_added += catalog.ingest_fnspid_csv(p, max_rows=args.max_rows)
    for p in args.gdelt or []:
        news_added += catalog.ingest_gdelt_csv(p, max_rows=args.max_rows)
    lo, hi = catalog.time_bounds()
    print(
        json.dumps(
            {
                "ok": True,
                "db": str(catalog.db_path),
                "bars_added": bars_added,
                "news_added": news_added,
                "time_bounds": [lo, hi],
            },
            indent=2,
        )
    )
    return 0


def cmd_replay_rl(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import apply_corporate_action

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    catalog_db = getattr(args, "catalog_db", None)

    if catalog_db:
        cat = PointInTimeCatalog(catalog_db)
        start_ts = _parse_date_ts(getattr(args, "start_date", None))
        end_ts = _parse_date_ts(getattr(args, "end_date", None), end_of_day=True)
        all_syms = _catalog_distinct_symbols(cat, start_ts=start_ts, end_ts=end_ts)
        raw_instruments = {s: infer_instrument_spec(s) for s in all_syms}
        anon = (
            DeterministicAnonymizer(seed=args.seed, symbols=all_syms)
            if (not args.no_anonymize and all_syms)
            else None
        )
        instruments = (
            {anon.symbol_map.get(s, s): _anonymize_instrument_spec(spec, anon) for s, spec in raw_instruments.items()}
            if anon is not None
            else raw_instruments
        )
        benchmark_symbol = (
            anon.symbol_map.get(args.benchmark_symbol, args.benchmark_symbol)
            if anon is not None
            else args.benchmark_symbol
        )
        max_steps = int(args.steps) if args.steps is not None and int(args.steps) > 0 else 0

        def _catalog_stream() -> Iterator[tuple[ReplayFrame, list[CorporateAction]]]:
            for count, (fr, cas) in enumerate(
                cat.iter_frames(
                    start_ts=start_ts,
                    end_ts=end_ts,
                    benchmark_symbol=args.benchmark_symbol,
                ),
                start=1,
            ):
                if anon is not None:
                    fr, cas = _anonymize_catalog_step(fr, cas, anon)
                yield fr, cas
                if max_steps > 0 and count >= max_steps:
                    break

        frame_iter: Iterator[tuple[ReplayFrame, list[CorporateAction]]] = _catalog_stream()
    else:
        num_steps = int(args.steps) if args.steps is not None else 96
        stream, instruments, anon = generate_multi_regime_market_stream(
            seed=args.seed,
            num_steps=num_steps,
            bar_seconds=args.bar_seconds,
            anonymize=not args.no_anonymize,
        )
        benchmark_symbol = stream.benchmark_symbol

        def _synth_stream() -> Iterator[tuple[ReplayFrame, list[CorporateAction]]]:
            while stream.has_next():
                yield stream.step(), []

        frame_iter = _synth_stream()

    engine = PaperExecutionEngine(initial_cash=args.initial_cash, risk_limits=RiskLimits())
    for spec in instruments.values():
        engine.register_instrument(spec)

    compressor = MarketFirehoseCompressor(
        native_server_url=args.native_server_url,
        lattice_sidecar_url=args.lattice_url,
    )
    ledger = PendingHorizonLedger(out_dir / "pending_horizons.jsonl")
    shadows = ShadowPortfolioGroupManager(ledger=ledger, benchmark_symbol=benchmark_symbol)
    sft_builder = ReadoutSFTDatasetBuilder(seed=args.seed)
    sft_rows = []

    horizon_seconds = float(args.horizon_bars * args.bar_seconds)
    policy_version = int(args.policy_version)
    groups_opened = 0

    model_driver = (
        ModelTradingPolicyDriver(
            ModelEndpointConfig(
                base_url=args.model_url,
                model=args.model_name,
                api_key=args.api_key or "",
                temperature=args.temperature,
                use_natlang_pipeline=not bool(getattr(args, "flat_prompt", False)),
            )
        )
        if getattr(args, "model_url", None)
        else None
    )
    advance_primary = bool(getattr(args, "advance_primary", False))
    auto_vol_brackets = not bool(getattr(args, "no_auto_vol_brackets", False))
    replay_split = str(getattr(args, "split", "train") or "train")
    option_symbol_map = (
        {alias: real for real, alias in anon.symbol_map.items()}
        if (catalog_db and anon is not None)
        else None
    )
    option_price_scale_map = (
        {alias: float(anon.price_scale.get(real, 1.0)) for real, alias in anon.symbol_map.items()}
        if (catalog_db and anon is not None)
        else None
    )
    option_time_shift = float(anon.time_shift_seconds) if (catalog_db and anon is not None) else 0.0
    primary_eq_series: list[float] = []
    primary_bm_series: list[float] = []
    primary_ts_series: list[float] = []
    primary_expiries: list[tuple[float, str, float]] = []  # (settle_ts, symbol, signed_qty)
    primary_open_theses: dict[str, dict[str, Any]] = {}

    for frame, cas in frame_iter:
        for ca in cas:
            apply_corporate_action(engine, ca)
            for sh in shadows._shadows.values():
                apply_corporate_action(sh, ca)
        engine.on_market_update(frame.quotes)
        # Unwind matured primary-horizon legs cleanly when --advance-primary is active
        if advance_primary and primary_expiries:
            still_open: list[tuple[float, str, float]] = []
            for exp_ts, sym, signed_q in primary_expiries:
                if frame.timestamp >= exp_ts and sym in engine.quotes:
                    pos = engine.positions.get(sym)
                    if pos is not None and abs(pos.qty) > 1e-12:
                        close_q = min(abs(pos.qty), abs(signed_q))
                        close_side = OrderSide.SELL if pos.qty > 0.0 else OrderSide.BUY
                        if close_q > 1e-9:
                            engine.submit_order(
                                Order(
                                    symbol=sym,
                                    side=close_side,
                                    qty=close_q,
                                    order_type=OrderType.MARKET,
                                    strategy_tag="horizon_unwind",
                                    thesis="Unwind matured primary horizon leg",
                                )
                            )
                else:
                    still_open.append((exp_ts, sym, signed_q))
            primary_expiries = still_open
        if benchmark_symbol in engine.quotes:
            primary_eq_series.append(engine.equity())
            primary_bm_series.append(engine.quotes[benchmark_symbol].mid)
            primary_ts_series.append(float(frame.timestamp))
        settled_now = shadows.on_market_step(frame.quotes, frame.new_events)
        if settled_now:
            policy_version += 1

        is_decision_step = (
            frame.step_index >= 6
            and frame.step_index % max(1, args.decision_every) == 0
            and benchmark_symbol in frame.quotes
        )
        if not is_decision_step:
            compressor.observe_frame(frame)
            continue

        comp_state = compressor.compress_decision_state(
            frame=frame,
            engine=engine,
            instruments=instruments,
            pit_scope=f"pit:{int(frame.timestamp)}",
            option_catalog=(cat if catalog_db else None),
            option_symbol_map=option_symbol_map,
            option_time_shift_seconds=option_time_shift,
            option_price_scale_map=option_price_scale_map,
        )
        ticker_text, feats = compressor.format_full_market_ticker(
            frame.quotes,
            instruments,
            benchmark_symbol=benchmark_symbol,
        )
        risk_audit = compressor.compute_portfolio_risk_audit(
            engine=engine,
            features=feats,
            benchmark_symbol=benchmark_symbol,
        )
        news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)
        eff_regime = (
            frame.regime_label
            if frame.regime_label and frame.regime_label != "unknown"
            else compressor.infer_regime_from_features(feats, benchmark_symbol=benchmark_symbol)
        )

        sft_rows.extend(
            r.to_jsonl_record()
            for r in sft_builder.generate_rows_for_snapshot(
                timestamp=frame.timestamp,
                ticker_text=ticker_text,
                features=feats,
                news_text=news_text,
                news_events=news_items,
                instruments=instruments,
                fact_ledger=compressor.fact_ledger,
                compressor=compressor,
            )
        )
        if model_driver is not None:
            candidates = model_driver.sample_candidates(
                num_candidates=args.num_candidates,
                compressed_state=comp_state,
                engine=engine,
                quotes=frame.quotes,
                instruments=instruments,
                default_horizon_seconds=horizon_seconds,
                strict_horizon=True,
                open_theses=(primary_open_theses if advance_primary else None),
                risk_scale=float(risk_audit["risk_scale"]),
                pair_correlations=risk_audit["pair_correlations"],
                auto_vol_brackets=auto_vol_brackets,
            )
        else:
            coint_pairs = compressor.find_cointegrated_pairs(
                frame.quotes,
                feats,
                instruments,
                benchmark_symbol=benchmark_symbol,
            )
            candidates = _propose_candidate_group(
                frame_quotes=frame.quotes,
                features=feats,
                news_events=news_items,
                instruments=instruments,
                engine=engine,
                benchmark_symbol=benchmark_symbol,
                horizon_seconds=horizon_seconds,
                cointegrated_pairs=coint_pairs,
            )
        if candidates:
            shadows.open_shadow_group(
                base_engine=engine,
                candidates=candidates,
                policy_version=policy_version,
                regime_tag=eff_regime,
                compressed_state_ref=comp_state.to_dict(),
                split=replay_split,
                include_hold_anchor=True,
            )
            groups_opened += 1
            if advance_primary and not candidates[0].is_hold and not engine.kill_switch_active:
                primary_plan = candidates[0]
                exp_at = frame.timestamp + float(primary_plan.horizon_seconds)
                def _track_primary(sym_name: str, filled_ord: Order) -> None:
                    if filled_ord.filled_qty > 0.0:
                        primary_expiries.append((exp_at, sym_name, filled_ord.filled_qty if filled_ord.side == OrderSide.BUY else -filled_ord.filled_qty))
                        primary_open_theses[sym_name] = {
                            "entry_ts": frame.timestamp,
                            "horizon_seconds": float(primary_plan.horizon_seconds),
                            "settle_ts": exp_at,
                            "strategy_tag": primary_plan.strategy_tag,
                            "thesis": primary_plan.thesis[:240],
                            "entry_price": float(filled_ord.avg_fill_price or engine.mark_price(sym_name)),
                        }
                for o in primary_plan.orders:
                    _track_primary(o.symbol, engine.submit_order(o))
                for brk in primary_plan.bracket_specs:
                    res_e, _, _ = engine.submit_bracket_order(
                        symbol=brk.symbol,
                        side=brk.side,
                        qty=brk.qty,
                        stop_loss_price=brk.stop_loss_price,
                        take_profit_price=brk.take_profit_price,
                        entry_limit_price=brk.entry_limit_price,
                        horizon_seconds=brk.horizon_seconds,
                        strategy_tag=brk.strategy_tag,
                        thesis=brk.thesis,
                    )
                    _track_primary(brk.symbol, res_e)
                for strat in primary_plan.strategies:
                    for lo in engine.submit_multi_leg_strategy(strat):
                        _track_primary(lo.symbol, lo)

    all_settled = ledger.settled()
    grpo_batch = build_lag_aware_grpo_batch(
        all_settled,
        current_policy_version=policy_version,
        max_policy_lag=args.max_policy_lag,
    )
    mixed_stream = mix_continual_readout_rehearsal(grpo_batch["datums"], sft_rows, sft_share=0.15, seed=args.seed)
    clusters = detect_failure_clusters(all_settled, min_samples=max(4, args.min_cluster_samples))
    four_ch_path = export_settled_to_four_channel(all_settled, out_dir / "four_channel")
    rl_packet_path = out_dir / "disaggregated_rl_packet.json"
    export_disaggregated_rl_packet(
        all_settled,
        rl_packet_path,
        step=policy_version,
        current_policy_version=policy_version,
        max_policy_lag=args.max_policy_lag,
    )
    kb_post = (
        report_delayed_outcomes_to_t3(all_settled, t3_server_url=args.t3_url)
        if getattr(args, "t3_url", None)
        else None
    )
    reflection_summary = None
    if replay_split == "train" and not bool(getattr(args, "no_reflect", False)) and all_settled:
        from natlang_neuralese.trading import run_cohort_reflection_cycle

        reflection_summary = run_cohort_reflection_cycle(
            all_settled,
            compressor=compressor,
            policy_driver=model_driver,
            proposals_path=out_dir / "evolution_proposals.jsonl",
            min_samples=max(4, args.min_cluster_samples),
        )

    (out_dir / "grpo_batch.json").write_text(json.dumps(grpo_batch, indent=2), encoding="utf-8")
    (out_dir / "continual_mixed_stream.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in mixed_stream) + "\n",
        encoding="utf-8",
    )

    from natlang_neuralese.trading.analytics import compute_portfolio_metrics
    from natlang_neuralese.trading.horizon_ledger import _infer_periods_per_year

    active_settled = [r for r in all_settled if not r.is_anchor_hold and r.actions]
    hold_settled = [r for r in all_settled if r.is_anchor_hold or not r.actions]
    active_rews = [float((r.settlement_result or {}).get("reward", 0.0)) for r in active_settled]
    hold_rews = [float((r.settlement_result or {}).get("reward", 0.0)) for r in hold_settled]
    all_rews = [float((r.settlement_result or {}).get("reward", 0.0)) for r in all_settled]
    primary_ppy = _infer_periods_per_year(primary_ts_series) if len(primary_ts_series) >= 2 else 252.0
    primary_metrics = (
        compute_portfolio_metrics(primary_eq_series, primary_bm_series, periods_per_year=primary_ppy).to_dict()
        if advance_primary and len(primary_eq_series) >= 2
        else None
    )

    summary = {
        "ok": True,
        "out_dir": str(out_dir),
        "split": replay_split,
        "anonymized": anon is not None,
        "model_backed": model_driver is not None,
        "natlang_pipeline": (not bool(getattr(args, "flat_prompt", False))) if model_driver is not None else False,
        "advance_primary": advance_primary,
        "groups_opened": groups_opened,
        "pending_remaining": len(ledger.pending()),
        "settled_decisions": len(all_settled),
        "settled_mean_reward": round(sum(all_rews) / len(all_rews), 4) if all_rews else 0.0,
        "settled_pass_rate": round(sum(1 for r in all_settled if (r.settlement_result or {}).get("passed")) / max(1, len(all_settled)), 4),
        "active_trades": len(active_settled),
        "active_pass_rate": round(sum(1 for r in active_settled if (r.settlement_result or {}).get("passed")) / max(1, len(active_settled)), 4) if active_settled else 0.0,
        "active_mean_reward": round(sum(active_rews) / len(active_rews), 4) if active_rews else None,
        "hold_decisions": len(hold_settled),
        "hold_mean_reward": round(sum(hold_rews) / len(hold_rews), 4) if hold_rews else None,
        "model_calls": int(model_driver.total_calls) if model_driver is not None else 0,
        "parse_failures": int(model_driver.parse_failures) if model_driver is not None else 0,
        "parse_failure_rate": (
            round(float(model_driver.parse_failures) / max(1, int(model_driver.total_calls)), 4)
            if model_driver is not None
            else 0.0
        ),
        **({"primary_portfolio_metrics": primary_metrics} if primary_metrics is not None else {}),
        "grpo_datums": grpo_batch["datum_count"],
        "grpo_groups": grpo_batch["group_count"],
        "continual_mixed_items": len(mixed_stream),
        "failure_clusters": [c.__dict__ for c in clusters],
        "four_channel_executor_path": str(four_ch_path),
        "disaggregated_rl_packet_path": str(rl_packet_path),
        **({"reflection": reflection_summary} if reflection_summary is not None else {}),
        **({"t3_kb_outcomes": kb_post} if kb_post is not None else {}),
    }
    print(json.dumps(summary, indent=2))
    return 0


def cmd_live_paper(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import (
        AlpacaOptionsSnapshotClient,
        AlpacaVenueAdapter,
        FinnhubNewsClient,
        FREDMacroClient,
        LiveFeedOrchestrator,
        MultiRSSFeedAggregator,
        PublicCryptoPerpClient,
    )

    alpaca = AlpacaPaperClient()
    use_crypto = bool(getattr(args, "enable_crypto_public", False))
    if not alpaca.configured() and not use_crypto:
        print(
            json.dumps(
                {
                    "ok": False,
                    "error": "No live market quote source configured: set APCA_API_KEY_ID/APCA_API_SECRET_KEY or pass --enable-crypto-public.",
                },
                indent=2,
            )
        )
        return 2

    symbols = [s.strip().upper() for s in args.symbols.split(",") if s.strip()]
    out_dir = Path(args.out_dir).resolve()
    account = alpaca.get_account() if alpaca.configured() else {"equity": 100_000.0, "cash": 100_000.0}
    model_driver = (
        ModelTradingPolicyDriver(
            ModelEndpointConfig(
                base_url=args.model_url,
                model=args.model_name,
                api_key=args.api_key or "",
                temperature=args.temperature,
            )
        )
        if getattr(args, "model_url", None)
        else None
    )

    benchmark_symbol = symbols[0] if symbols else "BTC-PERP"
    fallback_proposer = None
    if model_driver is None and bool(getattr(args, "allow_heuristic_fallback", False)):
        def _heuristic_adapter(
            *,
            frame: ReplayFrame,
            features: Mapping[str, Mapping[str, float]],
            news_events: list[Any],
            instruments: Mapping[str, Any],
            engine: PaperExecutionEngine,
            horizon_seconds: float,
        ) -> list[CandidateTradePlan]:
            return _propose_candidate_group(
                frame_quotes=frame.quotes,
                features=features,
                news_events=list(news_events),
                instruments=instruments,
                engine=engine,
                benchmark_symbol=benchmark_symbol,
                horizon_seconds=horizon_seconds,
            )

        fallback_proposer = _heuristic_adapter

    submit_alpaca_paper = bool(getattr(args, "submit_alpaca_paper", False)) and alpaca.configured()
    broker_client: Any | None = alpaca if submit_alpaca_paper else None

    raw_swing_h = float(getattr(args, "swing_horizon_seconds", 259200.0))
    daemon = TradingLiveDaemon(
        work_dir=out_dir,
        benchmark_symbol=benchmark_symbol,
        initial_cash=float(account.get("equity", 100_000.0)),
        policy_driver=model_driver,
        fallback_proposer=fallback_proposer,
        native_server_url=args.native_server_url,
        lattice_sidecar_url=args.lattice_url,
        t3_server_url=getattr(args, "t3_url", None),
        num_shadow_candidates=getattr(args, "num_candidates", 3),
        default_horizon_seconds=float(getattr(args, "horizon_seconds", 14400.0)),
        swing_horizon_seconds=(raw_swing_h if raw_swing_h > 0.0 else None),
        swing_every_decisions=int(getattr(args, "swing_every_decisions", 4)),
        broker_client=broker_client,
        submit_live_broker_orders=submit_alpaca_paper,
        auto_adopt_broker_drift=bool(getattr(args, "auto_adopt_drift", False)),
    )

    broker_snapshot_fn = None
    if alpaca.configured() and bool(getattr(args, "reconcile_broker", False)):
        alpaca_reconciled_syms = [str(s).upper() for s in symbols]

        def _fetch_alpaca_snapshot() -> dict[str, Any]:
            if AlpacaVenueAdapter.sdk_available():
                snap = dict(
                    AlpacaVenueAdapter(
                        api_key=alpaca.api_key,
                        api_secret=alpaca.api_secret,
                        paper=True,
                    ).fetch_broker_snapshot()
                )
                snap["reconciled_symbols"] = alpaca_reconciled_syms
                return snap
            acct = alpaca.get_account()
            raw_positions = alpaca._request(alpaca.trading_base, "/v2/positions")
            pos_map = {
                str(p["symbol"]).upper(): float(p["qty"])
                for p in (raw_positions or [])
                if isinstance(p, Mapping) and p.get("symbol")
            }
            return {
                "cash": float(acct.get("cash", 0.0)),
                "equity": float(acct.get("equity", 0.0)),
                "positions": pos_map,
                "reconciled_symbols": alpaca_reconciled_syms,
            }

        broker_snapshot_fn = _fetch_alpaca_snapshot

    orch = LiveFeedOrchestrator(
        benchmark_symbol=daemon.benchmark_symbol,
        archive_catalog=daemon.archive_catalog,
    )
    if alpaca.configured():
        orch.register_quote_source("alpaca_quotes", lambda: alpaca.fetch_latest_quotes(symbols))
        orch.register_news_source("alpaca_news", lambda: alpaca.fetch_news(symbols, limit=30))
        opt_client = AlpacaOptionsSnapshotClient(api_key=alpaca.api_key, api_secret=alpaca.api_secret)
        if opt_client.configured():
            orch.register_option_source(
                "alpaca_options",
                lambda qs: opt_client.fetch_option_snapshots(
                    symbols,
                    spot_by_symbol={s: q.mid for s, q in qs.items()},
                ),
            )
    if use_crypto:
        crypto = PublicCryptoPerpClient()
        orch.register_quote_source(
            "binance_perps",
            lambda: crypto.fetch_perp_quotes(("BTCUSDT", "ETHUSDT", "SOLUSDT", "AVAXUSDT", "LINKUSDT")),
        )
        orch.register_microstructure_formatter(crypto.format_microstructure_line)
    edgar = SECEdgarLiveFeed()
    orch.register_news_source("sec_edgar_8k", lambda: edgar.fetch_recent_filings("8-K", count=15))
    rss = MultiRSSFeedAggregator()
    orch.register_news_source("multi_rss", lambda: rss.poll_all(orch.health))
    fred = FREDMacroClient()
    if fred.configured():
        orch.register_news_source("fred_macro", fred.fetch_latest_macro_events)
    finnhub = FinnhubNewsClient()
    if finnhub.configured():
        orch.register_news_source("finnhub_news", finnhub.fetch_market_news)
        orch.register_calendar_source("finnhub_earnings", lambda: finnhub.fetch_earnings_calendar(symbols))

    health_port = daemon.start_health_server(port=int(getattr(args, "health_port", 0))) if getattr(args, "health_port", None) is not None else None
    try:
        reports = daemon.run_continuous(
            orchestrator=orch,
            instruments_fn=lambda qs: {s: infer_instrument_spec(s) for s in qs},
            broker_snapshot_fn=broker_snapshot_fn,
            poll_interval_seconds=float(getattr(args, "poll_seconds", 60.0)),
            decision_every_ticks=int(getattr(args, "decision_every_ticks", 1)),
            max_ticks=(None if int(getattr(args, "max_ticks", 1)) <= 0 else int(getattr(args, "max_ticks", 1))),
            install_signal_handlers=True,
        )
    finally:
        daemon.stop_health_server()

    print(
        json.dumps(
            {
                "ok": True,
                "ticks_run": len(reports),
                "health_port": health_port,
                "submit_alpaca_paper": submit_alpaca_paper,
                "reconcile_broker": broker_snapshot_fn is not None,
                "archive_catalog": str(daemon.archive_catalog.db_path),
                "last_tick": reports[-1] if reports else None,
            },
            indent=2,
        )
    )
    return 0


def cmd_enrich_archive(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import (
        ENRICHED_EQUITY_SYMBOLS,
        ENRICHED_INTRADAY_FLAGSHIPS,
        ENRICHED_UNIVERSE_SYMBOLS,
        enrich_historical_catalog,
    )

    symbols = tuple(s.strip().upper() for s in args.symbols.split(",") if s.strip()) if args.symbols else ENRICHED_UNIVERSE_SYMBOLS
    equities = tuple(s.strip().upper() for s in args.equities.split(",") if s.strip()) if args.equities else ENRICHED_EQUITY_SYMBOLS
    intraday = tuple(s.strip().upper() for s in args.intraday_symbols.split(",") if s.strip()) if args.intraday_symbols else ENRICHED_INTRADAY_FLAGSHIPS
    report = enrich_historical_catalog(
        Path(args.db).resolve(),
        symbols=symbols,
        equity_symbols=equities,
        intraday_symbols=intraday,
        start_date=args.start_date,
        finnhub_days_back=int(args.finnhub_days),
        intraday_days_back=int(args.intraday_days),
        intraday_multiplier=int(args.intraday_minutes),
        max_sec_per_symbol=int(args.max_sec_per_symbol),
        include_intraday=not bool(args.no_intraday),
        include_options=not bool(args.no_options),
        include_gdelt=not bool(args.no_gdelt),
        include_fnspid_hf=not bool(args.no_fnspid),
        export_parquet_dir=Path(args.export_parquet_dir).resolve() if args.export_parquet_dir else None,
    )
    print(json.dumps(report, indent=2))
    return 0


def cmd_scale_archive(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import build_scaled_institutional_archive

    report = build_scaled_institutional_archive(
        Path(args.out_dir).resolve(),
        max_total_databento_usd=float(args.max_databento_usd),
        daily_start_date=args.start_date,
        finnhub_days_back=int(args.finnhub_days),
        fnspid_max_rows=int(args.fnspid_rows),
        max_sec_per_symbol=int(args.max_sec_per_symbol),
        include_opra_multi_regime=not bool(args.no_opra),
        include_intraday_1m=not bool(args.no_intraday_1m),
    )
    print(json.dumps(report, indent=2))
    return 0


def cmd_repair_pit(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading.historical_acquire import (
        repair_catalog_pit_timestamps,
    )

    report = repair_catalog_pit_timestamps(Path(args.db).resolve())
    print(json.dumps(report, indent=2))
    return 0


def cmd_promote_checkpoint(args: argparse.Namespace) -> int:
    """Evaluate candidate vs baseline trading checkpoints across multi-regime held-out windows and gate live promotion."""
    import subprocess
    from natlang_neuralese.trading import judge_trading_checkpoint_promotion

    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)

    # Default multi-regime 2026 held-out windows (choppy Q1, trending Q2, pullback Q3, rally Q4)
    raw_windows = list(args.window or ())
    if not raw_windows:
        raw_windows = [
            "2026_q1_vol:2026-02-01:2026-02-25",
            "2026_q2_trend:2026-05-01:2026-05-25",
            "2026_q3_pullback:2026-09-01:2026-09-25",
            "2026_q4_rally:2026-11-01:2026-11-25",
        ]

    def _run_window(label: str, model_url: str, model_name: str, win_tag: str, start_d: str, end_d: str) -> dict[str, Any]:
        win_dir = out_dir / f"{label}_{win_tag}"
        win_dir.mkdir(parents=True, exist_ok=True)
        ns = argparse.Namespace(
            out_dir=str(win_dir),
            catalog_db=args.catalog_db,
            start_date=start_d,
            end_date=end_d,
            benchmark_symbol=args.benchmark_symbol,
            steps=int(args.steps_per_window),
            bar_seconds=float(args.bar_seconds),
            horizon_bars=int(args.horizon_bars),
            decision_every=int(args.decision_every),
            initial_cash=1_000_000.0,
            policy_version=1,
            max_policy_lag=32,
            min_cluster_samples=6,
            seed=int(args.seed),
            no_anonymize=False,
            native_server_url=None,
            lattice_url=getattr(args, "lattice_url", None),
            t3_url=None,
            model_url=model_url,
            model_name=model_name,
            api_key=args.api_key or "",
            temperature=float(args.temperature),
            num_candidates=int(args.num_candidates),
            split="holdout",
            advance_primary=True,
            flat_prompt=False,
            no_auto_vol_brackets=False,
            no_reflect=True,
        )
        # Capture JSON summary written by cmd_replay_rl
        import io
        from contextlib import redirect_stdout

        buf = io.StringIO()
        with redirect_stdout(buf):
            cmd_replay_rl(ns)
        return dict(json.loads(buf.getvalue()))

    regime_results: list[dict[str, Any]] = []
    for spec in raw_windows:
        parts = spec.split(":")
        if len(parts) != 3:
            raise ValueError(f"--window expects TAG:START_DATE:END_DATE, got {spec!r}")
        w_tag, s_d, e_d = parts
        base_sum = _run_window("baseline", args.baseline_url, args.baseline_model, w_tag, s_d, e_d)
        cand_sum = _run_window("candidate", args.candidate_url, args.candidate_model, w_tag, s_d, e_d)
        cand_pm = cand_sum.get("primary_portfolio_metrics") or {}
        regime_results.append(
            {
                "regime_tag": w_tag,
                "start_date": s_d,
                "end_date": e_d,
                "baseline_reward": float(base_sum.get("settled_mean_reward", 0.0)),
                "candidate_reward": float(cand_sum.get("settled_mean_reward", 0.0)),
                "baseline_active_trades": int(base_sum.get("active_trades", 0)),
                "candidate_active_trades": int(cand_sum.get("active_trades", 0)),
                "candidate_active_pass_rate": float(cand_sum.get("active_pass_rate", 0.0)),
                "candidate_max_drawdown": float(cand_pm.get("max_drawdown", 0.0)),
                "candidate_primary_return": float(cand_pm.get("total_return", 0.0)),
                "candidate_parse_failure_rate": float(cand_sum.get("parse_failure_rate", 0.0)),
            }
        )

    receipt_path = out_dir / "promotion_receipt.json"
    verdict = judge_trading_checkpoint_promotion(
        regime_results,
        baseline_label=args.baseline_model,
        candidate_label=args.candidate_model,
        min_aggregate_lift=float(args.min_lift),
        max_single_regime_regression=float(args.max_regime_regression),
        max_allowed_drawdown=float(args.max_drawdown),
        min_active_trades=int(args.min_active_trades),
        min_active_pass_rate=float(args.min_active_pass_rate),
        num_trials=int(args.num_trials),
        receipt_path=receipt_path,
    )

    if verdict["admitted"] and bool(getattr(args, "apply_live_proxy", False)) and getattr(args, "candidate_sampler_path", None):
        import shlex

        unit_name = str(args.live_proxy_unit or f"tinker-trading-proxy-{int(datetime.now(UTC).timestamp())}")
        old_unit = str(args.stop_proxy_unit or "").strip()
        if old_unit:
            subprocess.run(["systemctl", "--user", "stop", old_unit], check=False)
        repo_q = shlex.quote(str(REPO_ROOT))
        py_q = shlex.quote(sys.executable)
        pypath_q = shlex.quote(f"{REPO_ROOT / 'training' / 'neuralese'}:{REPO_ROOT}")
        sampler_q = shlex.quote(str(args.candidate_sampler_path))
        model_q = shlex.quote(str(args.candidate_model))
        launch_cmd = [
            sys.executable,
            str(REPO_ROOT / "scripts" / "memory_ledger.py"),
            "run",
            "--unit",
            unit_name,
            "--class",
            "service",
            "--priority",
            "high",
            "--budget-gb",
            "2",
            "--no-resumable",
            "--workdir",
            str(REPO_ROOT),
            "--",
            "bash",
            "-lc",
            (
                f"set -euo pipefail; cd {repo_q}; "
                'export TINKER_API_KEY="${TINKER_API_KEY:-$(cat "$HOME/tinker")}"; '
                f"export PYTHONPATH={pypath_q}; "
                f"exec {py_q} -u scripts/neuralese_data/serve_tinker_openai.py "
                f"--sampler-path {sampler_q} --model-label {model_q} "
                f"--port {int(args.live_proxy_port)} --temperature 0.3 --top-p 0.95 --sample-timeout-s 240"
            ),
        ]
        proc = subprocess.run(launch_cmd, capture_output=True, text=True, check=False)
        verdict["live_proxy_rotation"] = {
            "unit": unit_name,
            "stopped_unit": old_unit or None,
            "returncode": proc.returncode,
            "stdout": proc.stdout[-400:],
            "stderr": proc.stderr[-400:],
        }
        receipt_path.write_text(json.dumps(verdict, indent=2, ensure_ascii=False), encoding="utf-8")

    print(json.dumps(verdict, indent=2))
    return 0 if verdict["admitted"] else 3


def cmd_reflect(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import run_cohort_reflection_cycle

    ledger = PendingHorizonLedger(Path(args.ledger).resolve())
    compressor = MarketFirehoseCompressor(lattice_sidecar_url=getattr(args, "lattice_url", None))
    driver = (
        ModelTradingPolicyDriver(
            ModelEndpointConfig(
                base_url=args.model_url,
                model=args.model_name,
                api_key=args.api_key or "",
                temperature=0.1,
            )
        )
        if getattr(args, "model_url", None)
        else None
    )
    proposals_p = Path(args.proposals_out).resolve() if getattr(args, "proposals_out", None) else (Path(args.ledger).resolve().parent / "evolution_proposals.jsonl")
    report = run_cohort_reflection_cycle(
        ledger.settled(),
        compressor=compressor,
        policy_driver=driver,
        proposals_path=proposals_p,
        min_samples=int(args.min_samples),
    )
    print(json.dumps(report, indent=2))
    return 0


def cmd_opsd_hindsight(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import (
        PointInTimeCatalog,
        run_causal_best_trades_opsd_pipeline,
    )

    cat = PointInTimeCatalog(Path(args.catalog_db).resolve())
    start_ts = _parse_date_ts(getattr(args, "start_date", None))
    end_ts = _parse_date_ts(getattr(args, "end_date", None), end_of_day=True)
    extra_kwargs: dict[str, Any] = {
        "start_ts": start_ts,
        "end_ts": end_ts,
        "lattice_sidecar_url": getattr(args, "lattice_url", None),
        "require_live_model": bool(getattr(args, "require_live_model", False)),
    }
    sig = inspect.signature(run_causal_best_trades_opsd_pipeline)
    accepts_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in sig.parameters.values())
    filtered_extra = (
        extra_kwargs
        if accepts_var_kw
        else {k: v for k, v in extra_kwargs.items() if k in sig.parameters}
    )

    summary = run_causal_best_trades_opsd_pipeline(
        cat,
        out_dir=Path(args.out_dir).resolve(),
        split=args.split,
        benchmark_symbol=args.benchmark_symbol,
        max_sessions=int(args.max_sessions),
        horizon_days=int(args.horizon_days),
        top_k_trades_per_day=int(args.top_k),
        min_net_alpha_bps=float(args.min_alpha_bps),
        min_clean_score=float(args.min_clean_score),
        min_predictability=float(args.min_predictability),
        enable_reasoning_rl=not bool(args.no_reasoning_rl),
        reasoning_rl_group_size=int(args.group_size),
        max_research_turns=int(args.max_turns),
        intraday_mode=bool(args.intraday),
        model_url=args.model_url,
        score_model_url=args.score_model_url,
        model_name=args.model_name,
        api_key=args.api_key or "",
        temperature=float(args.temperature),
        **filtered_extra,
    )
    print(json.dumps(summary, indent=2))
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="NatLang Evolve Trading Harness")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("bridges", help="Check installed off-the-shelf trading/data libraries")

    p_sft = sub.add_parser("sft-readout", help="Generate Neuralese compression prompted-readout SFT JSONL")
    p_sft.add_argument("--out", required=True, help="Output JSONL path")
    p_sft.add_argument("--seesaw-out-dir", default=None, help="Optional dir for train_lattice_position_memory.py sources/consumers/held JSONL")
    p_sft.add_argument("--catalog-db", default=None, help="Optional real SQLite PointInTimeCatalog DB for real-catalog readout SFT")
    p_sft.add_argument("--start-date", default=None, help="Optional inclusive start date (YYYY-MM-DD or epoch) for --catalog-db")
    p_sft.add_argument("--end-date", default=None, help="Optional inclusive end date (YYYY-MM-DD or epoch) for --catalog-db")
    p_sft.add_argument("--benchmark-symbol", default="SPY")
    p_sft.add_argument("--steps", type=int, default=None)
    p_sft.add_argument("--stride", type=int, default=4)
    p_sft.add_argument("--seed", type=int, default=42)
    p_sft.add_argument("--no-anonymize", action="store_true")
    p_sft.add_argument("--native-server-url", default=None)
    p_sft.add_argument("--lattice-url", default=None)

    p_rep = sub.add_parser("repair-pit", help="Repair point-in-time timestamps in an existing SQLite trading catalog")
    p_rep.add_argument("--db", required=True, help="SQLite PIT catalog path")

    p_cat = sub.add_parser("ingest-catalog", help="Ingest real FNSPID/OHLCV/GDELT archives into out-of-core SQLite PIT catalog")
    p_cat.add_argument("--db", required=True, help="SQLite catalog path")
    p_cat.add_argument("--ohlcv", action="append", help="SYMBOL:CSV_PATH (repeatable)")
    p_cat.add_argument("--fnspid", action="append", help="FNSPID CSV path (repeatable)")
    p_cat.add_argument("--gdelt", action="append", help="GDELT CSV path (repeatable)")
    p_cat.add_argument("--max-rows", type=int, default=None)

    p_acq = sub.add_parser("acquire-real", help="Acquire real multi-year bars, splits/dividends, SEC EDGAR filings, GDELT v2, and options into SQLite PIT catalog")
    p_acq.add_argument("--db", required=True, help="Output SQLite PIT catalog path")
    p_acq.add_argument("--symbols", default="SPY,QQQ,TLT,GLD,NVDA,MSFT,AAPL,AMD,JPM,GS,XOM,LLY")
    p_acq.add_argument("--start-date", default="2021-01-01")
    p_acq.add_argument("--max-sec-per-symbol", type=int, default=60)
    p_acq.add_argument("--max-gdelt-events", type=int, default=200)
    p_acq.add_argument("--no-options", action="store_true")
    p_acq.add_argument("--no-sec", action="store_true")
    p_acq.add_argument("--no-gdelt", action="store_true")
    p_acq.add_argument("--include-fnspid-hf", action="store_true")
    p_acq.add_argument("--export-parquet-dir", default=None, help="Optional NautilusTrader/Qlib Parquet output dir")

    p_rl = sub.add_parser("replay-rl", help="Run anonymized multi-regime or real-catalog replay with shadow GRPO & horizon settlement")
    p_rl.add_argument("--out-dir", required=True, help="Output directory for ledger, GRPO batch, RL packet, and four-channel stream")
    p_rl.add_argument("--catalog-db", default=None, help="Optional real SQLite PointInTimeCatalog DB to replay instead of synthetic generator")
    p_rl.add_argument("--start-date", default=None, help="Optional inclusive start date (YYYY-MM-DD or epoch) for --catalog-db")
    p_rl.add_argument("--end-date", default=None, help="Optional inclusive end date (YYYY-MM-DD or epoch) for --catalog-db")
    p_rl.add_argument("--benchmark-symbol", default="SPY")
    p_rl.add_argument("--steps", type=int, default=None)
    p_rl.add_argument("--bar-seconds", type=float, default=3600.0)
    p_rl.add_argument("--horizon-bars", type=int, default=4)
    p_rl.add_argument("--decision-every", type=int, default=4)
    p_rl.add_argument("--initial-cash", type=float, default=1_000_000.0)
    p_rl.add_argument("--policy-version", type=int, default=1)
    p_rl.add_argument("--max-policy-lag", type=int, default=32)
    p_rl.add_argument("--min-cluster-samples", type=int, default=6)
    p_rl.add_argument("--seed", type=int, default=42)
    p_rl.add_argument("--no-anonymize", action="store_true")
    p_rl.add_argument("--native-server-url", default=None)
    p_rl.add_argument("--lattice-url", default=None)
    p_rl.add_argument("--t3-url", default=None, help="Optional T3 compile-site server URL for delayed KB outcome POSTs")
    p_rl.add_argument("--model-url", default=None, help="Optional OpenAI-compatible / NatLang / SGLang inference endpoint URL")
    p_rl.add_argument("--model-name", default="lfm3-trading")
    p_rl.add_argument("--api-key", default="")
    p_rl.add_argument("--temperature", type=float, default=0.7)
    p_rl.add_argument("--num-candidates", type=int, default=3)
    p_rl.add_argument("--split", default="train", choices=["train", "holdout", "sanity"], help="Ledger split tag")
    p_rl.add_argument("--advance-primary", action="store_true", help="Execute candidate 0 on the primary portfolio to measure compounded walk-forward equity")
    p_rl.add_argument("--flat-prompt", action="store_true", help="Use single-turn flat prompt instead of multi-stage NatLang .nl kernel")
    p_rl.add_argument("--no-auto-vol-brackets", action="store_true", help="Disable default volatility-calibrated brackets on directional market orders")
    p_rl.add_argument("--no-reflect", action="store_true", help="Disable automatic closed-loop cohort reflection at end of train replays")

    p_live = sub.add_parser("live-paper", help="Run continuous live paper trading & archival daemon across multi-source feeds")
    p_live.add_argument("--symbols", default="SPY,QQQ,NVDA,MSFT,AAPL,TLT,GLD")
    p_live.add_argument("--out-dir", required=True)
    p_live.add_argument("--enable-crypto-public", action="store_true", help="Include zero-key Binance Futures BTC/ETH perp quotes & funding")
    p_live.add_argument("--submit-alpaca-paper", action="store_true", help="Route accepted primary equity/ETF orders to Alpaca Paper REST API")
    p_live.add_argument("--reconcile-broker", action="store_true", help="Reconcile local OMS cash/positions against live Alpaca Paper account before entries")
    p_live.add_argument("--auto-adopt-drift", action="store_true", help="Automatically adopt broker cash/position snapshot when reconciliation detects drift")
    p_live.add_argument("--horizon-seconds", type=float, default=14400.0, help="Default fast intraday sleeve horizon in seconds")
    p_live.add_argument("--swing-horizon-seconds", type=float, default=259200.0, help="Multi-day swing sleeve horizon in seconds (0 disables swing sleeve)")
    p_live.add_argument("--swing-every-decisions", type=int, default=4, help="Run the multi-day swing sleeve every N decision cycles when equities are live")
    p_live.add_argument("--decision-every-ticks", type=int, default=1, help="Open a new shadow GRPO decision group every N ticks")
    p_live.add_argument("--allow-heuristic-fallback", action="store_true", help="Use institutional heuristic proposer when --model-url is omitted")
    p_live.add_argument("--poll-seconds", type=float, default=60.0)
    p_live.add_argument("--max-ticks", type=int, default=1)
    p_live.add_argument("--health-port", type=int, default=None)
    p_live.add_argument("--native-server-url", default=None)
    p_live.add_argument("--lattice-url", default=None)
    p_live.add_argument("--t3-url", default=None)
    p_live.add_argument("--model-url", default=None)
    p_live.add_argument("--model-name", default="lfm3-trading")
    p_live.add_argument("--api-key", default="")
    p_live.add_argument("--temperature", type=float, default=0.7)
    p_live.add_argument("--num-candidates", type=int, default=3)

    p_enr = sub.add_parser(
        "enrich-archive",
        help="Enrich historical PIT archive using Tiingo, Massive intraday, FRED macro, Finnhub company news, SEC EDGAR, options, GDELT, FNSPID",
    )
    p_enr.add_argument("--db", required=True, help="Output SQLite PIT catalog path")
    p_enr.add_argument("--symbols", default="", help="Optional comma-separated daily universe (default 24 cross-asset symbols)")
    p_enr.add_argument("--equities", default="", help="Optional comma-separated equity symbols for SEC + Finnhub company news")
    p_enr.add_argument("--intraday-symbols", default="", help="Optional comma-separated flagship symbols for Massive intraday pull")
    p_enr.add_argument("--start-date", default="2020-01-01")
    p_enr.add_argument("--finnhub-days", type=int, default=180)
    p_enr.add_argument("--intraday-days", type=int, default=45)
    p_enr.add_argument("--intraday-minutes", type=int, default=15)
    p_enr.add_argument("--max-sec-per-symbol", type=int, default=120)
    p_enr.add_argument("--no-intraday", action="store_true")
    p_enr.add_argument("--no-options", action="store_true")
    p_enr.add_argument("--no-gdelt", action="store_true")
    p_enr.add_argument("--no-fnspid", action="store_true")
    p_enr.add_argument("--export-parquet-dir", default=None)

    p_sc = sub.add_parser(
        "scale-archive",
        help="Build full multi-year survivorship-bias-free institutional archive (56 equities, 10 delistings, 10 CME futures, OPRA options, 1m intraday, 16 FRED, 32 SEC, 20 Finnhub, 15k FNSPID)",
    )
    p_sc.add_argument("--out-dir", required=True, help="Output directory for institutional_real_pit.sqlite, intraday_1m_pit.sqlite, and Parquet")
    p_sc.add_argument("--max-databento-usd", type=float, default=10.0, help="Hard cumulative USD cap across all Databento pulls")
    p_sc.add_argument("--start-date", default="2018-01-01")
    p_sc.add_argument("--finnhub-days", type=int, default=365)
    p_sc.add_argument("--fnspid-rows", type=int, default=15000)
    p_sc.add_argument("--max-sec-per-symbol", type=int, default=200)
    p_sc.add_argument("--no-opra", action="store_true")
    p_sc.add_argument("--no-intraday-1m", action="store_true")

    p_opsd = sub.add_parser(
        "opsd-hindsight",
        help="Run Causal Best-Trades-of-the-Day Multi-Turn Reasoning-RL + OPSD pipeline on a train-split SQLite catalog",
    )
    p_opsd.add_argument("--catalog-db", required=True, help="SQLite PointInTimeCatalog DB path")
    p_opsd.add_argument("--out-dir", required=True, help="Output directory for JOLT+ OPSD packet, GRPO batch, & verified SFT traces")
    p_opsd.add_argument("--split", default="train", help="Must be 'train' (enforced fail-closed)")
    p_opsd.add_argument("--start-date", default=None, help="Optional inclusive start date (YYYY-MM-DD or epoch)")
    p_opsd.add_argument("--end-date", default=None, help="Optional inclusive end date (YYYY-MM-DD or epoch)")
    p_opsd.add_argument("--benchmark-symbol", default="SPY")
    p_opsd.add_argument("--max-sessions", type=int, default=30)
    p_opsd.add_argument("--horizon-days", type=int, default=1)
    p_opsd.add_argument("--top-k", type=int, default=3)
    p_opsd.add_argument("--min-alpha-bps", type=float, default=45.0)
    p_opsd.add_argument("--min-clean-score", type=float, default=0.65)
    p_opsd.add_argument("--min-predictability", type=float, default=0.35)
    p_opsd.add_argument("--group-size", type=int, default=4, help="Number of Reasoning-RL Teacher rollouts per GRPO group")
    p_opsd.add_argument("--max-turns", type=int, default=6, help="Max multi-turn research tool calls per rollout")
    p_opsd.add_argument("--intraday", action="store_true", help="Scan intraday multi-bar sessions instead of daily close-to-close")
    p_opsd.add_argument("--no-reasoning-rl", action="store_true", help="Disable multi-turn Reasoning-RL sandbox search")
    p_opsd.add_argument("--model-url", default=None, help="Optional live OpenAI-compatible Teacher LLM endpoint for tool-calling Reasoning RL")
    p_opsd.add_argument("--score-model-url", default=None, help="Optional live student /v1/completions logprob scorer for segmented action-likelihood lift")
    p_opsd.add_argument("--lattice-url", default=None, help="Optional Differentiable Lattice KB sidecar URL")
    p_opsd.add_argument("--require-live-model", action="store_true", help="Fail closed if live Teacher LLM endpoint is unavailable")
    p_opsd.add_argument("--model-name", default="lfm3-trading")
    p_opsd.add_argument("--api-key", default="")
    p_opsd.add_argument("--temperature", type=float, default=0.7)

    p_ref = sub.add_parser(
        "reflect",
        help="Run closed-loop cohort reflection (diagnoseSettledCohort.nl + winning cluster distillation) and write regime lessons to Lattice KB",
    )
    p_ref.add_argument("--ledger", required=True, help="Path to pending_horizons.jsonl")
    p_ref.add_argument("--lattice-url", default=None, help="Optional Lattice KB sidecar URL")
    p_ref.add_argument("--proposals-out", default=None, help="Optional evolution_proposals.jsonl output path")
    p_ref.add_argument("--min-samples", type=int, default=6)
    p_ref.add_argument("--model-url", default=None, help="Optional LLM endpoint for diagnoseSettledCohort.nl")
    p_ref.add_argument("--model-name", default="lfm3-trading")
    p_ref.add_argument("--api-key", default="")

    p_prom = sub.add_parser(
        "promote-checkpoint",
        help="Multi-regime held-out walk-forward admission gate comparing candidate vs incumbent trading checkpoints",
    )
    p_prom.add_argument("--catalog-db", required=True, help="SQLite PointInTimeCatalog DB path")
    p_prom.add_argument("--out-dir", required=True, help="Output directory for per-window evals and promotion_receipt.json")
    p_prom.add_argument("--baseline-url", required=True, help="Incumbent model OpenAI-compatible URL")
    p_prom.add_argument("--baseline-model", required=True, help="Incumbent model label")
    p_prom.add_argument("--candidate-url", required=True, help="Candidate model OpenAI-compatible URL")
    p_prom.add_argument("--candidate-model", required=True, help="Candidate model label")
    p_prom.add_argument("--window", action="append", help="Held-out window TAG:START_DATE:END_DATE (repeatable)")
    p_prom.add_argument("--benchmark-symbol", default="SPY")
    p_prom.add_argument("--steps-per-window", type=int, default=120)
    p_prom.add_argument("--bar-seconds", type=float, default=3600.0)
    p_prom.add_argument("--horizon-bars", type=int, default=24)
    p_prom.add_argument("--decision-every", type=int, default=12)
    p_prom.add_argument("--num-candidates", type=int, default=2)
    p_prom.add_argument("--temperature", type=float, default=0.3)
    p_prom.add_argument("--api-key", default="")
    p_prom.add_argument("--lattice-url", default=None)
    p_prom.add_argument("--seed", type=int, default=42)
    p_prom.add_argument("--min-lift", type=float, default=0.0)
    p_prom.add_argument("--max-regime-regression", type=float, default=0.12)
    p_prom.add_argument("--max-drawdown", type=float, default=0.12)
    p_prom.add_argument("--min-active-trades", type=int, default=2)
    p_prom.add_argument("--min-active-pass-rate", type=float, default=0.20)
    p_prom.add_argument("--num-trials", type=int, default=1)
    p_prom.add_argument("--apply-live-proxy", action="store_true", help="Rotate the live trading proxy via memory_ledger.py if admitted")
    p_prom.add_argument("--candidate-sampler-path", default=None, help="Tinker sampler_weights path for --apply-live-proxy")
    p_prom.add_argument("--live-proxy-port", type=int, default=18712)
    p_prom.add_argument("--live-proxy-unit", default=None)
    p_prom.add_argument("--stop-proxy-unit", default=None)

    args = parser.parse_args(argv)
    if args.cmd == "bridges":
        return cmd_bridges(args)
    if args.cmd == "acquire-real":
        return cmd_acquire_real(args)
    if args.cmd == "enrich-archive":
        return cmd_enrich_archive(args)
    if args.cmd == "scale-archive":
        return cmd_scale_archive(args)
    if args.cmd == "sft-readout":
        return cmd_sft_readout(args)
    if args.cmd == "repair-pit":
        return cmd_repair_pit(args)
    if args.cmd == "ingest-catalog":
        return cmd_ingest_catalog(args)
    if args.cmd == "replay-rl":
        return cmd_replay_rl(args)
    if args.cmd == "live-paper":
        return cmd_live_paper(args)
    if args.cmd == "opsd-hindsight":
        return cmd_opsd_hindsight(args)
    if args.cmd == "reflect":
        return cmd_reflect(args)
    if args.cmd == "promote-checkpoint":
        return cmd_promote_checkpoint(args)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
