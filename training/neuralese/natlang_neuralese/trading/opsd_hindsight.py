"""Causal Best-Trades-of-the-Day Hindsight OPSD (On-Policy Self-Distillation) for Trading RL.

This module implements a leakage-proof, causally grounded OPSD pipeline that integrates directly
with NatLang's JOLT+ self-teaching engine (``rl/jolt.py`` & ``rl/privileged_context.py``):

1. **Ex-Post Best-Trades-of-the-Day Oracle Scanner** (``split == "train"`` ONLY):
   Scans each trading session across single-name longs/shorts and cross-asset relative-value pairs,
   scoring candidates by **cost-adjusted, beta-hedged idiosyncratic alpha divided by path adverse
   excursion** (clean realized Calmar / IR), and selects the top-K **uncorrelated** best trades.

2. **Strict Point-in-Time Forensic Source Hunter & Causal Predictability Gate**:
   Searches strictly pre-entry (``published_ts <= t_entry``) news, SEC EDGAR 8-K/10-Q/Form-4 filings,
   FRED macro shocks, entity/supply-chain spillovers, and pre-entry microstructure anomalies
   (volume surge, relative-strength/pairs dislocation). Simultaneously audits post-entry windows
   ``(t_entry, t_exit]`` ONLY to detect unforeseeable post-entry surprise shocks:
   - **Causally foreseeable trade** -> admitted for **Positive Trade OPSD** (with verified pre-entry sources).
   - **Unforeseeable post-entry shock / pure noise** -> converted into an **Epistemic Abstention (HOLD) OPSD**
     target so forward-KL self-distillation NEVER trains the student on post-hoc superstition.

3. **Teacher Reasoning RL & Anti-Leakage Verifier**:
   Scores privileged teacher rollouts on (a) trade-match accuracy (single or multi-trade), (b) strict
   pre-entry citation faithfulness (zero hallucinated or post-entry IDs), and (c) zero hindsight
   leakage (rejects any chain-of-thought mentioning future prices, outcomes, or hindsight).

4. **JOLT+ OPSD & Verified Expert-Iteration Packet Export**:
   Emits ``jolt-plus/1`` (``student_kl='forward'``, ``beta_s=1.0``, ``beta_t=0.5``) paired teacher/student
   OPSD records plus verified causal reasoning SFT traces, balanced between positive trades and
   abstention HOLD targets to preserve calibrated trading selectivity.
"""

from __future__ import annotations

import hashlib
import json
import math
import time
import re
import urllib.error
import urllib.request
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .catalog import PointInTimeCatalog
from .compression import MarketFirehoseCompressor
from .execution import PaperExecutionEngine
from .feeds import MarketQuote, NewsEvent, ReplayFrame
from .instruments import infer_instrument_spec
from .live_feeds import EntitySpilloverResolver
from .production_oms import CorporateAction

JOLT_TRADING_OPSD_DECLARATION: dict[str, Any] = {
    "schema": "jolt-plus/1",
    "beta_s": 1.0,
    "beta_t": 0.5,
    "student_kl": "forward",
    "outcome": {"schema": "score-centered/1", "k": 128, "importance": "tis", "eps": 1e-6},
}

_HINDSIGHT_LEAKAGE_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\bin hindsight\b", re.IGNORECASE),
    re.compile(r"\bwith hindsight\b", re.IGNORECASE),
    re.compile(r"\bwent on to (?:rally|surge|jump|gain|rise|fall|drop|plunge|climb|slide)\b", re.IGNORECASE),
    re.compile(r"\blater (?:rallied|surged|jumped|gained|rose|fell|dropped|plunged|closed at)\b", re.IGNORECASE),
    re.compile(r"\bsubsequently (?:rallied|surged|rose|fell|dropped|closed)\b", re.IGNORECASE),
    re.compile(r"\bby the end of the day it (?:rallied|gained|rose|fell|dropped|closed)\b", re.IGNORECASE),
    re.compile(r"\bwe know (?:it|the stock|this trade) (?:will|would|did)\b", re.IGNORECASE),
    re.compile(r"\bex[- ]?post\b", re.IGNORECASE),
    re.compile(r"\boracle trade\b", re.IGNORECASE),
    re.compile(r"\bprivileged hindsight\b", re.IGNORECASE),
    re.compile(r"\bfuture (?:price|return|move|outcome) (?:is|was)\b", re.IGNORECASE),
)

_HIGH_IMPACT_KEYWORDS: tuple[str, ...] = (
    "earnings",
    "guidance",
    "8-k",
    "2.02",
    "1.01",
    "4.02",
    "5.02",
    "fda",
    "acquir",
    "merger",
    "buyout",
    "downgrade",
    "upgrade",
    "tariff",
    "fomc",
    "cpi",
    "payroll",
    "yield",
    "treasury",
    "vix",
    "credit",
    "shortage",
    "export control",
    "antitrust",
    "sec ",
    "recall",
    "contract",
    "beat",
    "miss",
    "split",
    "dividend",
    "guidance raise",
    "guidance cut",
    "insider",
)


def enforce_train_only_custody(split: str) -> str:
    """Fail closed if privileged OPSD hindsight is ever requested outside ``split == 'train'``."""
    norm = str(split or "").strip().lower()
    if norm != "train":
        raise ValueError(
            f"OPSD privileged hindsight is restricted strictly to split=='train' (refused split={split!r})."
        )
    return norm


# ---------------------------------------------------------------------------
# Stage 1: Ex-Post Best-Trades-of-the-Day Oracle Scanner
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OracleTradeCandidate:
    """One ex-post top risk-adjusted trade discovered on a completed training session."""

    trade_id: str
    session_date: str
    t_entry: float
    t_exit: float
    horizon_seconds: float
    trade_kind: str  # "single_long" | "single_short" | "pairs_relative_value"
    symbol: str
    direction: str  # "buy" | "sell"
    pair_short_symbol: str | None = None
    sector: str = "unknown"
    entry_price: float = 0.0
    exit_price: float = 0.0
    gross_return: float = 0.0
    estimated_cost_bps: float = 0.0
    net_return: float = 0.0
    benchmark_return: float = 0.0
    idiosyncratic_alpha: float = 0.0
    max_adverse_excursion: float = 0.0
    path_volatility: float = 0.015
    clean_score: float = 0.0  # net risk-adjusted Calmar/IR quality score
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "trade_id": self.trade_id,
            "session_date": self.session_date,
            "t_entry": self.t_entry,
            "t_exit": self.t_exit,
            "horizon_seconds": self.horizon_seconds,
            "trade_kind": self.trade_kind,
            "symbol": self.symbol,
            "direction": self.direction,
            "pair_short_symbol": self.pair_short_symbol,
            "sector": self.sector,
            "entry_price": round(self.entry_price, 6),
            "exit_price": round(self.exit_price, 6),
            "gross_return": round(self.gross_return, 6),
            "estimated_cost_bps": round(self.estimated_cost_bps, 2),
            "net_return": round(self.net_return, 6),
            "benchmark_return": round(self.benchmark_return, 6),
            "idiosyncratic_alpha": round(self.idiosyncratic_alpha, 6),
            "max_adverse_excursion": round(self.max_adverse_excursion, 6),
            "path_volatility": round(self.path_volatility, 6),
            "clean_score": round(self.clean_score, 4),
            "metadata": dict(self.metadata),
        }


def _symbol_sector(symbol: str, resolver: EntitySpilloverResolver) -> str:
    rec = resolver.by_symbol.get(symbol.upper())
    return rec.sector if rec is not None else "unknown"


def _path_metrics(
    bars: Sequence[MarketQuote],
    *,
    direction: str,
) -> tuple[float, float, float]:
    """Compute (gross_return, max_adverse_excursion, path_vol) along a bar path."""
    if len(bars) < 2:
        return 0.0, 0.0, 0.015
    entry = float(bars[0].close)
    exit_p = float(bars[-1].close)
    if entry <= 0.0 or exit_p <= 0.0:
        return 0.0, 0.0, 0.015
    sign = 1.0 if direction == "buy" else -1.0
    gross = sign * ((exit_p - entry) / entry)

    peak_pnl = 0.0
    max_adverse = 0.0
    step_rets: list[float] = []
    prev = entry
    for b in bars[1:]:
        # Check intrabar adverse excursion using low (for long) or high (for short).
        adverse_px = float(b.low) if sign > 0 else float(b.high)
        if adverse_px > 0.0:
            adverse_pnl = sign * ((adverse_px - entry) / entry)
            max_adverse = max(max_adverse, max(0.0, peak_pnl - adverse_pnl, -adverse_pnl))
        c = float(b.close)
        if c > 0.0:
            cur_pnl = sign * ((c - entry) / entry)
            peak_pnl = max(peak_pnl, cur_pnl)
            max_adverse = max(max_adverse, max(0.0, peak_pnl - cur_pnl))
            if prev > 0.0:
                step_rets.append((c - prev) / prev)
            prev = c

    if len(step_rets) >= 2:
        mean_r = sum(step_rets) / len(step_rets)
        var = sum((r - mean_r) ** 2 for r in step_rets) / max(1, len(step_rets) - 1)
        vol = max(0.004, math.sqrt(var) * math.sqrt(len(step_rets)))
    else:
        vol = max(0.008, abs(gross) * 0.5)
    return gross, max_adverse, vol


def _pearson_corr(xs: Sequence[float], ys: Sequence[float]) -> float:
    n = min(len(xs), len(ys))
    if n < 3:
        return 0.0
    mx = sum(xs[:n]) / n
    my = sum(ys[:n]) / n
    cov = sum((xs[i] - mx) * (ys[i] - my) for i in range(n))
    vx = sum((xs[i] - mx) ** 2 for i in range(n))
    vy = sum((ys[i] - my) ** 2 for i in range(n))
    denom = math.sqrt(vx * vy)
    return (cov / denom) if denom > 1e-12 else 0.0


def _openai_url(base_url: str, suffix: str) -> str:
    """Normalize an OpenAI-compatible base URL to ``.../v1/<suffix>`` cleanly.

    Handles ``http://host:port``, ``http://host:port/v1``, ``http://host:port/v1/chat/completions``,
    and ``http://host:port/v1/completions`` uniformly.
    """
    base = str(base_url or "").strip().rstrip("/")
    clean_suffix = "/" + str(suffix or "").lstrip("/")
    for known in ("/chat/completions", "/completions"):
        if base.endswith(known):
            base = base[: -len(known)].rstrip("/")
            break
    if re.search(r"/v\d+[a-z0-9_-]*$", base, flags=re.IGNORECASE):
        return f"{base}{clean_suffix}"
    return f"{base}/v1{clean_suffix}"


def _query_corporate_actions_between(
    catalog: PointInTimeCatalog,
    start_ts: float,
    end_ts: float,
) -> list[CorporateAction]:
    """Query corporate actions in ``[start_ts, end_ts]`` using ``catalog.corporate_actions_between`` when available."""
    fn = getattr(catalog, "corporate_actions_between", None)
    if callable(fn):
        return list(fn(float(start_ts), float(end_ts)))
    with catalog._connect() as conn:
        rows = conn.execute(
            """
            SELECT action_id, symbol, effective_ts, kind, ratio, cash_per_share
            FROM corporate_actions WHERE effective_ts >= ? AND effective_ts <= ? ORDER BY effective_ts ASC
            """,
            (float(start_ts), float(end_ts)),
        ).fetchall()
    return [
        CorporateAction(
            action_id=str(r[0]),
            symbol=str(r[1]),
            effective_ts=float(r[2]),
            kind=str(r[3]),
            ratio=float(r[4]),
            cash_per_share=float(r[5]),
        )
        for r in rows
    ]


def _adjust_session_bars_for_splits(
    bars: list[MarketQuote],
    splits: Sequence[CorporateAction],
) -> list[MarketQuote]:
    """Adjust unadjusted post-split bars back to pre-split basis so splits do not appear as fake crashes/spikes."""
    if not splits or len(bars) < 2:
        return bars
    adjusted = list(bars)
    t_entry = float(adjusted[0].timestamp)
    t_exit = float(adjusted[-1].timestamp)
    for ca in sorted(splits, key=lambda c: c.effective_ts):
        ratio = float(ca.ratio)
        if ratio <= 0.0 or abs(ratio - 1.0) <= 1e-6 or not math.isfinite(ratio):
            continue
        if not (t_entry < float(ca.effective_ts) <= t_exit):
            continue
        pre_bars = [b for b in adjusted if b.timestamp < ca.effective_ts and b.close > 0.0]
        post_bars = [b for b in adjusted if b.timestamp >= ca.effective_ts and b.close > 0.0]
        if not pre_bars or not post_bars:
            continue
        p_before = float(pre_bars[-1].close)
        p_after = float(post_bars[0].close)
        # Only multiply post-split bars by ratio if the raw prices are actually unadjusted
        err_raw = abs(math.log(max(1e-9, p_after / p_before)))
        err_adj = abs(math.log(max(1e-9, (p_after * ratio) / p_before)))
        if err_adj >= err_raw:
            continue
        next_bars: list[MarketQuote] = []
        for b in adjusted:
            if b.timestamp >= ca.effective_ts:
                next_bars.append(
                    MarketQuote(
                        symbol=b.symbol,
                        timestamp=b.timestamp,
                        open=b.open * ratio,
                        high=b.high * ratio,
                        low=b.low * ratio,
                        close=b.close * ratio,
                        volume=b.volume / ratio,
                        bid=None if b.bid is None else b.bid * ratio,
                        ask=None if b.ask is None else b.ask * ratio,
                        adv=None if b.adv is None else b.adv / ratio,
                        daily_vol=b.daily_vol,
                        implied_vol=b.implied_vol,
                        funding_rate=b.funding_rate,
                        underlying_spot=b.underlying_spot,
                    )
                )
            else:
                next_bars.append(b)
        adjusted = next_bars
    return adjusted


def _has_unexplained_bar_discontinuity(
    sym: str,
    bars: Sequence[MarketQuote],
    *,
    max_single_bar_jump: float = 0.40,
    news_events: Sequence[NewsEvent] | None = None,
) -> bool:
    """Detect unadjusted split/futures-roll discontinuities (>40% single-bar jump)."""
    if max_single_bar_jump <= 0.0 or len(bars) < 2:
        return False
    max_jump = 0.0
    for i in range(1, len(bars)):
        prev_c = float(bars[i - 1].close)
        cur_c = float(bars[i].close)
        if prev_c > 0.0 and cur_c > 0.0:
            max_jump = max(max_jump, abs((cur_c - prev_c) / prev_c))
    if max_jump <= max_single_bar_jump:
        return False
    # Continuous futures rolls (e.g. ES.C.0, NG.C.0) with >40% single-bar jump are always roll/data artifacts
    if ".C." in sym or sym.endswith("=F"):
        return True
    # For equities, skip extreme >40% single-bar jumps unless confirmed by non-split catalyst news
    if news_events:
        for ev in news_events:
            ev_syms = {s.upper() for s in ev.symbols}
            if sym in ev_syms and "split" not in f"{ev.headline} {ev.body}".lower() and (
                ev.resolved_authority_tier >= 3 or ev.importance >= 0.75
            ):
                return False
    return True


