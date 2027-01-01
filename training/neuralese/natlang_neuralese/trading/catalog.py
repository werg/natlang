"""Out-of-Core Point-in-Time Historical Market/News Catalog, Purged Walk-Forward Splits, and Deflated Sharpe.

Closes three classic quantitative production failure modes:
  1. **Out-of-core streaming over large multi-year archives** (`PointInTimeCatalog`):
     SQLite-indexed bar, news/filing, corporate-action, and symbol-lifecycle store supporting
     millions of FNSPID / OHLCV / GDELT / SEC rows with strict point-in-time ordering, zero RAM
     blowup, and survivorship-bias-free delisted symbol handling.
  2. **Zero horizon leakage across temporal splits** (`PurgedWalkForwardSplitter`):
     Implements López de Prado's purged & embargoed walk-forward splitting so no training trade
     whose settlement interval ``[decision_ts, settle_ts]`` overlaps a validation/holdout window
     can ever leak future price information into training.
  3. **Multiple-testing / selection-bias defense** (`probabilistic_sharpe_ratio`, `deflated_sharpe_ratio`):
     Adjusts observed Sharpe ratio for skewness, excess kurtosis, sample length, and the number
     of strategy candidates tested so lucky backtest variants cannot slip past admission gates.
"""
from __future__ import annotations

import json
import math
import sqlite3
from collections.abc import Iterator, Mapping, Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

from .execution import MarketQuote
from .feeds import (
    NewsEvent,
    ReplayFrame,
    load_fnspid_news_csv,
    load_ohlcv_csv,
    parse_gdelt_events_csv,
)
from .production_oms import CorporateAction

SQRT_2 = math.sqrt(2.0)
EULER_MASCHERONI = 0.5772156649015329


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / SQRT_2))


