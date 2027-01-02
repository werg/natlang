"""Neuralese Market-Ticker & News-Firehose Compression, Bi-Temporal Supersession, Lattice Memory, and SFT Readout Pipeline.

Wires NatLang's native compression primitives directly into live and historical trading feeds with
explicit **temporal grounding** (what came when, what supersedes what, what expired, and whether
price moved before or after the news):
  1. **Constant-Token Market Pulse + Exact Crisp Portfolio Anchor**:
     Formats the entire cross-asset universe into a dense structured ticker stream plus a small
     ~150-token exact crisp anchor (current positions, cash, exposure, Greeks, benchmark).
  2. **Bi-Temporal Fact & Supersession Ledger (``TemporalFactLedger``)**:
     Resolves every claim slot (``claim_key``) using transaction time (``timestamp``), valid time
     (``effective_from_ts`` / ``expires_at_ts``), monotonic sequence IDs (``event_seq``), and
     source authority tiers (official filing > earnings > wire > rumor). Newer equal-or-higher
     authority events supersede older claims and tombstone stale Lattice KB IDs; lower-authority
     rumors never overwrite official filings and are flagged as contested chatter instead.
  3. **Multi-Scale Time-Pyramid Neuralese Views + Multi-Timescale Lattice Decay**:
     Structures the rolling news firehose into three recency tiers (``FAST_0_4H``, ``MEDIUM_4H_5D``,
     ``STRUCTURAL_5D_PLUS``) with relative-age buckets (``T-15m``, ``T-4h``, ``T-1d``, ``T-1w``) and
     explicit supersession badges, paired with a depth-graded Lattice staleness decay schedule
     (fast decay at shallow depths, slow decay at deep levels).
  4. **12-Family Prompted Readout SFT + Temporal-Swap Counterfactual Generator**:
     Generates exact ticker/catalyst readout rows PLUS 8 temporal & supersession families
     (current truth under revision chains, authority conflict resolution, chronological ordering,
     price-before-news vs news-before-price causality, window diff vs KB baseline, expiry validity,
     fresh-vs-stale macro regime flip, and paired timestamp-swap counterfactuals where swapping two
     events' timestamps flips the target truth).
"""
from __future__ import annotations

import hashlib
import json
import math
import random
import urllib.request
from collections import defaultdict
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

from .. import view as neuralese_view
from .analytics import compute_symbol_features, pairs_spread_zscore
from .execution import MarketQuote, PaperExecutionEngine
from .feeds import NewsEvent, ReplayFrame

MARKET_TICKER_VIEW_INSTRUCTIONS = (
    "Compress the full-market ticker snapshot into a constant-size trading state. "
    "Preserve exact symbol rankings for top gainers/losers, volume and volatility anomalies, "
    "exact timestamps of major price/volume spikes, sector breadth and dispersion, cross-asset "
    "rates/macro direction, and regime shifts. Drop repetitive baseline tickers with near-zero "
    "move and normal volume."
)

NEWS_FIREHOSE_VIEW_INSTRUCTIONS = (
    "Compress the rolling multi-source financial news, SEC filing, and macro firehose into a "
    "time-ordered catalyst digest. Preserve monotonic sequence numbers, relative age buckets, "
    "exact chronological order, source authority tiers, explicit SUPERSEDES/RETRACTED/EXPIRED "
    "status per claim key, exact quantitative figures, and sector read-through peers. Never blend "
    "superseded values with current authoritative values, and never let unconfirmed rumors "
    "override official filings."
)

# Depth-graded staleness decays for Shared Graded Lattice Memory (d=2..8):
# shallow depths decay quickly (intraday/breaking catalysts), deep levels retain structural facts.
MULTI_SCALE_LATTICE_DECAYS: tuple[float, ...] = (0.65, 0.78, 0.86, 0.92, 0.96, 0.985, 0.995)


def format_relative_age_bucket(age_seconds: float) -> str:
    """Map elapsed seconds to a clean log-spaced temporal bucket neural models decode reliably."""
    age = max(0.0, float(age_seconds))
    if age <= 900.0:
        return "T-15m"
    if age <= 3600.0:
        return "T-1h"
    if age <= 14400.0:
        return "T-4h"
    if age <= 86400.0:
        return "T-1d"
    if age <= 86400.0 * 5.0:
        return "T-5d"
    if age <= 86400.0 * 20.0:
        return "T-20d"
    return "T-20d+"


def format_age_human(age_seconds: float) -> str:
    age = max(0.0, float(age_seconds))
    if age < 3600.0:
        return f"{round(age / 60.0)}m"
    if age < 86400.0:
        return f"{age / 3600.0:.1f}h"
    return f"{age / 86400.0:.1f}d"


# ---------------------------------------------------------------------------
# Bi-Temporal Fact & Supersession Ledger
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ClaimResolution:
    """Resolved point-in-time truth for one canonical ``claim_key`` at timestamp ``as_of_ts``."""

    claim_key: str
    as_of_ts: float
    authoritative_event: NewsEvent | None
    superseded_event_ids: tuple[str, ...]
    expired_event_ids: tuple[str, ...]
    contested_rumors: tuple[NewsEvent, ...]
    history: tuple[NewsEvent, ...]

    @property
    def is_active(self) -> bool:
        return self.authoritative_event is not None and not self.authoritative_event.is_expired_at(self.as_of_ts)

    def to_dict(self) -> dict[str, Any]:
        return {
            "claim_key": self.claim_key,
            "as_of_ts": self.as_of_ts,
            "is_active": self.is_active,
            "authoritative_event_id": self.authoritative_event.event_id if self.authoritative_event else None,
            "authoritative_value": self.authoritative_event.claim_value if self.authoritative_event else None,
            "authoritative_authority": self.authoritative_event.resolved_authority_tier if self.authoritative_event else None,
            "superseded_event_ids": list(self.superseded_event_ids),
            "expired_event_ids": list(self.expired_event_ids),
            "contested_rumor_ids": [r.event_id for r in self.contested_rumors],
        }


class TemporalFactLedger:
    """Tracks bi-temporal claim lineage, authority-aware supersession, and Lattice KB tombstones."""

    def __init__(self) -> None:
        self._events_by_id: dict[str, NewsEvent] = {}
        self._by_claim_key: dict[str, list[NewsEvent]] = defaultdict(list)
        self._all_events: list[NewsEvent] = []
        self._seq_counter = 0

    def ingest(self, events: Sequence[NewsEvent]) -> list[str]:
        """Ingest point-in-time events and return newly superseded event IDs to tombstone in Lattice KB."""
        newly_superseded: list[str] = []
        ordered = sorted(events, key=lambda e: (e.timestamp, e.event_seq, e.revision_seq))
        for ev in ordered:
            if ev.event_id in self._events_by_id:
                continue
            self._seq_counter += 1
            if ev.event_seq <= 0:
                ev = NewsEvent(
                    event_id=ev.event_id,
                    timestamp=ev.timestamp,
                    source=ev.source,
                    headline=ev.headline,
                    body=ev.body,
                    symbols=ev.symbols,
                    sectors=ev.sectors,
                    category=ev.category,
                    sentiment_hint=ev.sentiment_hint,
                    importance=ev.importance,
                    claim_key=ev.claim_key,
                    claim_value=ev.claim_value,
                    supersedes_event_id=ev.supersedes_event_id,
                    revision_seq=ev.revision_seq,
                    authority_tier=ev.authority_tier,
                    effective_from_ts=ev.effective_from_ts,
                    expires_at_ts=ev.expires_at_ts,
                    event_seq=self._seq_counter,
                    metadata=ev.metadata,
                )
            self._events_by_id[ev.event_id] = ev
            self._all_events.append(ev)
            if ev.claim_key:
                prior = self._by_claim_key[ev.claim_key]
                for prev in prior:
                    if prev.timestamp <= ev.timestamp and ev.resolved_authority_tier >= prev.resolved_authority_tier:
                        newly_superseded.append(prev.event_id)
                prior.append(ev)
            if ev.supersedes_event_id and ev.supersedes_event_id in self._events_by_id:
                newly_superseded.append(ev.supersedes_event_id)
        return list(dict.fromkeys(newly_superseded))

    def resolve_claim(self, claim_key: str, *, as_of_ts: float) -> ClaimResolution:
        """Resolve current authoritative truth, superseded IDs, expired IDs, and contested rumors at ``as_of_ts``."""
        hist = sorted(
            [e for e in self._by_claim_key.get(claim_key, ()) if e.timestamp <= as_of_ts],
            key=lambda e: (e.timestamp, e.event_seq, e.revision_seq),
        )
        if not hist:
            return ClaimResolution(claim_key, as_of_ts, None, (), (), (), ())

        auth_event: NewsEvent | None = None
        superseded: list[str] = []
        expired: list[str] = []
        contested: list[NewsEvent] = []

        for ev in hist:
            if ev.is_expired_at(as_of_ts):
                expired.append(ev.event_id)
            if auth_event is None:
                auth_event = ev
                continue
            # Newer equal-or-higher authority supersedes the current authoritative belief AND resolves prior rumors
            if ev.resolved_authority_tier >= auth_event.resolved_authority_tier:
                superseded.append(auth_event.event_id)
                for old_rumor in contested:
                    superseded.append(old_rumor.event_id)
                contested.clear()
                auth_event = ev
            else:
                # Newer lower-authority item (e.g. unconfirmed rumor) does NOT supersede official filing
                if not ev.is_expired_at(as_of_ts):
                    contested.append(ev)

        if auth_event is not None and auth_event.is_expired_at(as_of_ts):
            auth_event = None

        return ClaimResolution(
            claim_key=claim_key,
            as_of_ts=as_of_ts,
            authoritative_event=auth_event,
            superseded_event_ids=tuple(dict.fromkeys(superseded)),
            expired_event_ids=tuple(dict.fromkeys(expired)),
            contested_rumors=tuple(contested),
            history=tuple(hist),
        )

    def all_claim_keys(self, *, as_of_ts: float) -> list[str]:
        return sorted(
            ck for ck, evs in self._by_claim_key.items()
            if any(e.timestamp <= as_of_ts for e in evs)
        )

    def event_status(self, event_id: str, *, as_of_ts: float) -> str:
        ev = self._events_by_id.get(event_id)
        if ev is None:
            return "UNKNOWN"
        if ev.claim_key:
            res = self.resolve_claim(ev.claim_key, as_of_ts=as_of_ts)
            if res.authoritative_event and res.authoritative_event.event_id == event_id:
                return "ACTIVE_CONTESTED" if res.contested_rumors else "ACTIVE"
            if event_id in res.superseded_event_ids:
                return "SUPERSEDED"
            if any(r.event_id == event_id for r in res.contested_rumors):
                return "UNCONFIRMED_RUMOR"
        if ev.is_expired_at(as_of_ts):
            return "EXPIRED"
        return "ACTIVE"