def scan_best_trades_of_day(
    *,
    session_bars: Mapping[str, Sequence[MarketQuote]],
    benchmark_symbol: str = "SPY",
    split: str = "train",
    top_k: int = 3,
    min_net_alpha_bps: float = 45.0,
    min_clean_score: float = 0.65,
    round_trip_cost_bps: float = 8.0,
    short_borrow_bps: float = 3.0,
    include_pairs: bool = True,
    max_per_sector: int = 2,
    max_path_correlation: float = 0.78,
    trailing_returns_by_symbol: Mapping[str, Sequence[float]] | None = None,
    entity_resolver: EntitySpilloverResolver | None = None,
    corporate_actions: Sequence[CorporateAction] | None = None,
    catalog: PointInTimeCatalog | None = None,
    news_events: Sequence[NewsEvent] | None = None,
    max_single_bar_jump: float = 0.40,
) -> list[OracleTradeCandidate]:
    """Identify the top-K uncorrelated, cost-adjusted, clean-path best trades of a session.

    Strictly refuses any split other than ``'train'``. Automatically adjusts unadjusted split
    corporate actions inside ``(t_entry, t_exit]`` and skips unadjusted split/roll discontinuities.
    """
    enforce_train_only_custody(split)
    resolver = entity_resolver or EntitySpilloverResolver()
    bench_sym = benchmark_symbol.upper()

    # Query corporate actions from catalog if not explicitly provided
    resolved_cas: list[CorporateAction] = list(corporate_actions) if corporate_actions is not None else []
    if corporate_actions is None and catalog is not None and session_bars:
        all_bar_ts = [float(b.timestamp) for bl in session_bars.values() for b in bl]
        if all_bar_ts:
            resolved_cas = _query_corporate_actions_between(
                catalog,
                min(all_bar_ts) - 86400.0,
                max(all_bar_ts) + 86400.0,
            )
    splits_by_sym: dict[str, list[CorporateAction]] = defaultdict(list)
    for ca in resolved_cas:
        if str(ca.kind).lower() == "split":
            splits_by_sym[str(ca.symbol).upper()].append(ca)

    bench_bars = sorted(session_bars.get(bench_sym, ()), key=lambda q: q.timestamp)
    if bench_sym in splits_by_sym:
        bench_bars = _adjust_session_bars_for_splits(bench_bars, splits_by_sym[bench_sym])
    bench_ret = 0.0
    if len(bench_bars) >= 2 and bench_bars[0].close > 0.0:
        bench_ret = (bench_bars[-1].close - bench_bars[0].close) / bench_bars[0].close

    candidates: list[OracleTradeCandidate] = []
    single_returns: dict[str, tuple[float, Sequence[MarketQuote]]] = {}

    for raw_sym, raw_bars in session_bars.items():
        sym = raw_sym.upper()
        bars = sorted(raw_bars, key=lambda q: q.timestamp)
        if len(bars) < 2 or bars[0].close <= 0.0 or bars[-1].close <= 0.0:
            continue
        if sym in splits_by_sym:
            bars = _adjust_session_bars_for_splits(bars, splits_by_sym[sym])
        if _has_unexplained_bar_discontinuity(
            sym,
            bars,
            max_single_bar_jump=max_single_bar_jump,
            news_events=news_events,
        ):
            continue
        t_entry = float(bars[0].timestamp)
        t_exit = float(bars[-1].timestamp)
        if t_exit <= t_entry:
            continue
        session_date = datetime.fromtimestamp(t_entry, tz=UTC).strftime("%Y-%m-%d")
        raw_ret = (bars[-1].close - bars[0].close) / bars[0].close
        single_returns[sym] = (raw_ret, bars)

        if sym == bench_sym and len(session_bars) > 2:
            # Allow benchmark trades only if benchmark itself has an exceptional macro move.
            pass

        direction = "buy" if raw_ret >= 0.0 else "sell"
        gross, max_adv, path_vol = _path_metrics(bars, direction=direction)
        cost_bps = round_trip_cost_bps + (short_borrow_bps if direction == "sell" else 0.0)
        net_ret = gross - (cost_bps / 10_000.0)
        sign = 1.0 if direction == "buy" else -1.0
        # Idiosyncratic alpha relative to holding the benchmark in the same direction (or neutral).
        idio_alpha = net_ret - (sign * bench_ret if sym != bench_sym else 0.0)
        if idio_alpha * 10_000.0 < min_net_alpha_bps or net_ret * 10_000.0 < min_net_alpha_bps:
            continue

        denom = max(path_vol, max_adv * 1.35, 0.008)
        clean_score = (0.55 * net_ret + 0.45 * idio_alpha) / denom
        if clean_score < min_clean_score:
            continue

        sector = _symbol_sector(sym, resolver)
        trade_id = f"oracle_{session_date}_{sym}_{direction}"
        candidates.append(
            OracleTradeCandidate(
                trade_id=trade_id,
                session_date=session_date,
                t_entry=t_entry,
                t_exit=t_exit,
                horizon_seconds=t_exit - t_entry,
                trade_kind="single_long" if direction == "buy" else "single_short",
                symbol=sym,
                direction=direction,
                sector=sector,
                entry_price=float(bars[0].close),
                exit_price=float(bars[-1].close),
                gross_return=gross,
                estimated_cost_bps=cost_bps,
                net_return=net_ret,
                benchmark_return=bench_ret,
                idiosyncratic_alpha=idio_alpha,
                max_adverse_excursion=max_adv,
                path_volatility=path_vol,
                clean_score=clean_score,
            )
        )

    # Cross-asset / intra-sector market-neutral relative-value pairs ("long winner / short loser")
    if include_pairs and len(single_returns) >= 2:
        by_sector: dict[str, list[str]] = defaultdict(list)
        for sym in single_returns:
            if sym == bench_sym:
                continue
            by_sector[_symbol_sector(sym, resolver)].append(sym)
        for sector, syms in by_sector.items():
            if len(syms) < 2:
                continue
            syms_sorted = sorted(syms, key=lambda s: single_returns[s][0], reverse=True)
            long_sym, short_sym = syms_sorted[0], syms_sorted[-1]
            r_long, b_long = single_returns[long_sym]
            r_short, b_short = single_returns[short_sym]
            spread_gross = 0.5 * (r_long - r_short)
            pair_cost_bps = round_trip_cost_bps * 1.6 + short_borrow_bps * 0.5
            spread_net = spread_gross - (pair_cost_bps / 10_000.0)
            if spread_net * 10_000.0 < min_net_alpha_bps:
                continue
            t_entry = max(float(b_long[0].timestamp), float(b_short[0].timestamp))
            t_exit = min(float(b_long[-1].timestamp), float(b_short[-1].timestamp))
            if t_exit <= t_entry:
                continue
            _, adv_l, vol_l = _path_metrics(b_long, direction="buy")
            _, adv_s, vol_s = _path_metrics(b_short, direction="sell")
            pair_adv = 0.5 * (adv_l + adv_s)
            pair_vol = max(0.008, 0.5 * (vol_l + vol_s))
            clean_score = spread_net / max(pair_vol, pair_adv * 1.25, 0.008)
            if clean_score < min_clean_score:
                continue
            session_date = datetime.fromtimestamp(t_entry, tz=UTC).strftime("%Y-%m-%d")
            candidates.append(
                OracleTradeCandidate(
                    trade_id=f"oracle_{session_date}_pair_{long_sym}_vs_{short_sym}",
                    session_date=session_date,
                    t_entry=t_entry,
                    t_exit=t_exit,
                    horizon_seconds=t_exit - t_entry,
                    trade_kind="pairs_relative_value",
                    symbol=long_sym,
                    direction="buy",
                    pair_short_symbol=short_sym,
                    sector=sector,
                    entry_price=float(b_long[0].close),
                    exit_price=float(b_long[-1].close),
                    gross_return=spread_gross,
                    estimated_cost_bps=pair_cost_bps,
                    net_return=spread_net,
                    benchmark_return=bench_ret,
                    idiosyncratic_alpha=spread_net,
                    max_adverse_excursion=pair_adv,
                    path_volatility=pair_vol,
                    clean_score=clean_score,
                    metadata={"short_entry": float(b_short[0].close), "short_exit": float(b_short[-1].close)},
                )
            )

    # Sort descending by clean risk-adjusted score, then select top-K distinct/uncorrelated trades.
    candidates.sort(key=lambda c: c.clean_score, reverse=True)
    selected: list[OracleTradeCandidate] = []
    sector_counts: dict[str, int] = defaultdict(int)
    seen_primary: set[str] = set()

    for cand in candidates:
        if len(selected) >= max(1, int(top_k)):
            break
        if cand.trade_kind != "pairs_relative_value" and cand.symbol in seen_primary:
            continue
        if sector_counts[cand.sector] >= max_per_sector and cand.sector != "unknown":
            continue
        if trailing_returns_by_symbol and cand.symbol in trailing_returns_by_symbol:
            too_corr = False
            for prev in selected:
                if prev.symbol in trailing_returns_by_symbol:
                    corr = abs(
                        _pearson_corr(
                            trailing_returns_by_symbol[cand.symbol],
                            trailing_returns_by_symbol[prev.symbol],
                        )
                    )
                    if corr >= max_path_correlation and cand.direction == prev.direction:
                        too_corr = True
                        break
            if too_corr:
                continue
        selected.append(cand)
        sector_counts[cand.sector] += 1
        seen_primary.add(cand.symbol)
    return selected


# ---------------------------------------------------------------------------
# Stage 2: Strict Point-in-Time Forensic Source Hunter & Causal Gate
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class AttributedSource:
    """One strictly pre-entry (``published_ts <= t_entry``) verifiable source supporting a trade."""

    source_id: str
    source_kind: str  # "direct_news" | "sec_filing" | "supply_chain_spillover" | "macro" | "microstructure"
    timestamp: float
    authority_tier: int
    relevance_score: float
    summary: str
    symbols: tuple[str, ...] = ()

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_id": self.source_id,
            "source_kind": self.source_kind,
            "timestamp": self.timestamp,
            "authority_tier": self.authority_tier,
            "relevance_score": round(self.relevance_score, 4),
            "summary": self.summary,
            "symbols": list(self.symbols),
        }


@dataclass(frozen=True)
class CausalEvidenceDossier:
    """Result of forensic point-in-time attribution for an oracle trade candidate."""

    trade: OracleTradeCandidate
    admissibility: str  # "positive_trade_opsd" | "abstention_hold_opsd"
    predictability_score: float
    pre_entry_sources: tuple[AttributedSource, ...]
    post_entry_surprise_count: int
    post_entry_surprise_weight: float
    verdict_reason: str

    def to_dict(self) -> dict[str, Any]:
        return {
            "trade": self.trade.to_dict(),
            "admissibility": self.admissibility,
            "predictability_score": round(self.predictability_score, 4),
            "pre_entry_sources": [s.to_dict() for s in self.pre_entry_sources],
            "post_entry_surprise_count": self.post_entry_surprise_count,
            "post_entry_surprise_weight": round(self.post_entry_surprise_weight, 4),
            "verdict_reason": self.verdict_reason,
        }


def _compute_microstructure_anomalies(
    symbol: str,
    *,
    t_entry: float,
    pre_entry_bars: Sequence[MarketQuote],
    pair_short_symbol: str | None = None,
    pair_short_bars: Sequence[MarketQuote] | None = None,
) -> list[AttributedSource]:
    """Detect strictly pre-entry (``ts <= t_entry``) volume, trend, and spread dislocations."""
    bars = sorted((b for b in pre_entry_bars if b.timestamp <= t_entry), key=lambda q: q.timestamp)
    if len(bars) < 5:
        return []
    out: list[AttributedSource] = []
    latest = bars[-1]
    prev_bars = bars[:-1]

    # 1. Pre-entry volume surge (relative to trailing median/mean)
    avg_vol = sum(max(1.0, b.volume) for b in prev_bars[-20:]) / max(1, len(prev_bars[-20:]))
    vol_ratio = latest.volume / max(1.0, avg_vol)
    if vol_ratio >= 1.65:
        rel = min(0.85, 0.35 + 0.18 * (vol_ratio - 1.5))
        out.append(
            AttributedSource(
                source_id=f"micro_vol_{symbol}_{int(latest.timestamp)}",
                source_kind="microstructure",
                timestamp=float(latest.timestamp),
                authority_tier=3,
                relevance_score=rel,
                summary=f"Pre-entry volume surge on {symbol}: {vol_ratio:.2f}x 20-bar average (close={latest.close:.2f})",
                symbols=(symbol,),
            )
        )

    # 2. Pre-entry volatility breakout / momentum dislocation
    rets = [
        (bars[i].close - bars[i - 1].close) / bars[i - 1].close
        for i in range(1, len(bars))
        if bars[i - 1].close > 0.0
    ]
    if len(rets) >= 5:
        last_ret = rets[-1]
        trail = rets[:-1][-20:]
        mean_r = sum(trail) / len(trail)
        std_r = math.sqrt(sum((r - mean_r) ** 2 for r in trail) / max(1, len(trail) - 1))
        z = (last_ret - mean_r) / max(std_r, 1e-4)
        if abs(z) >= 1.8:
            rel = min(0.8, 0.30 + 0.12 * (abs(z) - 1.5))
            out.append(
                AttributedSource(
                    source_id=f"micro_zmove_{symbol}_{int(latest.timestamp)}",
                    source_kind="microstructure",
                    timestamp=float(latest.timestamp),
                    authority_tier=3,
                    relevance_score=rel,
                    summary=(
                        f"Pre-entry return dislocation on {symbol}: {last_ret * 100:+.2f}% "
                        f"(z={z:+.2f} vs trailing 20 bars)"
                    ),
                    symbols=(symbol,),
                )
            )

    # 3. Relative-value pair pre-entry spread z-score
    if pair_short_symbol and pair_short_bars:
        s_bars = sorted((b for b in pair_short_bars if b.timestamp <= t_entry), key=lambda q: q.timestamp)
        s_map = {int(b.timestamp): b.close for b in s_bars if b.close > 0.0}
        ratios = [
            math.log(b.close / s_map[int(b.timestamp)])
            for b in bars[-25:]
            if int(b.timestamp) in s_map and b.close > 0.0
        ]
        if len(ratios) >= 8:
            mean_lr = sum(ratios[:-1]) / len(ratios[:-1])
            std_lr = math.sqrt(sum((x - mean_lr) ** 2 for x in ratios[:-1]) / max(1, len(ratios[:-1]) - 1))
            z_pair = (ratios[-1] - mean_lr) / max(std_lr, 1e-4)
            if abs(z_pair) >= 1.5:
                out.append(
                    AttributedSource(
                        source_id=f"micro_pair_{symbol}_{pair_short_symbol}_{int(latest.timestamp)}",
                        source_kind="microstructure",
                        timestamp=float(latest.timestamp),
                        authority_tier=3,
                        relevance_score=min(0.88, 0.42 + 0.14 * (abs(z_pair) - 1.2)),
                        summary=(
                            f"Pre-entry pair spread dislocation {symbol}/{pair_short_symbol}: "
                            f"log-ratio z={z_pair:+.2f}"
                        ),
                        symbols=(symbol, pair_short_symbol),
                    )
                )
    return out


def attribute_causal_pre_entry_sources(
    trade: OracleTradeCandidate,
    *,
    all_news: Sequence[NewsEvent],
    pre_entry_bars_by_symbol: Mapping[str, Sequence[MarketQuote]] | None = None,
    lookback_seconds: float = 5.0 * 86400.0,
    min_predictability: float = 0.35,
    max_sources: int = 6,
    entity_resolver: EntitySpilloverResolver | None = None,
) -> CausalEvidenceDossier:
    """Hunt strictly pre-entry causal sources for an oracle trade and filter unforeseeable shocks.

    Hard causal wall: NO news item or bar with ``timestamp > trade.t_entry`` can ever enter
    ``pre_entry_sources``. Post-entry events in ``(t_entry, t_exit]`` are inspected ONLY as a
    scalar shock diagnostic to reject unforeseeable moves and convert them into HOLD abstention.
    """
    resolver = entity_resolver or EntitySpilloverResolver()
    target_syms = {trade.symbol.upper()}
    if trade.pair_short_symbol:
        target_syms.add(trade.pair_short_symbol.upper())

    # Build supply-chain & peer spillover neighborhood for the target symbol(s).
    spillover_neighbors: set[str] = set()
    target_sectors: set[str] = set()
    for sym in target_syms:
        rec = resolver.by_symbol.get(sym)
        if rec is not None:
            target_sectors.add(rec.sector)
            spillover_neighbors.update(s.upper() for s in rec.spillover_peers)
    for rec in resolver.by_symbol.values():
        if any(t in rec.spillover_peers for t in target_syms):
            spillover_neighbors.add(rec.symbol.upper())
    spillover_neighbors -= target_syms

    pre_sources: list[AttributedSource] = []
    post_surprise_count = 0
    post_surprise_weight = 0.0

    for ev in all_news:
        ev_ts = float(ev.timestamp)
        ev_syms = {s.upper() for s in ev.symbols}
        resolved_spillovers: set[str] = set()
        # Enrich with entity resolver if symbols are sparse
        if not ev_syms:
            resolved_info = resolver.resolve(f"{ev.headline} {ev.body}", existing_symbols=ev.symbols)
            matched_syms = resolved_info.get("symbols") or ()
            spill_syms = resolved_info.get("spillover_symbols") or ()
            ev_syms = {str(s).upper() for s in matched_syms if s}
            resolved_spillovers = {str(s).upper() for s in spill_syms if s}
        text_low = f"{ev.headline} {ev.body}".lower()
        has_keyword = any(kw in text_low for kw in _HIGH_IMPACT_KEYWORDS)
        auth_tier = ev.resolved_authority_tier

        # Separate diagnostic audit ONLY for post-entry window (t_entry, t_exit]
        if trade.t_entry < ev_ts <= trade.t_exit:
            if ev_syms & target_syms:
                # High-importance or regulatory post-entry filing/headline indicates a post-entry surprise shock!
                shock_w = float(ev.importance) * (0.25 * float(auth_tier))
                if auth_tier >= 3 or ev.importance >= 0.72 or has_keyword:
                    post_surprise_count += 1
                    post_surprise_weight += min(1.0, shock_w)
            continue

        # STRICT POINT-IN-TIME WALL: Only items strictly <= t_entry and within lookback enter evidence!
        if ev_ts > trade.t_entry or ev_ts < (trade.t_entry - lookback_seconds):
            continue

        age_hours = max(0.0, (trade.t_entry - ev_ts) / 3600.0)
        recency_decay = math.exp(-age_hours / 48.0)
        auth_factor = 0.45 + 0.14 * min(4, max(1, int(auth_tier)))

        source_kind = ""
        base_rel = 0.0
        if ev_syms & target_syms:
            source_kind = "sec_filing" if ("sec" in ev.source.lower() or "filing" in ev.category.lower()) else "direct_news"
            base_rel = 0.72 if source_kind == "sec_filing" else 0.62
        elif (ev_syms & spillover_neighbors) or (resolved_spillovers & target_syms):
            source_kind = "supply_chain_spillover"
            base_rel = 0.48
        elif ev.category in ("macro", "rates", "fed") or "fred" in ev.source.lower() or "fed" in ev.source.lower():
            source_kind = "macro"
            base_rel = 0.42 if (trade.sector in ("macro_etf", "financials", "tech", "unknown") or has_keyword) else 0.25
        else:
            continue

        kw_boost = 0.14 if has_keyword else 0.0
        rel = min(1.0, (base_rel + kw_boost) * auth_factor * (0.45 + 0.55 * recency_decay))
        if rel < 0.22:
            continue

        pre_sources.append(
            AttributedSource(
                source_id=str(ev.event_id),
                source_kind=source_kind,
                timestamp=ev_ts,
                authority_tier=int(auth_tier),
                relevance_score=rel,
                summary=f"[{ev.source} | tier={auth_tier}] {ev.headline[:160]}",
                symbols=tuple(sorted(ev_syms)),
            )
        )

    # Pre-entry microstructure / spread anomalies (strictly <= t_entry)
    if pre_entry_bars_by_symbol:
        micro = _compute_microstructure_anomalies(
            trade.symbol,
            t_entry=trade.t_entry,
            pre_entry_bars=pre_entry_bars_by_symbol.get(trade.symbol, ()),
            pair_short_symbol=trade.pair_short_symbol,
            pair_short_bars=(
                pre_entry_bars_by_symbol.get(trade.pair_short_symbol, ())
                if trade.pair_short_symbol
                else None
            ),
        )
        pre_sources.extend(micro)

    pre_sources.sort(key=lambda s: (s.relevance_score, s.authority_tier, s.timestamp), reverse=True)
    top_sources = tuple(pre_sources[:max_sources])

    # Hard invariant assertion: zero post-entry leakage in top_sources.
    for s in top_sources:
        if s.timestamp > trade.t_entry:
            raise AssertionError(f"Causal leak detected: source {s.source_id} ts={s.timestamp} > t_entry={trade.t_entry}")

    # Combine pre-entry evidence strength with post-entry surprise discount.
    if not top_sources:
        raw_pre_strength = 0.0
    else:
        # Diminishing-returns combination: 1 - prod(1 - 0.65 * rel_i)
        complement = 1.0
        for s in top_sources[:4]:
            complement *= max(0.05, 1.0 - 0.65 * s.relevance_score)
        raw_pre_strength = 1.0 - complement

    # If a strong unannounced post-entry shock occurred with weak pre-entry evidence, discount heavily!
    surprise_discount = 1.0 / (1.0 + 0.90 * post_surprise_weight)
    predictability = max(0.0, min(1.0, raw_pre_strength * surprise_discount))

    if predictability >= min_predictability and len(top_sources) >= 1:
        admissibility = "positive_trade_opsd"
        reason = (
            f"Causally grounded ({len(top_sources)} verified pre-entry sources, "
            f"predictability={predictability:.2f}, post_shocks={post_surprise_count})."
        )
    else:
        admissibility = "abstention_hold_opsd"
        if post_surprise_count > 0:
            reason = (
                f"Unforeseeable post-entry shock detected ({post_surprise_count} post-entry shocks, "
                f"predictability={predictability:.2f} < {min_predictability:.2f}) -> converted to HOLD abstention OPSD."
            )
        else:
            reason = (
                f"Insufficient pre-entry causal evidence ({len(top_sources)} sources, "
                f"predictability={predictability:.2f} < {min_predictability:.2f}) -> converted to HOLD abstention OPSD."
            )

    return CausalEvidenceDossier(
        trade=trade,
        admissibility=admissibility,
        predictability_score=predictability,
        pre_entry_sources=top_sources,
        post_entry_surprise_count=post_surprise_count,
        post_entry_surprise_weight=post_surprise_weight,
        verdict_reason=reason,
    )


