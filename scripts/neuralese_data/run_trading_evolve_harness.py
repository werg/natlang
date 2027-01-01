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
) -> list[CandidateTradePlan]:
    """Generate a diverse set of institutional candidate plans (catalyst-driven, momentum, pairs-neutral, contrarian)."""
    eq = max(1.0, engine.equity())
    plans: list[CandidateTradePlan] = []

    # Candidate 0: Catalyst-driven non-rumor directional + benchmark beta hedge
    actionable = [e for e in news_events if e.category != "rumor" and e.symbols]
    if actionable:
        top_ev = max(actionable, key=lambda e: (e.importance, e.timestamp))
        sym = top_ev.symbols[0]
        q = frame_quotes.get(sym)
        bm_q = frame_quotes.get(benchmark_symbol)
        if q is not None and sym != benchmark_symbol:
            bullish = (top_ev.sentiment_hint or 0.0) >= 0.0
            target_notional = eq * 0.10
            qty = max(1.0, round(target_notional / max(1e-6, q.mid)))
            orders = [
                Order(
                    symbol=sym,
                    side=OrderSide.BUY if bullish else OrderSide.SELL,
                    qty=qty,
                    order_type=OrderType.MARKET,
                    strategy_tag="event_catalyst",
                    thesis=top_ev.headline,
                )
            ]
            if bm_q is not None:
                hedge_qty = max(1.0, round((target_notional * 0.75) / max(1e-6, bm_q.mid)))
                orders.append(
                    Order(
                        symbol=benchmark_symbol,
                        side=OrderSide.SELL if bullish else OrderSide.BUY,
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

    # Candidate 1: Cross-sectional market-neutral pairs spread (long strongest, short weakest)
    ranked = [
        (s, f) for s, f in sorted(features.items(), key=lambda kv: kv[1]["ret_5"], reverse=True)
        if s != benchmark_symbol and s in frame_quotes and s in instruments
    ]
    if len(ranked) >= 2:
        long_sym, _ = ranked[0]
        short_sym, _ = ranked[-1]
        leg_notional = eq * 0.08
        l_qty = max(1.0, round(leg_notional / max(1e-6, frame_quotes[long_sym].mid)))
        s_qty = max(1.0, round(leg_notional / max(1e-6, frame_quotes[short_sym].mid)))
        strat = build_pairs_spread(
            long_spec=instruments[long_sym],
            short_spec=instruments[short_sym],
            long_qty=l_qty,
            short_qty=s_qty,
            horizon_seconds=horizon_seconds,
            thesis=f"Cross-sectional momentum pair long {long_sym} / short {short_sym}",
        )
        plans.append(
            CandidateTradePlan(
                strategies=[strat],
                horizon_seconds=horizon_seconds,
                strategy_tag="pairs_spread",
                catalyst_category="cross_sectional",
                thesis=strat.thesis,
            )
        )

    # Candidate 2: Mean-reversion fade on most oversold liquid name
    by_z = [
        (s, f) for s, f in sorted(features.items(), key=lambda kv: kv[1]["zscore_20"])
        if s != benchmark_symbol and s in frame_quotes
    ]
    if by_z:
        sym, f = by_z[0]
        q = frame_quotes[sym]
        qty = max(1.0, round((eq * 0.08) / max(1e-6, q.mid)))
        plans.append(
            CandidateTradePlan(
                orders=[
                    Order(
                        symbol=sym,
                        side=OrderSide.BUY if f["zscore_20"] <= 0.0 else OrderSide.SELL,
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

    return plans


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
            )
        )
        if getattr(args, "model_url", None)
        else None
    )

    for frame, cas in frame_iter:
        for ca in cas:
            apply_corporate_action(engine, ca)
            for sh in shadows._shadows.values():
                apply_corporate_action(sh, ca)
        engine.on_market_update(frame.quotes)
        settled_now = shadows.on_market_step(frame.quotes, frame.new_events)
        if settled_now:
            policy_version += 1

        comp_state = compressor.compress_decision_state(
            frame=frame,
            engine=engine,
            instruments=instruments,
            pit_scope=f"pit:{int(frame.timestamp)}",
        )
        ticker_text, feats = compressor.format_full_market_ticker(frame.quotes, instruments)
        news_text, news_items = compressor.format_news_firehose(now_ts=frame.timestamp)

        if frame.step_index >= 6 and frame.step_index % max(1, args.decision_every) == 0 and benchmark_symbol in engine.quotes:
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
                )
            else:
                candidates = _propose_candidate_group(
                    frame_quotes=frame.quotes,
                    features=feats,
                    news_events=news_items,
                    instruments=instruments,
                    engine=engine,
                    benchmark_symbol=benchmark_symbol,
                    horizon_seconds=horizon_seconds,
                )
            if candidates:
                shadows.open_shadow_group(
                    base_engine=engine,
                    candidates=candidates,
                    policy_version=policy_version,
                    regime_tag=frame.regime_label,
                    compressed_state_ref=comp_state.to_dict(),
                    split="train",
                    include_hold_anchor=True,
                )
                groups_opened += 1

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

    (out_dir / "grpo_batch.json").write_text(json.dumps(grpo_batch, indent=2), encoding="utf-8")
    (out_dir / "continual_mixed_stream.jsonl").write_text(
        "\n".join(json.dumps(x, ensure_ascii=False) for x in mixed_stream) + "\n",
        encoding="utf-8",
    )

    summary = {
        "ok": True,
        "out_dir": str(out_dir),
        "anonymized": anon is not None,
        "model_backed": model_driver is not None,
        "groups_opened": groups_opened,
        "pending_remaining": len(ledger.pending()),
        "settled_decisions": len(all_settled),
        "grpo_datums": grpo_batch["datum_count"],
        "grpo_groups": grpo_batch["group_count"],
        "continual_mixed_items": len(mixed_stream),
        "failure_clusters": [c.__dict__ for c in clusters],
        "four_channel_executor_path": str(four_ch_path),
        "disaggregated_rl_packet_path": str(rl_packet_path),
        **({"t3_kb_outcomes": kb_post} if kb_post is not None else {}),
    }
    print(json.dumps(summary, indent=2))
    return 0


def cmd_live_paper(args: argparse.Namespace) -> int:
    from natlang_neuralese.trading import (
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
    if use_crypto:
        crypto = PublicCryptoPerpClient()
        orch.register_quote_source(
            "binance_perps",
            lambda: crypto.fetch_perp_quotes(("BTCUSDT", "ETHUSDT", "SOLUSDT", "AVAXUSDT", "LINKUSDT")),
        )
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

    p_live = sub.add_parser("live-paper", help="Run continuous live paper trading & archival daemon across multi-source feeds")
    p_live.add_argument("--symbols", default="SPY,QQQ,NVDA,MSFT,AAPL,TLT,GLD")
    p_live.add_argument("--out-dir", required=True)
    p_live.add_argument("--enable-crypto-public", action="store_true", help="Include zero-key Binance Futures BTC/ETH perp quotes & funding")
    p_live.add_argument("--submit-alpaca-paper", action="store_true", help="Route accepted primary equity/ETF orders to Alpaca Paper REST API")
    p_live.add_argument("--reconcile-broker", action="store_true", help="Reconcile local OMS cash/positions against live Alpaca Paper account before entries")
    p_live.add_argument("--auto-adopt-drift", action="store_true", help="Automatically adopt broker cash/position snapshot when reconciliation detects drift")
    p_live.add_argument("--horizon-seconds", type=float, default=14400.0, help="Default trade horizon in seconds")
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
    return 1


if __name__ == "__main__":
    raise SystemExit(main())