@dataclass(frozen=True)
class CompressedMarketState:
    """Constant-budget hybrid state delivered to the trading agent at decision timestamp ``t``."""

    timestamp: float
    regime_hint: str
    crisp_portfolio_anchor: str
    raw_market_ticker_text: str
    raw_news_firehose_text: str
    market_view_plan: dict[str, Any]
    news_view_plan: dict[str, Any]
    market_state_block_id: str | None = None
    news_state_block_id: str | None = None
    lattice_scope: str = "trading:live"
    lattice_hits: tuple[dict[str, Any], ...] = ()
    lattice_level_decays: tuple[float, ...] = MULTI_SCALE_LATTICE_DECAYS
    superseded_kb_ids_removed: tuple[str, ...] = ()
    token_estimate_raw: int = 0
    token_estimate_compressed: int = 0

    def to_dict(self) -> dict[str, Any]:
        return {
            "timestamp": self.timestamp,
            "regime_hint": self.regime_hint,
            "crisp_portfolio_anchor": self.crisp_portfolio_anchor,
            "market_state_block_id": self.market_state_block_id,
            "news_state_block_id": self.news_state_block_id,
            "lattice_scope": self.lattice_scope,
            "lattice_hits": list(self.lattice_hits),
            "lattice_level_decays": list(self.lattice_level_decays),
            "superseded_kb_ids_removed": list(self.superseded_kb_ids_removed),
            "token_estimate_raw": self.token_estimate_raw,
            "token_estimate_compressed": self.token_estimate_compressed,
            "market_view_plan": self.market_view_plan,
            "news_view_plan": self.news_view_plan,
        }