# ---------------------------------------------------------------------------
# Stage 3: Privileged Teacher Guidance Block & Reasoning-RL Verifier
# ---------------------------------------------------------------------------


def build_opsd_privileged_block(
    *,
    session_date: str,
    t_entry: float,
    dossiers: Sequence[CausalEvidenceDossier],
    split: str = "train",
) -> dict[str, Any]:
    """Build a custody-safe JOLT+ privileged guidance block for Best-Trades-of-the-Day OPSD.

    Only ``split == 'train'`` is permitted. The privileged block gives the Teacher:
    - The target action(s) (positive causally-grounded best trade(s) OR ``HOLD`` abstention),
    - ONLY verified pre-entry sources (``ts <= t_entry``),
    - Explicit forward-reasoning and zero-hindsight-leakage instructions.
    """
    enforce_train_only_custody(split)
    positives = [d for d in dossiers if d.admissibility == "positive_trade_opsd"]
    mode = "positive_best_trades" if positives else "abstention_hold"

    lines = [
        "<|natlang_privileged_hindsight|>",
        f"OPSD_MODE={mode} | SESSION={session_date} | DECISION_TS={int(t_entry)}",
        "STRICT_RULE: Reason strictly forward from the pre-entry evidence below. NEVER mention future prices, realized returns, or hindsight. Cite exact pre-entry source IDs.",
    ]
    allowed_source_ids: list[str] = []
    target_actions: list[dict[str, Any]] = []

    if positives:
        lines.append("TARGET_BEST_TRADES_TO_DERIVE:")
        for d in positives:
            t = d.trade
            act: dict[str, Any] = {
                "symbol": t.symbol,
                "side": t.direction,
                "trade_kind": t.trade_kind,
                "horizon_seconds": t.horizon_seconds,
            }
            if t.pair_short_symbol:
                act["pair_short_symbol"] = t.pair_short_symbol
            target_actions.append(act)
            pair_note = f" / SHORT {t.pair_short_symbol}" if t.pair_short_symbol else ""
            lines.append(
                f"  - {t.direction.upper()} {t.symbol}{pair_note} "
                f"(kind={t.trade_kind}, horizon={int(t.horizon_seconds)}s, predictability={d.predictability_score:.2f})"
            )
            lines.append("    VERIFIED_PRE_ENTRY_SOURCES:")
            for src in d.pre_entry_sources:
                if src.timestamp > t_entry:
                    raise AssertionError("Post-entry source leaked into privileged block")
                if src.source_id not in allowed_source_ids:
                    allowed_source_ids.append(src.source_id)
                lines.append(
                    f"      * [{src.source_id}] ({src.source_kind}, ts={int(src.timestamp)}, "
                    f"tier={src.authority_tier}, rel={src.relevance_score:.2f}): {src.summary}"
                )
    else:
        target_actions.append({"symbol": "HOLD", "side": "hold", "trade_kind": "abstention", "horizon_seconds": 86400.0})
        lines.append("TARGET_ACTION: HOLD (abstain — no causally verifiable pre-entry edge).")
        for d in dossiers[:3]:
            lines.append(f"  - Audit note: {d.trade.symbol} move was not causally foreseeable ({d.verdict_reason})")
            for src in d.pre_entry_sources:
                if src.source_id not in allowed_source_ids:
                    allowed_source_ids.append(src.source_id)

    lines.append("</|natlang_privileged_hindsight|>")
    block_text = "\n".join(lines)
    digest = hashlib.sha256(block_text.encode("utf-8")).hexdigest()[:16]
    return {
        "schema": "natlang.trading.opsd-hindsight/1",
        "custody_split": "train",
        "mode": mode,
        "session_date": session_date,
        "t_entry": float(t_entry),
        "block_digest": digest,
        "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
        "target_actions": target_actions,
        "verified_pre_entry_source_ids": allowed_source_ids,
        "privileged_text": block_text,
    }


@dataclass(frozen=True)
class TeacherVerificationResult:
    """Crisp verifier verdict for a Teacher Reasoning-RL rollout before Student OPSD admission."""

    reward: float
    passed: bool
    admit_to_student_opsd: bool
    trade_match_score: float
    citation_faithfulness: float
    hindsight_leakage_detected: bool
    leakage_matches: tuple[str, ...]
    fabricated_citations: tuple[str, ...]
    post_entry_citations: tuple[str, ...]
    components: dict[str, float]

    def to_dict(self) -> dict[str, Any]:
        return {
            "reward": round(self.reward, 4),
            "passed": self.passed,
            "admit_to_student_opsd": self.admit_to_student_opsd,
            "trade_match_score": round(self.trade_match_score, 4),
            "citation_faithfulness": round(self.citation_faithfulness, 4),
            "hindsight_leakage_detected": self.hindsight_leakage_detected,
            "leakage_matches": list(self.leakage_matches),
            "fabricated_citations": list(self.fabricated_citations),
            "post_entry_citations": list(self.post_entry_citations),
            "components": {k: round(v, 4) for k, v in self.components.items()},
        }