def _norm_ppf(p: float) -> float:
    """Acklam's rational approximation to the standard normal inverse CDF (accurate to ~1e-9)."""
    prob = min(1.0 - 1e-12, max(1e-12, float(p)))
    a = (-3.969683028665376e01, 2.209460984245205e02, -2.759285104469687e02, 1.383577518672690e02, -3.066479806614716e01, 2.506628277459239e00)
    b = (-5.447609879822406e01, 1.615858368580409e02, -1.556989798598866e02, 6.680131188771972e01, -1.328068155288572e01)
    c = (-7.784894002430293e-03, -3.223964580411365e-01, -2.400758277161838e00, -2.549732539343734e00, 4.374664141464968e00, 2.938163982698783e00)
    d = (7.784695709041462e-03, 3.224671290700398e-01, 2.445134137142996e00, 3.754408661907416e00)
    p_low = 0.02425
    p_high = 1.0 - p_low
    if prob < p_low:
        q = math.sqrt(-2.0 * math.log(prob))
        return (((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)
    if prob <= p_high:
        q = prob - 0.5
        r = q * q
        return (((((a[0] * r + a[1]) * r + a[2]) * r + a[3]) * r + a[4]) * r + a[5]) * q / (((((b[0] * r + b[1]) * r + b[2]) * r + b[3]) * r + b[4]) * r + 1.0)
    q = math.sqrt(-2.0 * math.log(1.0 - prob))
    return -(((((c[0] * q + c[1]) * q + c[2]) * q + c[3]) * q + c[4]) * q + c[5]) / ((((d[0] * q + d[1]) * q + d[2]) * q + d[3]) * q + 1.0)


# ---------------------------------------------------------------------------
# Probabilistic Sharpe Ratio (PSR) & Deflated Sharpe Ratio (DSR)
# ---------------------------------------------------------------------------


def probabilistic_sharpe_ratio(
    returns: Sequence[float] | np.ndarray,
    *,
    benchmark_sharpe_per_period: float = 0.0,
) -> dict[str, float]:
    """Probability that the true Sharpe ratio exceeds ``benchmark_sharpe_per_period`` given skew & kurtosis."""
    r = np.asarray(returns, dtype=np.float64).reshape(-1)
    n = len(r)
    if n < 4:
        return {"psr": 0.5, "sharpe_per_period": 0.0, "skewness": 0.0, "kurtosis": 3.0, "n": float(n)}
    mu = float(np.mean(r))
    std = float(np.std(r, ddof=1))
    if std <= 1e-12:
        return {"psr": 0.5, "sharpe_per_period": 0.0, "skewness": 0.0, "kurtosis": 3.0, "n": float(n)}
    sr = mu / std
    z = (r - mu) / std
    skew = float(np.mean(z ** 3))
    kurt = float(np.mean(z ** 4))
    denom_sq = max(1e-9, 1.0 - skew * sr + 0.25 * (kurt - 1.0) * (sr * sr))
    stat = ((sr - float(benchmark_sharpe_per_period)) * math.sqrt(n - 1.0)) / math.sqrt(denom_sq)
    return {
        "psr": float(_norm_cdf(stat)),
        "sharpe_per_period": sr,
        "skewness": skew,
        "kurtosis": kurt,
        "n": float(n),
    }


def deflated_sharpe_ratio(
    returns: Sequence[float] | np.ndarray,
    *,
    num_trials: int = 1,
    cross_trial_sr_std: float = 0.25,
) -> dict[str, float]:
    """Deflated Sharpe Ratio (Bailey & López de Prado): corrects PSR for multiple-testing selection bias."""
    k = max(1, int(num_trials))
    if k == 1:
        sr_star = 0.0
    else:
        z1 = _norm_ppf(1.0 - 1.0 / k)
        z2 = _norm_ppf(1.0 - 1.0 / (k * math.e))
        sr_star = float(cross_trial_sr_std) * ((1.0 - EULER_MASCHERONI) * z1 + EULER_MASCHERONI * z2)
    base = probabilistic_sharpe_ratio(returns, benchmark_sharpe_per_period=sr_star)
    return {
        "dsr": base["psr"],
        "expected_max_null_sr": sr_star,
        "num_trials": float(k),
        **base,
    }


# ---------------------------------------------------------------------------
# Purged & Embargoed Walk-Forward Temporal Splitter
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class TemporalSplitWindow:
    fold_index: int
    train_start_ts: float
    train_end_ts: float
    val_start_ts: float
    val_end_ts: float
    embargo_end_ts: float
    max_horizon_seconds: float


class PurgedWalkForwardSplitter:
    """Generates expanding or rolling temporal folds with strict purging of overlapping horizons & post-test embargo."""

    def __init__(
        self,
        *,
        num_folds: int = 4,
        val_fraction: float = 0.15,
        max_horizon_seconds: float = 86400.0 * 5.0,
        embargo_seconds: float = 86400.0 * 2.0,
        expanding: bool = True,
    ) -> None:
        self.num_folds = max(1, int(num_folds))
        self.val_fraction = min(0.4, max(0.05, float(val_fraction)))
        self.max_horizon_seconds = max(0.0, float(max_horizon_seconds))
        self.embargo_seconds = max(0.0, float(embargo_seconds))
        self.expanding = bool(expanding)

    def build_folds(self, start_ts: float, end_ts: float) -> list[TemporalSplitWindow]:
        span = float(end_ts) - float(start_ts)
        if span <= 0.0:
            return []
        val_span = span * self.val_fraction
        train_min = span * 0.30
        usable = max(0.0, span - train_min - val_span)
        step = usable / max(1, self.num_folds - 1) if self.num_folds > 1 else 0.0

        folds: list[TemporalSplitWindow] = []
        for idx in range(self.num_folds):
            val_start = float(start_ts) + train_min + idx * step
            val_end = min(float(end_ts), val_start + val_span)
            # Purge any training sample whose horizon could overlap val_start
            train_end = max(float(start_ts), val_start - self.max_horizon_seconds)
            train_start = float(start_ts) if self.expanding else max(float(start_ts), train_end - train_min)
            embargo_end = min(float(end_ts), val_end + self.embargo_seconds)
            if train_end > train_start and val_end > val_start:
                folds.append(
                    TemporalSplitWindow(
                        fold_index=idx,
                        train_start_ts=train_start,
                        train_end_ts=train_end,
                        val_start_ts=val_start,
                        val_end_ts=val_end,
                        embargo_end_ts=embargo_end,
                        max_horizon_seconds=self.max_horizon_seconds,
                    )
                )
        return folds

    @staticmethod
    def filter_purged_train_decisions(
        decisions: Sequence[Mapping[str, Any]],
        fold: TemporalSplitWindow,
    ) -> list[Mapping[str, Any]]:
        """Drop any training decision whose ``[decision_ts, settle_ts]`` overlaps the validation or embargo interval."""
        kept: list[Mapping[str, Any]] = []
        for dec in decisions:
            d_ts = float(dec["decision_ts"])
            s_ts = float(dec.get("settle_ts", d_ts + float(dec.get("horizon_seconds", 0.0))))
            # Strict non-overlap with [val_start_ts, embargo_end_ts]
            if d_ts < fold.train_start_ts:
                continue
            if s_ts > fold.val_start_ts:
                continue
            kept.append(dec)
        return kept


# ---------------------------------------------------------------------------
# SQLite-Indexed Out-of-Core Point-in-Time Historical Data Catalog
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class OptionChainQuote:
    """Point-in-time option contract quote (OPRA / CBOE / Databento / Polygon / Yahoo)."""

    timestamp: float
    underlying: str
    contract_symbol: str
    expiry_ts: float
    strike: float
    option_right: str  # "call" | "put"
    bid: float
    ask: float
    last: float
    implied_vol: float | None = None
    delta: float | None = None
    gamma: float | None = None
    theta: float | None = None
    vega: float | None = None
    volume: float = 0.0
    open_interest: float = 0.0
    underlying_spot: float | None = None


class PointInTimeCatalog:
    """Out-of-core SQLite historical catalog for multi-year bars, news/filings, corporate actions, and delistings."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.execute("PRAGMA journal_mode=WAL;")
        return conn

    def _init_schema(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS market_bars (
                    ts REAL NOT NULL,
                    symbol TEXT NOT NULL,
                    open REAL NOT NULL,
                    high REAL NOT NULL,
                    low REAL NOT NULL,
                    close REAL NOT NULL,
                    volume REAL NOT NULL,
                    bid REAL,
                    ask REAL,
                    daily_vol REAL NOT NULL DEFAULT 0.02,
                    implied_vol REAL,
                    funding_rate REAL NOT NULL DEFAULT 0.0,
                    PRIMARY KEY (ts, symbol)
                );
                CREATE INDEX IF NOT EXISTS idx_bars_sym_ts ON market_bars(symbol, ts);

                CREATE TABLE IF NOT EXISTS news_events (
                    ts REAL NOT NULL,
                    event_id TEXT PRIMARY KEY,
                    source TEXT NOT NULL,
                    headline TEXT NOT NULL,
                    body TEXT NOT NULL,
                    symbols_json TEXT NOT NULL,
                    sectors_json TEXT NOT NULL,
                    category TEXT NOT NULL,
                    sentiment_hint REAL,
                    importance REAL NOT NULL,
                    claim_key TEXT,
                    claim_value TEXT,
                    supersedes_event_id TEXT,
                    revision_seq INTEGER NOT NULL DEFAULT 1,
                    authority_tier INTEGER,
                    effective_from_ts REAL,
                    expires_at_ts REAL,
                    event_seq INTEGER NOT NULL DEFAULT 0,
                    metadata_json TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS idx_news_ts ON news_events(ts);

                CREATE TABLE IF NOT EXISTS corporate_actions (
                    action_id TEXT PRIMARY KEY,
                    symbol TEXT NOT NULL,
                    effective_ts REAL NOT NULL,
                    kind TEXT NOT NULL,
                    ratio REAL NOT NULL DEFAULT 1.0,
                    cash_per_share REAL NOT NULL DEFAULT 0.0
                );
                CREATE INDEX IF NOT EXISTS idx_ca_ts ON corporate_actions(effective_ts);

                CREATE TABLE IF NOT EXISTS symbol_lifecycle (
                    symbol TEXT PRIMARY KEY,
                    listed_ts REAL NOT NULL DEFAULT 0.0,
                    delisted_ts REAL,
                    sector TEXT NOT NULL DEFAULT 'unknown'
                );

                CREATE TABLE IF NOT EXISTS option_chains (
                    ts REAL NOT NULL,
                    underlying TEXT NOT NULL,
                    contract_symbol TEXT NOT NULL,
                    expiry_ts REAL NOT NULL,
                    strike REAL NOT NULL,
                    option_right TEXT NOT NULL,
                    bid REAL NOT NULL,
                    ask REAL NOT NULL,
                    last REAL NOT NULL,
                    implied_vol REAL,
                    delta REAL,
                    gamma REAL,
                    theta REAL,
                    vega REAL,
                    volume REAL NOT NULL DEFAULT 0.0,
                    open_interest REAL NOT NULL DEFAULT 0.0,
                    underlying_spot REAL,
                    PRIMARY KEY (ts, contract_symbol)
                );
                CREATE INDEX IF NOT EXISTS idx_opt_under_ts ON option_chains(underlying, ts);

                CREATE TABLE IF NOT EXISTS data_provenance (
                    record_id TEXT PRIMARY KEY,
                    source TEXT NOT NULL,
                    license_tier TEXT NOT NULL,
                    ingested_ts REAL NOT NULL,
                    row_count INTEGER NOT NULL,
                    min_ts REAL,
                    max_ts REAL,
                    details_json TEXT NOT NULL
                );
                """
            )

    def ingest_quotes(self, quotes: Sequence[MarketQuote]) -> int:
        if not quotes:
            return 0
        rows = [
            (
                q.timestamp, q.symbol, q.open, q.high, q.low, q.close, q.volume,
                q.bid, q.ask, q.daily_vol, q.implied_vol, q.funding_rate,
            )
            for q in quotes
        ]
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO market_bars
                (ts, symbol, open, high, low, close, volume, bid, ask, daily_vol, implied_vol, funding_rate)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def ingest_news(self, events: Sequence[NewsEvent]) -> int:
        if not events:
            return 0
        rows = [
            (
                e.timestamp, e.event_id, e.source, e.headline, e.body,
                json.dumps(list(e.symbols)), json.dumps(list(e.sectors)),
                e.category, e.sentiment_hint, e.importance, e.claim_key, e.claim_value,
                e.supersedes_event_id, e.revision_seq, e.authority_tier,
                e.effective_from_ts, e.expires_at_ts, e.event_seq,
                json.dumps(dict(e.metadata)),
            )
            for e in events
        ]
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO news_events
                (ts, event_id, source, headline, body, symbols_json, sectors_json, category,
                 sentiment_hint, importance, claim_key, claim_value, supersedes_event_id,
                 revision_seq, authority_tier, effective_from_ts, expires_at_ts, event_seq, metadata_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def ingest_corporate_actions(self, actions: Sequence[CorporateAction]) -> int:
        if not actions:
            return 0
        rows = [(a.action_id, a.symbol, a.effective_ts, a.kind, a.ratio, a.cash_per_share) for a in actions]
        with self._connect() as conn:
            conn.executemany(
                "INSERT OR REPLACE INTO corporate_actions (action_id, symbol, effective_ts, kind, ratio, cash_per_share) VALUES (?, ?, ?, ?, ?, ?)",
                rows,
            )
        return len(rows)

    def register_symbol_lifecycle(self, symbol: str, *, listed_ts: float = 0.0, delisted_ts: float | None = None, sector: str = "unknown") -> None:
        with self._connect() as conn:
            conn.execute(
                "INSERT OR REPLACE INTO symbol_lifecycle (symbol, listed_ts, delisted_ts, sector) VALUES (?, ?, ?, ?)",
                (symbol, float(listed_ts), None if delisted_ts is None else float(delisted_ts), sector),
            )

    def ingest_option_chains(self, quotes: Sequence[OptionChainQuote]) -> int:
        if not quotes:
            return 0
        rows = [
            (
                q.timestamp, q.underlying, q.contract_symbol, q.expiry_ts, q.strike, q.option_right,
                q.bid, q.ask, q.last, q.implied_vol, q.delta, q.gamma, q.theta, q.vega,
                q.volume, q.open_interest, q.underlying_spot,
            )
            for q in quotes
        ]
        with self._connect() as conn:
            conn.executemany(
                """
                INSERT OR REPLACE INTO option_chains
                (ts, underlying, contract_symbol, expiry_ts, strike, option_right, bid, ask, last,
                 implied_vol, delta, gamma, theta, vega, volume, open_interest, underlying_spot)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                rows,
            )
        return len(rows)

    def query_option_chain_at(self, underlying: str, *, as_of_ts: float, max_age_seconds: float = 86400.0 * 7.0) -> list[OptionChainQuote]:
        """Strict point-in-time option chain lookup (latest snapshot with ``ts <= as_of_ts``)."""
        with self._connect() as conn:
            row = conn.execute(
                "SELECT MAX(ts) FROM option_chains WHERE underlying = ? AND ts <= ? AND ts >= ?",
                (underlying.upper(), float(as_of_ts), float(as_of_ts) - float(max_age_seconds)),
            ).fetchone()
            if not row or row[0] is None:
                return []
            snap_ts = float(row[0])
            recs = conn.execute(
                """
                SELECT ts, underlying, contract_symbol, expiry_ts, strike, option_right, bid, ask, last,
                       implied_vol, delta, gamma, theta, vega, volume, open_interest, underlying_spot
                FROM option_chains WHERE underlying = ? AND ts = ? ORDER BY expiry_ts ASC, strike ASC
                """,
                (underlying.upper(), snap_ts),
            ).fetchall()
            return [
                OptionChainQuote(
                    timestamp=float(r[0]), underlying=str(r[1]), contract_symbol=str(r[2]),
                    expiry_ts=float(r[3]), strike=float(r[4]), option_right=str(r[5]),
                    bid=float(r[6]), ask=float(r[7]), last=float(r[8]),
                    implied_vol=None if r[9] is None else float(r[9]),
                    delta=None if r[10] is None else float(r[10]),
                    gamma=None if r[11] is None else float(r[11]),
                    theta=None if r[12] is None else float(r[12]),
                    vega=None if r[13] is None else float(r[13]),
                    volume=float(r[14]), open_interest=float(r[15]),
                    underlying_spot=None if r[16] is None else float(r[16]),
                )
                for r in recs
            ]

    def record_provenance(
        self,
        *,
        record_id: str,
        source: str,
        license_tier: str,
        ingested_ts: float,
        row_count: int,
        min_ts: float | None = None,
        max_ts: float | None = None,
        details: Mapping[str, Any] | None = None,
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO data_provenance
                (record_id, source, license_tier, ingested_ts, row_count, min_ts, max_ts, details_json)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    record_id, source, license_tier, float(ingested_ts), int(row_count),
                    min_ts, max_ts, json.dumps(dict(details or {}), ensure_ascii=False),
                ),
            )

    def stats(self) -> dict[str, Any]:
        with self._connect() as conn:
            bars = int(conn.execute("SELECT COUNT(*) FROM market_bars").fetchone()[0])
            syms = int(conn.execute("SELECT COUNT(DISTINCT symbol) FROM market_bars").fetchone()[0])
            news = int(conn.execute("SELECT COUNT(*) FROM news_events").fetchone()[0])
            opts = int(conn.execute("SELECT COUNT(*) FROM option_chains").fetchone()[0])
            cas = int(conn.execute("SELECT COUNT(*) FROM corporate_actions").fetchone()[0])
            prov = conn.execute("SELECT record_id, source, license_tier, row_count FROM data_provenance").fetchall()
            lo, hi = self.time_bounds()
            return {
                "db_path": str(self.db_path),
                "bars": bars,
                "distinct_symbols": syms,
                "news_events": news,
                "option_quotes": opts,
                "corporate_actions": cas,
                "time_bounds": [lo, hi],
                "provenance": [
                    {"record_id": r[0], "source": r[1], "license_tier": r[2], "row_count": r[3]} for r in prov
                ],
            }

    def ingest_ohlcv_csv(self, path: str | Path, *, symbol: str) -> int:
        return self.ingest_quotes(load_ohlcv_csv(path, symbol=symbol))

    def ingest_fnspid_csv(self, path: str | Path, *, max_rows: int | None = None) -> int:
        return self.ingest_news(load_fnspid_news_csv(path, max_rows=max_rows))

    def ingest_gdelt_csv(self, path: str | Path, *, max_rows: int | None = None) -> int:
        return self.ingest_news(parse_gdelt_events_csv(path, max_rows=max_rows))

    def time_bounds(self) -> tuple[float, float]:
        with self._connect() as conn:
            row = conn.execute("SELECT MIN(ts), MAX(ts) FROM market_bars").fetchone()
            if not row or row[0] is None:
                return 0.0, 0.0
            return float(row[0]), float(row[1])

    def distinct_bar_timestamps(self, *, start_ts: float | None = None, end_ts: float | None = None) -> list[float]:
        lo = -float("inf") if start_ts is None else float(start_ts)
        hi = float("inf") if end_ts is None else float(end_ts)
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT DISTINCT ts FROM market_bars WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
                (lo, hi),
            ).fetchall()
        return [float(r[0]) for r in rows]

    def quotes_at(self, ts: float) -> dict[str, MarketQuote]:
        with self._connect() as conn:
            bar_rows = conn.execute(
                """
                SELECT symbol, open, high, low, close, volume, bid, ask, daily_vol, implied_vol, funding_rate
                FROM market_bars WHERE ts = ?
                """,
                (float(ts),),
            ).fetchall()
        out: dict[str, MarketQuote] = {}
        for r in bar_rows:
            out[str(r[0])] = MarketQuote(
                symbol=str(r[0]),
                timestamp=float(ts),
                open=float(r[1]),
                high=float(r[2]),
                low=float(r[3]),
                close=float(r[4]),
                volume=float(r[5]),
                bid=None if r[6] is None else float(r[6]),
                ask=None if r[7] is None else float(r[7]),
                daily_vol=float(r[8]),
                implied_vol=None if r[9] is None else float(r[9]),
                funding_rate=float(r[10]),
            )
        return out

    def bars_between(self, start_ts: float, end_ts: float) -> dict[str, list[MarketQuote]]:
        """Fetch all bars in ``[start_ts, end_ts]`` grouped by symbol in a single indexed query."""
        with self._connect() as conn:
            rows = conn.execute(
                """
                SELECT ts, symbol, open, high, low, close, volume, bid, ask, daily_vol, implied_vol, funding_rate
                FROM market_bars WHERE ts >= ? AND ts <= ? ORDER BY ts ASC
                """,
                (float(start_ts), float(end_ts)),
            ).fetchall()
        out: dict[str, list[MarketQuote]] = {}
        for r in rows:
            sym = str(r[1])
            out.setdefault(sym, []).append(
                MarketQuote(
                    symbol=sym,
                    timestamp=float(r[0]),
                    open=float(r[2]),
                    high=float(r[3]),
                    low=float(r[4]),
                    close=float(r[5]),
                    volume=float(r[6]),
                    bid=None if r[7] is None else float(r[7]),
                    ask=None if r[8] is None else float(r[8]),
                    daily_vol=float(r[9]),
                    implied_vol=None if r[10] is None else float(r[10]),
                    funding_rate=float(r[11]),
                )
            )
        return out

    def news_between(self, start_ts: float, end_ts: float, *, limit: int = 500) -> list[NewsEvent]:
        with self._connect() as conn:
            news_rows = conn.execute(
                """
                SELECT ts, event_id, source, headline, body, symbols_json, sectors_json, category,
                       sentiment_hint, importance, claim_key, claim_value, supersedes_event_id,
                       revision_seq, authority_tier, effective_from_ts, expires_at_ts, event_seq, metadata_json
                FROM news_events WHERE ts >= ? AND ts <= ? ORDER BY ts ASC, event_seq ASC LIMIT ?
                """,
                (float(start_ts), float(end_ts), int(limit)),
            ).fetchall()
        return [
            NewsEvent(
                event_id=str(nr[1]),
                timestamp=float(nr[0]),
                source=str(nr[2]),
                headline=str(nr[3]),
                body=str(nr[4]),
                symbols=tuple(json.loads(nr[5])),
                sectors=tuple(json.loads(nr[6])),
                category=str(nr[7]),
                sentiment_hint=None if nr[8] is None else float(nr[8]),
                importance=float(nr[9]),
                claim_key=nr[10],
                claim_value=nr[11],
                supersedes_event_id=nr[12],
                revision_seq=int(nr[13]),
                authority_tier=nr[14],
                effective_from_ts=nr[15],
                expires_at_ts=nr[16],
                event_seq=int(nr[17]),
                metadata=json.loads(nr[18]),
            )
            for nr in news_rows
        ]

    def iter_frames(
        self,
        *,
        start_ts: float | None = None,
        end_ts: float | None = None,
        benchmark_symbol: str = "SPY",
    ) -> Iterator[tuple[ReplayFrame, list[CorporateAction]]]:
        """Stream point-in-time ``(ReplayFrame, corporate_actions)`` strictly out-of-core in monotonic order."""
        with self._connect() as conn:
            lo = -float("inf") if start_ts is None else float(start_ts)
            hi = float("inf") if end_ts is None else float(end_ts)
            ts_rows = conn.execute(
                "SELECT DISTINCT ts FROM market_bars WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
                (lo, hi),
            ).fetchall()
            prev_ts = lo - 1e-6

            for step_idx, (ts_val,) in enumerate(ts_rows):
                ts = float(ts_val)
                bar_rows = conn.execute(
                    """
                    SELECT symbol, open, high, low, close, volume, bid, ask, daily_vol, implied_vol, funding_rate
                    FROM market_bars WHERE ts = ?
                    """,
                    (ts,),
                ).fetchall()
                quotes: dict[str, MarketQuote] = {}
                for r in bar_rows:
                    quotes[str(r[0])] = MarketQuote(
                        symbol=str(r[0]),
                        timestamp=ts,
                        open=float(r[1]),
                        high=float(r[2]),
                        low=float(r[3]),
                        close=float(r[4]),
                        volume=float(r[5]),
                        bid=None if r[6] is None else float(r[6]),
                        ask=None if r[7] is None else float(r[7]),
                        daily_vol=float(r[8]),
                        implied_vol=None if r[9] is None else float(r[9]),
                        funding_rate=float(r[10]),
                    )

                news_rows = conn.execute(
                    """
                    SELECT ts, event_id, source, headline, body, symbols_json, sectors_json, category,
                           sentiment_hint, importance, claim_key, claim_value, supersedes_event_id,
                           revision_seq, authority_tier, effective_from_ts, expires_at_ts, event_seq, metadata_json
                    FROM news_events WHERE ts > ? AND ts <= ? ORDER BY ts ASC, event_seq ASC
                    """,
                    (prev_ts, ts),
                ).fetchall()
                events = tuple(
                    NewsEvent(
                        event_id=str(nr[1]),
                        timestamp=float(nr[0]),
                        source=str(nr[2]),
                        headline=str(nr[3]),
                        body=str(nr[4]),
                        symbols=tuple(json.loads(nr[5])),
                        sectors=tuple(json.loads(nr[6])),
                        category=str(nr[7]),
                        sentiment_hint=None if nr[8] is None else float(nr[8]),
                        importance=float(nr[9]),
                        claim_key=nr[10],
                        claim_value=nr[11],
                        supersedes_event_id=nr[12],
                        revision_seq=int(nr[13]),
                        authority_tier=nr[14],
                        effective_from_ts=nr[15],
                        expires_at_ts=nr[16],
                        event_seq=int(nr[17]),
                        metadata=json.loads(nr[18]),
                    )
                    for nr in news_rows
                )

                ca_rows = conn.execute(
                    """
                    SELECT action_id, symbol, effective_ts, kind, ratio, cash_per_share
                    FROM corporate_actions WHERE effective_ts > ? AND effective_ts <= ? ORDER BY effective_ts ASC
                    """,
                    (prev_ts, ts),
                ).fetchall()
                cas = [
                    CorporateAction(
                        action_id=str(cr[0]),
                        symbol=str(cr[1]),
                        effective_ts=float(cr[2]),
                        kind=str(cr[3]),
                        ratio=float(cr[4]),
                        cash_per_share=float(cr[5]),
                    )
                    for cr in ca_rows
                ]

                yield (
                    ReplayFrame(
                        step_index=step_idx,
                        timestamp=ts,
                        quotes=quotes,
                        new_events=events,
                        benchmark_symbol=benchmark_symbol,
                    ),
                    cas,
                )
                prev_ts = ts