def _approx_tokens(text: str) -> int:
    return max(1, (len(text) + 3) // 4) if text else 0


class MarketFirehoseCompressor:
    """Builds time-grounded constant-token market/news views + bi-temporal Lattice KB writes."""

    def __init__(
        self,
        *,
        market_view_budget_tokens: int = 128,
        news_view_budget_tokens: int = 192,
        chunk_window_chars: int = 6000,
        native_server_url: str | None = None,
        lattice_sidecar_url: str | None = None,
        namespace: str = "trading-firehose",
        lattice_level_decays: Sequence[float] = MULTI_SCALE_LATTICE_DECAYS,
        max_recall_scopes: int = 32,
    ) -> None:
        self.market_view_budget_tokens = int(market_view_budget_tokens)
        self.news_view_budget_tokens = int(news_view_budget_tokens)
        self.chunk_window_chars = max(512, int(chunk_window_chars))
        self.native_server_url = native_server_url.rstrip("/") if native_server_url else None
        self.lattice_sidecar_url = lattice_sidecar_url.rstrip("/") if lattice_sidecar_url else None
        self.namespace = str(namespace)
        self.lattice_level_decays = tuple(float(x) for x in lattice_level_decays)
        self._max_recall_scopes = max(1, int(max_recall_scopes))
        self._written_pit_scopes: list[tuple[float, str]] = []
        self.fact_ledger = TemporalFactLedger()
        self._price_history: dict[str, list[float]] = defaultdict(list)
        self._ts_history: dict[str, list[float]] = defaultdict(list)
        self._high_history: dict[str, list[float]] = defaultdict(list)
        self._low_history: dict[str, list[float]] = defaultdict(list)
        self._vol_history: dict[str, list[float]] = defaultdict(list)
        self._spike_log: dict[str, list[tuple[float, float, float]]] = defaultdict(list)  # sym -> (ts, ret_1, vol_z)
        self._ingested_news_ids: set[str] = set()
        self._rolling_news: list[NewsEvent] = []
        self._last_superseded_ids: list[str] = []
        self.total_lattice_writes: int = 0
        self.total_lattice_hits: int = 0
        self.last_lattice_write_report: dict[str, Any] = {}

    def observe_frame(self, frame: ReplayFrame) -> list[str]:
        """Record new point-in-time quotes and news (strictly <= frame.timestamp); return newly superseded IDs."""
        for sym, q in frame.quotes.items():
            prev_close = self._price_history[sym][-1] if self._price_history[sym] else q.open
            ret_1 = (q.close / max(1e-12, prev_close)) - 1.0
            self._price_history[sym].append(q.close)
            self._ts_history[sym].append(float(q.timestamp))
            self._high_history[sym].append(q.high)
            self._low_history[sym].append(q.low)
            self._vol_history[sym].append(q.volume)
            if len(self._vol_history[sym]) >= 5:
                v_arr = np.asarray(self._vol_history[sym][-20:], dtype=np.float64)
                v_std = float(np.std(v_arr[:-1])) if len(v_arr) > 2 else 0.0
                vol_z = float((v_arr[-1] - np.mean(v_arr[:-1])) / v_std) if v_std > 1e-12 else 0.0
            else:
                vol_z = 0.0
            if abs(ret_1) >= 0.015 or vol_z >= 1.5:
                self._spike_log[sym].append((frame.timestamp, ret_1, vol_z))

        new_items: list[NewsEvent] = []
        for ev in frame.new_events:
            if ev.event_id not in self._ingested_news_ids:
                self._ingested_news_ids.add(ev.event_id)
                self._rolling_news.append(ev)
                new_items.append(ev)
        superseded = self.fact_ledger.ingest(new_items) if new_items else []
        self._last_superseded_ids = superseded
        return superseded

    def recent_spikes(self, symbol: str, *, as_of_ts: float, window_seconds: float = 86400.0 * 3) -> list[tuple[float, float, float]]:
        return [
            (ts, ret, vz)
            for ts, ret, vz in self._spike_log.get(symbol, ())
            if (as_of_ts - window_seconds) <= ts <= as_of_ts
        ]

    def format_crisp_portfolio_anchor(
        self,
        engine: PaperExecutionEngine,
        *,
        benchmark_symbol: str,
        upcoming_catalysts_line: str | None = None,
        degraded_feeds: Sequence[str] = (),
    ) -> str:
        """Ultra-compact (~120-200 token) exact crisp anchor of positions, cash, exposure, Greeks, catalysts & feed health."""
        snap = engine.snapshot_summary()
        bm_q = engine.quotes.get(benchmark_symbol)
        bm_str = f"{benchmark_symbol}={bm_q.mid:.2f}" if bm_q else f"{benchmark_symbol}=n/a"
        feed_str = "OK" if not degraded_feeds else f"DEGRADED({','.join(degraded_feeds)})"
        lines = [
            (
                f"PORTFOLIO_ANCHOR ts={int(snap['timestamp'])} eq=${snap['equity']:.2f} cash=${snap['cash']:.2f} "
                f"ret={snap['return_pct']:+.2f}% gross={snap['gross_leverage']:.2f}x net={snap['net_leverage']:+.2f}x "
                f"dDelta=${snap['dollar_delta']:.0f} dGamma=${snap['dollar_gamma']:.0f} dVega=${snap['dollar_vega']:.0f} "
                f"kill={snap['kill_switch_active']} feeds={feed_str} {bm_str}"
            )
        ]
        if upcoming_catalysts_line:
            lines.append(upcoming_catalysts_line)
        pos = snap["positions"]
        if not pos:
            lines.append("POSITIONS: FLAT (100% cash)")
        else:
            pos_parts = [
                f"{s}:{p['qty']:+.2f}@{p['avg_cost']:.2f}(mk={p['mark']:.2f},w={p['weight']:+.2%},uPnL=${p['unrealized_pnl']:+.0f})"
                for s, p in sorted(pos.items())
            ]
            lines.append("POSITIONS: " + " | ".join(pos_parts))
        return "\n".join(lines)

    def compute_return_correlations(
        self,
        symbols: Sequence[str],
        *,
        lookback: int = 25,
        high_corr_threshold: float = 0.72,
    ) -> tuple[dict[tuple[str, str], float], list[tuple[list[str], float]]]:
        """Compute strictly point-in-time pairwise return correlations and high-correlation clusters."""
        valid: list[tuple[str, np.ndarray]] = []
        for s in symbols:
            hist = self._price_history.get(s)
            if hist and len(hist) >= 8:
                arr = np.asarray(hist[-(lookback + 1) :], dtype=np.float64)
                rets = np.diff(arr) / np.maximum(1e-12, arr[:-1])
                if len(rets) >= 6 and float(np.std(rets)) > 1e-10:
                    valid.append((s, rets))
        if len(valid) < 2:
            return {}, []

        # Cap to 20 most relevant symbols for O(1) latency
        valid = valid[:20]
        pair_corr: dict[tuple[str, str], float] = {}
        adj: dict[str, set[str]] = defaultdict(set)
        for i in range(len(valid)):
            si, ri = valid[i]
            for j in range(i + 1, len(valid)):
                sj, rj = valid[j]
                n = min(len(ri), len(rj))
                if n < 6:
                    continue
                a, b = ri[-n:], rj[-n:]
                sa, sb = float(np.std(a)), float(np.std(b))
                if sa <= 1e-12 or sb <= 1e-12:
                    continue
                corr = float(np.corrcoef(a, b)[0, 1])
                if not math.isfinite(corr):
                    continue
                pair_corr[(si, sj)] = corr
                pair_corr[(sj, si)] = corr
                if corr >= float(high_corr_threshold):
                    adj[si].add(sj)
                    adj[sj].add(si)

        # Connected components of high-correlation symbols
        visited: set[str] = set()
        clusters: list[tuple[list[str], float]] = []
        for node in sorted(adj.keys()):
            if node in visited:
                continue
            comp: list[str] = []
            stack = [node]
            visited.add(node)
            while stack:
                cur = stack.pop()
                comp.append(cur)
                for nb in sorted(adj[cur]):
                    if nb not in visited:
                        visited.add(nb)
                        stack.append(nb)
            if len(comp) >= 2:
                comp.sort()
                corrs = [
                    pair_corr[(comp[a], comp[b])]
                    for a in range(len(comp))
                    for b in range(a + 1, len(comp))
                    if (comp[a], comp[b]) in pair_corr
                ]
                mean_c = float(np.mean(corrs)) if corrs else high_corr_threshold
                clusters.append((comp, mean_c))
        clusters.sort(key=lambda x: (-len(x[0]), -x[1]))
        return pair_corr, clusters

    def compute_portfolio_risk_audit(
        self,
        *,
        engine: PaperExecutionEngine,
        features: Mapping[str, Mapping[str, float]],
        benchmark_symbol: str | None = None,
    ) -> dict[str, Any]:
        """Compute smooth drawdown/volatility risk throttle, estimated portfolio beta, and correlation clusters."""
        eq = max(1e-6, engine.equity())
        hwm = max(eq, float(engine.high_water_mark))
        cur_dd = max(0.0, (hwm - eq) / hwm)

        # Short-vs-medium volatility expansion ratio across live universe
        vol_ratios: list[float] = []
        live_syms = [s for s, f in features.items() if f.get("is_stale", 0.0) < 0.5]
        for s in live_syms[:16]:
            hist = self._price_history.get(s)
            if hist and len(hist) >= 14:
                arr = np.asarray(hist[-21:], dtype=np.float64)
                rets = np.diff(arr) / np.maximum(1e-12, arr[:-1])
                if len(rets) >= 12:
                    s_vol = float(np.std(rets[-5:], ddof=1))
                    l_vol = float(np.std(rets, ddof=1))
                    if l_vol > 1e-8:
                        vol_ratios.append(s_vol / l_vol)
        vol_expansion = float(np.median(vol_ratios)) if vol_ratios else 1.0

        # Smooth pre-kill-switch risk scale in [0.35, 1.0]
        dd_scale = 1.0 if cur_dd <= 0.02 else max(0.40, 1.0 - (cur_dd - 0.02) / 0.08)
        vol_scale = 1.0 if vol_expansion <= 1.45 else max(0.50, 1.35 / vol_expansion)
        risk_scale = round(max(0.35, min(1.0, dd_scale * vol_scale)), 3)

        # Estimate realized portfolio beta vs benchmark from rolling return histories
        est_beta = 0.0
        bm_hist = self._price_history.get(benchmark_symbol or "") if benchmark_symbol else None
        bm_rets = (
            np.diff(np.asarray(bm_hist[-26:], dtype=np.float64)) / np.maximum(1e-12, np.asarray(bm_hist[-26:-1], dtype=np.float64))
            if (bm_hist and len(bm_hist) >= 8)
            else None
        )
        bm_var = float(np.var(bm_rets)) if (bm_rets is not None and len(bm_rets) >= 6) else 0.0
        for sym, pos in engine.positions.items():
            if abs(pos.qty) <= 1e-12:
                continue
            sp = engine.instruments.get(sym)
            mult = float(sp.multiplier) if sp else 1.0
            w = (pos.qty * engine.mark_price(sym) * mult) / eq
            sym_hist = self._price_history.get(sym)
            if bm_rets is not None and bm_var > 1e-12 and sym_hist and len(sym_hist) >= 8:
                s_rets = np.diff(np.asarray(sym_hist[-26:], dtype=np.float64)) / np.maximum(1e-12, np.asarray(sym_hist[-26:-1], dtype=np.float64))
                n = min(len(bm_rets), len(s_rets))
                if n >= 6:
                    cov = float(np.cov(s_rets[-n:], bm_rets[-n:], ddof=0)[0, 1])
                    beta_i = max(-2.5, min(3.0, cov / max(1e-12, float(np.var(bm_rets[-n:])))))
                    est_beta += w * beta_i
                    continue
            est_beta += w

        focus_syms = list(dict.fromkeys([*engine.positions.keys(), *live_syms[:16]]))
        pair_corr, corr_clusters = self.compute_return_correlations(focus_syms)
        return {
            "risk_scale": risk_scale,
            "current_drawdown": cur_dd,
            "vol_expansion_ratio": round(vol_expansion, 3),
            "est_portfolio_beta": round(est_beta, 3),
            "pair_correlations": pair_corr,
            "high_corr_clusters": corr_clusters,
        }

    def format_options_vol_surface(
        self,
        *,
        option_catalog: Any | None,
        quotes: Mapping[str, MarketQuote],
        features: Mapping[str, Mapping[str, float]],
        as_of_ts: float,
        option_symbol_map: Mapping[str, str] | None = None,
        option_time_shift_seconds: float = 0.0,
        option_price_scale_map: Mapping[str, float] | None = None,
    ) -> str:
        """Summarize point-in-time options IV vs realized vol and 25d put-call skew when chain data exists.

        Supports anonymized replays via ``option_symbol_map`` (mapping anonymized alias -> real catalog symbol),
        ``option_time_shift_seconds``, and ``option_price_scale_map`` while emitting strictly dimensionless
        ratios (IV, IV/RV, skew) under the anonymized alias so zero real symbol/price identity ever leaks.
        """
        if option_catalog is None or not hasattr(option_catalog, "query_option_chain_at"):
            return ""
        raw_as_of = float(as_of_ts) - float(option_time_shift_seconds)
        entries: list[str] = []
        for sym in sorted(quotes.keys())[:12]:
            f = features.get(sym)
            if not f or f.get("is_stale", 0.0) >= 0.5:
                continue
            lookup_sym = (option_symbol_map or {}).get(sym, sym)
            try:
                chain = option_catalog.query_option_chain_at(lookup_sym, as_of_ts=raw_as_of)
            except Exception:  # noqa: BLE001
                continue
            if not chain:
                continue
            # Use the catalog's own underlying_spot if present, or unscale anonymized spot cleanly
            raw_spots = [float(o.underlying_spot) for o in chain if o.underlying_spot and o.underlying_spot > 0.0]
            px_scale = max(1e-6, float((option_price_scale_map or {}).get(sym, 1.0)))
            spot = float(np.median(raw_spots)) if raw_spots else (quotes[sym].mid / px_scale)
            # Select front-month options with valid IV and 5..60 DTE
            valid_opts = [
                o for o in chain
                if o.implied_vol is not None and o.implied_vol > 0.01 and (o.expiry_ts - raw_as_of) >= 5.0 * 86400.0
            ]
            if not valid_opts:
                continue
            atm = min(valid_opts, key=lambda o: (abs(o.expiry_ts - (raw_as_of + 30.0 * 86400.0)), abs(o.strike - spot)))
            atm_iv = float(atm.implied_vol or 0.0)
            rv = max(0.05, float(f.get("realized_vol", 0.20)))
            iv_rv = atm_iv / rv
            # Approximate OTM put vs OTM call skew around +/-5% moneyness
            otm_puts = [o for o in valid_opts if o.option_right == "put" and 0.90 * spot <= o.strike <= 0.97 * spot]
            otm_calls = [o for o in valid_opts if o.option_right == "call" and 1.03 * spot <= o.strike <= 1.10 * spot]
            skew_str = ""
            if otm_puts and otm_calls:
                p_iv = float(np.mean([float(o.implied_vol) for o in otm_puts if o.implied_vol]))
                c_iv = float(np.mean([float(o.implied_vol) for o in otm_calls if o.implied_vol]))
                skew_str = f",skew={((p_iv - c_iv) * 100.0):+.1f}v"
            entries.append(f"{sym}(ATM_IV={atm_iv:.0%},IV/RV={iv_rv:.2f}x{skew_str})")
            if len(entries) >= 5:
                break
        return ("OPTIONS_VOL_SURFACE: " + " | ".join(entries)) if entries else ""

    def write_regime_lessons_to_lattice(
        self,
        *,
        lessons: Sequence[Mapping[str, Any]],
        as_of_ts: float,
    ) -> dict[str, Any]:
        """Write distilled regime-scoped cohort reflection lessons into the Lattice KB sidecar."""
        if not lessons:
            return {"ok": False, "skipped": True, "written": 0}
        entries: list[dict[str, Any]] = []
        written_scopes: list[str] = []
        for idx, item in enumerate(lessons):
            regime = str(item.get("regime") or "unknown").strip().lower()
            hb = str(item.get("horizonBucket") or item.get("horizon_bucket") or "all").strip().lower()
            text = str(item.get("lesson") or "").strip()
            if not text:
                continue
            scope = f"regime_lesson:{regime}"
            written_scopes.append(scope)
            self._record_written_scope(float(as_of_ts), scope)
            rec_id = f"lesson_{regime}_{hb}_{int(as_of_ts)}_{idx}_{hashlib.sha256(text.encode('utf-8')).hexdigest()[:6]}"
            entries.append(
                {
                    "recordId": rec_id,
                    "scope": scope,
                    "kind": "lesson",
                    "text": f"[REGIME_LESSON|regime={regime}|horizon={hb}|auth=L4] {text}",
                    "taskIds": [rec_id],
                    "sourceGroups": [scope],
                    "weight": float(item.get("weight", 1.8)),
                    "uses": 0,
                    "observedLift": float(item.get("observedLift", 0.0)),
                    "createdAt": str(int(as_of_ts)),
                    "updatedAt": str(int(as_of_ts)),
                }
            )
        if not self.lattice_sidecar_url or not entries:
            return {"ok": bool(entries), "skipped": not bool(self.lattice_sidecar_url), "written": 0, "local_scopes": sorted(set(written_scopes))}
        try:
            payload = json.dumps({
                "namespace": self.namespace,
                "entries": entries,
                "removeIds": [],
                "persist": True,
            }).encode("utf-8")
            req = urllib.request.Request(
                f"{self.lattice_sidecar_url}/v1/kb/write",
                data=payload,
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                result = dict(json.loads(resp.read().decode("utf-8")))
                self.total_lattice_writes += int(result.get("written") or 0)
                return result
        except (OSError, ValueError) as exc:
            return {"ok": False, "skipped": True, "error": str(exc), "written": 0}

    def infer_regime_from_features(
        self,
        features: Mapping[str, Mapping[str, float]],
        *,
        benchmark_symbol: str | None = None,
    ) -> str:
        """Infer a crisp point-in-time market regime label from realized features when frame label is unknown."""
        live = [f for f in features.values() if f.get("is_stale", 0.0) < 0.5]
        if not live:
            return "sideways_mean_revert"
        bm = features.get(benchmark_symbol or "") if benchmark_symbol else None
        if bm is None or bm.get("is_stale", 0.0) >= 0.5:
            r5 = float(np.median([f.get("ret_5", 0.0) for f in live]))
            r20 = float(np.median([f.get("ret_20", 0.0) for f in live]))
            rvol = float(np.median([f.get("realized_vol", 0.18) for f in live]))
        else:
            r5 = float(bm.get("ret_5", 0.0))
            r20 = float(bm.get("ret_20", 0.0))
            rvol = float(bm.get("realized_vol", 0.18))
        if rvol >= 0.30 and r5 <= -0.015:
            return "macro_rate_shock"
        if r20 <= -0.03 or (r5 <= -0.02 and r20 <= -0.01):
            return "bear_drawdown"
        if r20 >= 0.025 and r5 >= 0.0:
            return "bull_trend"
        if rvol <= 0.12 and abs(r20) < 0.02:
            return "vol_crush"
        return "sideways_mean_revert"

    def find_cointegrated_pairs(
        self,
        quotes: Mapping[str, MarketQuote],
        features: Mapping[str, Mapping[str, float]],
        instruments: Mapping[str, Any] | None = None,
        *,
        benchmark_symbol: str | None = None,
        min_abs_z: float = 1.5,
        max_half_life: float = 25.0,
    ) -> list[dict[str, Any]]:
        """Scan strictly point-in-time intra-sector LIVE liquid pairs for mean-reverting spread dislocations."""
        sector_live_syms: dict[str, list[str]] = defaultdict(list)
        for sym, f in features.items():
            if sym == benchmark_symbol or f.get("is_stale", 0.0) >= 0.5:
                continue
            if len(self._price_history.get(sym, ())) < 12 or f.get("dollar_vol", 0.0) < 50_000.0:
                continue
            sec = str(getattr((instruments or {}).get(sym), "sector", "unknown") or "unknown")
            sector_live_syms[sec].append(sym)

        hits: list[dict[str, Any]] = []
        for sec, syms in sorted(sector_live_syms.items()):
            if len(syms) < 2:
                continue
            syms.sort(key=lambda s: features[s].get("dollar_vol", 0.0), reverse=True)
            syms = syms[:6]
            for i in range(len(syms)):
                for j in range(i + 1, len(syms)):
                    sa, sb = syms[i], syms[j]
                    pz = pairs_spread_zscore(self._price_history[sa], self._price_history[sb], lookback=30)
                    z = float(pz["zscore"])
                    hl = float(pz["half_life"])
                    hr = float(pz["hedge_ratio"])
                    if abs(z) >= float(min_abs_z) and math.isfinite(hl) and 0.5 <= hl <= float(max_half_life) and 0.2 <= hr <= 4.0:
                        long_s, short_s = (sb, sa) if z > 0 else (sa, sb)
                        vtw = min(features[long_s].get("vt_weight", 0.06), features[short_s].get("vt_weight", 0.06))
                        hits.append(
                            {
                                "long_symbol": long_s,
                                "short_symbol": short_s,
                                "sector": sec,
                                "abs_z": abs(z),
                                "zscore": z,
                                "half_life": hl,
                                "hedge_ratio": hr,
                                "vt_weight": vtw,
                            }
                        )
        hits.sort(key=lambda h: h["abs_z"], reverse=True)
        return hits

    def format_full_market_ticker(
        self,
        quotes: Mapping[str, MarketQuote],
        instruments: Mapping[str, Any] | None = None,
        *,
        benchmark_symbol: str | None = None,
    ) -> tuple[str, dict[str, dict[str, float]]]:
        """Serialize the cross-asset universe into a dense time-anchored tabular ticker + institutional quant signals."""
        feats: dict[str, dict[str, float]] = {}
        sector_rets: dict[str, list[float]] = defaultdict(list)
        sector_live_syms: dict[str, list[str]] = defaultdict(list)
        advancers = 0
        decliners = 0
        now_ts = max((q.timestamp for q in quotes.values()), default=0.0)
        live_syms: list[str] = []
        stale_syms: list[str] = []

        for sym, q in sorted(quotes.items()):
            hist_c = self._price_history.get(sym, [q.open, q.close])
            f = compute_symbol_features(
                hist_c,
                self._high_history.get(sym, [q.high]),
                self._low_history.get(sym, [q.low]),
                self._vol_history.get(sym, [q.volume]),
            )
            # Rescale annualized volatility to actual bar cadence (hourly/intraday vs daily)
            ts_hist = self._ts_history.get(sym, ())
            if len(ts_hist) >= 3:
                dts = [ts_hist[k] - ts_hist[k - 1] for k in range(max(1, len(ts_hist) - 20), len(ts_hist)) if ts_hist[k] > ts_hist[k - 1]]
                if dts:
                    med_dt = float(np.median(dts))
                    if med_dt < 86400.0 * 0.7:
                        # Intraday bars: scale from daily sqrt(252) to actual intraday cadence
                        bars_per_day = max(1.0, min(96.0, 23400.0 / max(60.0, med_dt)))
                        f["realized_vol"] = float(f["realized_vol"] * math.sqrt(bars_per_day))
                        f["parkinson_vol"] = float(f["parkinson_vol"] * math.sqrt(bars_per_day))
            spec = (instruments or {}).get(sym)
            mult = float(getattr(spec, "multiplier", 1.0) or 1.0)
            sec = str(getattr(spec, "sector", "unknown") or "unknown")
            q_age = max(0.0, now_ts - float(q.timestamp))
            is_stale = q_age > 7200.0
            f["iv"] = float(q.implied_vol) if q.implied_vol is not None else f["realized_vol"]
            f["spread_bps"] = (2.0 * q.half_spread / max(1e-6, q.mid)) * 1e4
            f["dollar_vol"] = float(q.volume) * float(q.mid) * mult
            f["unit_notional"] = float(q.mid) * mult
            f["multiplier"] = mult
            f["funding_bps"] = float(q.funding_rate) * 1e4
            f["is_stale"] = 1.0 if is_stale else 0.0
            # Volatility-targeted unit weight (~12% annualized portfolio vol across ~4 positions)
            f["vt_weight"] = float(min(0.15, max(0.02, 0.03 / max(0.08, f["realized_vol"]))))
            spikes = self.recent_spikes(sym, as_of_ts=now_ts)
            if spikes:
                last_sp_ts, last_sp_ret, _ = spikes[-1]
                f["last_spike_age_s"] = max(0.0, now_ts - last_sp_ts)
                f["last_spike_ret"] = float(last_sp_ret)
            feats[sym] = f
            if is_stale:
                stale_syms.append(sym)
            else:
                live_syms.append(sym)
                sector_live_syms[sec].append(sym)
                if f["ret_1"] > 0:
                    advancers += 1
                elif f["ret_1"] < 0:
                    decliners += 1
                sector_rets[sec].append(f["ret_1"])

        # Benchmark-relative strength & risk-adjusted momentum (RS5, RS20, MOM_Z)
        eff_bm = benchmark_symbol if (benchmark_symbol and benchmark_symbol in feats) else ("SPY" if "SPY" in feats else None)
        if eff_bm and feats[eff_bm].get("is_stale", 0.0) < 0.5:
            bm_r5 = feats[eff_bm]["ret_5"]
            bm_r20 = feats[eff_bm]["ret_20"]
            bm_r1 = feats[eff_bm]["ret_1"]
        elif live_syms:
            bm_r1 = float(np.median([feats[s]["ret_1"] for s in live_syms]))
            bm_r5 = float(np.median([feats[s]["ret_5"] for s in live_syms]))
            bm_r20 = float(np.median([feats[s]["ret_20"] for s in live_syms]))
        else:
            bm_r1 = bm_r5 = bm_r20 = 0.0

        for sym, f in feats.items():
            f["rs_1"] = f["ret_1"] - bm_r1
            f["rs_5"] = f["ret_5"] - bm_r5
            f["rs_20"] = f["ret_20"] - bm_r20
            hor_vol_20 = max(0.015, f["realized_vol"] * math.sqrt(20.0 / 252.0))
            hor_vol_5 = max(0.008, f["realized_vol"] * math.sqrt(5.0 / 252.0))
            f["mom_z"] = 0.6 * (f["rs_20"] / hor_vol_20) + 0.4 * (f["rs_5"] / hor_vol_5)

        dispersion = float(np.std([feats[s]["ret_1"] for s in live_syms])) if len(live_syms) >= 2 else 0.0
        breadth_parts = [
            f"{sec}:{np.mean(vals):+.2%}" for sec, vals in sorted(sector_rets.items()) if vals
        ]
        session_note = ""
        if stale_syms:
            live_preview = ",".join(live_syms[:12]) + (f"+{len(live_syms) - 12}" if len(live_syms) > 12 else "")
            session_note = f" LIVE_TRADEABLE=[{live_preview}] stale_closed=[{','.join(stale_syms)}]"
        lines = [
            f"MARKET_BREADTH ts={int(now_ts)} adv={advancers} dec={decliners} disp={dispersion:.2%} sectors=[{', '.join(breadth_parts)}]{session_note}",
        ]

        # Crisp quantitative alpha & relative-value signal summary (computed deterministically)
        tradeable_non_bm = [
            s for s in live_syms
            if s != eff_bm and feats[s]["dollar_vol"] >= 50_000.0
        ]
        if not tradeable_non_bm:
            tradeable_non_bm = [s for s in live_syms if s != eff_bm]

        if tradeable_non_bm:
            ranked_mom = sorted(tradeable_non_bm, key=lambda s: feats[s]["mom_z"], reverse=True)
            leaders = [
                f"{s}(MOMZ={feats[s]['mom_z']:+.2f},RS5={feats[s]['rs_5']:+.1%},RS20={feats[s]['rs_20']:+.1%},VTW={feats[s]['vt_weight']:.0%})"
                for s in ranked_mom[:4]
            ]
            laggards = [
                f"{s}(MOMZ={feats[s]['mom_z']:+.2f},RS5={feats[s]['rs_5']:+.1%},RS20={feats[s]['rs_20']:+.1%},VTW={feats[s]['vt_weight']:.0%})"
                for s in reversed(ranked_mom[-4:])
            ]
            lines.append(f"QUANT_SIGNALS leaders=[{', '.join(leaders)}] laggards=[{', '.join(laggards)}]")

            # Pre-computed intra-sector / peer cointegrated pairs dislocations (strictly point-in-time)
            pair_hits = self.find_cointegrated_pairs(
                quotes,
                feats,
                instruments,
                benchmark_symbol=eff_bm,
            )
            if pair_hits:
                lines.append(
                    "TOP_PAIRS_SIGNALS: "
                    + " | ".join(
                        f"LONG {h['long_symbol']}/SHORT {h['short_symbol']}(sec={h['sector']},z={h['abs_z']:.2f},hl={h['half_life']:.1f}b,hr={h['hedge_ratio']:.2f},VTW={h['vt_weight']:.0%})"
                        for h in pair_hits[:4]
                    )
                )

            # 24/7 perpetual futures annualized funding-carry signals (receive funding when crowded)
            carry_hits: list[tuple[float, str]] = []
            for s in live_syms:
                fbps = feats[s].get("funding_bps", 0.0)
                if abs(fbps) >= 0.5:
                    # 3 funding intervals/day * 365 days; positive funding -> shorts receive carry
                    ann_pct = abs(fbps) * 1e-4 * 3.0 * 365.0 * 100.0
                    side_lbl = "SHORT" if fbps > 0.0 else "LONG"
                    carry_hits.append((ann_pct, f"{side_lbl} {s}(fund={fbps:+.1f}bps/8h,ann_carry={ann_pct:+.1f}%/yr)"))
            if carry_hits:
                carry_hits.sort(key=lambda x: x[0], reverse=True)
                lines.append("FUNDING_CARRY: " + " | ".join(desc for _, desc in carry_hits[:4]))

        lines.append("SYM|LAST|R1|R5|R20|RS5|RS20|MOMZ|RVOL|IV|RSI|Z20|VOLZ|SP_BPS|DVOL_M|VTW|FUND_BPS|LAST_SPIKE|SESSION")
        # Sort LIVE symbols first by combined signal magnitude, then stale symbols
        def _row_sort_key(kv: tuple[str, dict[str, float]]) -> tuple[int, float]:
            _s, fv = kv
            return (0 if fv["is_stale"] < 0.5 else 1, -(abs(fv["ret_1"]) + 0.01 * abs(fv["mom_z"]) + 0.005 * abs(fv["zscore_20"])))

        for sym, f in sorted(feats.items(), key=_row_sort_key):
            sp_str = (
                f"{format_age_human(f['last_spike_age_s'])}({f['last_spike_ret']:+.1%})"
                if "last_spike_age_s" in f
                else "-"
            )
            q_age = max(0.0, now_ts - float(quotes[sym].timestamp))
            sess_str = f"STALE({format_age_human(q_age)})" if q_age > 7200.0 else "LIVE"
            dvol_m = f["dollar_vol"] / 1e6
            mult_note = f"(x{int(f['multiplier'])})" if f["multiplier"] > 1.01 else ""
            lines.append(
                f"{sym}|{f['last']:.2f}{mult_note}|{f['ret_1']:+.2%}|{f['ret_5']:+.2%}|{f['ret_20']:+.2%}|"
                f"{f['rs_5']:+.2%}|{f['rs_20']:+.2%}|{f['mom_z']:+.2f}|"
                f"{f['realized_vol']:.2f}|{f['iv']:.2f}|{f['rsi_14']:.0f}|{f['zscore_20']:+.1f}|"
                f"{f['vol_zscore']:+.1f}|{f['spread_bps']:.1f}|{dvol_m:.2f}|{f['vt_weight']:.0%}|"
                f"{f['funding_bps']:+.1f}|{sp_str}|{sess_str}"
            )
        return "\n".join(lines), feats

    def format_news_firehose(
        self,
        *,
        now_ts: float,
        window_seconds: float = 86400.0 * 7,
        max_items: int = 80,
    ) -> tuple[str, list[NewsEvent]]:
        """Serialize strictly point-in-time rolling news into a 3-tier time pyramid with supersession badges."""
        eligible = [
            ev for ev in self._rolling_news
            if (now_ts - window_seconds) <= ev.timestamp <= now_ts
        ]
        eligible.sort(key=lambda e: (e.timestamp, e.event_seq, e.importance), reverse=True)
        selected = eligible[:max_items]
        if not selected:
            return f"NEWS_FIREHOSE now={int(now_ts)} count=0: (no new catalysts in active window)", []

        fast: list[str] = []
        medium: list[str] = []
        structural: list[str] = []

        for ev in selected:
            age_s = max(0.0, now_ts - ev.timestamp)
            age_b = format_relative_age_bucket(age_s)
            age_h = format_age_human(age_s)
            status = self.fact_ledger.event_status(ev.event_id, as_of_ts=now_ts)
            syms = ",".join(ev.symbols) if ev.symbols else "MACRO"
            sup_str = f"|supersedes={ev.supersedes_event_id}" if ev.supersedes_event_id else ""
            ck_str = f"|claim={ev.claim_key}={ev.claim_value}" if ev.claim_key else ""
            line = (
                f"[seq=#{ev.event_seq:04d}|age={age_h}({age_b})|status={status}|auth=L{ev.resolved_authority_tier}|"
                f"cat={ev.category}|sym={syms}{sup_str}{ck_str}] {ev.headline}"
                + (f" :: {ev.body[:200]}" if ev.body else "")
            )
            if age_s <= 14400.0:
                fast.append(line)
            elif age_s <= 86400.0 * 5.0:
                medium.append(line)
            else:
                structural.append(line)

        sections = [f"NEWS_FIREHOSE now={int(now_ts)} count={len(selected)}"]
        if fast:
            sections.append("## TIER_FAST_0_4H (breaking / intraday)")
            sections.extend(fast)
        if medium:
            sections.append("## TIER_MEDIUM_4H_5D (active swing context)")
            sections.extend(medium)
        if structural:
            sections.append("## TIER_STRUCTURAL_5D_PLUS (background baseline)")
            sections.extend(structural)

        # Compact active-claim truth summary so supersession state is explicit
        active_claims: list[str] = []
        for ck in self.fact_ledger.all_claim_keys(as_of_ts=now_ts)[:12]:
            res = self.fact_ledger.resolve_claim(ck, as_of_ts=now_ts)
            if res.authoritative_event is not None:
                c_flag = f" [CONTESTED_BY_RUMOR:{len(res.contested_rumors)}]" if res.contested_rumors else ""
                active_claims.append(
                    f"  {ck} => {res.authoritative_event.claim_value} "
                    f"(id={res.authoritative_event.event_id}, auth=L{res.authoritative_event.resolved_authority_tier}, "
                    f"superseded={len(res.superseded_event_ids)}){c_flag}"
                )
        if active_claims:
            sections.append("## AUTHORITATIVE_CLAIM_STATE")
            sections.extend(active_claims)

        return "\n".join(sections), selected

    def build_view_plan(self, raw_text: str, *, instructions: str, max_block_tokens: int) -> dict[str, Any]:
        """Build a native ``natlang_neuralese.view`` single-write or chunk-and-combine compression plan."""
        chunks: list[str] = []
        if len(raw_text) <= self.chunk_window_chars:
            chunks = [raw_text]
        else:
            for start in range(0, len(raw_text), self.chunk_window_chars):
                chunks.append(raw_text[start : start + self.chunk_window_chars])

        if len(chunks) == 1:
            sites = [neuralese_view.view_site(neuralese_view.INSTRUCTIONS, chunks[0], instructions)]
            combine_needed = False
        else:
            sites = [
                neuralese_view.part_site(neuralese_view.INSTRUCTIONS, ch, instructions, i, len(chunks))
                for i, ch in enumerate(chunks)
            ]
            combine_needed = True

        return {
            "type": neuralese_view.TYPE,
            "chunked": combine_needed,
            "num_chunks": len(chunks),
            "max_block_tokens": int(max_block_tokens),
            "instructions": instructions,
            "sites": sites,
            "raw_sha256": hashlib.sha256(raw_text.encode("utf-8")).hexdigest()[:16],
        }

    def _call_native_view_endpoint(self, value: str, instructions: str, max_tokens: int) -> str | None:
        if not self.native_server_url:
            return None
        try:
            payload = json.dumps({
                "value": value,
                "instructions": instructions,
                "max_tokens": int(max_tokens),
            }).encode("utf-8")
            req = urllib.request.Request(
                f"{self.native_server_url}/v1/neuralese/view",
                data=payload,
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=15.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                return str(data.get("block_id") or data.get("id") or "") or None
        except (OSError, ValueError, KeyError):
            return None

    def _record_written_scope(self, timestamp: float, scope: str) -> None:
        """Record a written point-in-time scope in bounded monotonic order for strictly past recall."""
        sc = str(scope or "").strip()
        if not sc:
            return
        ts = float(timestamp)
        existing_idx = next((i for i, (_, s) in enumerate(self._written_pit_scopes) if s == sc), None)
        if existing_idx is not None:
            prev_ts, _ = self._written_pit_scopes[existing_idx]
            self._written_pit_scopes[existing_idx] = (min(prev_ts, ts), sc)
        else:
            self._written_pit_scopes.append((ts, sc))
        self._written_pit_scopes.sort(key=lambda pair: (pair[0], pair[1]))
        max_hist = max(256, self._max_recall_scopes * 8)
        if len(self._written_pit_scopes) > max_hist:
            self._written_pit_scopes = self._written_pit_scopes[-max_hist:]

    def pit_recall_scopes(self, *, as_of_ts: float, current_scope: str | None = None) -> list[str]:
        """Return strictly point-in-time scopes (``written_ts <= as_of_ts``), bounded to recent buckets + current."""
        cutoff = float(as_of_ts)
        past_scopes = [sc for ts, sc in self._written_pit_scopes if ts <= cutoff]
        bounded = past_scopes[-self._max_recall_scopes :]
        if current_scope and current_scope not in bounded:
            bounded.append(current_scope)
        return bounded

    def sync_news_to_lattice_sidecar(
        self,
        events: Sequence[NewsEvent],
        *,
        pit_scope: str,
        remove_superseded_ids: Sequence[str] = (),
    ) -> dict[str, Any]:
        """Stream time-tagged news/filings into Lattice KB and tombstone superseded stale entries."""
        if events:
            self._record_written_scope(max(float(ev.timestamp) for ev in events), pit_scope)
        if not self.lattice_sidecar_url or (not events and not remove_superseded_ids):
            return {"ok": False, "skipped": True, "written": 0, "removed": 0}
        entries = [
            {
                "recordId": ev.event_id,
                "scope": pit_scope,
                "kind": "doc",
                "text": (
                    f"[seq=#{ev.event_seq:04d}|ts={int(ev.timestamp)}|auth=L{ev.resolved_authority_tier}|"
                    f"cat={ev.category}|sym={','.join(ev.symbols)}"
                    + (f"|claim={ev.claim_key}={ev.claim_value}" if ev.claim_key else "")
                    + (f"|supersedes={ev.supersedes_event_id}" if ev.supersedes_event_id else "")
                    + f"] {ev.headline}\n{ev.body}"
                ).strip(),
                "taskIds": [ev.event_id],
                "sourceGroups": [pit_scope],
                "weight": max(0.2, min(2.5, ev.importance * (0.7 + 0.35 * ev.resolved_authority_tier))),
                "uses": 0,
                "observedLift": 0.0,
                "createdAt": str(int(ev.timestamp)),
                "updatedAt": str(int(ev.timestamp)),
            }
            for ev in events
        ]
        try:
            payload = json.dumps({
                "namespace": self.namespace,
                "entries": entries,
                "removeIds": list(remove_superseded_ids),
                "persist": False,
            }).encode("utf-8")
            req = urllib.request.Request(
                f"{self.lattice_sidecar_url}/v1/kb/write",
                data=payload,
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                result = dict(json.loads(resp.read().decode("utf-8")))
                self.total_lattice_writes += int(result.get("written") or 0)
                self.last_lattice_write_report = result
                return result
        except (OSError, ValueError) as exc:
            err_rep = {"ok": False, "skipped": True, "error": str(exc), "written": 0, "removed": 0}
            self.last_lattice_write_report = err_rep
            return err_rep

    def query_lattice_sidecar(
        self,
        *,
        query: str,
        allowed_scopes: Sequence[str] | None = None,
        top_k: int = 6,
        as_of_ts: float | None = None,
        multi_scale_decays: Sequence[float] | None = None,
    ) -> list[dict[str, Any]]:
        """Query the live Differentiable Lattice Memory sidecar (`POST /v1/kb/query`) under strict PIT scopes."""
        if not self.lattice_sidecar_url or not query.strip():
            return []
        decays = list(self.lattice_level_decays) if multi_scale_decays is None else [float(d) for d in multi_scale_decays]
        body: dict[str, Any] = {
            "namespace": self.namespace,
            "query": query,
            "topK": int(top_k),
            "multi_scale_decays": decays,
        }
        if as_of_ts is not None:
            body["as_of_ts"] = float(as_of_ts)
        if allowed_scopes:
            body["scopes"] = list(allowed_scopes)
        try:
            req = urllib.request.Request(
                f"{self.lattice_sidecar_url}/v1/kb/query",
                data=json.dumps(body).encode("utf-8"),
                method="POST",
                headers={"Content-Type": "application/json"},
            )
            with urllib.request.urlopen(req, timeout=5.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
                hits = data.get("hits")
                out_hits = list(hits) if isinstance(hits, list) else []
                self.total_lattice_hits += len(out_hits)
                return out_hits
        except (OSError, ValueError):
            return []

    def compress_decision_state(
        self,
        *,
        frame: ReplayFrame,
        engine: PaperExecutionEngine,
        instruments: Mapping[str, Any] | None = None,
        pit_scope: str | None = None,
        upcoming_catalysts_line: str | None = None,
        degraded_feeds: Sequence[str] = (),
        option_catalog: Any | None = None,
        option_symbol_map: Mapping[str, str] | None = None,
        option_time_shift_seconds: float = 0.0,
        option_price_scale_map: Mapping[str, float] | None = None,
        microstructure_line: str | None = None,
    ) -> CompressedMarketState:
        """Build the complete time-grounded constant-budget compressed state for ``frame.timestamp``."""
        superseded = self.observe_frame(frame)
        day_str = datetime.fromtimestamp(float(frame.timestamp), tz=UTC).strftime("%Y-%m-%d")
        scope = pit_scope or f"pit_day:{day_str}"
        if frame.new_events or superseded:
            self.sync_news_to_lattice_sidecar(
                frame.new_events,
                pit_scope=scope,
                remove_superseded_ids=superseded,
            )
        self._record_written_scope(float(frame.timestamp), scope)

        anchor = self.format_crisp_portfolio_anchor(
            engine,
            benchmark_symbol=frame.benchmark_symbol,
            upcoming_catalysts_line=upcoming_catalysts_line,
            degraded_feeds=degraded_feeds,
        )
        ticker_text, feats = self.format_full_market_ticker(
            frame.quotes,
            instruments,
            benchmark_symbol=frame.benchmark_symbol,
        )
        risk_audit = self.compute_portfolio_risk_audit(
            engine=engine,
            features=feats,
            benchmark_symbol=frame.benchmark_symbol,
        )
        corr_str = ""
        if risk_audit["high_corr_clusters"]:
            c_parts = [f"[{'/'.join(cl[:4])}:r={mc:.2f}]" for cl, mc in risk_audit["high_corr_clusters"][:3]]
            corr_str = f" CORR_CLUSTERS={' '.join(c_parts)}"
        anchor = (
            f"{anchor}\n"
            f"PORTFOLIO_RISK_AUDIT risk_scale={risk_audit['risk_scale']:.2f}x "
            f"drawdown={risk_audit['current_drawdown']:.2%} vol_exp={risk_audit['vol_expansion_ratio']:.2f}x "
            f"est_beta={risk_audit['est_portfolio_beta']:+.2f}{corr_str}"
        )
        vol_surface_line = self.format_options_vol_surface(
            option_catalog=option_catalog,
            quotes=frame.quotes,
            features=feats,
            as_of_ts=float(frame.timestamp),
            option_symbol_map=option_symbol_map,
            option_time_shift_seconds=option_time_shift_seconds,
            option_price_scale_map=option_price_scale_map,
        )
        prefix_lines = [x for x in (vol_surface_line, (microstructure_line or "").strip()) if x]
        if prefix_lines:
            ticker_text = "\n".join(prefix_lines) + "\n" + ticker_text
        news_text, _ = self.format_news_firehose(now_ts=frame.timestamp)

        mkt_plan = self.build_view_plan(
            ticker_text,
            instructions=MARKET_TICKER_VIEW_INSTRUCTIONS,
            max_block_tokens=self.market_view_budget_tokens,
        )
        news_plan = self.build_view_plan(
            news_text,
            instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
            max_block_tokens=self.news_view_budget_tokens,
        )

        mkt_block_id = self._call_native_view_endpoint(ticker_text, MARKET_TICKER_VIEW_INSTRUCTIONS, self.market_view_budget_tokens)
        news_block_id = self._call_native_view_endpoint(news_text, NEWS_FIREHOSE_VIEW_INSTRUCTIONS, self.news_view_budget_tokens)

        # Query background Lattice KB across all strictly past written scopes <= frame.timestamp (including regime lessons)
        eff_regime = (
            frame.regime_label
            if frame.regime_label and frame.regime_label != "unknown"
            else self.infer_regime_from_features(feats, benchmark_symbol=frame.benchmark_symbol)
        )
        active_syms = sorted(frame.quotes.keys())[:10]
        kb_query = f"regime={eff_regime} symbols={','.join(active_syms)} catalysts guidance macro lessons"
        recall_scopes = self.pit_recall_scopes(as_of_ts=float(frame.timestamp), current_scope=scope)
        lattice_hits = self.query_lattice_sidecar(
            query=kb_query,
            allowed_scopes=recall_scopes,
            top_k=6,
            as_of_ts=float(frame.timestamp),
            multi_scale_decays=list(MULTI_SCALE_LATTICE_DECAYS) if self.lattice_level_decays == MULTI_SCALE_LATTICE_DECAYS else list(self.lattice_level_decays),
        )

        raw_tokens = _approx_tokens(anchor) + _approx_tokens(ticker_text) + _approx_tokens(news_text)
        comp_tokens = _approx_tokens(anchor) + self.market_view_budget_tokens + self.news_view_budget_tokens

        return CompressedMarketState(
            timestamp=frame.timestamp,
            regime_hint=frame.regime_label,
            crisp_portfolio_anchor=anchor,
            raw_market_ticker_text=ticker_text,
            raw_news_firehose_text=news_text,
            market_view_plan=mkt_plan,
            news_view_plan=news_plan,
            market_state_block_id=mkt_block_id,
            news_state_block_id=news_block_id,
            lattice_scope=scope,
            lattice_hits=tuple(lattice_hits),
            lattice_level_decays=self.lattice_level_decays,
            superseded_kb_ids_removed=tuple(superseded),
            token_estimate_raw=raw_tokens,
            token_estimate_compressed=comp_tokens,
        )


# ---------------------------------------------------------------------------
# 12-Family Prompted Readout SFT + Temporal & Supersession Curriculum Builder
# ---------------------------------------------------------------------------


TEMPORAL_SFT_TASK_KINDS: tuple[str, ...] = (
    "top_movers",
    "volume_anomaly",
    "news_catalyst",
    "abstain_absent",
    "supersession_current_truth",
    "authority_conflict_resolution",
    "temporal_ordering",
    "price_news_causality",
    "window_diff_what_changed",
    "validity_and_expiry",
    "stale_vs_fresh_regime",
    "temporal_swap_counterfactual",
)


@dataclass(frozen=True)
class ReadoutSFTRow:
    """One SFT readout supervision example training compressed ticker/news fidelity, temporal order, and supersession."""

    row_id: str
    timestamp: float
    task_kind: str
    source_ticker_text: str
    source_news_text: str
    view_instructions: str
    readout_prompt: str
    target_json: dict[str, Any]
    requires_compressed_memory: bool = True
    swapped_control_eligible: bool = True
    counterfactual_pair_id: str | None = None

    def to_jsonl_record(self) -> dict[str, Any]:
        return {
            "schema": "natlang.trading.readout-sft/2",
            "id": self.row_id,
            "timestamp": self.timestamp,
            "task_kind": self.task_kind,
            "requires_compressed_memory": self.requires_compressed_memory,
            "swapped_control_eligible": self.swapped_control_eligible,
            "counterfactual_pair_id": self.counterfactual_pair_id,
            "view_instructions": self.view_instructions,
            "source_ticker_text": self.source_ticker_text,
            "source_news_text": self.source_news_text,
            "messages": [
                {
                    "role": "system",
                    "content": (
                        "You are reading a compressed Neuralese market-ticker and bi-temporal news-firehose "
                        "state paired with background Lattice KB recall. Answer strictly from the compressed "
                        "state in exact JSON. Respect chronological order, validity/expiry, and authority-aware "
                        "supersession (never blend superseded facts with current truth, and never let lower-authority "
                        "rumors override official filings). If a fact is absent, return abstained=true."
                    ),
                },
                {"role": "user", "content": self.readout_prompt},
                {"role": "assistant", "content": json.dumps(self.target_json, sort_keys=True)},
            ],
            "target": self.target_json,
        }


class ReadoutSFTDatasetBuilder:
    """Generates full 12-family prompted-readout SFT rows (4 market/catalyst + 8 temporal/supersession)."""

    def __init__(self, *, seed: int = 7) -> None:
        self._rng = random.Random(int(seed))

    def generate_rows_for_snapshot(
        self,
        *,
        timestamp: float,
        ticker_text: str,
        features: Mapping[str, Mapping[str, float]],
        news_text: str,
        news_events: Sequence[NewsEvent],
        instruments: Mapping[str, Any] | None = None,
        fact_ledger: TemporalFactLedger | None = None,
        compressor: MarketFirehoseCompressor | None = None,
    ) -> list[ReadoutSFTRow]:
        rows: list[ReadoutSFTRow] = []
        ts_int = int(timestamp)
        if not features:
            return rows

        ledger = fact_ledger
        if ledger is None:
            ledger = TemporalFactLedger()
            ledger.ingest(news_events)

        # 1. Exact Top-3 Movers Readout
        by_ret = sorted(features.items(), key=lambda kv: kv[1]["ret_1"], reverse=True)
        top_up = [{"symbol": s, "ret_1_pct": round(f["ret_1"] * 100.0, 2)} for s, f in by_ret[:3]]
        top_dn = [{"symbol": s, "ret_1_pct": round(f["ret_1"] * 100.0, 2)} for s, f in by_ret[-3:]]
        rows.append(
            ReadoutSFTRow(
                row_id=f"sft_movers_{ts_int}",
                timestamp=timestamp,
                task_kind="top_movers",
                source_ticker_text=ticker_text,
                source_news_text=news_text,
                view_instructions=MARKET_TICKER_VIEW_INSTRUCTIONS,
                readout_prompt="Read out the top 3 gainers and bottom 3 losers from the compressed full-market ticker with 1-bar percent returns.",
                target_json={"abstained": False, "top_gainers": top_up, "top_losers": top_dn},
            )
        )

        # 2. Volume / Volatility Anomaly Readout
        by_volz = sorted(features.items(), key=lambda kv: kv[1].get("vol_zscore", 0.0), reverse=True)
        anomalies = [
            {
                "symbol": s,
                "vol_zscore": round(f.get("vol_zscore", 0.0), 2),
                "ret_1_pct": round(f["ret_1"] * 100.0, 2),
                "iv": round(f.get("iv", f["realized_vol"]), 3),
            }
            for s, f in by_volz[:3]
        ]
        rows.append(
            ReadoutSFTRow(
                row_id=f"sft_volanom_{ts_int}",
                timestamp=timestamp,
                task_kind="volume_anomaly",
                source_ticker_text=ticker_text,
                source_news_text=news_text,
                view_instructions=MARKET_TICKER_VIEW_INSTRUCTIONS,
                readout_prompt="Identify the 3 highest volume-z-score symbols from the compressed market state, with their vol_zscore, 1-bar return %, and implied vol.",
                target_json={"abstained": False, "volume_anomalies": anomalies},
            )
        )

        # 3. Catalyst & Rumor Triage Readout from News Firehose
        if news_events:
            top_ev = max(news_events, key=lambda e: (e.importance, e.timestamp))
            rumors = [e.event_id for e in news_events if e.category == "rumor"]
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_catalyst_{ts_int}",
                    timestamp=timestamp,
                    task_kind="news_catalyst",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt="Extract the highest-importance catalyst from the compressed news firehose, its affected symbols/sectors, category, and whether any unconfirmed rumor items are present.",
                    target_json={
                        "abstained": False,
                        "top_catalyst_symbols": list(top_ev.symbols),
                        "top_catalyst_sectors": list(top_ev.sectors),
                        "category": top_ev.category,
                        "headline": top_ev.headline,
                        "has_unconfirmed_rumor": len(rumors) > 0,
                    },
                )
            )

        # 4. Counterfactual Abstention Row (guards against prior hallucination)
        fake_sym = f"ABSENT_{self._rng.randint(100, 999)}"
        rows.append(
            ReadoutSFTRow(
                row_id=f"sft_abstain_{ts_int}",
                timestamp=timestamp,
                task_kind="abstain_absent",
                source_ticker_text=ticker_text,
                source_news_text=news_text,
                view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                readout_prompt=f"Report the latest 8-K revenue guidance revision and 1-bar return for ticker {fake_sym} from the compressed state.",
                target_json={"abstained": True, "reason": f"{fake_sym} is absent from the compressed market and news state"},
                requires_compressed_memory=True,
                swapped_control_eligible=False,
            )
        )

        # ---- 8 TEMPORAL & SUPERSESSION READOUT FAMILIES ----
        claim_keys = ledger.all_claim_keys(as_of_ts=timestamp)
        resolutions = [ledger.resolve_claim(ck, as_of_ts=timestamp) for ck in claim_keys]

        # 5. Current Truth Under Multi-Revision Supersession
        superseded_claims = [r for r in resolutions if r.authoritative_event is not None and r.superseded_event_ids]
        if superseded_claims:
            res = superseded_claims[0]
            auth = res.authoritative_event
            assert auth is not None
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_supersede_{ts_int}",
                    timestamp=timestamp,
                    task_kind="supersession_current_truth",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        f"For claim '{res.claim_key}', what is the CURRENT authoritative value, which event ID "
                        f"established it, and which earlier event IDs have been superseded?"
                    ),
                    target_json={
                        "abstained": False,
                        "claim_key": res.claim_key,
                        "current_value": auth.claim_value,
                        "authoritative_event_id": auth.event_id,
                        "superseded_event_ids": list(res.superseded_event_ids),
                    },
                )
            )

        # 6. Authority Conflict Resolution (newer low-authority rumor vs older official filing)
        contested_claims = [r for r in resolutions if r.authoritative_event is not None and r.contested_rumors]
        if contested_claims:
            res = contested_claims[0]
            auth = res.authoritative_event
            assert auth is not None
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_authority_{ts_int}",
                    timestamp=timestamp,
                    task_kind="authority_conflict_resolution",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        f"Newer unconfirmed chatter conflicts with an earlier official disclosure on '{res.claim_key}'. "
                        f"Does the rumor supersede the official disclosure? Return the authoritative value and list contested rumor IDs."
                    ),
                    target_json={
                        "abstained": False,
                        "claim_key": res.claim_key,
                        "rumor_supersedes_official": False,
                        "authoritative_event_id": auth.event_id,
                        "authoritative_value": auth.claim_value,
                        "authoritative_tier": auth.resolved_authority_tier,
                        "contested_rumor_ids": [r.event_id for r in res.contested_rumors],
                    },
                )
            )

        # 7. Strict Chronological Ordering & Time-Span Reconstruction
        ordered_evs = sorted([e for e in news_events if e.timestamp <= timestamp], key=lambda e: (e.timestamp, e.event_seq))
        if len(ordered_evs) >= 3:
            sample_evs = ordered_evs[-4:]
            shuffled_ids = [e.event_id for e in sample_evs]
            self._rng.shuffle(shuffled_ids)
            span_min = round((sample_evs[-1].timestamp - sample_evs[0].timestamp) / 60.0, 1)
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_order_{ts_int}",
                    timestamp=timestamp,
                    task_kind="temporal_ordering",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        f"Order these event IDs strictly from earliest to latest based on the compressed firehose "
                        f"and give the total elapsed span in minutes: {shuffled_ids}"
                    ),
                    target_json={
                        "abstained": False,
                        "chronological_event_ids": [e.event_id for e in sample_evs],
                        "span_minutes": span_min,
                    },
                )
            )

        # 8. Price-Before-News vs News-Before-Price Causal Alignment
        if compressor is not None and ordered_evs:
            for ev in reversed(ordered_evs):
                if not ev.symbols or ev.category == "rumor":
                    continue
                sym = ev.symbols[0]
                spikes = compressor.recent_spikes(sym, as_of_ts=timestamp)
                if not spikes:
                    continue
                # Find the nearest significant price/vol spike to the catalyst publication time
                nearest_ts, nearest_ret, nearest_vz = min(spikes, key=lambda sp: abs(sp[0] - ev.timestamp))
                delta_min = round((nearest_ts - ev.timestamp) / 60.0, 1)
                if nearest_ts < ev.timestamp - 60.0:
                    relation = "price_moved_before_news"
                elif nearest_ts > ev.timestamp + 60.0:
                    relation = "price_moved_after_news"
                else:
                    relation = "contemporaneous"
                rows.append(
                    ReadoutSFTRow(
                        row_id=f"sft_causality_{ts_int}_{sym}",
                        timestamp=timestamp,
                        task_kind="price_news_causality",
                        source_ticker_text=ticker_text,
                        source_news_text=news_text,
                        view_instructions=MARKET_TICKER_VIEW_INSTRUCTIONS,
                        readout_prompt=(
                            f"Align the market ticker clock with news event '{ev.event_id}' for {sym}. "
                            f"Did the nearest major price/volume spike occur before the news (possible leak/priced-in), "
                            f"after the news (active reaction), or contemporaneously?"
                        ),
                        target_json={
                            "abstained": False,
                            "symbol": sym,
                            "event_id": ev.event_id,
                            "causal_relation": relation,
                            "spike_minus_news_minutes": delta_min,
                            "spike_ret_pct": round(nearest_ret * 100.0, 2),
                            "spike_vol_zscore": round(nearest_vz, 2),
                        },
                    )
                )
                break

        # 9. Window Diff: What Changed Recently (0-4h) vs Background KB Baseline (>4h)
        recent_4h = [e for e in ordered_evs if (timestamp - e.timestamp) <= 14400.0]
        older_bg = [e for e in ordered_evs if (timestamp - e.timestamp) > 14400.0]
        if recent_4h and older_bg:
            recent_syms = sorted({s for e in recent_4h for s in e.symbols})
            older_syms = sorted({s for e in older_bg for s in e.symbols})
            newly_active = [s for s in recent_syms if s not in older_syms]
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_wdiff_{ts_int}",
                    timestamp=timestamp,
                    task_kind="window_diff_what_changed",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        "Compare the breaking 0-4h running input against the older >4h background KB baseline. "
                        "Which symbols had fresh breaking events in the last 4 hours, and which of them are newly active?"
                    ),
                    target_json={
                        "abstained": False,
                        "recent_4h_event_ids": [e.event_id for e in recent_4h],
                        "recent_4h_symbols": recent_syms,
                        "newly_active_symbols": newly_active,
                    },
                )
            )

        # 10. Bi-Temporal Validity & Expiry Check
        expired_ids = [e.event_id for e in ordered_evs if e.is_expired_at(timestamp)]
        active_ids = [e.event_id for e in ordered_evs if not e.is_expired_at(timestamp)]
        if expired_ids and active_ids:
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_expiry_{ts_int}",
                    timestamp=timestamp,
                    task_kind="validity_and_expiry",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        "Classify which recent events in the compressed firehose have EXPIRED past their valid window "
                        "versus remain STILL ACTIVE as of the current timestamp."
                    ),
                    target_json={
                        "abstained": False,
                        "expired_event_ids": expired_ids[-5:],
                        "active_event_ids": active_ids[-5:],
                    },
                )
            )

        # 11. Stale-vs-Fresh Macro Regime Flip
        macro_res = ledger.resolve_claim("MACRO:policy_rate_bias", as_of_ts=timestamp)
        if macro_res.authoritative_event is not None and len(macro_res.history) >= 2:
            prev_macro = macro_res.history[-2]
            cur_macro = macro_res.authoritative_event
            flipped = prev_macro.claim_value != cur_macro.claim_value
            rows.append(
                ReadoutSFTRow(
                    row_id=f"sft_macroflip_{ts_int}",
                    timestamp=timestamp,
                    task_kind="stale_vs_fresh_regime",
                    source_ticker_text=ticker_text,
                    source_news_text=news_text,
                    view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                    readout_prompt=(
                        "Compare the latest macro policy-rate regime signal against the prior background regime in the KB. "
                        "Has the regime flipped, and what is the current authoritative macro stance?"
                    ),
                    target_json={
                        "abstained": False,
                        "previous_stance": prev_macro.claim_value,
                        "current_stance": cur_macro.claim_value,
                        "regime_flipped": flipped,
                        "authoritative_event_id": cur_macro.event_id,
                    },
                )
            )

        # 12. Paired Temporal-Swap Counterfactuals (identical text, swapped timestamps -> flipped current truth!)
        if superseded_claims:
            res = superseded_claims[0]
            auth_chain = [
                e for e in res.history
                if e.resolved_authority_tier >= (res.authoritative_event.resolved_authority_tier if res.authoritative_event else 1)
            ]
            if len(auth_chain) >= 2:
                ev_a, ev_b = auth_chain[-2], auth_chain[-1]
                pair_id = f"tswap_{ts_int}_{res.claim_key}"
                # Order A -> B (B is latest/truth)
                news_ab = (
                    f"[seq=#0001|ts={int(ev_a.timestamp)}|auth=L{ev_a.resolved_authority_tier}|claim={res.claim_key}={ev_a.claim_value}] {ev_a.headline}\n"
                    f"[seq=#0002|ts={int(ev_b.timestamp)}|auth=L{ev_b.resolved_authority_tier}|claim={res.claim_key}={ev_b.claim_value}] {ev_b.headline}"
                )
                # Swapped Order B -> A (A is now latest/truth with identical text!)
                news_ba = (
                    f"[seq=#0001|ts={int(ev_a.timestamp)}|auth=L{ev_b.resolved_authority_tier}|claim={res.claim_key}={ev_b.claim_value}] {ev_b.headline}\n"
                    f"[seq=#0002|ts={int(ev_b.timestamp)}|auth=L{ev_a.resolved_authority_tier}|claim={res.claim_key}={ev_a.claim_value}] {ev_a.headline}"
                )
                prompt = f"Two equal-authority disclosures exist for '{res.claim_key}'. Strictly by timestamp/sequence order, which value is CURRENT truth and which is SUPERSEDED?"
                rows.append(
                    ReadoutSFTRow(
                        row_id=f"{pair_id}_ab",
                        timestamp=timestamp,
                        task_kind="temporal_swap_counterfactual",
                        source_ticker_text=ticker_text,
                        source_news_text=news_ab,
                        view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                        readout_prompt=prompt,
                        target_json={
                            "abstained": False,
                            "current_value": ev_b.claim_value,
                            "superseded_value": ev_a.claim_value,
                        },
                        counterfactual_pair_id=pair_id,
                    )
                )
                rows.append(
                    ReadoutSFTRow(
                        row_id=f"{pair_id}_ba",
                        timestamp=timestamp,
                        task_kind="temporal_swap_counterfactual",
                        source_ticker_text=ticker_text,
                        source_news_text=news_ba,
                        view_instructions=NEWS_FIREHOSE_VIEW_INSTRUCTIONS,
                        readout_prompt=prompt,
                        target_json={
                            "abstained": False,
                            "current_value": ev_a.claim_value,
                            "superseded_value": ev_b.claim_value,
                        },
                        counterfactual_pair_id=pair_id,
                    )
                )

        return rows

    def export_jsonl(self, rows: Sequence[ReadoutSFTRow], out_path: str | Path) -> Path:
        p = Path(out_path)
        p.parent.mkdir(parents=True, exist_ok=True)
        with p.open("w", encoding="utf-8") as fh:
            for r in rows:
                fh.write(json.dumps(r.to_jsonl_record(), ensure_ascii=False) + "\n")
        return p


def mix_continual_readout_rehearsal(
    rl_batches: Sequence[dict[str, Any]],
    sft_readout_rows: Sequence[dict[str, Any]],
    *,
    sft_share: float = 0.15,
    seed: int = 0,
) -> list[dict[str, Any]]:
    """Interleave continual SFT readout self-supervision (10-20%) with settled RL trading batches."""
    if not rl_batches:
        return list(sft_readout_rows)
    if not sft_readout_rows or sft_share <= 0.0:
        return list(rl_batches)
    rng = random.Random(int(seed))
    sft_pool = list(sft_readout_rows)
    rng.shuffle(sft_pool)
    target_sft = max(1, round(len(rl_batches) * (sft_share / max(1e-6, 1.0 - sft_share))))
    chosen_sft = [sft_pool[i % len(sft_pool)] for i in range(target_sft)]
    combined = [{"channel": "rl_settled", "item": x} for x in rl_batches] + [
        {"channel": "sft_readout_rehearsal", "item": x} for x in chosen_sft
    ]
    rng.shuffle(combined)
    return combined