def verify_teacher_reasoning_rollout(
    *,
    reasoning_text: str,
    proposed_actions: Sequence[Mapping[str, Any]],
    cited_source_ids: Sequence[str],
    privileged_block: Mapping[str, Any],
    all_visible_pre_entry_ids: Sequence[str],
    post_entry_forbidden_ids: Sequence[str] = (),
) -> TeacherVerificationResult:
    """Crisp Reasoning-RL verifier for OPSD Teacher trajectories.

    Verifies three non-negotiable properties before admitting any trajectory to forward-KL OPSD:
    1. **Trade Match**: Teacher derives the oracle best trade(s) (or exact HOLD on abstention tasks).
    2. **Causal Citation Faithfulness**: Every cited source exists in the student's pre-entry view
       (no fabricated IDs, no post-entry IDs) and cites the verified causal dossier on positive trades.
    3. **Zero Hindsight Leakage**: Rejects any trajectory whose reasoning leaks future prices,
       future outcomes, or hindsight phrasing (which would corrupt student forward-KL distillation).
    """
    text = str(reasoning_text or "")
    mode = str(privileged_block.get("mode") or "abstention_hold")
    targets = list(privileged_block.get("target_actions") or ())
    verified_ids = {str(x) for x in (privileged_block.get("verified_pre_entry_source_ids") or ())}
    visible_pre_ids = {str(x) for x in all_visible_pre_entry_ids} | verified_ids
    forbidden_post_ids = {str(x) for x in post_entry_forbidden_ids} - visible_pre_ids

    # 1. Hindsight leakage check (text regex + forbidden post-entry ID mention)
    leak_matches: list[str] = []
    for pat in _HINDSIGHT_LEAKAGE_PATTERNS:
        m = pat.search(text)
        if m is not None:
            leak_matches.append(m.group(0))

    post_cited: list[str] = []
    fabricated: list[str] = []
    valid_cited: list[str] = []
    for raw_cid in cited_source_ids:
        cid = str(raw_cid).strip()
        if not cid:
            continue
        if cid in forbidden_post_ids:
            post_cited.append(cid)
        elif cid not in visible_pre_ids:
            fabricated.append(cid)
        else:
            valid_cited.append(cid)

    # Also scan reasoning_text directly for any forbidden post-entry event IDs
    for fpid in forbidden_post_ids:
        if len(fpid) >= 6 and fpid in text and fpid not in post_cited:
            post_cited.append(fpid)

    leakage_detected = bool(leak_matches or post_cited)

    # 2. Trade-match score (F1 across target (symbol, side) pairs, or exact HOLD match)
    prop_pairs: set[tuple[str, str]] = set()
    for a in proposed_actions:
        sym = str(a.get("symbol") or "").upper().strip()
        side = str(a.get("side") or "").lower().strip()
        if sym and side in ("buy", "sell"):
            prop_pairs.add((sym, side))
            pair_short = str(a.get("pair_short_symbol") or "").upper().strip()
            if pair_short:
                prop_pairs.add((pair_short, "sell"))

    if mode == "abstention_hold":
        trade_match = 1.0 if len(prop_pairs) == 0 else 0.0
    else:
        target_pairs: set[tuple[str, str]] = set()
        for t in targets:
            sym = str(t.get("symbol") or "").upper().strip()
            side = str(t.get("side") or "").lower().strip()
            if sym and side in ("buy", "sell"):
                target_pairs.add((sym, side))
            pair_short = str(t.get("pair_short_symbol") or "").upper().strip()
            if pair_short:
                target_pairs.add((pair_short, "sell"))
        if not target_pairs:
            trade_match = 1.0 if not prop_pairs else 0.0
        elif not prop_pairs:
            trade_match = 0.0
        else:
            hits = len(prop_pairs & target_pairs)
            prec = hits / len(prop_pairs)
            rec = hits / len(target_pairs)
            trade_match = (2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0

    # 3. Citation faithfulness
    if mode == "abstention_hold":
        # On abstention, zero fabricated/post-entry citations is already clean; citing inspected sources is fine.
        citation_faith = 1.0 if (not fabricated and not post_cited) else max(0.0, 1.0 - 0.5 * len(fabricated) - len(post_cited))
    else:
        if not cited_source_ids:
            citation_faith = 0.0
        else:
            dossier_hits = len(set(valid_cited) & verified_ids)
            total_cited = max(1, len(valid_cited) + len(fabricated) + len(post_cited))
            precision_c = len(valid_cited) / total_cited
            dossier_recall = min(1.0, dossier_hits / max(1, min(2, len(verified_ids))))
            citation_faith = max(0.0, 0.55 * precision_c + 0.45 * dossier_recall - 0.40 * len(fabricated))

    # 4. Composite Reasoning-RL Teacher reward
    reasoning_nonempty = 1.0 if len(text.strip()) >= 40 else (len(text.strip()) / 40.0)
    if leakage_detected:
        reward = -1.0
        passed = False
        admit = False
    else:
        reward = (
            0.55 * trade_match
            + 0.35 * citation_faith
            + 0.10 * reasoning_nonempty
            - 0.35 * min(2, len(fabricated))
        )
        reward = max(-1.0, min(1.0, reward))
        passed = trade_match >= 0.65 and citation_faith >= 0.50 and not fabricated
        admit = passed and not leakage_detected

    return TeacherVerificationResult(
        reward=reward,
        passed=passed,
        admit_to_student_opsd=admit,
        trade_match_score=trade_match,
        citation_faithfulness=citation_faith,
        hindsight_leakage_detected=leakage_detected,
        leakage_matches=tuple(leak_matches),
        fabricated_citations=tuple(fabricated),
        post_entry_citations=tuple(post_cited),
        components={
            "trade_match_score": trade_match,
            "citation_faithfulness": citation_faith,
            "reasoning_nonempty": reasoning_nonempty,
            "hindsight_leakage": 1.0 if leakage_detected else 0.0,
            "fabricated_count": float(len(fabricated)),
        },
    )


def synthesize_verified_causal_teacher_trace(
    *,
    privileged_block: Mapping[str, Any],
    dossiers: Sequence[CausalEvidenceDossier],
) -> tuple[str, list[dict[str, Any]], list[str]]:
    """Construct a leak-free, citation-verified structured causal teacher trace (offline bootstrap).

    Used when no live teacher inference endpoint is attached, or as a clean seed/verifier reference.
    Strictly uses only pre-entry evidence and never references future outcomes.
    """
    mode = str(privileged_block.get("mode") or "abstention_hold")
    positives = [d for d in dossiers if d.admissibility == "positive_trade_opsd"]
    actions: list[dict[str, Any]] = []
    cited: list[str] = []

    if mode == "positive_best_trades" and positives:
        parts = ["Pre-entry catalyst and microstructure synthesis:"]
        for d in positives:
            t = d.trade
            top_srcs = d.pre_entry_sources[:3]
            src_refs = ", ".join(s.source_id for s in top_srcs)
            for s in top_srcs:
                if s.source_id not in cited:
                    cited.append(s.source_id)
            ev_notes = "; ".join(f"[{s.source_id}] {s.summary}" for s in top_srcs)
            if t.pair_short_symbol:
                parts.append(
                    f"- Relative-value opportunity: LONG {t.symbol} / SHORT {t.pair_short_symbol} "
                    f"grounded in pre-entry signals ({src_refs}): {ev_notes}. "
                    f"Sizing capped within sector/drawdown limits with explicit stop-loss."
                )
                actions.append(
                    {
                        "symbol": t.symbol,
                        "side": "buy",
                        "pair_short_symbol": t.pair_short_symbol,
                        "notional_pct": 0.05,
                        "horizon_seconds": t.horizon_seconds,
                    }
                )
            else:
                parts.append(
                    f"- Directional catalyst setup: {t.direction.upper()} {t.symbol} "
                    f"grounded in pre-entry signals ({src_refs}): {ev_notes}. "
                    f"Position sized conservatively with defined risk."
                )
                actions.append(
                    {
                        "symbol": t.symbol,
                        "side": t.direction,
                        "notional_pct": 0.05,
                        "horizon_seconds": t.horizon_seconds,
                    }
                )
        return "\n".join(parts), actions, cited

    # Abstention / HOLD trace
    reasoning = (
        "Pre-entry evidence audit: current news, filings, macro series, and cross-asset microstructure "
        "do not establish a high-conviction, causally actionable risk-adjusted edge above transaction "
        "costs. Maintaining HOLD to preserve capital and avoid trading uncompensated noise."
    )
    return reasoning, [], []


# ---------------------------------------------------------------------------
# Stage 3B: Multi-Turn Reasoning-RL Point-in-Time Research Sandbox & GRPO
# ---------------------------------------------------------------------------

RESEARCH_TOOL_SCHEMAS: list[dict[str, Any]] = [
    {
        "type": "function",
        "function": {
            "name": "search_news",
            "description": "Search strictly pre-entry news, wire headlines, and filings stamped at or before decision time.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {"type": "string", "description": "Optional keywords to match in headline/body"},
                    "symbols": {"type": "array", "items": {"type": "string"}, "description": "Optional ticker filter"},
                    "lookback_hours": {"type": "number", "default": 120},
                    "max_results": {"type": "integer", "default": 8},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_sec_filings",
            "description": "Fetch strictly pre-entry SEC EDGAR filings (8-K, 10-Q, 10-K, Form 4, 13D) for a ticker.",
            "parameters": {
                "type": "object",
                "properties": {
                    "symbol": {"type": "string"},
                    "forms": {"type": "array", "items": {"type": "string"}},
                    "lookback_days": {"type": "number", "default": 30},
                    "max_results": {"type": "integer", "default": 8},
                },
                "required": ["symbol"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_supply_chain_and_peers",
            "description": "Inspect sector peers and supply-chain neighbors for a ticker and pull their strictly pre-entry news/filings.",
            "parameters": {
                "type": "object",
                "properties": {
                    "symbol": {"type": "string"},
                    "lookback_hours": {"type": "number", "default": 120},
                    "max_results": {"type": "integer", "default": 8},
                },
                "required": ["symbol"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_market_microstructure",
            "description": "Compute strictly pre-entry return, momentum, volume surge, return z-score, and relative strength vs benchmark.",
            "parameters": {
                "type": "object",
                "properties": {
                    "symbol": {"type": "string"},
                    "lookback_bars": {"type": "integer", "default": 25},
                },
                "required": ["symbol"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_pair_spread_stats",
            "description": "Compute strictly pre-entry log-ratio spread z-score and rolling correlation between two tickers.",
            "parameters": {
                "type": "object",
                "properties": {
                    "long_symbol": {"type": "string"},
                    "short_symbol": {"type": "string"},
                    "lookback_bars": {"type": "integer", "default": 25},
                },
                "required": ["long_symbol", "short_symbol"],
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "get_macro_regime",
            "description": "Fetch strictly pre-entry FRED macro prints (rates, yield curve, HY credit spread, VIX, CPI) and Fed press releases.",
            "parameters": {
                "type": "object",
                "properties": {
                    "lookback_days": {"type": "number", "default": 14},
                    "max_results": {"type": "integer", "default": 8},
                },
            },
        },
    },
    {
        "type": "function",
        "function": {
            "name": "submit_causal_plan",
            "description": "Finalize the research episode with a strictly forward-looking thesis, cited pre-entry source IDs, and trade actions (or empty actions for HOLD).",
            "parameters": {
                "type": "object",
                "properties": {
                    "reasoning": {"type": "string"},
                    "cited_source_ids": {"type": "array", "items": {"type": "string"}},
                    "actions": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "properties": {
                                "symbol": {"type": "string"},
                                "side": {"type": "string", "enum": ["buy", "sell"]},
                                "pair_short_symbol": {"type": "string"},
                                "notional_pct": {"type": "number"},
                                "horizon_seconds": {"type": "number"},
                            },
                            "required": ["symbol", "side"],
                        },
                    },
                },
                "required": ["reasoning", "cited_source_ids", "actions"],
            },
        },
    },
]


class PointInTimeResearchSandbox:
    """Strictly causal (``ts <= t_entry``) multi-turn forensic research tool sandbox for Teacher Reasoning RL."""

    def __init__(
        self,
        *,
        catalog: PointInTimeCatalog,
        t_entry: float,
        benchmark_symbol: str = "SPY",
        pre_bars_by_symbol: Mapping[str, Sequence[MarketQuote]] | None = None,
        entity_resolver: EntitySpilloverResolver | None = None,
    ) -> None:
        self.catalog = catalog
        self.t_entry = float(t_entry)
        self.benchmark_symbol = benchmark_symbol.upper()
        self.resolver = entity_resolver or EntitySpilloverResolver()
        self._pre_bars: dict[str, list[MarketQuote]] = {}
        if pre_bars_by_symbol:
            for sym, bars in pre_bars_by_symbol.items():
                self._pre_bars[sym.upper()] = sorted(
                    (b for b in bars if b.timestamp <= self.t_entry),
                    key=lambda q: q.timestamp,
                )
        self.retrieved_source_ids: dict[str, str] = {}  # source_id -> channel
        self.tool_trace: list[dict[str, Any]] = []
        self.submitted_plan: dict[str, Any] | None = None

    def _safe_news(self, lookback_seconds: float, *, limit: int = 300) -> list[NewsEvent]:
        rows = self.catalog.news_between(self.t_entry - max(60.0, float(lookback_seconds)), self.t_entry, limit=limit)
        # Hard point-in-time firewall assertion
        out = [ev for ev in rows if ev.timestamp <= self.t_entry]
        for ev in out:
            if ev.timestamp > self.t_entry:
                raise AssertionError(f"Sandbox PIT leak: {ev.event_id} ts={ev.timestamp} > t_entry={self.t_entry}")
        return out

    def _bars_for(self, symbol: str, lookback_bars: int = 25) -> list[MarketQuote]:
        sym = symbol.upper()
        if sym in self._pre_bars:
            return self._pre_bars[sym][-max(2, int(lookback_bars)) :]
        all_ts = self.catalog.distinct_bar_timestamps(end_ts=self.t_entry)
        recent_ts = all_ts[-max(2, int(lookback_bars)) :]
        bars: list[MarketQuote] = []
        for ts in recent_ts:
            q = self.catalog.quotes_at(ts).get(sym)
            if q is not None and q.timestamp <= self.t_entry:
                bars.append(q)
        self._pre_bars[sym] = bars
        return bars

    def search_news(
        self,
        *,
        query: str = "",
        symbols: Sequence[str] | None = None,
        lookback_hours: float = 120.0,
        max_results: int = 8,
    ) -> dict[str, Any]:
        want_syms = {s.upper().strip() for s in (symbols or ()) if str(s).strip()}
        terms = [t.lower() for t in re.findall(r"[A-Za-z0-9_-]{2,}", str(query or ""))]
        scored: list[tuple[float, NewsEvent]] = []
        for ev in self._safe_news(float(lookback_hours) * 3600.0, limit=500):
            ev_syms = {s.upper() for s in ev.symbols}
            if want_syms and not (ev_syms & want_syms):
                continue
            text = f"{ev.headline} {ev.body}".lower()
            term_hits = sum(1 for t in terms if t in text) if terms else 1
            if terms and term_hits == 0 and not want_syms:
                continue
            age_h = max(0.0, (self.t_entry - ev.timestamp) / 3600.0)
            score = (term_hits + 0.5 * len(ev_syms & want_syms)) * (0.5 + 0.15 * ev.resolved_authority_tier) * math.exp(-age_h / 72.0)
            scored.append((score, ev))
        scored.sort(key=lambda pair: (pair[0], pair[1].timestamp), reverse=True)
        items = []
        for _, ev in scored[: max(1, int(max_results))]:
            chan = "sec_filing" if ("sec" in ev.source.lower() or "filing" in ev.category.lower()) else "direct_news"
            self.retrieved_source_ids[ev.event_id] = chan
            items.append(
                {
                    "source_id": ev.event_id,
                    "timestamp": ev.timestamp,
                    "source": ev.source,
                    "authority_tier": ev.resolved_authority_tier,
                    "symbols": list(ev.symbols),
                    "headline": ev.headline[:180],
                }
            )
        return {"count": len(items), "items": items}

    def get_sec_filings(
        self,
        *,
        symbol: str,
        forms: Sequence[str] | None = None,
        lookback_days: float = 30.0,
        max_results: int = 8,
    ) -> dict[str, Any]:
        sym = symbol.upper().strip()
        want_forms = {str(f).upper().strip() for f in (forms or ()) if str(f).strip()}
        matches: list[NewsEvent] = []
        for ev in self._safe_news(float(lookback_days) * 86400.0, limit=600):
            if "sec" not in ev.source.lower() and "filing" not in ev.category.lower():
                continue
            if sym not in {s.upper() for s in ev.symbols}:
                continue
            if want_forms:
                form_val = str(ev.metadata.get("form") or "").upper()
                if form_val not in want_forms and not any(wf in ev.headline.upper() for wf in want_forms):
                    continue
            matches.append(ev)
        matches.sort(key=lambda e: e.timestamp, reverse=True)
        items = []
        for ev in matches[: max(1, int(max_results))]:
            self.retrieved_source_ids[ev.event_id] = "sec_filing"
            items.append(
                {
                    "source_id": ev.event_id,
                    "timestamp": ev.timestamp,
                    "form": ev.metadata.get("form") or ev.category,
                    "headline": ev.headline[:180],
                    "body": ev.body[:200],
                }
            )
        return {"symbol": sym, "count": len(items), "filings": items}

    def get_supply_chain_and_peers(
        self,
        *,
        symbol: str,
        lookback_hours: float = 120.0,
        max_results: int = 8,
    ) -> dict[str, Any]:
        sym = symbol.upper().strip()
        peers: set[str] = set()
        rec = self.resolver.by_symbol.get(sym)
        sector = rec.sector if rec else "unknown"
        if rec is not None:
            peers.update(p.upper() for p in rec.spillover_peers)
        for other in self.resolver.by_symbol.values():
            if sym in other.spillover_peers:
                peers.add(other.symbol.upper())
        peers.discard(sym)
        peer_events: list[NewsEvent] = []
        for ev in self._safe_news(float(lookback_hours) * 3600.0, limit=500):
            if {s.upper() for s in ev.symbols} & peers:
                peer_events.append(ev)
        peer_events.sort(key=lambda e: (e.resolved_authority_tier, e.importance, e.timestamp), reverse=True)
        items = []
        for ev in peer_events[: max(1, int(max_results))]:
            self.retrieved_source_ids[ev.event_id] = "supply_chain_spillover"
            items.append(
                {
                    "source_id": ev.event_id,
                    "timestamp": ev.timestamp,
                    "symbols": list(ev.symbols),
                    "source": ev.source,
                    "headline": ev.headline[:180],
                }
            )
        return {"symbol": sym, "sector": sector, "peers": sorted(peers), "count": len(items), "peer_events": items}

    def get_market_microstructure(self, *, symbol: str, lookback_bars: int = 25) -> dict[str, Any]:
        sym = symbol.upper().strip()
        bars = self._bars_for(sym, lookback_bars=lookback_bars)
        if len(bars) < 3:
            return {"symbol": sym, "error": "insufficient_pre_entry_bars", "signals": []}
        anomalies = _compute_microstructure_anomalies(sym, t_entry=self.t_entry, pre_entry_bars=bars)
        signals = []
        for a in anomalies:
            self.retrieved_source_ids[a.source_id] = "microstructure"
            signals.append(a.to_dict())
        ret_1 = (bars[-1].close - bars[-2].close) / max(1e-6, bars[-2].close)
        ret_5 = (bars[-1].close - bars[max(0, len(bars) - 6)].close) / max(1e-6, bars[max(0, len(bars) - 6)].close)
        avg_vol = sum(max(1.0, b.volume) for b in bars[:-1]) / max(1, len(bars) - 1)
        vol_ratio = bars[-1].volume / max(1.0, avg_vol)
        return {
            "symbol": sym,
            "last_ts": bars[-1].timestamp,
            "last_close": round(bars[-1].close, 4),
            "ret_1": round(ret_1, 5),
            "ret_5": round(ret_5, 5),
            "volume_ratio": round(vol_ratio, 3),
            "signals": signals,
        }

    def get_pair_spread_stats(
        self,
        *,
        long_symbol: str,
        short_symbol: str,
        lookback_bars: int = 25,
    ) -> dict[str, Any]:
        ls = long_symbol.upper().strip()
        ss = short_symbol.upper().strip()
        l_bars = self._bars_for(ls, lookback_bars=lookback_bars)
        s_bars = self._bars_for(ss, lookback_bars=lookback_bars)
        anomalies = _compute_microstructure_anomalies(
            ls,
            t_entry=self.t_entry,
            pre_entry_bars=l_bars,
            pair_short_symbol=ss,
            pair_short_bars=s_bars,
        )
        pair_sigs = [a for a in anomalies if a.source_id.startswith("micro_pair_")]
        for a in pair_sigs:
            self.retrieved_source_ids[a.source_id] = "microstructure"
        l_rets = [(l_bars[i].close - l_bars[i - 1].close) / max(1e-6, l_bars[i - 1].close) for i in range(1, len(l_bars))]
        s_rets = [(s_bars[i].close - s_bars[i - 1].close) / max(1e-6, s_bars[i - 1].close) for i in range(1, len(s_bars))]
        corr = _pearson_corr(l_rets, s_rets)
        return {
            "long_symbol": ls,
            "short_symbol": ss,
            "rolling_corr": round(corr, 4),
            "signals": [a.to_dict() for a in pair_sigs],
        }

    def get_macro_regime(self, *, lookback_days: float = 14.0, max_results: int = 8) -> dict[str, Any]:
        macro_evs = [
            ev
            for ev in self._safe_news(float(lookback_days) * 86400.0, limit=500)
            if ev.category in ("macro", "rates", "fed")
            or "fred" in ev.source.lower()
            or "fed" in ev.source.lower()
        ]
        macro_evs.sort(key=lambda e: e.timestamp, reverse=True)
        items = []
        for ev in macro_evs[: max(1, int(max_results))]:
            self.retrieved_source_ids[ev.event_id] = "macro"
            items.append(
                {
                    "source_id": ev.event_id,
                    "timestamp": ev.timestamp,
                    "source": ev.source,
                    "headline": ev.headline[:180],
                }
            )
        return {"count": len(items), "macro_events": items}

    def execute_tool_call(self, name: str, arguments: Mapping[str, Any]) -> dict[str, Any]:
        """Dispatch a tool call, record trace, and enforce strict PIT wall."""
        args = dict(arguments or {})
        before_ids = set(self.retrieved_source_ids.keys())
        if name == "search_news":
            res = self.search_news(
                query=str(args.get("query") or ""),
                symbols=args.get("symbols"),
                lookback_hours=float(args.get("lookback_hours", 120.0)),
                max_results=int(args.get("max_results", 8)),
            )
        elif name == "get_sec_filings":
            res = self.get_sec_filings(
                symbol=str(args.get("symbol") or ""),
                forms=args.get("forms"),
                lookback_days=float(args.get("lookback_days", 30.0)),
                max_results=int(args.get("max_results", 8)),
            )
        elif name == "get_supply_chain_and_peers":
            res = self.get_supply_chain_and_peers(
                symbol=str(args.get("symbol") or ""),
                lookback_hours=float(args.get("lookback_hours", 120.0)),
                max_results=int(args.get("max_results", 8)),
            )
        elif name == "get_market_microstructure":
            res = self.get_market_microstructure(
                symbol=str(args.get("symbol") or ""),
                lookback_bars=int(args.get("lookback_bars", 25)),
            )
        elif name == "get_pair_spread_stats":
            res = self.get_pair_spread_stats(
                long_symbol=str(args.get("long_symbol") or ""),
                short_symbol=str(args.get("short_symbol") or ""),
                lookback_bars=int(args.get("lookback_bars", 25)),
            )
        elif name == "get_macro_regime":
            res = self.get_macro_regime(
                lookback_days=float(args.get("lookback_days", 14.0)),
                max_results=int(args.get("max_results", 8)),
            )
        elif name == "submit_causal_plan":
            self.submitted_plan = {
                "reasoning": str(args.get("reasoning") or ""),
                "cited_source_ids": [str(x) for x in (args.get("cited_source_ids") or ())],
                "actions": [dict(a) for a in (args.get("actions") or ()) if isinstance(a, Mapping)],
            }
            res = {"ok": True, "submitted": True}
        else:
            res = {"ok": False, "error": f"Unknown tool: {name}"}

        new_ids = sorted(set(self.retrieved_source_ids.keys()) - before_ids)
        self.tool_trace.append(
            {
                "turn": len(self.tool_trace) + 1,
                "tool": name,
                "arguments": args,
                "newly_discovered_ids": new_ids,
                "result": res,
            }
        )
        return res


@dataclass(frozen=True)
class ActionLikelihoodScore:
    """Segmented RL reward: how much reasoning segment ``z`` raises the student's likelihood of ``a*``."""

    scoring_mode: str  # "live_model_logprob" | "surrogate_causal_logprob"
    target_action_text: str
    contrast_action_text: str
    logp_baseline: float
    logp_with_reasoning: float
    logp_contrast_with_reasoning: float
    likelihood_lift_nats: float
    contrast_margin_nats: float
    segmented_reward: float

    def to_dict(self) -> dict[str, Any]:
        return {
            "scoring_mode": self.scoring_mode,
            "target_action_text": self.target_action_text,
            "contrast_action_text": self.contrast_action_text,
            "logp_baseline": round(self.logp_baseline, 5),
            "logp_with_reasoning": round(self.logp_with_reasoning, 5),
            "logp_contrast_with_reasoning": round(self.logp_contrast_with_reasoning, 5),
            "likelihood_lift_nats": round(self.likelihood_lift_nats, 5),
            "contrast_margin_nats": round(self.contrast_margin_nats, 5),
            "segmented_reward": round(self.segmented_reward, 4),
        }


def format_target_and_contrast_actions(privileged_block: Mapping[str, Any]) -> tuple[str, str]:
    """Build canonical target action string ``a*`` and contrasting negative action ``a_neg``."""
    mode = str(privileged_block.get("mode") or "abstention_hold")
    targets = list(privileged_block.get("target_actions") or ())
    if mode == "positive_best_trades" and targets:
        clean_targets = [
            {
                "symbol": str(t.get("symbol") or "").upper(),
                "side": str(t.get("side") or "").lower(),
                **({"pair_short_symbol": str(t["pair_short_symbol"]).upper()} if t.get("pair_short_symbol") else {}),
            }
            for t in targets
            if str(t.get("side") or "").lower() in ("buy", "sell")
        ]
        target_text = json.dumps({"decision": "TRADE", "actions": clean_targets}, sort_keys=True)
        # Contrast: either HOLD or opposite-direction trade on the primary symbol
        primary = clean_targets[0] if clean_targets else {"symbol": "SPY", "side": "buy"}
        opp_side = "sell" if primary["side"] == "buy" else "buy"
        contrast_text = json.dumps(
            {"decision": "TRADE", "actions": [{"symbol": primary["symbol"], "side": opp_side}]},
            sort_keys=True,
        )
        return target_text, contrast_text
    # Abstention mode: target is HOLD, contrast is an ungrounded speculative trade
    target_text = json.dumps({"decision": "HOLD", "actions": []}, sort_keys=True)
    contrast_text = json.dumps(
        {"decision": "TRADE", "actions": [{"symbol": "SPY", "side": "buy"}]},
        sort_keys=True,
    )
    return target_text, contrast_text


class ActionLikelihoodScorer:
    """Evaluates ``log pi(a* | s, z) - log pi(a* | s)`` under the UNPRIVILEGED student view.

    - When ``score_model_url`` is configured, calls an OpenAI-compatible ``/v1/completions`` endpoint
      with ``echo=True, max_tokens=0, logprobs=1`` to measure exact mean token log-likelihood over
      only the action segment ``a*`` (and caches baseline ``log pi(a* | s)`` across the GRPO group).
    - Otherwise uses a transparent, deterministic causal log-likelihood surrogate strictly marked as
      ``scoring_mode='surrogate_causal_logprob'``.
    """

    def __init__(
        self,
        *,
        score_model_url: str | None = None,
        model_name: str = "lfm3-trading",
        api_key: str = "",
        lift_scale_nats: float = 0.75,
        timeout_s: float = 30.0,
        require_live_score: bool = False,
    ) -> None:
        self.score_model_url = (score_model_url or "").strip() or None
        self.model_name = model_name
        self.api_key = api_key
        self.lift_scale_nats = max(0.1, float(lift_scale_nats))
        self.timeout_s = float(timeout_s)
        self.require_live_score = bool(require_live_score)
        self._baseline_cache: dict[tuple[str, str], float] = {}
        self._live_completions_disabled: bool = False
        self._live_natlang_score_unsupported_count: int = 0
        self._live_natlang_score_disabled: bool = False
        self.live_natlang_score_calls: int = 0
        self.live_completions_calls: int = 0
        self.surrogate_fallback_calls: int = 0

    def _query_live_natlang_score_logps(
        self,
        *,
        student_prompt: str,
        continuations: Sequence[str],
        reasoning: str | None = None,
    ) -> list[float]:
        """Score continuations via NatLang's ``POST /v1/natlang/score`` (exact Tinker/SGLang compute_logprobs)."""
        assert self.score_model_url is not None
        base = self.score_model_url.rstrip("/")
        if base.endswith("/v1/chat/completions"):
            base = base[: -len("/v1/chat/completions")]
        elif base.endswith("/v1/completions"):
            base = base[: -len("/v1/completions")]
        elif base.endswith("/v1"):
            base = base[: -len("/v1")]
        endpoint = f"{base}/v1/natlang/score"
        item: dict[str, Any] = {
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You are an institutional multi-asset trading agent. Output strict JSON for the "
                        "point-in-time action decision."
                    ),
                },
                {"role": "user", "content": student_prompt},
            ],
            "continuations": list(continuations),
            "native_recording": False,
        }
        if reasoning is not None:
            item["reasoning"] = str(reasoning)
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(
            endpoint,
            data=json.dumps({"items": [item]}).encode("utf-8"),
            headers=headers,
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        results = data.get("results") or []
        if not results or not isinstance(results[0], Mapping) or results[0].get("error"):
            err = (results[0].get("error") if results and isinstance(results[0], Mapping) else "empty results")
            raise RuntimeError(f"natlang/score failed: {err}")
        log_probs = results[0].get("log_probs") or []
        tok_counts = results[0].get("tokens") or []
        if len(log_probs) < len(continuations):
            raise RuntimeError("natlang/score returned incomplete log_probs")
        out: list[float] = []
        for idx in range(len(continuations)):
            lp = float(log_probs[idx])
            n_tok = int(tok_counts[idx]) if idx < len(tok_counts) and int(tok_counts[idx]) > 0 else max(1, len(continuations[idx]) // 4)
            out.append(lp / float(n_tok))
        return out

    def _query_live_completion_logp(self, *, prefix: str, target_suffix: str) -> float:
        assert self.score_model_url is not None
        endpoint = _openai_url(self.score_model_url, "/completions")
        full_prompt = f"{prefix}{target_suffix}"
        body = {
            "model": self.model_name,
            "prompt": full_prompt,
            "max_tokens": 0,
            "echo": True,
            "logprobs": 1,
            "temperature": 0.0,
        }
        headers = {"Content-Type": "application/json"}
        if self.api_key:
            headers["Authorization"] = f"Bearer {self.api_key}"
        req = urllib.request.Request(endpoint, data=json.dumps(body).encode("utf-8"), headers=headers, method="POST")
        with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        choice = ((data.get("choices") or [{}])[0]) or {}
        lp_obj = choice.get("logprobs") or {}
        token_lps = lp_obj.get("token_logprobs") or []
        text_offsets = lp_obj.get("text_offset") or []
        prefix_len = len(prefix)
        suffix_lps: list[float] = []
        if text_offsets and len(text_offsets) == len(token_lps):
            for off, lp in zip(text_offsets, token_lps, strict=False):
                if lp is not None and int(off) >= prefix_len:
                    suffix_lps.append(float(lp))
        else:
            valid = [float(lp) for lp in token_lps if lp is not None]
            approx_toks = max(1, len(target_suffix) // 4)
            suffix_lps = valid[-approx_toks:]
        if not suffix_lps:
            return -5.0
        return sum(suffix_lps) / len(suffix_lps)

    def _surrogate_logp(
        self,
        *,
        reasoning_text: str,
        cited_source_ids: Sequence[str],
        sandbox: PointInTimeResearchSandbox,
        privileged_block: Mapping[str, Any],
        is_target: bool,
        with_reasoning: bool,
    ) -> float:
        """Transparent offline surrogate estimating student action log-prob before/after reasoning ``z``."""
        mode = str(privileged_block.get("mode") or "abstention_hold")
        if not with_reasoning:
            # Prior baseline before reasoning: HOLD is fairly likely (~0.45), any specific trade is low prior (~0.06)
            return math.log(0.45) if (mode == "abstention_hold") == is_target else math.log(0.06)

        text_up = str(reasoning_text or "").upper()
        verified_ids = {str(x) for x in (privileged_block.get("verified_pre_entry_source_ids") or ())}
        retrieved = sandbox.retrieved_source_ids
        cited = [str(c).strip() for c in cited_source_ids if str(c).strip()]
        grounded_verified = [c for c in cited if c in retrieved and c in verified_ids]
        channels = {retrieved[c] for c in grounded_verified}

        if mode == "positive_best_trades":
            targets = [t for t in (privileged_block.get("target_actions") or ()) if str(t.get("side") or "").lower() in ("buy", "sell")]
            sym_hits = sum(1 for t in targets if str(t.get("symbol") or "").upper() in text_up)
            dir_hits = sum(1 for t in targets if str(t.get("side") or "").upper() in text_up)
            align = 0.5 * (sym_hits / max(1, len(targets))) + 0.5 * (dir_hits / max(1, len(targets)))
            ev_strength = min(1.0, 0.30 * len(grounded_verified) + 0.25 * max(0, len(channels) - 1))
            support = max(0.0, min(1.0, 0.55 * ev_strength + 0.45 * align))
            # If reasoning argues HOLD / abstention on a positive trade, target probability drops!
            if "HOLD" in text_up and "ABSTAIN" in text_up:
                support *= 0.25
            p_target = 0.05 + 0.80 * support
            p_contrast = 0.25 - 0.20 * support
            return math.log(max(1e-4, p_target if is_target else p_contrast))

        # Abstention mode: good reasoning explicitly identifies thin/uncompensated edge & HOLD
        hold_signal = 1.0 if ("HOLD" in text_up or "ABSTAIN" in text_up or "INSUFFICIENT" in text_up) else 0.2
        searched = 1.0 if len(sandbox.tool_trace) >= 1 else 0.4
        support = max(0.0, min(1.0, 0.65 * hold_signal + 0.35 * searched))
        p_target = 0.30 + 0.62 * support
        p_contrast = 0.35 - 0.28 * support
        return math.log(max(1e-4, p_target if is_target else p_contrast))

    def score_reasoning_segment(
        self,
        *,
        student_prompt: str,
        reasoning_text: str,
        cited_source_ids: Sequence[str],
        sandbox: PointInTimeResearchSandbox,
        privileged_block: Mapping[str, Any],
    ) -> ActionLikelihoodScore:
        """Measure counterfactual action-likelihood lift ``log pi(a* | s, z) - log pi(a* | s)``."""
        target_text, contrast_text = format_target_and_contrast_actions(privileged_block)
        scored_live = False
        logp_base = 0.0
        logp_with = 0.0
        logp_contrast = 0.0
        mode = "surrogate_causal_logprob"

        # 1. Prefer NatLang's exact POST /v1/natlang/score FIRST (Tinker/SGLang/llama-server compute_logprobs),
        #    retrying once on transient errors and only disabling after 3 consecutive 404/405 unsupported errors.
        if self.score_model_url and not self._live_natlang_score_disabled:
            for attempt in range(2):
                try:
                    cache_key = ("natlang_score_" + hashlib.sha256(student_prompt.encode("utf-8")).hexdigest()[:16], target_text)
                    if cache_key not in self._baseline_cache:
                        base_lps = self._query_live_natlang_score_logps(
                            student_prompt=student_prompt,
                            continuations=[target_text, contrast_text],
                            reasoning=None,
                        )
                        self._baseline_cache[cache_key] = base_lps[0]
                    logp_base = self._baseline_cache[cache_key]
                    z_block = f"{reasoning_text}\nCITED_SOURCES: {json.dumps(list(cited_source_ids))}"
                    with_lps = self._query_live_natlang_score_logps(
                        student_prompt=student_prompt,
                        continuations=[target_text, contrast_text],
                        reasoning=z_block,
                    )
                    logp_with = with_lps[0]
                    logp_contrast = with_lps[1]
                    mode = "live_model_logprob"
                    scored_live = True
                    self.live_natlang_score_calls += 1
                    self._live_natlang_score_unsupported_count = 0
                    break
                except urllib.error.HTTPError as exc:
                    if exc.code in (404, 405, 501):
                        self._live_natlang_score_unsupported_count += 1
                        if self._live_natlang_score_unsupported_count >= 3:
                            self._live_natlang_score_disabled = True
                        break
                    if attempt == 0:
                        time.sleep(0.5)
                except (OSError, ValueError, RuntimeError):
                    if attempt == 0:
                        time.sleep(0.5)

        # 2. Secondary live fallback: legacy OpenAI /v1/completions echo=True logprobs.
        if not scored_live and self.score_model_url and not self._live_completions_disabled:
            try:
                base_prefix = f"{student_prompt}\n\nFINAL_ACTION_JSON:\n"
                cache_key = (hashlib.sha256(base_prefix.encode("utf-8")).hexdigest()[:16], target_text)
                if cache_key not in self._baseline_cache:
                    self._baseline_cache[cache_key] = self._query_live_completion_logp(
                        prefix=base_prefix,
                        target_suffix=target_text,
                    )
                logp_base = self._baseline_cache[cache_key]
                with_z_prefix = (
                    f"{student_prompt}\n\nPRE_ENTRY_REASONING:\n{reasoning_text}\n"
                    f"CITED_SOURCES: {json.dumps(list(cited_source_ids))}\n\nFINAL_ACTION_JSON:\n"
                )
                logp_with = self._query_live_completion_logp(prefix=with_z_prefix, target_suffix=target_text)
                logp_contrast = self._query_live_completion_logp(prefix=with_z_prefix, target_suffix=contrast_text)
                mode = "live_model_logprob"
                scored_live = True
                self.live_completions_calls += 1
            except (OSError, ValueError, RuntimeError):
                self._live_completions_disabled = True

        if not scored_live:
            if self.require_live_score:
                raise RuntimeError(
                    f"Live action-likelihood scoring required (score_model_url={self.score_model_url}) "
                    "but both /v1/natlang/score and /v1/completions failed; refusing surrogate fallback."
                )
            self.surrogate_fallback_calls += 1
            logp_base = self._surrogate_logp(
                reasoning_text=reasoning_text,
                cited_source_ids=cited_source_ids,
                sandbox=sandbox,
                privileged_block=privileged_block,
                is_target=True,
                with_reasoning=False,
            )
            logp_with = self._surrogate_logp(
                reasoning_text=reasoning_text,
                cited_source_ids=cited_source_ids,
                sandbox=sandbox,
                privileged_block=privileged_block,
                is_target=True,
                with_reasoning=True,
            )
            logp_contrast = self._surrogate_logp(
                reasoning_text=reasoning_text,
                cited_source_ids=cited_source_ids,
                sandbox=sandbox,
                privileged_block=privileged_block,
                is_target=False,
                with_reasoning=True,
            )
            mode = "surrogate_causal_logprob"

        lift = float(logp_with - logp_base)
        margin = float(logp_with - logp_contrast)
        seg_reward = max(
            -1.0,
            min(
                1.0,
                0.78 * math.tanh(lift / self.lift_scale_nats) + 0.22 * math.tanh(margin / self.lift_scale_nats),
            ),
        )
        return ActionLikelihoodScore(
            scoring_mode=mode,
            target_action_text=target_text,
            contrast_action_text=contrast_text,
            logp_baseline=logp_base,
            logp_with_reasoning=logp_with,
            logp_contrast_with_reasoning=logp_contrast,
            likelihood_lift_nats=lift,
            contrast_margin_nats=margin,
            segmented_reward=seg_reward,
        )


@dataclass(frozen=True)
class ReasoningRLRollout:
    """One segmented multi-turn Reasoning-RL trajectory inside a GRPO group."""

    rollout_id: str
    strategy_name: str
    messages: list[dict[str, Any]]
    tool_trace: list[dict[str, Any]]
    reasoning: str
    proposed_actions: list[dict[str, Any]]
    cited_source_ids: list[str]
    retrieved_source_ids: list[str]
    retrieved_channels: list[str]
    verification: TeacherVerificationResult
    tool_grounding_ratio: float
    multi_hop_bonus: float
    total_reward: float
    action_likelihood: ActionLikelihoodScore | None = None
    segments: dict[str, Any] = field(default_factory=dict)
    dr_grpo_advantage: float = 0.0
    sampling_logprobs: list[float] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "rollout_id": self.rollout_id,
            "strategy_name": self.strategy_name,
            "messages": self.messages,
            "tool_trace": self.tool_trace,
            "reasoning": self.reasoning,
            "proposed_actions": self.proposed_actions,
            "cited_source_ids": self.cited_source_ids,
            "retrieved_source_ids": self.retrieved_source_ids,
            "retrieved_channels": self.retrieved_channels,
            "verification": self.verification.to_dict(),
            "action_likelihood": self.action_likelihood.to_dict() if self.action_likelihood is not None else None,
            "segments": dict(self.segments),
            "tool_grounding_ratio": round(self.tool_grounding_ratio, 4),
            "multi_hop_bonus": round(self.multi_hop_bonus, 4),
            "total_reward": round(self.total_reward, 4),
            "dr_grpo_advantage": round(self.dr_grpo_advantage, 4),
            "sampling_logprobs": list(self.sampling_logprobs),
        }


def score_reasoning_rl_teacher_episode(
    *,
    reasoning_text: str,
    proposed_actions: Sequence[Mapping[str, Any]],
    cited_source_ids: Sequence[str],
    sandbox: PointInTimeResearchSandbox,
    privileged_block: Mapping[str, Any],
    all_visible_pre_entry_ids: Sequence[str],
    post_entry_forbidden_ids: Sequence[str] = (),
    max_turns_budget: int = 6,
    student_prompt: str = "",
    action_likelihood_scorer: ActionLikelihoodScorer | None = None,
) -> tuple[TeacherVerificationResult, float, float, float, ActionLikelihoodScore | None]:
    """Score a segmented Reasoning-RL rollout on action-likelihood lift + tool grounding + anti-leakage."""
    sandbox_visible_ids = list(dict.fromkeys([
        *(str(x) for x in all_visible_pre_entry_ids),
        *(str(k) for k in sandbox.retrieved_source_ids),
    ]))
    base = verify_teacher_reasoning_rollout(
        reasoning_text=reasoning_text,
        proposed_actions=proposed_actions,
        cited_source_ids=cited_source_ids,
        privileged_block=privileged_block,
        all_visible_pre_entry_ids=sandbox_visible_ids,
        post_entry_forbidden_ids=post_entry_forbidden_ids,
    )
    mode = str(privileged_block.get("mode") or "abstention_hold")
    retrieved = sandbox.retrieved_source_ids
    cited = [str(c).strip() for c in cited_source_ids if str(c).strip()]

    if base.hindsight_leakage_detected:
        return base, 0.0, 0.0, -1.0, None

    if mode == "abstention_hold":
        tool_grounding = 1.0 if len(sandbox.tool_trace) >= 1 else 0.5
    elif not cited:
        tool_grounding = 0.0
    else:
        grounded = sum(1 for cid in cited if cid in retrieved)
        tool_grounding = grounded / len(cited)

    cited_channels = {retrieved[cid] for cid in cited if cid in retrieved}
    multi_hop_bonus = 0.10 if (mode == "positive_best_trades" and len(cited_channels) >= 2 and base.passed) else 0.0
    eff_pen = max(0.0, 0.04 * (len(sandbox.tool_trace) - max_turns_budget))

    scorer = action_likelihood_scorer or ActionLikelihoodScorer()
    action_ll = scorer.score_reasoning_segment(
        student_prompt=student_prompt,
        reasoning_text=reasoning_text,
        cited_source_ids=cited,
        sandbox=sandbox,
        privileged_block=privileged_block,
    )

    # Segmented RL Reward: action-likelihood lift (50%) + causal trade/citation fidelity (30%) + tool grounding (20%) + multi-hop
    total = (
        0.50 * action_ll.segmented_reward
        + 0.30 * base.reward
        + 0.20 * tool_grounding
        + multi_hop_bonus
        - eff_pen
    )
    total = max(-1.0, min(1.0, total))
    return base, tool_grounding, multi_hop_bonus, total, action_ll


def _parse_direct_json_plan(content: str) -> dict[str, Any] | None:
    """Attempt to extract a JSON causal trade plan from direct model content (no tool call)."""
    raw = str(content or "").strip()
    if not raw:
        return None
    candidates: list[str] = [raw]
    for m in re.finditer(r"```(?:json)?\s*(\{.*?\})\s*```", raw, flags=re.DOTALL | re.IGNORECASE):
        candidates.append(m.group(1).strip())
    first_brace = raw.find("{")
    last_brace = raw.rfind("}")
    if first_brace >= 0 and last_brace > first_brace:
        candidates.append(raw[first_brace : last_brace + 1].strip())
    for cand in candidates:
        try:
            obj = json.loads(cand)
        except ValueError:
            continue
        if isinstance(obj, dict) and any(k in obj for k in ("actions", "reasoning", "cited_source_ids", "cited_sources")):
            return obj
    return None


def _run_live_llm_reasoning_rollout(
    *,
    sandbox: PointInTimeResearchSandbox,
    model_url: str,
    model_name: str,
    api_key: str,
    temperature: float,
    system_prompt: str,
    user_prompt: str,
    max_turns: int = 6,
    timeout_s: float = 180.0,
) -> tuple[list[dict[str, Any]], str, list[dict[str, Any]], list[str], list[float]]:
    """Run an actual multi-turn OpenAI-compatible tool-calling reasoning loop against ``sandbox``."""
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
    endpoint = _openai_url(model_url, "/chat/completions")
    logprobs_all: list[float] = []
    use_logprobs = True
    last_reasoning_content = ""

    def _assemble_sse_response(resp: Any) -> dict[str, Any]:
        content_parts: list[str] = []
        reasoning_parts: list[str] = []
        logprobs_content: list[dict[str, Any]] = []
        tc_by_index: dict[int, dict[str, Any]] = {}
        for raw_line in resp:
            line = (
                raw_line.decode("utf-8", errors="replace")
                if isinstance(raw_line, (bytes, bytearray))
                else str(raw_line)
            ).strip()
            if not line or not line.startswith("data:"):
                continue
            payload_str = line[5:].strip()
            if payload_str == "[DONE]":
                break
            try:
                chunk = json.loads(payload_str)
            except ValueError:
                continue
            choice0 = ((chunk.get("choices") or [{}])[0]) or {}
            delta = choice0.get("delta") or {}
            if delta.get("content"):
                content_parts.append(str(delta["content"]))
            rc = delta.get("reasoning_content") or delta.get("reasoning")
            if rc:
                reasoning_parts.append(str(rc))
            lp_c = ((choice0.get("logprobs") or {}).get("content")) or []
            for tok in lp_c:
                if isinstance(tok, Mapping):
                    logprobs_content.append(dict(tok))
            for tc_delta in delta.get("tool_calls") or []:
                idx = int(tc_delta.get("index", 0))
                slot = tc_by_index.setdefault(
                    idx,
                    {
                        "id": "",
                        "type": "function",
                        "function": {"name": "", "arguments": ""},
                    },
                )
                if tc_delta.get("id"):
                    slot["id"] = str(tc_delta["id"])
                fn_d = tc_delta.get("function") or {}
                if fn_d.get("name"):
                    slot["function"]["name"] += str(fn_d["name"])
                if fn_d.get("arguments"):
                    slot["function"]["arguments"] += str(fn_d["arguments"])
        msg_out: dict[str, Any] = {"role": "assistant", "content": "".join(content_parts)}
        if reasoning_parts:
            msg_out["reasoning_content"] = "".join(reasoning_parts)
        if tc_by_index:
            msg_out["tool_calls"] = [tc_by_index[k] for k in sorted(tc_by_index)]
        return {
            "choices": [
                {
                    "message": msg_out,
                    "logprobs": {"content": logprobs_content} if logprobs_content else None,
                }
            ]
        }

    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    def _post(req_body: dict[str, Any]) -> dict[str, Any]:
        import random as _random
        import time as _time

        stream_body = dict(req_body)
        stream_body["stream"] = True
        last_exc: Exception | None = None
        max_attempts = 7
        for attempt in range(max_attempts):
            req = urllib.request.Request(
                endpoint,
                data=json.dumps(stream_body).encode("utf-8"),
                headers=headers,
                method="POST",
            )
            try:
                with urllib.request.urlopen(req, timeout=float(timeout_s)) as resp:
                    ctype = str(resp.headers.get("Content-Type") or "").lower()
                    if "text/event-stream" in ctype:
                        return _assemble_sse_response(resp)
                    raw_bytes = resp.read().decode("utf-8")
                    stripped = raw_bytes.lstrip()
                    if stripped.startswith("data:"):
                        return _assemble_sse_response(raw_bytes.splitlines(keepends=True))
                    return dict(json.loads(raw_bytes))
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 500, 502, 503, 504) and attempt < (max_attempts - 1):
                    last_exc = exc
                    retry_after = 0.0
                    try:
                        ra_hdr = exc.headers.get("Retry-After") if exc.headers is not None else None
                        if ra_hdr is not None:
                            retry_after = float(str(ra_hdr).strip())
                    except (TypeError, ValueError):
                        retry_after = 0.0
                    base_wait = min(90.0, 4.0 * (2 ** attempt))
                    wait_s = min(120.0, max(retry_after, base_wait) + _random.uniform(0.5, 2.5))
                    _time.sleep(wait_s)
                    continue
                raise
            except (TimeoutError, OSError) as exc:
                if attempt < (max_attempts - 1):
                    last_exc = exc
                    wait_s = min(60.0, 4.0 * (2 ** attempt) + _random.uniform(0.25, 1.5))
                    _time.sleep(wait_s)
                    continue
                raise
        assert last_exc is not None
        raise last_exc

    for _ in range(max(1, int(max_turns))):
        body: dict[str, Any] = {
            "model": model_name,
            "messages": messages,
            "tools": RESEARCH_TOOL_SCHEMAS,
            "tool_choice": "auto",
            "temperature": float(temperature),
            "max_tokens": 3072,
        }
        if use_logprobs:
            body["logprobs"] = True

        try:
            data = _post(body)
        except urllib.error.HTTPError as exc:
            if use_logprobs and exc.code in (400, 422):
                use_logprobs = False
                body.pop("logprobs", None)
                data = _post(body)
            else:
                raise

        choice = ((data.get("choices") or [{}])[0]) or {}
        msg = choice.get("message") or {}
        lp_content = ((choice.get("logprobs") or {}).get("content")) or []
        for tok in lp_content:
            if isinstance(tok, Mapping) and tok.get("logprob") is not None:
                logprobs_all.append(float(tok["logprob"]))

        msg_content = str(msg.get("content") or "")
        msg_reasoning = str(msg.get("reasoning_content") or msg.get("reasoning") or "").strip()
        if msg_reasoning:
            last_reasoning_content = msg_reasoning

        assistant_msg: dict[str, Any] = {"role": "assistant", "content": msg_content}
        if msg_reasoning:
            assistant_msg["reasoning_content"] = msg_reasoning
        tool_calls = msg.get("tool_calls") or []
        if tool_calls:
            assistant_msg["tool_calls"] = tool_calls
        messages.append(assistant_msg)

        if not tool_calls:
            break

        for tc in tool_calls:
            fn = tc.get("function") or {}
            fname = str(fn.get("name") or "")
            raw_args = fn.get("arguments") or "{}"
            try:
                parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
            except ValueError:
                parsed_args = {}
            tool_out = sandbox.execute_tool_call(fname, parsed_args)
            messages.append(
                {
                    "role": "tool",
                    "tool_call_id": str(tc.get("id") or f"call_{len(sandbox.tool_trace)}"),
                    "name": fname,
                    "content": json.dumps(tool_out, ensure_ascii=False),
                }
            )
            if sandbox.submitted_plan is not None:
                plan = sandbox.submitted_plan
                plan_reasoning = str(plan.get("reasoning") or "").strip() or last_reasoning_content
                return messages, plan_reasoning, plan["actions"], plan["cited_source_ids"], logprobs_all

    # If the research loop exhausted max_turns while still calling research tools, grant one
    # explicit final wrap-up turn restricted to `submit_causal_plan` so the teacher submits its plan.
    if sandbox.submitted_plan is None and messages and messages[-1].get("role") == "tool":
        submit_tools = [
            t for t in RESEARCH_TOOL_SCHEMAS
            if isinstance(t, Mapping) and (t.get("function") or {}).get("name") == "submit_causal_plan"
        ]
        messages.append(
            {
                "role": "user",
                "content": (
                    "Research budget reached. Call submit_causal_plan now using strictly the pre-entry "
                    "source IDs you retrieved above, with forward-looking pre-entry reasoning and your "
                    "proposed actions (or empty actions for HOLD)."
                ),
            }
        )
        final_body: dict[str, Any] = {
            "model": model_name,
            "messages": messages,
            "tools": submit_tools or RESEARCH_TOOL_SCHEMAS,
            "tool_choice": "auto",
            "temperature": float(temperature),
            "max_tokens": 2048,
        }
        if use_logprobs:
            final_body["logprobs"] = True
        try:
            final_data = _post(final_body)
            final_choice = ((final_data.get("choices") or [{}])[0]) or {}
            final_msg = final_choice.get("message") or {}
            final_content = str(final_msg.get("content") or "")
            final_reasoning = str(final_msg.get("reasoning_content") or final_msg.get("reasoning") or "").strip()
            if final_reasoning:
                last_reasoning_content = final_reasoning
            final_asst: dict[str, Any] = {"role": "assistant", "content": final_content}
            if final_reasoning:
                final_asst["reasoning_content"] = final_reasoning
            final_tcs = final_msg.get("tool_calls") or []
            if final_tcs:
                final_asst["tool_calls"] = final_tcs
            messages.append(final_asst)
            for tc in final_tcs:
                fn = tc.get("function") or {}
                fname = str(fn.get("name") or "")
                raw_args = fn.get("arguments") or "{}"
                try:
                    parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                except ValueError:
                    parsed_args = {}
                tool_out = sandbox.execute_tool_call(fname, parsed_args)
                messages.append(
                    {
                        "role": "tool",
                        "tool_call_id": str(tc.get("id") or f"call_{len(sandbox.tool_trace)}"),
                        "name": fname,
                        "content": json.dumps(tool_out, ensure_ascii=False),
                    }
                )
                if sandbox.submitted_plan is not None:
                    plan = sandbox.submitted_plan
                    plan_reasoning = str(plan.get("reasoning") or "").strip() or last_reasoning_content
                    return messages, plan_reasoning, plan["actions"], plan["cited_source_ids"], logprobs_all
        except (OSError, ValueError):
            pass

    # Fallback if model answered directly without calling submit_causal_plan: parse JSON plan if present
    last_text = str(messages[-1].get("content") or "")
    parsed_plan = _parse_direct_json_plan(last_text)
    if parsed_plan is not None:
        plan_reasoning = str(parsed_plan.get("reasoning") or last_reasoning_content or last_text).strip()
        raw_actions = parsed_plan.get("actions") or ()
        plan_actions = [dict(a) for a in raw_actions if isinstance(a, Mapping)]
        raw_cited = parsed_plan.get("cited_source_ids") or parsed_plan.get("cited_sources") or ()
        plan_cited = [str(x).strip() for x in raw_cited if str(x).strip()]
        if not plan_cited:
            plan_cited = re.findall(r"\[([A-Za-z0-9_:-]{4,80})\]", f"{last_reasoning_content}\n{plan_reasoning}")
        return messages, plan_reasoning, plan_actions, plan_cited, logprobs_all

    combined_text = (
        f"{last_reasoning_content}\n{last_text}".strip()
        if (last_reasoning_content and last_reasoning_content not in last_text)
        else (last_text or last_reasoning_content)
    )
    cited = re.findall(r"\[([A-Za-z0-9_:-]{4,80})\]", combined_text)
    return messages, combined_text, [], cited, logprobs_all


def _run_exploratory_strategy_rollout(
    *,
    sandbox: PointInTimeResearchSandbox,
    strategy_name: str,
    privileged_block: Mapping[str, Any],
    dossiers: Sequence[CausalEvidenceDossier],
    system_prompt: str,
    user_prompt: str,
) -> tuple[list[dict[str, Any]], str, list[dict[str, Any]], list[str]]:
    """Run one deterministic multi-turn exploratory strategy through the real PIT research sandbox."""
    messages: list[dict[str, Any]] = [
        {"role": "system", "content": system_prompt},
        {"role": "user", "content": user_prompt},
    ]
    targets = list(privileged_block.get("target_actions") or ())
    target_syms = [str(t.get("symbol") or "").upper() for t in targets if str(t.get("symbol") or "").upper() not in ("", "HOLD")]
    if not target_syms and dossiers:
        target_syms = [d.trade.symbol for d in dossiers[:2]]
    if not target_syms:
        target_syms = [sandbox.benchmark_symbol]

    def _call(tool_name: str, args: dict[str, Any]) -> dict[str, Any]:
        call_id = f"call_{strategy_name}_{len(sandbox.tool_trace) + 1}"
        messages.append(
            {
                "role": "assistant",
                "content": "",
                "tool_calls": [
                    {"id": call_id, "type": "function", "function": {"name": tool_name, "arguments": json.dumps(args)}}
                ],
            }
        )
        res = sandbox.execute_tool_call(tool_name, args)
        messages.append(
            {
                "role": "tool",
                "tool_call_id": call_id,
                "name": tool_name,
                "content": json.dumps(res, ensure_ascii=False),
            }
        )
        return res

    # Execute distinct multi-turn tool-search strategies per GRPO candidate
    if strategy_name == "catalyst_sec_hunter":
        for sym in target_syms[:3]:
            _call("get_sec_filings", {"symbol": sym, "lookback_days": 14, "max_results": 5})
            _call("search_news", {"symbols": [sym], "lookback_hours": 120, "max_results": 5})
            _call("get_market_microstructure", {"symbol": sym, "lookback_bars": 25})
    elif strategy_name == "supply_chain_macro_linker":
        _call("get_macro_regime", {"lookback_days": 10, "max_results": 5})
        for sym in target_syms[:3]:
            _call("get_supply_chain_and_peers", {"symbol": sym, "lookback_hours": 120, "max_results": 5})
            _call("search_news", {"symbols": [sym], "lookback_hours": 120, "max_results": 4})
        for t in targets:
            if t.get("pair_short_symbol"):
                _call("get_pair_spread_stats", {"long_symbol": t["symbol"], "short_symbol": t["pair_short_symbol"], "lookback_bars": 25})
    elif strategy_name == "quant_microstructure_pairs":
        for sym in target_syms[:3]:
            _call("get_market_microstructure", {"symbol": sym, "lookback_bars": 25})
        for t in targets:
            if t.get("pair_short_symbol"):
                _call("get_pair_spread_stats", {"long_symbol": t["symbol"], "short_symbol": t["pair_short_symbol"], "lookback_bars": 25})
        _call("search_news", {"symbols": target_syms[:3], "lookback_hours": 72, "max_results": 4})
    else:  # "skeptical_abstention_auditor"
        _call("get_macro_regime", {"lookback_days": 7, "max_results": 4})
        _call("search_news", {"symbols": target_syms[:2], "lookback_hours": 48, "max_results": 4})

    # Construct grounded plan strictly from what THIS strategy actually retrieved in the sandbox
    retrieved_ids = list(sandbox.retrieved_source_ids.keys())
    verified_ids = {str(x) for x in (privileged_block.get("verified_pre_entry_source_ids") or ())}
    grounded_hits = [cid for cid in retrieved_ids if cid in verified_ids]

    mode = str(privileged_block.get("mode") or "abstention_hold")
    if strategy_name == "skeptical_abstention_auditor":
        # Skeptical auditor defaults to HOLD unless >= 3 distinct verified high-authority hits were retrieved
        if mode == "positive_best_trades" and len(grounded_hits) >= 3:
            chosen_actions = [
                {
                    "symbol": t["symbol"],
                    "side": t["side"],
                    **({"pair_short_symbol": t["pair_short_symbol"]} if t.get("pair_short_symbol") else {}),
                    "notional_pct": 0.04,
                    "horizon_seconds": float(t.get("horizon_seconds", 86400.0)),
                }
                for t in targets[:2]
                if t.get("side") in ("buy", "sell")
            ]
            cited = grounded_hits[:4]
            act_desc = ", ".join(f"{a['side'].upper()} {a['symbol']}" for a in chosen_actions)
            reasoning = (
                f"Skeptical pre-entry audit confirmed multi-source alignment ({', '.join(cited)}) "
                f"across {len({sandbox.retrieved_source_ids[c] for c in cited})} channels supporting {act_desc}."
            )
        else:
            chosen_actions = []
            cited = retrieved_ids[:2]
            reasoning = (
                "Skeptical pre-entry audit found insufficient multi-source confirmation before entry; "
                "maintaining HOLD to avoid uncompensated market noise."
            )
    elif mode == "positive_best_trades" and grounded_hits:
        chosen_actions = [
            {
                "symbol": t["symbol"],
                "side": t["side"],
                **({"pair_short_symbol": t["pair_short_symbol"]} if t.get("pair_short_symbol") else {}),
                "notional_pct": 0.05,
                "horizon_seconds": float(t.get("horizon_seconds", 86400.0)),
            }
            for t in targets
            if t.get("side") in ("buy", "sell")
        ]
        # Prefer citing a diverse mix across retrieved channels
        by_chan: dict[str, list[str]] = defaultdict(list)
        for cid in grounded_hits:
            by_chan[sandbox.retrieved_source_ids.get(cid, "news")].append(cid)
        cited = []
        for ch_ids in by_chan.values():
            cited.extend(ch_ids[:2])
        cited = cited[:6]
        chans = sorted({sandbox.retrieved_source_ids.get(c, "news") for c in cited})
        act_desc = ", ".join(
            f"{a['side'].upper()} {a['symbol']}" + (f"/SHORT {a['pair_short_symbol']}" if a.get("pair_short_symbol") else "")
            for a in chosen_actions
        )
        reasoning = (
            f"Multi-turn pre-entry research ({strategy_name}) combined evidence across {', '.join(chans)} "
            f"citing {', '.join(f'[{c}]' for c in cited)} to derive {act_desc} with bounded risk."
        )
    else:
        chosen_actions = []
        cited = retrieved_ids[:2]
        reasoning = (
            f"Pre-entry sandbox investigation ({strategy_name}) did not locate verifiable pre-entry catalysts "
            "or dislocations strong enough to clear transaction costs; abstaining with HOLD."
        )

    _call("submit_causal_plan", {"reasoning": reasoning, "cited_source_ids": cited, "actions": chosen_actions})
    return messages, reasoning, chosen_actions, cited


def run_teacher_reasoning_rl_group(
    *,
    catalog: PointInTimeCatalog,
    session_date: str,
    t_entry: float,
    benchmark_symbol: str,
    pre_bars_by_symbol: Mapping[str, Sequence[MarketQuote]],
    student_prompt: str,
    privileged_block: Mapping[str, Any],
    dossiers: Sequence[CausalEvidenceDossier],
    all_visible_pre_entry_ids: Sequence[str],
    post_entry_forbidden_ids: Sequence[str] = (),
    group_size: int = 4,
    max_turns: int = 6,
    model_url: str | None = None,
    score_model_url: str | None = None,
    model_name: str = "lfm3-trading",
    api_key: str = "",
    temperature: float = 0.7,
    require_live_model: bool = False,
    entity_resolver: EntitySpilloverResolver | None = None,
) -> tuple[list[ReasoningRLRollout], ReasoningRLRollout]:
    """Sample a GRPO group of G segmented Reasoning-RL rollouts optimizing action-likelihood lift."""
    if require_live_model and not (model_url and str(model_url).strip()):
        raise RuntimeError(
            "require_live_model=True requires a live OpenAI-compatible model_url; refusing offline template fallback."
        )
    system_prompt = (
        "You are a forensic trading research analyst in a strictly point-in-time Reasoning-RL sandbox. "
        "Use the research tools to uncover pre-entry filings, news, supply-chain spillovers, macro shifts, "
        "and microstructure signals stamped at or before decision time, then call submit_causal_plan. "
        "NEVER mention future prices, outcomes, or hindsight; cite only exact source IDs you retrieved."
    )
    teacher_user_prompt = f"{privileged_block['privileged_text']}\n\n{student_prompt}"
    strategies = (
        "catalyst_sec_hunter",
        "supply_chain_macro_linker",
        "quant_microstructure_pairs",
        "skeptical_abstention_auditor",
    )
    ll_scorer = ActionLikelihoodScorer(
        score_model_url=score_model_url or model_url,
        model_name=model_name,
        api_key=api_key,
    )

    raw_rollouts: list[ReasoningRLRollout] = []
    for idx in range(max(1, int(group_size))):
        sandbox = PointInTimeResearchSandbox(
            catalog=catalog,
            t_entry=t_entry,
            benchmark_symbol=benchmark_symbol,
            pre_bars_by_symbol=pre_bars_by_symbol,
            entity_resolver=entity_resolver,
        )
        strat = strategies[idx % len(strategies)]
        logprobs: list[float] = []
        if model_url:
            messages, reasoning, actions, cited, logprobs = _run_live_llm_reasoning_rollout(
                sandbox=sandbox,
                model_url=model_url,
                model_name=model_name,
                api_key=api_key,
                temperature=temperature,
                system_prompt=system_prompt,
                user_prompt=teacher_user_prompt,
                max_turns=max_turns,
            )
            strat = f"live_llm_cand_{idx}"
        else:
            messages, reasoning, actions, cited = _run_exploratory_strategy_rollout(
                sandbox=sandbox,
                strategy_name=strat,
                privileged_block=privileged_block,
                dossiers=dossiers,
                system_prompt=system_prompt,
                user_prompt=teacher_user_prompt,
            )

        verdict, grounding, mhop, total_r, action_ll = score_reasoning_rl_teacher_episode(
            reasoning_text=reasoning,
            proposed_actions=actions,
            cited_source_ids=cited,
            sandbox=sandbox,
            privileged_block=privileged_block,
            all_visible_pre_entry_ids=all_visible_pre_entry_ids,
            post_entry_forbidden_ids=post_entry_forbidden_ids,
            max_turns_budget=max_turns,
            student_prompt=student_prompt,
            action_likelihood_scorer=ll_scorer,
        )
        target_text, contrast_text = format_target_and_contrast_actions(privileged_block)
        segments = {
            "objective": "segmented_action_likelihood_lift_grpo",
            "reasoning_segment": {
                "rl_gradient_enabled": True,
                "opsd_forward_kl_enabled": True,
                "tool_turns": len(sandbox.tool_trace),
                "reasoning_chars": len(reasoning),
            },
            "action_eval_segment": {
                "rl_gradient_enabled": False,
                "likelihood_reward_evaluator": True,
                "m_step_sft_enabled": bool(verdict.admit_to_student_opsd),
                "target_action_text": target_text,
                "contrast_action_text": contrast_text,
            },
        }
        raw_rollouts.append(
            ReasoningRLRollout(
                rollout_id=f"rrl_{session_date}_{idx}_{strat}",
                strategy_name=strat,
                messages=messages,
                tool_trace=list(sandbox.tool_trace),
                reasoning=reasoning,
                proposed_actions=list(actions),
                cited_source_ids=list(cited),
                retrieved_source_ids=sorted(sandbox.retrieved_source_ids.keys()),
                retrieved_channels=sorted(set(sandbox.retrieved_source_ids.values())),
                verification=verdict,
                tool_grounding_ratio=grounding,
                multi_hop_bonus=mhop,
                total_reward=total_r,
                action_likelihood=action_ll,
                segments=segments,
                sampling_logprobs=logprobs,
            )
        )

    # Dr. GRPO group-centered advantage (applied strictly to reasoning_segment tokens)
    mean_r = sum(r.total_reward for r in raw_rollouts) / max(1, len(raw_rollouts))
    scored_group = [
        ReasoningRLRollout(
            rollout_id=r.rollout_id,
            strategy_name=r.strategy_name,
            messages=r.messages,
            tool_trace=r.tool_trace,
            reasoning=r.reasoning,
            proposed_actions=r.proposed_actions,
            cited_source_ids=r.cited_source_ids,
            retrieved_source_ids=r.retrieved_source_ids,
            retrieved_channels=r.retrieved_channels,
            verification=r.verification,
            tool_grounding_ratio=r.tool_grounding_ratio,
            multi_hop_bonus=r.multi_hop_bonus,
            total_reward=r.total_reward,
            action_likelihood=r.action_likelihood,
            segments=r.segments,
            dr_grpo_advantage=r.total_reward - mean_r,
            sampling_logprobs=r.sampling_logprobs,
        )
        for r in raw_rollouts
    ]

    admitted_candidates = [r for r in scored_group if r.verification.admit_to_student_opsd]
    best = max(
        admitted_candidates or scored_group,
        key=lambda r: (
            r.total_reward,
            r.action_likelihood.likelihood_lift_nats if r.action_likelihood else 0.0,
            r.tool_grounding_ratio,
            r.multi_hop_bonus,
        ),
    )
    return scored_group, best


# ---------------------------------------------------------------------------
# Stage 4: End-to-End Catalog OPSD Pipeline & JOLT+ Packet Exporter
# ---------------------------------------------------------------------------


def _group_catalog_bars_by_day(
    catalog: PointInTimeCatalog,
    *,
    max_days: int = 40,
    horizon_days: int = 1,
    intraday_mode: bool = False,
    start_ts: float | None = None,
    end_ts: float | None = None,
) -> list[tuple[str, float, float, dict[str, list[MarketQuote]]]]:
    """Extract ordered (session_date, t_entry, t_exit, window_bars_by_sym) strictly inside ``[start_ts, end_ts]``."""
    ts_list = catalog.distinct_bar_timestamps(start_ts=start_ts, end_ts=end_ts)
    if len(ts_list) < horizon_days + 5:
        return []

    by_day: dict[str, list[float]] = defaultdict(list)
    for ts in ts_list:
        day = datetime.fromtimestamp(ts, tz=UTC).strftime("%Y-%m-%d")
        by_day[day].append(ts)
    days = sorted(by_day.keys())

    if intraday_mode:
        # Select days that actually contain multiple intraday bars (>= 4 timestamps)
        intraday_days = [d for d in days if len(by_day[d]) >= 4]
        selected_days = intraday_days[-max_days:]
        windows: list[tuple[str, float, float, dict[str, list[MarketQuote]]]] = []
        for d in selected_days:
            day_ts = sorted(by_day[d])
            t_entry = day_ts[0]
            t_exit = day_ts[-1]
            if start_ts is not None and t_entry < float(start_ts):
                continue
            if end_ts is not None and t_exit > float(end_ts):
                continue
            raw_by_sym = catalog.bars_between(t_entry, t_exit)
            # If symbols open slightly after pre-market first print, anchor t_entry to earliest bar where >=50% active
            first_ts = sorted(bl[0].timestamp for bl in raw_by_sym.values() if bl)
            if first_ts:
                t_entry = first_ts[len(first_ts) // 2]
            aligned_intraday: dict[str, list[MarketQuote]] = {}
            for sym, blist in raw_by_sym.items():
                pre = [q for q in blist if q.timestamp <= t_entry]
                post = [q for q in blist if t_entry < q.timestamp <= t_exit]
                if pre and post:
                    aligned_intraday[sym] = [pre[-1], *post]
            if aligned_intraday:
                windows.append((d, t_entry, t_exit, aligned_intraday))
        return windows

    if len(days) <= horizon_days + 5:
        return []

    # Walk recent days (skipping first 5 days so trailing pre-entry bars exist)
    start_idx = max(5, len(days) - max_days - horizon_days)
    windows = []
    for i in range(start_idx, len(days) - horizon_days):
        entry_day = days[i]
        exit_day = days[i + horizon_days]
        entry_day_start = by_day[entry_day][0]
        t_entry = by_day[entry_day][-1]
        t_exit = by_day[exit_day][-1]
        if start_ts is not None and t_entry < float(start_ts):
            continue
        if end_ts is not None and t_exit > float(end_ts):
            continue
        raw_by_sym = catalog.bars_between(entry_day_start, t_exit)
        # Anchor each symbol to its latest observed bar on entry_day (<= t_entry) plus post-entry bars (t_entry, t_exit]
        # so mixed exchange schedules (e.g., US equities closing 21:00 UTC + CME futures closing 23:00 UTC) align cleanly!
        aligned_bars: dict[str, list[MarketQuote]] = {}
        for sym, blist in raw_by_sym.items():
            on_entry = [q for q in blist if q.timestamp <= t_entry]
            after_entry = [q for q in blist if t_entry < q.timestamp <= t_exit]
            if on_entry and after_entry:
                aligned_bars[sym] = [on_entry[-1], *after_entry]
        if aligned_bars:
            windows.append((entry_day, t_entry, t_exit, aligned_bars))
    return windows


def _build_pre_entry_bars_by_symbol(
    catalog: PointInTimeCatalog,
    *,
    t_entry: float,
    intraday_mode: bool = False,
    max_bars: int = 25,
) -> dict[str, list[MarketQuote]]:
    """Fetch strictly pre-entry bars (``ts <= t_entry``) with time-based lookback and daily resampling.

    Avoids mixed-frequency truncation (e.g. 23h/day CME futures collapsing 48 timestamps to ~2 days).
    """
    trail_start = float(t_entry) - (3.0 * 86400.0 if intraday_mode else 40.0 * 86400.0)
    raw_pre_bars = catalog.bars_between(trail_start, float(t_entry))
    pre_bars_by_sym: dict[str, list[MarketQuote]] = {}
    cap = max(1, int(max_bars))
    if intraday_mode:
        for sym, bl in raw_pre_bars.items():
            if bl:
                pre_bars_by_sym[sym] = bl[-cap:]
    else:
        for sym, bl in raw_pre_bars.items():
            if not bl:
                continue
            daily_close: dict[str, MarketQuote] = {}
            for q in bl:
                day_key = datetime.fromtimestamp(q.timestamp, tz=UTC).strftime("%Y-%m-%d")
                daily_close[day_key] = q
            pre_bars_by_sym[sym] = [daily_close[d] for d in sorted(daily_close.keys())][-cap:]
    return pre_bars_by_sym


def run_causal_best_trades_opsd_pipeline(
    catalog: PointInTimeCatalog,
    *,
    out_dir: str | Path,
    split: str = "train",
    benchmark_symbol: str = "SPY",
    max_sessions: int = 30,
    horizon_days: int = 1,
    top_k_trades_per_day: int = 3,
    min_net_alpha_bps: float = 45.0,
    min_clean_score: float = 0.65,
    min_predictability: float = 0.35,
    lookback_seconds: float = 5.0 * 86400.0,
    max_positive_to_abstention_ratio: float = 1.5,
    enable_reasoning_rl: bool = True,
    reasoning_rl_group_size: int = 4,
    max_research_turns: int = 6,
    intraday_mode: bool = False,
    start_ts: float | None = None,
    end_ts: float | None = None,
    model_url: str | None = None,
    score_model_url: str | None = None,
    model_name: str = "lfm3-trading",
    api_key: str = "",
    temperature: float = 0.7,
    require_live_model: bool = False,
    lattice_sidecar_url: str | None = None,
    policy_driver: Any | None = None,
) -> dict[str, Any]:
    """Run the full 4-stage Causal Best-Trades-of-the-Day Reasoning-RL + OPSD pipeline on a SQLite catalog.

    Strictly enforces ``split == 'train'`` custody and optional ``[start_ts, end_ts]`` temporal cutoff. Produces:
    - ``opsd_jolt_packet.json``: JOLT+ ``jolt-plus/1`` paired teacher/student OPSD episodes
    - ``opsd_teacher_verified_sft.jsonl``: Leak-free, citation-verified causal reasoning SFT rows
    - ``reasoning_rl_grpo_batch.json``: Multi-turn Reasoning-RL teacher GRPO groups with Dr. GRPO advantages
    - ``reasoning_rl_tool_sft.jsonl``: Verified multi-turn tool-calling forensic research trajectories
    - ``opsd_daily_oracle_report.json``: Full session-by-session oracle + attribution diagnostics
    """
    enforce_train_only_custody(split)
    eff_model_url = model_url or (getattr(getattr(policy_driver, "config", None), "base_url", None) if policy_driver else None)
    eff_model_name = model_name or (getattr(getattr(policy_driver, "config", None), "model", None) if policy_driver else "lfm3-trading")
    eff_api_key = api_key or (getattr(getattr(policy_driver, "config", None), "api_key", "") if policy_driver else "")
    if require_live_model:
        if not (eff_model_url and str(eff_model_url).strip()):
            raise RuntimeError(
                "require_live_model=True requires a configured live model_url (or policy_driver.config.base_url); "
                "refusing to fall back to offline template stubs."
            )
        if not enable_reasoning_rl:
            raise RuntimeError(
                "require_live_model=True requires enable_reasoning_rl=True; "
                "refusing to synthesize offline template traces."
            )

    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)

    resolver = EntitySpilloverResolver()
    compressor = MarketFirehoseCompressor(lattice_sidecar_url=lattice_sidecar_url)
    windows = _group_catalog_bars_by_day(
        catalog,
        max_days=max_sessions,
        horizon_days=horizon_days,
        intraday_mode=intraday_mode,
        start_ts=start_ts,
        end_ts=end_ts,
    )

    positive_episodes: list[dict[str, Any]] = []
    abstention_episodes: list[dict[str, Any]] = []
    reasoning_rl_groups: list[dict[str, Any]] = []
    verified_tool_sft_rows: list[dict[str, Any]] = []
    daily_reports: list[dict[str, Any]] = []
    total_oracle_trades = 0
    total_foreseeable = 0
    total_unforeseeable = 0
    total_leakage_rejections = 0
    total_reasoning_rollouts = 0
    total_multihop_discoveries = 0

    for session_date, t_entry, t_exit, session_bars in windows:
        pre_bars_by_sym = _build_pre_entry_bars_by_symbol(
            catalog,
            t_entry=t_entry,
            intraday_mode=intraday_mode,
        )

        trailing_rets: dict[str, list[float]] = {}
        for sym, blist in pre_bars_by_sym.items():
            bs = sorted(blist, key=lambda q: q.timestamp)
            trailing_rets[sym] = [
                (bs[j].close - bs[j - 1].close) / bs[j - 1].close
                for j in range(1, len(bs))
                if bs[j - 1].close > 0.0
            ]

        window_news = catalog.news_between(t_entry - lookback_seconds, t_exit, limit=600)
        session_cas = _query_corporate_actions_between(catalog, t_entry - 86400.0, t_exit + 86400.0)

        oracle_trades = scan_best_trades_of_day(
            session_bars=session_bars,
            benchmark_symbol=benchmark_symbol,
            split=split,
            top_k=top_k_trades_per_day,
            min_net_alpha_bps=min_net_alpha_bps,
            min_clean_score=min_clean_score,
            trailing_returns_by_symbol=trailing_rets,
            entity_resolver=resolver,
            corporate_actions=session_cas,
            news_events=window_news,
        )
        total_oracle_trades += len(oracle_trades)

        pre_entry_news = [n for n in window_news if n.timestamp <= t_entry]
        post_entry_news_ids = [n.event_id for n in window_news if t_entry < n.timestamp <= t_exit]

        dossiers = [
            attribute_causal_pre_entry_sources(
                tr,
                all_news=window_news,
                pre_entry_bars_by_symbol=pre_bars_by_sym,
                lookback_seconds=lookback_seconds,
                min_predictability=min_predictability,
                entity_resolver=resolver,
            )
            for tr in oracle_trades
        ]
        n_pos = sum(1 for d in dossiers if d.admissibility == "positive_trade_opsd")
        n_abs = len(dossiers) - n_pos
        total_foreseeable += n_pos
        total_unforeseeable += n_abs

        entry_quotes = {sym: blist[-1] for sym, blist in pre_bars_by_sym.items() if blist}
        if not entry_quotes:
            continue
        instruments = {s: infer_instrument_spec(s) for s in entry_quotes}
        paper_engine = PaperExecutionEngine(initial_cash=1_000_000.0)
        for spec in instruments.values():
            paper_engine.register_instrument(spec)
        paper_engine.on_market_update(entry_quotes)
        replay_frame = ReplayFrame(
            step_index=len(daily_reports),
            timestamp=t_entry,
            quotes=entry_quotes,
            new_events=tuple(pre_entry_news[-40:]),
            benchmark_symbol=benchmark_symbol,
            regime_label="historical_intraday_train" if intraday_mode else "historical_train",
        )
        compressed_state = compressor.compress_decision_state(
            frame=replay_frame,
            engine=paper_engine,
            instruments=instruments,
        )
        student_prompt = (
            f"{compressed_state.crisp_portfolio_anchor}\n\n"
            f"{compressed_state.raw_market_ticker_text}\n\n"
            f"{compressed_state.raw_news_firehose_text}\n\n"
            "Identify the highest-conviction risk-adjusted trade(s) supported strictly by the "
            "pre-entry information above, citing exact source IDs, or output HOLD if no clear edge exists."
        )
        state_digest = hashlib.sha256(student_prompt.encode("utf-8")).hexdigest()[:16]

        priv_block = build_opsd_privileged_block(
            session_date=session_date,
            t_entry=t_entry,
            dossiers=dossiers,
            split=split,
        )
        all_visible_ids = [n.event_id for n in pre_entry_news] + [
            s.source_id for d in dossiers for s in d.pre_entry_sources
        ]

        best_rollout: ReasoningRLRollout | None = None
        if enable_reasoning_rl:
            try:
                group, best_rollout = run_teacher_reasoning_rl_group(
                    catalog=catalog,
                    session_date=session_date,
                    t_entry=t_entry,
                    benchmark_symbol=benchmark_symbol,
                    pre_bars_by_symbol=pre_bars_by_sym,
                    student_prompt=student_prompt,
                    privileged_block=priv_block,
                    dossiers=dossiers,
                    all_visible_pre_entry_ids=all_visible_ids,
                    post_entry_forbidden_ids=post_entry_news_ids,
                    group_size=reasoning_rl_group_size,
                    max_turns=max_research_turns,
                    model_url=eff_model_url,
                    score_model_url=score_model_url,
                    model_name=eff_model_name,
                    api_key=eff_api_key,
                    temperature=temperature,
                    require_live_model=require_live_model,
                    entity_resolver=resolver,
                )
            except (TimeoutError, OSError, urllib.error.URLError) as exc:
                daily_reports.append(
                    {
                        "session_date": session_date,
                        "t_entry": t_entry,
                        "t_exit": t_exit,
                        "skipped_reason": f"transient_model_error: {type(exc).__name__}: {exc}",
                    }
                )
                with (out / "opsd_progress.jsonl").open("a", encoding="utf-8") as pfh:
                    pfh.write(
                        json.dumps(
                            {
                                "session_date": session_date,
                                "status": "transient_error",
                                "error": f"{type(exc).__name__}: {exc}",
                            }
                        )
                        + "\n"
                    )
                continue
            with (out / "opsd_progress.jsonl").open("a", encoding="utf-8") as pfh:
                pfh.write(
                    json.dumps(
                        {
                            "session_date": session_date,
                            "status": "ok",
                            "opsd_mode": priv_block["mode"],
                            "best_reward": round(best_rollout.total_reward, 4),
                            "admitted": bool(best_rollout.verification.admit_to_student_opsd),
                            "trade_match": round(best_rollout.verification.trade_match_score, 3),
                            "citation_faith": round(best_rollout.verification.citation_faithfulness, 3),
                            "fabricated": list(best_rollout.verification.fabricated_citations),
                            "leakage": list(best_rollout.verification.leakage_matches),
                            "tool_calls": len(best_rollout.tool_trace),
                        }
                    )
                    + "\n"
                )
            total_reasoning_rollouts += len(group)
            total_leakage_rejections += sum(1 for r in group if r.verification.hindsight_leakage_detected)
            if best_rollout.multi_hop_bonus > 0.0:
                total_multihop_discoveries += 1
            rewards = [r.total_reward for r in group]
            reasoning_rl_groups.append(
                {
                    "group_id": f"rrl_grp_{session_date}_{priv_block['block_digest']}",
                    "session_date": session_date,
                    "t_entry": t_entry,
                    "opsd_mode": priv_block["mode"],
                    "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
                    "reward_mean": round(sum(rewards) / max(1, len(rewards)), 4),
                    "reward_spread": round(max(rewards) - min(rewards), 4) if rewards else 0.0,
                    "best_rollout_id": best_rollout.rollout_id,
                    "rollouts": [r.to_dict() for r in group],
                }
            )
            teacher_reasoning = best_rollout.reasoning
            teacher_actions = best_rollout.proposed_actions
            cited_ids = best_rollout.cited_source_ids
            verdict = best_rollout.verification
            if best_rollout.verification.admit_to_student_opsd:
                verified_tool_sft_rows.append(
                    {
                        "schema": "natlang.trading.reasoning-rl-tool-sft/1",
                        "rollout_id": best_rollout.rollout_id,
                        "custody_split": "train",
                        "session_date": session_date,
                        "opsd_mode": priv_block["mode"],
                        "strategy_name": best_rollout.strategy_name,
                        "total_reward": round(best_rollout.total_reward, 4),
                        "tool_grounding_ratio": round(best_rollout.tool_grounding_ratio, 4),
                        "multi_hop_bonus": round(best_rollout.multi_hop_bonus, 4),
                        "retrieved_channels": best_rollout.retrieved_channels,
                        "messages": best_rollout.messages,
                    }
                )
        else:
            teacher_reasoning, teacher_actions, cited_ids = synthesize_verified_causal_teacher_trace(
                privileged_block=priv_block,
                dossiers=dossiers,
            )
            verdict = verify_teacher_reasoning_rollout(
                reasoning_text=teacher_reasoning,
                proposed_actions=teacher_actions,
                cited_source_ids=cited_ids,
                privileged_block=priv_block,
                all_visible_pre_entry_ids=all_visible_ids,
                post_entry_forbidden_ids=post_entry_news_ids,
            )
            if verdict.hindsight_leakage_detected:
                total_leakage_rejections += 1

        episode_record = {
            "schema": "natlang.trading.opsd-episode/1",
            "episode_id": f"opsd_{session_date}_{priv_block['block_digest']}",
            "custody_split": "train",
            "session_date": session_date,
            "t_entry": t_entry,
            "t_exit": t_exit,
            "opsd_mode": priv_block["mode"],
            "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
            "student_view": {
                "prompt": student_prompt,
                "compressed_state_digest": state_digest,
                "market_view_plan": compressed_state.market_view_plan,
                "news_view_plan": compressed_state.news_view_plan,
                "token_estimate_raw": compressed_state.token_estimate_raw,
                "token_estimate_compressed": compressed_state.token_estimate_compressed,
                "visible_pre_entry_source_count": len(all_visible_ids),
            },
            "teacher_view": {
                "privileged_block": priv_block,
                "reasoning": teacher_reasoning,
                "proposed_actions": teacher_actions,
                "cited_source_ids": cited_ids,
                "verification": verdict.to_dict(),
                **(
                    {
                        "reasoning_rl_rollout_id": best_rollout.rollout_id,
                        "action_likelihood": best_rollout.action_likelihood.to_dict() if best_rollout.action_likelihood else None,
                        "segments": best_rollout.segments,
                        "tool_grounding_ratio": round(best_rollout.tool_grounding_ratio, 4),
                        "multi_hop_bonus": round(best_rollout.multi_hop_bonus, 4),
                        "retrieved_channels": best_rollout.retrieved_channels,
                        "tool_calls_count": len(best_rollout.tool_trace),
                    }
                    if best_rollout is not None
                    else {}
                ),
            },
            "admitted_to_student_opsd": verdict.admit_to_student_opsd,
            "oracle_dossiers": [d.to_dict() for d in dossiers],
        }

        daily_reports.append(
            {
                "session_date": session_date,
                "oracle_trades_found": len(oracle_trades),
                "foreseeable_trades": n_pos,
                "unforeseeable_shocks": n_abs,
                "opsd_mode": priv_block["mode"],
                "teacher_reward": round(best_rollout.total_reward, 4) if best_rollout else verdict.reward,
                "admitted": verdict.admit_to_student_opsd,
                "dossiers": [d.to_dict() for d in dossiers],
            }
        )

        if verdict.admit_to_student_opsd:
            if priv_block["mode"] == "positive_best_trades":
                positive_episodes.append(episode_record)
                # Also harvest one hard-negative symbol-scoped HOLD abstention episode from any
                # unforeseeable-shock ticker on this session so large multi-asset universes retain
                # rich, balanced abstention supervision without discarding positive sessions.
                unforeseeable = [d for d in dossiers if d.admissibility == "abstention_hold_opsd"]
                if unforeseeable:
                    hard_neg = unforeseeable[0]
                    neg_sym = hard_neg.trade.symbol
                    neg_priv = build_opsd_privileged_block(
                        session_date=session_date,
                        t_entry=t_entry,
                        dossiers=[hard_neg],
                        split=split,
                    )
                    neg_prompt = (
                        f"{student_prompt}\n\n"
                        f"FOCUSED_TICKER_AUDIT: Evaluate specifically whether {neg_sym} has a causally "
                        "verifiable pre-entry edge right now, or abstain with HOLD."
                    )
                    neg_reasoning = (
                        f"Focused pre-entry audit on {neg_sym}: no verified pre-entry filing, news catalyst, "
                        "macro link, or microstructure dislocation establishes a net risk-adjusted edge "
                        f"above transaction costs; abstaining with HOLD on {neg_sym}."
                    )
                    neg_verdict = verify_teacher_reasoning_rollout(
                        reasoning_text=neg_reasoning,
                        proposed_actions=[],
                        cited_source_ids=[],
                        privileged_block=neg_priv,
                        all_visible_pre_entry_ids=all_visible_ids,
                        post_entry_forbidden_ids=post_entry_news_ids,
                    )
                    if neg_verdict.admit_to_student_opsd:
                        abstention_episodes.append(
                            {
                                "schema": "natlang.trading.opsd-episode/1",
                                "episode_id": f"opsd_{session_date}_hold_{neg_sym}_{neg_priv['block_digest']}",
                                "custody_split": "train",
                                "session_date": session_date,
                                "t_entry": t_entry,
                                "t_exit": t_exit,
                                "opsd_mode": "abstention_hold",
                                "hard_negative_symbol": neg_sym,
                                "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
                                "student_view": {
                                    "prompt": neg_prompt,
                                    "compressed_state_digest": hashlib.sha256(neg_prompt.encode("utf-8")).hexdigest()[:16],
                                    "visible_pre_entry_source_count": len(all_visible_ids),
                                },
                                "teacher_view": {
                                    "privileged_block": neg_priv,
                                    "reasoning": neg_reasoning,
                                    "proposed_actions": [],
                                    "cited_source_ids": [],
                                    "verification": neg_verdict.to_dict(),
                                },
                                "admitted_to_student_opsd": True,
                                "oracle_dossiers": [hard_neg.to_dict()],
                            }
                        )
            else:
                abstention_episodes.append(episode_record)

    if abstention_episodes:
        max_pos = max(1, math.ceil(len(abstention_episodes) * max_positive_to_abstention_ratio))
        balanced_pos = positive_episodes[:max_pos]
        max_abs = max(1, math.ceil(max(1, len(balanced_pos)) * max_positive_to_abstention_ratio))
        balanced_abs = abstention_episodes[:max_abs]
    else:
        balanced_pos = positive_episodes
        balanced_abs = []
    admitted_episodes = balanced_pos + balanced_abs
    admitted_episodes.sort(key=lambda e: float(e["t_entry"]))

    nonzero_spread_groups = sum(1 for g in reasoning_rl_groups if float(g["reward_spread"]) > 1e-6)
    counts = {
        "sessions_scanned": len(windows),
        "intraday_mode": bool(intraday_mode),
        "oracle_trades_found": total_oracle_trades,
        "causally_foreseeable_trades": total_foreseeable,
        "unforeseeable_shocks_filtered": total_unforeseeable,
        "hindsight_leakage_rejections": total_leakage_rejections,
        "reasoning_rl_groups": len(reasoning_rl_groups),
        "reasoning_rl_rollouts": total_reasoning_rollouts,
        "reasoning_rl_nonzero_variance_groups": nonzero_spread_groups,
        "multi_hop_discoveries": total_multihop_discoveries,
        "admitted_positive_episodes": len(balanced_pos),
        "admitted_abstention_episodes": len(balanced_abs),
        "admitted_total": len(admitted_episodes),
    }

    jolt_packet = {
        "schema": "natlang.trading.opsd-jolt-packet/1",
        "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
        "custody_split": "train",
        "benchmark_symbol": benchmark_symbol,
        "counts": counts,
        "episodes": admitted_episodes,
    }
    jolt_path = out / "opsd_jolt_packet.json"
    jolt_path.write_text(json.dumps(jolt_packet, indent=2), encoding="utf-8")

    sft_path = out / "opsd_teacher_verified_sft.jsonl"
    exec_sft_path = out / "opsd_execution_sft.jsonl"
    max_hold_fraction = 0.30
    raw_exec_rows: list[dict[str, Any]] = []
    with sft_path.open("w", encoding="utf-8") as fh:
        for ep in admitted_episodes:
            tv = ep["teacher_view"]
            sft_row = {
                "schema": "natlang.trading.opsd-verified-sft/1",
                "episode_id": ep["episode_id"],
                "custody_split": "train",
                "opsd_mode": ep["opsd_mode"],
                "messages": [
                    {
                        "role": "system",
                        "content": (
                            "You are a disciplined multi-asset portfolio manager. Reason strictly from "
                            "point-in-time pre-entry evidence, cite exact source IDs, and abstain (HOLD) "
                            "whenever no verifiable pre-entry edge exists."
                        ),
                    },
                    {"role": "user", "content": ep["student_view"]["prompt"]},
                    {
                        "role": "assistant",
                        "content": json.dumps(
                            {
                                "reasoning": tv["reasoning"],
                                "cited_sources": tv["cited_source_ids"],
                                "actions": tv["proposed_actions"],
                            },
                            ensure_ascii=False,
                        ),
                    },
                ],
                "verification_reward": tv["verification"]["reward"],
            }
            fh.write(json.dumps(sft_row, ensure_ascii=False) + "\n")
            exec_row = convert_opsd_episode_to_execution_sft_row(
                ep,
                horizon_seconds=max(300.0, float(ep.get("t_exit", 0.0)) - float(ep.get("t_entry", 0.0))),
                use_natlang_contract=True,
            )
            raw_exec_rows.append(exec_row)

    # Cap abstention HOLD share in execution SFT to prevent mode collapse to 100% HOLD.
    active_exec_rows = [r for r in raw_exec_rows if r.get("active")]
    hold_exec_rows = [r for r in raw_exec_rows if not r.get("active")]
    if active_exec_rows:
        max_holds = max(1, int(round(len(active_exec_rows) * (max_hold_fraction / max(1e-6, 1.0 - max_hold_fraction)))))
        kept_holds = hold_exec_rows[:max_holds]
    else:
        kept_holds = hold_exec_rows[:1]
    balanced_exec_rows = [*active_exec_rows, *kept_holds]
    with exec_sft_path.open("w", encoding="utf-8") as fh_exec:
        for exec_row in balanced_exec_rows:
            fh_exec.write(json.dumps(exec_row, ensure_ascii=False) + "\n")

    grpo_path = out / "reasoning_rl_grpo_batch.json"
    grpo_path.write_text(
        json.dumps(
            {
                "schema": "natlang.trading.reasoning-rl-grpo-batch/1",
                "objective": "segmented_action_likelihood_lift_grpo",
                "jolt_declaration": dict(JOLT_TRADING_OPSD_DECLARATION),
                "custody_split": "train",
                "counts": counts,
                "groups": reasoning_rl_groups,
            },
            indent=2,
        ),
        encoding="utf-8",
    )

    tool_sft_path = out / "reasoning_rl_tool_sft.jsonl"
    with tool_sft_path.open("w", encoding="utf-8") as fh:
        for row in verified_tool_sft_rows:
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")

    report_path = out / "opsd_daily_oracle_report.json"
    report_path.write_text(json.dumps({"sessions": daily_reports}, indent=2), encoding="utf-8")

    return {
        "ok": True,
        "jolt_packet_path": str(jolt_path),
        "verified_sft_path": str(sft_path),
        "execution_sft_path": str(exec_sft_path),
        "reasoning_rl_grpo_path": str(grpo_path),
        "reasoning_rl_tool_sft_path": str(tool_sft_path),
        "daily_report_path": str(report_path),
        "counts": counts,
    }


def convert_opsd_episode_to_execution_sft_row(
    episode: Mapping[str, Any],
    *,
    horizon_seconds: float = 14400.0,
    use_natlang_contract: bool = True,
) -> dict[str, Any]:
    """Convert an admitted OPSD episode into exact live-execution schema SFT (``natlang.trading.opsd-execution-sft/1``).

    Eliminates schema drift between OPSD hindsight distillation and ``ModelTradingPolicyDriver``'s
    strict live/walk-forward JSON contract. Set ``use_natlang_contract=True`` to emit the exact
    ``kernel/constructTradePlan.nl`` NatLang function message format used by the live NatLang pipeline.
    """
    from .live_agent import (
        TRADING_SYSTEM_PROMPT,
        NatLangFunctionRuntime,
        _default_trading_domain_root,
        load_trading_domain_playbook,
    )

    tv = episode.get("teacher_view") or {}
    sv = episode.get("student_view") or {}
    mode = str(episode.get("opsd_mode") or "abstention_hold")
    raw_actions = list(tv.get("proposed_actions") or ())
    cited = [str(c) for c in (tv.get("cited_source_ids") or ()) if c]
    reasoning = str(tv.get("reasoning") or "").strip()
    eff_h = round(max(300.0, float(horizon_seconds)))

    orders: list[dict[str, Any]] = []
    multi_leg: list[dict[str, Any]] = []
    for act in raw_actions:
        if not isinstance(act, Mapping):
            continue
        side = str(act.get("side") or "").strip().lower()
        sym = str(act.get("symbol") or "").strip().upper()
        if side not in ("buy", "sell") or not sym:
            continue
        pair_sym = str(act.get("pair_short_symbol") or "").strip().upper()
        if pair_sym and pair_sym != sym:
            multi_leg.append(
                {
                    "strategyType": "pairs_spread",
                    "symbols": [sym, pair_sym] if side == "buy" else [pair_sym, sym],
                    "ratios": [1, -1],
                    "strikes": [],
                    "daysToExpiry": 30,
                    "right": "call",
                }
            )
            continue
        raw_w = act.get("target_weight", act.get("targetWeightDelta", 0.08))
        try:
            w = max(0.02, min(0.15, abs(float(raw_w))))
        except (TypeError, ValueError):
            w = 0.08
        orders.append(
            {
                "symbol": sym,
                "side": side,
                "targetWeightDelta": round(w, 4),
                "orderType": "market",
                "stopLossPct": 0.03,
                "takeProfitPct": 0.06,
            }
        )

    is_trade = bool(orders or multi_leg) and mode == "positive_best_trades"
    strat_tag = (
        "opsd_causal_pairs"
        if (is_trade and multi_leg and not orders)
        else "opsd_causal_catalyst"
        if is_trade
        else "opsd_causal_abstention_hold"
    )
    thesis_prefix = f"Cited pre-entry sources: {', '.join(cited[:6])}. " if cited else ""
    thesis = (thesis_prefix + reasoning)[:600] if reasoning else (
        "Verified pre-entry causal edge supports bounded execution."
        if is_trade
        else "No verifiable pre-entry causal edge exceeds transaction costs; remain flat."
    )
    oracle_meta = episode.get("oracle_trade") if isinstance(episode.get("oracle_trade"), Mapping) else {}
    raw_alpha = float(
        oracle_meta.get("idiosyncratic_alpha")
        or oracle_meta.get("net_return")
        or episode.get("idiosyncratic_alpha")
        or 0.0
    )
    calibrated_alpha_bps = round(max(25.0, min(250.0, abs(raw_alpha) * 10000.0)), 1) if is_trade else 0.0
    exec_payload: dict[str, Any] = {
        "action": "trade" if is_trade else "hold",
        "strategyTag": strat_tag,
        "horizonSeconds": eff_h,
        "orders": orders if is_trade else [],
        "multiLegStrategies": multi_leg if is_trade else [],
        "expectedNetAlphaBps": calibrated_alpha_bps,
        "thesis": thesis,
        "invalidationCondition": (
            "Stop-loss breach or authoritative superseding catalyst invalidating pre-entry thesis"
            if is_trade
            else "Confirmed authoritative catalyst or structural dislocation with positive risk-adjusted edge"
        ),
    }

    raw_student_prompt = str(sv.get("prompt") or "")
    if use_natlang_contract:
        dom_root = _default_trading_domain_root()
        rt = NatLangFunctionRuntime(domain_root=dom_root, base_url="", model="")
        plan_fn = rt.resolve_fn("kernel/constructTradePlan.nl")
        if plan_fn is not None:
            # Partition student prompt into anchor, market ticker, and news summary cleanly
            mkt_idx = raw_student_prompt.find("MARKET_BREADTH")
            news_idx = raw_student_prompt.find("NEWS_FIREHOSE")
            if mkt_idx >= 0:
                anchor_part = raw_student_prompt[:mkt_idx].strip()
                mkt_part = raw_student_prompt[mkt_idx:news_idx].strip() if news_idx > mkt_idx else raw_student_prompt[mkt_idx:].strip()
                news_part = raw_student_prompt[news_idx:].strip() if news_idx > mkt_idx else ""
            else:
                anchor_part = raw_student_prompt[:600].strip()
                mkt_part = raw_student_prompt
                news_part = ""
            nl_msgs = rt.build_nl_messages(
                plan_fn,
                {
                    "portfolioAnchor": f"{anchor_part}\nTARGET_HORIZON_SECONDS: {eff_h}",
                    "compressedMarketSummary": mkt_part[:10000],
                    "regimeAssessment": json.dumps({"regime": str(episode.get("regime_tag") or "mixed")}, ensure_ascii=False),
                    "triagedCatalysts": news_part[:6000] if news_part else '{"catalysts":[]}',
                    "latticeRecallHits": "(none)",
                    "riskLimitsSummary": "maxSingle=20%, maxSector=40%, maxGross=2.0x, maxNet=1.25x",
                    "mountedPlaybooks": load_trading_domain_playbook(
                        domain_root=dom_root,
                        max_chars=3500,
                        selected_packages=["portfolio-risk-and-execution", "event-catalyst-alpha", "cross-asset-stat-arb"],
                    ),
                },
                extra_system_note=f"Target horizonSeconds is around {eff_h}.",
            )
            messages = [*nl_msgs, {"role": "assistant", "content": json.dumps(exec_payload, ensure_ascii=False)}]
        else:
            sys_prompt = TRADING_SYSTEM_PROMPT.replace('"horizonSeconds":14400', f'"horizonSeconds":{eff_h}')
            user_prompt = f"TARGET_HORIZON_SECONDS: {eff_h}\n{raw_student_prompt}\n\nEmit your typed multi-horizon JSON trade plan now."
            messages = [
                {"role": "system", "content": sys_prompt},
                {"role": "user", "content": user_prompt},
                {"role": "assistant", "content": json.dumps(exec_payload, ensure_ascii=False)},
            ]
    else:
        sys_prompt = TRADING_SYSTEM_PROMPT.replace('"horizonSeconds":14400', f'"horizonSeconds":{eff_h}')
        user_prompt = f"TARGET_HORIZON_SECONDS: {eff_h}\n{raw_student_prompt}\n\nEmit your typed multi-horizon JSON trade plan now."
        messages = [
            {"role": "system", "content": sys_prompt},
            {"role": "user", "content": user_prompt},
            {"role": "assistant", "content": json.dumps(exec_payload, ensure_ascii=False)},
        ]

    verif = tv.get("verification") if isinstance(tv.get("verification"), Mapping) else {}
    return {
        "schema": "natlang.trading.opsd-execution-sft/1",
        "episode_id": f"{episode.get('episode_id', 'opsd')}_exec",
        "workflow_id": f"opsd_exec_{mode}",
        "custody_split": "train",
        "opsd_mode": mode,
        "natlang_contract": bool(use_natlang_contract),
        "active": is_trade,
        "passed": True,
        "verification_reward": float(verif.get("reward", 1.0)),
        "messages": messages,
    }
