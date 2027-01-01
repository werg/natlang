"""Point-in-time historical market/news replay, anti-contamination anonymization, and live off-the-shelf adapters.

Guarantees strict zero look-ahead bias via a monotonic event clock and provides production loaders
and adapters for institutional open-source & broker ecosystems:
  - Historical news & market datasets: FNSPID, SEC EDGAR (8-K / 10-Q / 10-K / Form 4), GDELT,
    Benzinga/JSONL archives, QuantConnect LEAN / NautilusTrader bar catalogs.
  - Live paper trading & feeds: Alpaca Paper Trading & News API, Finnhub, Polygon/Massive,
    RSS/Atom feeds, plus clean bridge detection/wrappers for NautilusTrader, IBKR (``ib_async``),
    CCXT, OpenBB, Qlib, and QuantLib.
  - Deterministic per-episode ticker/entity/date/price-level anonymizer to eliminate LLM
    pre-training memorization during historical backtesting & RL.
  - Realistic multi-regime synthetic market + catalyst generator (bull, bear, rate shock,
    earnings surprise, sector contagion, vol crush, sideways mean-reversion) for hermetic
    testing, stress testing, and walk-forward multi-regime validation.
"""
from __future__ import annotations

import csv
import email.utils
import hashlib
import json
import math
import os
import random
import re
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

from .execution import MarketQuote
from .instruments import AssetClass, InstrumentSpec

AUTHORITY_RANK_BY_CATEGORY: dict[str, int] = {
    "rumor": 1,
    "news": 2,
    "analyst": 2,
    "gdelt": 2,
    "earnings": 3,
    "macro": 4,
    "filing_8k": 4,
    "filing_10q": 4,
    "filing_10k": 4,
    "retraction": 4,
}


@dataclass(frozen=True)
class NewsEvent:
    """Bi-temporal point-in-time news headline, corporate filing, or macro print with supersession lineage."""

    event_id: str
    timestamp: float
    source: str
    headline: str
    body: str = ""
    symbols: tuple[str, ...] = ()
    sectors: tuple[str, ...] = ()
    category: str = "news"  # news | earnings | filing_8k | macro | analyst | gdelt | rumor | retraction
    sentiment_hint: float | None = None
    importance: float = 0.5
    # Bi-temporal & belief-supersession metadata
    claim_key: str | None = None
    claim_value: str | None = None
    supersedes_event_id: str | None = None
    revision_seq: int = 1
    authority_tier: int | None = None  # 1=rumor, 2=wire/analyst, 3=earnings, 4=official filing/central bank
    effective_from_ts: float | None = None
    expires_at_ts: float | None = None
    event_seq: int = 0
    metadata: Mapping[str, Any] = field(default_factory=dict)

    @property
    def resolved_authority_tier(self) -> int:
        if self.authority_tier is not None:
            return int(self.authority_tier)
        return AUTHORITY_RANK_BY_CATEGORY.get(self.category, 2)

    def is_expired_at(self, now_ts: float) -> bool:
        return self.expires_at_ts is not None and float(now_ts) > float(self.expires_at_ts)

    def to_dict(self) -> dict[str, Any]:
        return {
            "event_id": self.event_id,
            "timestamp": self.timestamp,
            "source": self.source,
            "headline": self.headline,
            "body": self.body,
            "symbols": list(self.symbols),
            "sectors": list(self.sectors),
            "category": self.category,
            "sentiment_hint": self.sentiment_hint,
            "importance": self.importance,
            "claim_key": self.claim_key,
            "claim_value": self.claim_value,
            "supersedes_event_id": self.supersedes_event_id,
            "revision_seq": self.revision_seq,
            "authority_tier": self.resolved_authority_tier,
            "effective_from_ts": self.effective_from_ts,
            "expires_at_ts": self.expires_at_ts,
            "event_seq": self.event_seq,
            "metadata": dict(self.metadata),
        }

    @classmethod
    def from_dict(cls, row: Mapping[str, Any]) -> NewsEvent:
        return cls(
            event_id=str(row.get("event_id") or row.get("id") or f"ev_{abs(hash(row.get('headline', '')))}"),
            timestamp=float(row["timestamp"]),
            source=str(row.get("source") or "unknown"),
            headline=str(row.get("headline") or row.get("title") or ""),
            body=str(row.get("body") or row.get("summary") or row.get("content") or ""),
            symbols=tuple(str(s) for s in (row.get("symbols") or ()) if s),
            sectors=tuple(str(s) for s in (row.get("sectors") or ()) if s),
            category=str(row.get("category") or "news"),
            sentiment_hint=None if row.get("sentiment_hint") is None else float(row["sentiment_hint"]),
            importance=float(row.get("importance", 0.5)),
            claim_key=None if row.get("claim_key") is None else str(row["claim_key"]),
            claim_value=None if row.get("claim_value") is None else str(row["claim_value"]),
            supersedes_event_id=None if row.get("supersedes_event_id") is None else str(row["supersedes_event_id"]),
            revision_seq=int(row.get("revision_seq", 1)),
            authority_tier=None if row.get("authority_tier") is None else int(row["authority_tier"]),
            effective_from_ts=None if row.get("effective_from_ts") is None else float(row["effective_from_ts"]),
            expires_at_ts=None if row.get("expires_at_ts") is None else float(row["expires_at_ts"]),
            event_seq=int(row.get("event_seq", 0)),
            metadata=dict(row.get("metadata") or {}),
        )


def _parse_timestamp(raw: Any) -> float:
    if isinstance(raw, (int, float)):
        v = float(raw)
        return v / 1000.0 if v > 1e12 else v
    text = str(raw or "").strip()
    if not text:
        return 0.0
    try:
        v = float(text)
        return v / 1000.0 if v > 1e12 else v
    except ValueError:
        pass
    iso = text.replace("Z", "+00:00")
    try:
        return datetime.fromisoformat(iso).timestamp()
    except ValueError:
        pass
    try:
        return email.utils.parsedate_to_datetime(text).timestamp()
    except (TypeError, ValueError, IndexError):
        return 0.0


# ---------------------------------------------------------------------------
# Deterministic Anti-Contamination Anonymizer
# ---------------------------------------------------------------------------


class DeterministicAnonymizer:
    """Remaps symbols, company names, dates, and price levels per episode while preserving exact returns & ratios."""

    def __init__(
        self,
        *,
        seed: str | int,
        symbols: Sequence[str],
        entity_names: Mapping[str, str] | None = None,
        date_shift_days: int | None = None,
        scale_prices: bool = True,
    ) -> None:
        h = hashlib.sha256(f"natlang-trading-anon:{seed}".encode()).digest()
        rng = random.Random(int.from_bytes(h[:8], "big"))
        self.seed = str(seed)
        self.symbol_map: dict[str, str] = {}
        self.reverse_symbol_map: dict[str, str] = {}
        self.price_scale: dict[str, float] = {}
        self.entity_map: dict[str, str] = {}

        ordered = list(dict.fromkeys(symbols))
        shuffled_ids = list(range(1, len(ordered) + 1))
        rng.shuffle(shuffled_ids)
        for sym, num in zip(ordered, shuffled_ids):
            alias = f"CORP_{num:03d}"
            self.symbol_map[sym] = alias
            self.reverse_symbol_map[alias] = sym
            self.price_scale[sym] = rng.uniform(0.35, 3.25) if scale_prices else 1.0

        if entity_names:
            for real_name, sym in entity_names.items():
                if sym in self.symbol_map:
                    self.entity_map[real_name] = f"Issuer {self.symbol_map[sym]}"

        # Shift dates into a neutral synthetic epoch (preserve weekday/time-of-day modulo 7 days)
        shift_weeks = rng.randint(156, 520) if date_shift_days is None else int(date_shift_days // 7)
        self.time_shift_seconds = float(shift_weeks * 7 * 86400)

        # Precompile word-boundary replacement patterns (longest first)
        pairs = sorted(
            [(k, v) for k, v in self.entity_map.items()] + [(k, v) for k, v in self.symbol_map.items()],
            key=lambda kv: len(kv[0]),
            reverse=True,
        )
        self._replacements = [
            (re.compile(rf"(?<![A-Za-z0-9_]){re.escape(src)}(?![A-Za-z0-9_])"), dst)
            for src, dst in pairs
            if src
        ]

    def anonymize_text(self, text: str) -> str:
        out = text
        for pat, dst in self._replacements:
            out = pat.sub(dst, out)
        return out

    def anonymize_quote(self, q: MarketQuote) -> MarketQuote:
        alias = self.symbol_map.get(q.symbol, q.symbol)
        scale = self.price_scale.get(q.symbol, 1.0)
        return MarketQuote(
            symbol=alias,
            timestamp=q.timestamp + self.time_shift_seconds,
            open=q.open * scale,
            high=q.high * scale,
            low=q.low * scale,
            close=q.close * scale,
            volume=q.volume,
            bid=None if q.bid is None else q.bid * scale,
            ask=None if q.ask is None else q.ask * scale,
            adv=q.adv,
            daily_vol=q.daily_vol,
            implied_vol=q.implied_vol,
            funding_rate=q.funding_rate,
            underlying_spot=None if q.underlying_spot is None else q.underlying_spot * scale,
        )

    def anonymize_news(self, ev: NewsEvent) -> NewsEvent:
        anon_claim_key = self.anonymize_text(ev.claim_key) if ev.claim_key else None
        anon_claim_val = self.anonymize_text(ev.claim_value) if ev.claim_value else None
        return NewsEvent(
            event_id=ev.event_id,
            timestamp=ev.timestamp + self.time_shift_seconds,
            source=ev.source,
            headline=self.anonymize_text(ev.headline),
            body=self.anonymize_text(ev.body),
            symbols=tuple(self.symbol_map.get(s, s) for s in ev.symbols),
            sectors=ev.sectors,
            category=ev.category,
            sentiment_hint=ev.sentiment_hint,
            importance=ev.importance,
            claim_key=anon_claim_key,
            claim_value=anon_claim_val,
            supersedes_event_id=ev.supersedes_event_id,
            revision_seq=ev.revision_seq,
            authority_tier=ev.authority_tier,
            effective_from_ts=None if ev.effective_from_ts is None else ev.effective_from_ts + self.time_shift_seconds,
            expires_at_ts=None if ev.expires_at_ts is None else ev.expires_at_ts + self.time_shift_seconds,
            event_seq=ev.event_seq,
            metadata=dict(ev.metadata),
        )


# ---------------------------------------------------------------------------
# Strict Point-in-Time Replay Clock & Stream
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ReplayFrame:
    """Single point-in-time market + news slice strictly bounded at ``timestamp``."""

    step_index: int
    timestamp: float
    quotes: Mapping[str, MarketQuote]
    new_events: tuple[NewsEvent, ...]
    benchmark_symbol: str
    regime_label: str = "unknown"


class PointInTimeReplayStream:
    """Monotonic event-driven market & news replay enforcing zero look-ahead bias."""

    def __init__(
        self,
        *,
        quotes_by_timestamp: Sequence[tuple[float, Mapping[str, MarketQuote]]],
        news_events: Sequence[NewsEvent] = (),
        instruments: Mapping[str, InstrumentSpec] | None = None,
        benchmark_symbol: str = "SPY",
        regime_by_timestamp: Mapping[float, str] | None = None,
    ) -> None:
        self._frames = sorted(quotes_by_timestamp, key=lambda item: float(item[0]))
        self._news = sorted(news_events, key=lambda ev: float(ev.timestamp))
        self.instruments = dict(instruments or {})
        self.benchmark_symbol = benchmark_symbol
        self._regime_by_ts = dict(regime_by_timestamp or {})
        self._cursor = 0
        self._news_cursor = 0
        self.current_ts = -float("inf")

    def __len__(self) -> int:
        return len(self._frames)

    def reset(self) -> None:
        self._cursor = 0
        self._news_cursor = 0
        self.current_ts = -float("inf")

    def has_next(self) -> bool:
        return self._cursor < len(self._frames)

    def step(self) -> ReplayFrame:
        if not self.has_next():
            raise StopIteration("Replay stream exhausted")
        ts, quotes = self._frames[self._cursor]
        if ts < self.current_ts:
            raise ValueError(f"Non-monotonic replay timestamp: {ts} < {self.current_ts}")
        for sym, q in quotes.items():
            if q.timestamp > ts + 1e-6:
                raise ValueError(f"Look-ahead violation in quote {sym}: {q.timestamp} > {ts}")

        batch_news: list[NewsEvent] = []
        while self._news_cursor < len(self._news) and self._news[self._news_cursor].timestamp <= ts:
            batch_news.append(self._news[self._news_cursor])
            self._news_cursor += 1

        frame = ReplayFrame(
            step_index=self._cursor,
            timestamp=ts,
            quotes=quotes,
            new_events=tuple(batch_news),
            benchmark_symbol=self.benchmark_symbol,
            regime_label=self._regime_by_ts.get(ts, "unknown"),
        )
        self.current_ts = ts
        self._cursor += 1
        return frame

    def peek_news_up_to(self, cutoff_ts: float, *, window_seconds: float | None = None) -> list[NewsEvent]:
        """Strict point-in-time news query: NEVER returns any event with ``timestamp > cutoff_ts``."""
        if cutoff_ts > self.current_ts + 1e-6:
            raise ValueError(f"Look-ahead violation: requested news at {cutoff_ts} > replay clock {self.current_ts}")
        min_ts = -float("inf") if window_seconds is None else (cutoff_ts - float(window_seconds))
        return [ev for ev in self._news if min_ts <= ev.timestamp <= cutoff_ts]

    def future_quotes_after(self, start_ts: float, end_ts: float) -> list[tuple[float, Mapping[str, MarketQuote]]]:
        """Privileged oracle/settlement helper ONLY for post-horizon settlement (never exposed to agent)."""
        return [(ts, qs) for ts, qs in self._frames if start_ts < ts <= end_ts]


# ---------------------------------------------------------------------------
# Off-the-Shelf Historical Dataset Loaders (FNSPID, SEC EDGAR, GDELT, LEAN/CSV)
# ---------------------------------------------------------------------------


def load_fnspid_news_csv(path: str | Path, *, max_rows: int | None = None) -> list[NewsEvent]:
    """Load point-in-time financial news from FNSPID / Benzinga CSV archives."""
    p = Path(path)
    events: list[NewsEvent] = []
    with p.open("r", encoding="utf-8", errors="ignore", newline="") as fh:
        reader = csv.DictReader(fh)
        for idx, row in enumerate(reader):
            if max_rows is not None and len(events) >= max_rows:
                break
            ts = _parse_timestamp(row.get("Date") or row.get("date") or row.get("timestamp") or row.get("published_at"))
            if ts <= 0.0:
                continue
            headline = str(row.get("Article_title") or row.get("title") or row.get("headline") or "").strip()
            if not headline:
                continue
            sym = str(row.get("Stock_symbol") or row.get("stock") or row.get("symbol") or "").strip().upper()
            body = str(row.get("Article") or row.get("Lsa_summary") or row.get("body") or row.get("summary") or "").strip()
            src = str(row.get("Publisher") or row.get("publisher") or row.get("source") or "fnspid").strip()
            events.append(
                NewsEvent(
                    event_id=f"fnspid_{idx}_{int(ts)}",
                    timestamp=ts,
                    source=src,
                    headline=headline,
                    body=body[:2000],
                    symbols=(sym,) if sym else (),
                    category="news",
                    importance=0.6,
                )
            )
    events.sort(key=lambda e: e.timestamp)
    return events


def load_ohlcv_csv(path: str | Path, *, symbol: str, default_daily_vol: float = 0.02) -> list[MarketQuote]:
    """Load standard OHLCV CSV (Yahoo / Qlib / Nautilus / LEAN format) into ``MarketQuote`` records."""
    p = Path(path)
    quotes: list[MarketQuote] = []
    with p.open("r", encoding="utf-8", errors="ignore", newline="") as fh:
        reader = csv.DictReader(fh)
        for row in reader:
            ts = _parse_timestamp(row.get("timestamp") or row.get("Date") or row.get("date") or row.get("datetime"))
            if ts <= 0.0:
                continue
            close = float(row.get("Close") or row.get("close") or 0.0)
            if close <= 0.0:
                continue
            o = float(row.get("Open") or row.get("open") or close)
            h = float(row.get("High") or row.get("high") or max(o, close))
            l = float(row.get("Low") or row.get("low") or min(o, close))
            v = float(row.get("Volume") or row.get("volume") or 100_000.0)
            quotes.append(
                MarketQuote(
                    symbol=symbol,
                    timestamp=ts,
                    open=o,
                    high=h,
                    low=l,
                    close=close,
                    volume=max(1.0, v),
                    daily_vol=default_daily_vol,
                )
            )
    quotes.sort(key=lambda q: q.timestamp)
    return quotes


def parse_gdelt_events_csv(path: str | Path, *, max_rows: int | None = None) -> list[NewsEvent]:
    """Parse GDELT 15-minute global event/tone files into macro ``NewsEvent`` records."""
    p = Path(path)
    events: list[NewsEvent] = []
    with p.open("r", encoding="utf-8", errors="ignore", newline="") as fh:
        reader = csv.DictReader(fh)
        for idx, row in enumerate(reader):
            if max_rows is not None and len(events) >= max_rows:
                break
            ts = _parse_timestamp(row.get("timestamp") or row.get("DATEADDED") or row.get("SQLDATE"))
            if ts <= 0.0:
                continue
            tone = float(row.get("AvgTone") or row.get("tone") or 0.0)
            goldstein = float(row.get("GoldsteinScale") or row.get("goldstein") or 0.0)
            themes = str(row.get("Themes") or row.get("themes") or row.get("EventCode") or "macro")
            actor1 = str(row.get("Actor1Name") or row.get("actor1") or "GLOBAL")
            actor2 = str(row.get("Actor2Name") or row.get("actor2") or "")
            headline = f"GDELT {actor1} {actor2} [{themes[:80]}] tone={tone:.2f} goldstein={goldstein:.1f}".strip()
            events.append(
                NewsEvent(
                    event_id=f"gdelt_{idx}_{int(ts)}",
                    timestamp=ts,
                    source="gdelt",
                    headline=headline,
                    sectors=("macro",),
                    category="gdelt",
                    sentiment_hint=max(-1.0, min(1.0, tone / 10.0)),
                    importance=min(1.0, 0.35 + abs(goldstein) / 15.0),
                    metadata={"avg_tone": tone, "goldstein": goldstein, "themes": themes[:200]},
                )
            )
    events.sort(key=lambda e: e.timestamp)
    return events


def parse_rss_or_atom_xml(xml_text: str, *, source: str = "rss", category: str = "news") -> list[NewsEvent]:
    """Parse standard RSS 2.0 or Atom (including SEC EDGAR 8-K/10-Q/Form-4 Atom feeds) with stdlib XML."""
    root = ET.fromstring(xml_text)
    events: list[NewsEvent] = []
    # Atom entries
    for idx, entry in enumerate(root.findall(".//{http://www.w3.org/2005/Atom}entry")):
        title = (entry.findtext("{http://www.w3.org/2005/Atom}title") or "").strip()
        summary = (entry.findtext("{http://www.w3.org/2005/Atom}summary") or "").strip()
        updated = (entry.findtext("{http://www.w3.org/2005/Atom}updated") or "").strip()
        entry_id = (entry.findtext("{http://www.w3.org/2005/Atom}id") or f"{source}_atom_{idx}").strip()
        ts = _parse_timestamp(updated) or datetime.now(UTC).timestamp()
        if title:
            events.append(
                NewsEvent(
                    event_id=entry_id,
                    timestamp=ts,
                    source=source,
                    headline=title,
                    body=summary[:2000],
                    category=category,
                    importance=0.75 if "8-K" in title or "10-Q" in title else 0.5,
                )
            )
    # RSS 2.0 items
    for idx, item in enumerate(root.findall(".//item")):
        title = (item.findtext("title") or "").strip()
        desc = (item.findtext("description") or "").strip()
        pub = (item.findtext("pubDate") or "").strip()
        guid = (item.findtext("guid") or item.findtext("link") or f"{source}_rss_{idx}").strip()
        ts = _parse_timestamp(pub) or datetime.now(UTC).timestamp()
        if title:
            events.append(
                NewsEvent(
                    event_id=guid,
                    timestamp=ts,
                    source=source,
                    headline=title,
                    body=desc[:2000],
                    category=category,
                    importance=0.5,
                )
            )
    events.sort(key=lambda e: e.timestamp)
    return events


# ---------------------------------------------------------------------------
# Live Paper Trading & Off-the-Shelf Venue / Data Adapters
# ---------------------------------------------------------------------------


class AlpacaPaperClient:
    """Zero-dependency HTTP client for Alpaca Paper Trading + Market Data + News APIs."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        api_secret: str | None = None,
        paper: bool = True,
        timeout_s: float = 10.0,
    ) -> None:
        self.api_key = api_key or os.environ.get("APCA_API_KEY_ID", "")
        self.api_secret = api_secret or os.environ.get("APCA_API_SECRET_KEY", "")
        self.trading_base = "https://paper-api.alpaca.markets" if paper else "https://api.alpaca.markets"
        self.data_base = "https://data.alpaca.markets"
        self.timeout_s = float(timeout_s)

    def configured(self) -> bool:
        return bool(self.api_key and self.api_secret)

    def _request(self, base: str, path: str, *, method: str = "GET", params: Mapping[str, Any] | None = None, body: Mapping[str, Any] | None = None) -> Any:
        if not self.configured():
            raise RuntimeError("Alpaca API credentials not configured (set APCA_API_KEY_ID and APCA_API_SECRET_KEY)")
        url = f"{base}{path}"
        if params:
            url += "?" + urllib.parse.urlencode({k: v for k, v in params.items() if v is not None})
        data = json.dumps(body).encode("utf-8") if body is not None else None
        req = urllib.request.Request(
            url,
            data=data,
            method=method,
            headers={
                "APCA-API-KEY-ID": self.api_key,
                "APCA-API-SECRET-KEY": self.api_secret,
                "Content-Type": "application/json",
                "User-Agent": "natlang-trading/1.0",
            },
        )
        with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
            return json.loads(resp.read().decode("utf-8"))

    def get_account(self) -> dict[str, Any]:
        return dict(self._request(self.trading_base, "/v2/account"))

    def fetch_latest_quotes(self, symbols: Sequence[str]) -> dict[str, MarketQuote]:
        resp = self._request(self.data_base, "/v2/stocks/snapshots", params={"symbols": ",".join(symbols)})
        out: dict[str, MarketQuote] = {}
        now = datetime.now(UTC).timestamp()
        for sym, snap in (resp or {}).items():
            bar = snap.get("latestBar") or snap.get("dailyBar") or {}
            quote = snap.get("latestQuote") or {}
            close = float(bar.get("c") or quote.get("ap") or quote.get("bp") or 0.0)
            if close <= 0.0:
                continue
            ts = _parse_timestamp(bar.get("t") or quote.get("t")) or now
            out[sym] = MarketQuote(
                symbol=sym,
                timestamp=ts,
                open=float(bar.get("o") or close),
                high=float(bar.get("h") or close),
                low=float(bar.get("l") or close),
                close=close,
                volume=float(bar.get("v") or 10_000.0),
                bid=float(quote.get("bp")) if quote.get("bp") else None,
                ask=float(quote.get("ap")) if quote.get("ap") else None,
            )
        return out

    def fetch_news(self, symbols: Sequence[str] | None = None, *, limit: int = 50) -> list[NewsEvent]:
        params: dict[str, Any] = {"limit": int(limit), "include_content": "true"}
        if symbols:
            params["symbols"] = ",".join(symbols)
        resp = self._request(self.data_base, "/v1beta1/news", params=params)
        events: list[NewsEvent] = []
        for item in (resp or {}).get("news") or []:
            ts = _parse_timestamp(item.get("created_at") or item.get("updated_at"))
            events.append(
                NewsEvent(
                    event_id=f"alpaca_{item.get('id')}",
                    timestamp=ts,
                    source=str(item.get("source") or "alpaca_news"),
                    headline=str(item.get("headline") or ""),
                    body=str(item.get("summary") or item.get("content") or "")[:2000],
                    symbols=tuple(str(s) for s in (item.get("symbols") or ()) if s),
                    category="news",
                    importance=0.65,
                )
            )
        events.sort(key=lambda e: e.timestamp)
        return events

    def submit_paper_order(self, *, symbol: str, side: str, qty: float, order_type: str = "market", limit_price: float | None = None, time_in_force: str = "day") -> dict[str, Any]:
        payload: dict[str, Any] = {
            "symbol": symbol,
            "side": side.lower(),
            "qty": str(qty),
            "type": order_type.lower(),
            "time_in_force": time_in_force.lower(),
        }
        if limit_price is not None:
            payload["limit_price"] = str(limit_price)
        return dict(self._request(self.trading_base, "/v2/orders", method="POST", body=payload))


class SECEdgarLiveFeed:
    """Live SEC EDGAR REST JSON poller (EFTS search-index) for 8-K, 10-Q, 10-K, and Form 4 filings."""

    DEFAULT_USER_AGENT = "NatLangTradingResearch/1.0 research@natlang.ai"

    def __init__(self, *, user_agent: str | None = None, timeout_s: float = 10.0) -> None:
        self.user_agent = user_agent or os.environ.get("SEC_EDGAR_USER_AGENT", self.DEFAULT_USER_AGENT)
        self.timeout_s = float(timeout_s)

    def fetch_recent_filings(self, form_type: str = "8-K", *, count: int = 40) -> list[NewsEvent]:
        url = (
            "https://efts.sec.gov/LATEST/search-index?"
            + urllib.parse.urlencode({"forms": form_type, "from": 0, "size": int(count)})
        )
        req = urllib.request.Request(url, headers={"User-Agent": self.user_agent})
        with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
            payload = json.loads(resp.read().decode("utf-8", errors="ignore"))
        hits = ((payload or {}).get("hits") or {}).get("hits") or []
        now = datetime.now(UTC).timestamp()
        events: list[NewsEvent] = []
        for hit in hits:
            src = hit.get("_source") or {}
            form = str(src.get("form") or form_type)
            display_names = [str(d) for d in (src.get("display_names") or ()) if d]
            company = display_names[0] if display_names else str((src.get("ciks") or [""])[0])
            items = [str(i) for i in (src.get("items") or ()) if i]
            file_date = str(src.get("file_date") or "")
            adsh = str(src.get("adsh") or hit.get("_id") or "")
            sort_vals = hit.get("sort") or []
            ts = (
                float(sort_vals[0]) / 1000.0
                if sort_vals and isinstance(sort_vals[0], (int, float)) and float(sort_vals[0]) > 1e11
                else (_parse_timestamp(file_date) if file_date else now)
            )
            # Extract ticker symbols shown in display_names like "Nauticus Robotics, Inc. (KITT, KITTW) (CIK 0001849820)"
            extracted_syms: list[str] = []
            for group in re.findall(r"\(([A-Z0-9,\s.-]+)\)", company):
                if "CIK" in group:
                    continue
                for tok in group.split(","):
                    sym = tok.strip().upper()
                    if 1 <= len(sym) <= 6 and sym.isalpha() and sym not in extracted_syms:
                        extracted_syms.append(sym)
            items_txt = f" Item {', '.join(items)}" if items else ""
            headline = f"{form}{items_txt}: {company}"
            body = (
                f"SEC {form} filing{items_txt} filed {file_date} "
                f"(period {src.get('period_ending') or 'n/a'}, adsh {adsh}, "
                f"CIK {','.join(str(c) for c in (src.get('ciks') or ()))})."
            )
            events.append(
                NewsEvent(
                    event_id=f"sec_{adsh or hashlib.sha256(headline.encode()).hexdigest()[:12]}",
                    timestamp=ts,
                    source="sec_edgar",
                    headline=headline,
                    body=body,
                    symbols=tuple(extracted_syms),
                    category=f"filing_{form_type.lower().replace('-', '')}",
                    importance=0.85,
                    authority_tier=4,
                    metadata={"form": form, "items": items, "adsh": adsh, "ciks": list(src.get("ciks") or ())},
                )
            )
        events.sort(key=lambda e: e.timestamp)
        return events


def discover_off_the_shelf_bridges() -> dict[str, bool]:
    """Report which optional institutional off-the-shelf Python packages are installed locally."""
    candidates = {
        "nautilus_trader": "nautilus_trader",
        "alpaca_py": "alpaca",
        "ib_async": "ib_async",
        "ccxt": "ccxt",
        "quantlib": "QuantLib",
        "riskfolio": "riskfolio",
        "openbb": "openbb",
        "qlib": "qlib",
        "edgartools": "edgar",
        "feedparser": "feedparser",
    }
    status: dict[str, bool] = {}
    for label, mod in candidates.items():
        try:
            __import__(mod)
            status[label] = True
        except ImportError:
            status[label] = False
    return status


# ---------------------------------------------------------------------------
# Multi-Regime Realistic Synthetic Market + News Catalyst Generator
# ---------------------------------------------------------------------------


_SECTOR_MAP: dict[str, tuple[str, ...]] = {
    "tech": ("NVDA", "MSFT", "AAPL", "AMD"),
    "financials": ("JPM", "GS", "BAC"),
    "energy": ("XOM", "CVX"),
    "healthcare": ("LLY", "UNH"),
    "macro_etf": ("SPY", "QQQ", "TLT", "GLD"),
}


def generate_multi_regime_market_stream(
    *,
    seed: int = 42,
    num_steps: int = 120,
    bar_seconds: float = 3600.0,
    regimes: Sequence[str] = ("bull_trend", "earnings_shock", "macro_rate_shock", "bear_drawdown", "sideways_mean_revert"),
    anonymize: bool = False,
    start_ts: float = 1_735_689_600.0,  # 2025-01-01T00:00:00Z
) -> tuple[PointInTimeReplayStream, dict[str, InstrumentSpec], DeterministicAnonymizer | None]:
    """Generate a realistic multi-asset, multi-regime point-in-time replay stream with causal news catalysts.

    Each catalyst news event has genuine statistical forward drift over its natural horizon (plus
    realistic market noise, sector spillover, and occasional head-fake rumors) so SFT readout, RL
    shadow-portfolio learning, and walk-forward admission gates can be verified end-to-end.
    """
    rng = np.random.default_rng(int(seed))
    py_rng = random.Random(int(seed) + 17)

    symbols: list[str] = []
    sym_sector: dict[str, str] = {}
    instruments: dict[str, InstrumentSpec] = {}
    for sec, syms in _SECTOR_MAP.items():
        for s in syms:
            symbols.append(s)
            sym_sector[s] = sec
            ac = AssetClass.ETF if sec == "macro_etf" else AssetClass.EQUITY
            instruments[s] = InstrumentSpec(
                symbol=s,
                asset_class=ac,
                underlying=s,
                sector=sec,
                short_borrow_bps_annual=30.0 if ac == AssetClass.ETF else 75.0,
            )

    prices = np.array([float(rng.uniform(60.0, 480.0)) for _ in symbols], dtype=np.float64)
    betas = np.array([1.0 if s == "SPY" else (-0.25 if s == "TLT" else (0.15 if s == "GLD" else float(rng.uniform(0.7, 1.5)))) for s in symbols])
    # Scheduled causal catalyst drift impulses: symbol -> list of (remaining_steps, per_step_drift)
    active_impulses: dict[str, list[list[float]]] = {s: [] for s in symbols}

    quotes_by_ts: list[tuple[float, dict[str, MarketQuote]]] = []
    news_events: list[NewsEvent] = []
    regime_by_ts: dict[float, str] = {}
    # Track latest claim event per claim_key so multi-step guidance revisions, rumor conflicts, and expiries are realistic
    latest_claim_by_key: dict[str, tuple[str, int, int, float]] = {}  # claim_key -> (event_id, rev_seq, authority, pct_val)
    event_seq_counter = 0

    seg_len = max(1, num_steps // max(1, len(regimes)))

    for step in range(num_steps):
        ts = start_ts + step * bar_seconds
        reg_idx = min(len(regimes) - 1, step // seg_len)
        regime = str(regimes[reg_idx])
        regime_by_ts[ts] = regime

        if regime == "bull_trend":
            mkt_mu, mkt_vol = 0.0012, 0.0065
        elif regime == "bear_drawdown":
            mkt_mu, mkt_vol = -0.0018, 0.0115
        elif regime == "macro_rate_shock":
            mkt_mu, mkt_vol = -0.0010, 0.0145
        elif regime == "earnings_shock":
            mkt_mu, mkt_vol = 0.0004, 0.0095
        else:  # sideways_mean_revert
            mkt_mu, mkt_vol = 0.0001, 0.0070

        mkt_ret = float(rng.normal(mkt_mu, mkt_vol))

        # Inject causal catalysts, multi-step guidance supersessions, rumor conflicts, and expiries
        if step % 6 == 2:
            target_sec = py_rng.choice(["tech", "financials", "energy", "healthcare"])
            sec_syms = list(_SECTOR_MAP[target_sec])
            lead = py_rng.choice(sec_syms)
            is_positive = py_rng.random() < (0.60 if regime != "bear_drawdown" else 0.35)
            is_rumor = py_rng.random() < 0.22
            mag = float(rng.uniform(0.006, 0.014)) * (1.0 if is_positive else -1.0)
            dur = py_rng.choice([4, 6, 8])
            if not is_rumor:
                active_impulses[lead].append([float(dur), mag])
                for peer in sec_syms:
                    if peer != lead:
                        active_impulses[peer].append([float(max(2, dur - 2)), mag * 0.35])
            rev_pct = round(abs(mag * dur * 100.0 * 1.4), 1)
            signed_rev = rev_pct if is_positive else -rev_pct
            direction_word = "raises" if is_positive else "cuts"
            cat_tag = "rumor" if is_rumor else ("earnings" if regime == "earnings_shock" else "filing_8k")
            claim_key = f"{lead}:fy_revenue_guidance"
            claim_val = f"{signed_rev:+.1f}% vs baseline"
            prev = latest_claim_by_key.get(claim_key)
            auth = 1 if is_rumor else (3 if cat_tag == "earnings" else 4)
            rev_seq = (prev[1] + 1) if prev else 1
            supersedes_id = prev[0] if (prev and auth >= prev[2]) else None
            ev_id = f"syn_cat_{seed}_{step}_{lead}"
            event_seq_counter += 1
            if not prev or auth >= prev[2]:
                latest_claim_by_key[claim_key] = (ev_id, rev_seq, auth, signed_rev)

            headline = (
                f"{'Unconfirmed market chatter:' if is_rumor else ('8-K Amendment:' if supersedes_id else '8-K Filing:')} "
                f"{lead} {direction_word} full-year revenue outlook by {rev_pct:.1f}% amid {target_sec} demand shift"
            )
            body = (
                f"{lead} ({target_sec}) reported updated guidance ({signed_rev:+.1f}% vs baseline; rev #{rev_seq}). "
                f"Supply-chain peers in {target_sec} ({', '.join(s for s in sec_syms if s != lead)}) face read-through."
            )
            news_events.append(
                NewsEvent(
                    event_id=ev_id,
                    timestamp=ts,
                    source="sec_edgar" if cat_tag == "filing_8k" else ("wire" if cat_tag == "earnings" else "chatter"),
                    headline=headline,
                    body=body,
                    symbols=(lead,),
                    sectors=(target_sec,),
                    category=cat_tag,
                    sentiment_hint=(0.8 if is_positive else -0.8) * (0.4 if is_rumor else 1.0),
                    importance=0.90 if not is_rumor else 0.35,
                    claim_key=claim_key,
                    claim_value=claim_val,
                    supersedes_event_id=supersedes_id,
                    revision_seq=rev_seq,
                    authority_tier=auth,
                    effective_from_ts=ts,
                    expires_at_ts=ts + bar_seconds * (18 if not is_rumor else 4),
                    event_seq=event_seq_counter,
                    metadata={"causal_drift_total": 0.0 if is_rumor else round(mag * dur, 5), "duration_bars": dur, "is_rumor": is_rumor},
                )
            )

        # Follow-up superseding revision OR conflicting low-authority rumor 3 bars later on an active claim
        if step % 9 == 5 and latest_claim_by_key:
            ck = py_rng.choice(list(latest_claim_by_key.keys()))
            prev_id, prev_rev, _prev_auth, prev_val = latest_claim_by_key[ck]
            sym = ck.split(":", 1)[0]
            sec = sym_sector.get(sym, "tech")
            make_conflict_rumor = py_rng.random() < 0.45
            event_seq_counter += 1
            ev_id = f"syn_rev_{seed}_{step}_{sym}"
            new_val = round(-prev_val * 0.6 if make_conflict_rumor else prev_val * 0.5 + 1.5, 1)
            if make_conflict_rumor:
                news_events.append(
                    NewsEvent(
                        event_id=ev_id,
                        timestamp=ts,
                        source="chatter",
                        headline=f"Unconfirmed social rumor disputes {sym} outlook, claims {new_val:+.1f}% revision",
                        body=f"Unverified chatter contradicts prior authoritative disclosure ({prev_id}) for {sym}.",
                        symbols=(sym,),
                        sectors=(sec,),
                        category="rumor",
                        sentiment_hint=0.3 if new_val > 0 else -0.3,
                        importance=0.30,
                        claim_key=ck,
                        claim_value=f"{new_val:+.1f}% vs baseline (unconfirmed)",
                        supersedes_event_id=None,
                        revision_seq=prev_rev + 1,
                        authority_tier=1,
                        effective_from_ts=ts,
                        expires_at_ts=ts + bar_seconds * 3,
                        event_seq=event_seq_counter,
                        metadata={"is_rumor": True, "contests_event_id": prev_id},
                    )
                )
            else:
                latest_claim_by_key[ck] = (ev_id, prev_rev + 1, 4, new_val)
                news_events.append(
                    NewsEvent(
                        event_id=ev_id,
                        timestamp=ts,
                        source="sec_edgar",
                        headline=f"8-K Amendment supersedes prior {sym} guidance: revised FY outlook now {new_val:+.1f}%",
                        body=f"Official amended filing for {sym} replaces {prev_id} with updated figure {new_val:+.1f}%.",
                        symbols=(sym,),
                        sectors=(sec,),
                        category="filing_8k",
                        sentiment_hint=0.75 if new_val > prev_val else -0.75,
                        importance=0.92,
                        claim_key=ck,
                        claim_value=f"{new_val:+.1f}% vs baseline",
                        supersedes_event_id=prev_id,
                        revision_seq=prev_rev + 1,
                        authority_tier=4,
                        effective_from_ts=ts,
                        expires_at_ts=ts + bar_seconds * 24,
                        event_seq=event_seq_counter,
                        metadata={"is_rumor": False, "amended_from": prev_val},
                    )
                )

        if step % 10 == 5 and regime in ("macro_rate_shock", "bear_drawdown", "bull_trend"):
            hawkish = regime in ("macro_rate_shock", "bear_drawdown")
            active_impulses["TLT"].append([5.0, -0.005 if hawkish else 0.004])
            active_impulses["GLD"].append([5.0, 0.003 if hawkish else 0.001])
            active_impulses["QQQ"].append([4.0, -0.004 if hawkish else 0.004])
            macro_ck = "MACRO:policy_rate_bias"
            prev_m = latest_claim_by_key.get(macro_ck)
            event_seq_counter += 1
            m_id = f"syn_macro_{seed}_{step}"
            m_rev = (prev_m[1] + 1) if prev_m else 1
            m_val = "hawkish_higher_for_longer" if hawkish else "dovish_disinflation_easing"
            latest_claim_by_key[macro_ck] = (m_id, m_rev, 4, -1.0 if hawkish else 1.0)
            news_events.append(
                NewsEvent(
                    event_id=m_id,
                    timestamp=ts,
                    source="gdelt_macro",
                    headline=(
                        "Central bank minutes signal higher-for-longer rates; core CPI surprise +25bps"
                        if hawkish
                        else "Disinflation print comes in -20bps below consensus; yield curve bull-steepens"
                    ),
                    body="Cross-asset repricing across duration (TLT), growth equities (QQQ), and gold (GLD).",
                    symbols=("SPY", "QQQ", "TLT", "GLD"),
                    sectors=("macro_etf",),
                    category="macro",
                    sentiment_hint=-0.7 if hawkish else 0.7,
                    importance=0.95,
                    claim_key=macro_ck,
                    claim_value=m_val,
                    supersedes_event_id=prev_m[0] if prev_m else None,
                    revision_seq=m_rev,
                    authority_tier=4,
                    effective_from_ts=ts,
                    expires_at_ts=ts + bar_seconds * 24,
                    event_seq=event_seq_counter,
                )
            )

        # Advance prices with factor + idiosyncratic + active causal impulses
        step_quotes: dict[str, MarketQuote] = {}
        for i, sym in enumerate(symbols):
            imp = 0.0
            remaining_imp: list[list[float]] = []
            for entry in active_impulses[sym]:
                imp += entry[1]
                entry[0] -= 1.0
                if entry[0] > 0.0:
                    remaining_imp.append(entry)
            active_impulses[sym] = remaining_imp

            idio_vol = 0.005 if sym_sector[sym] == "macro_etf" else 0.011
            ret = betas[i] * mkt_ret + float(rng.normal(0.0, idio_vol)) + imp
            ret = max(-0.22, min(0.22, ret))
            old_px = prices[i]
            new_px = max(1.0, old_px * (1.0 + ret))
            prices[i] = new_px
            hi = max(old_px, new_px) * (1.0 + abs(float(rng.normal(0.0, 0.003))))
            lo = min(old_px, new_px) * max(0.5, 1.0 - abs(float(rng.normal(0.0, 0.003))))
            vol_mult = 1.0 + min(5.0, abs(imp) * 180.0 + abs(ret) * 40.0)
            bar_vol = float(rng.uniform(250_000, 1_500_000) * vol_mult)
            daily_v = max(0.008, mkt_vol * abs(betas[i]) + idio_vol)
            step_quotes[sym] = MarketQuote(
                symbol=sym,
                timestamp=ts,
                open=old_px,
                high=hi,
                low=lo,
                close=new_px,
                volume=bar_vol,
                daily_vol=daily_v,
                implied_vol=min(1.2, max(0.12, daily_v * math.sqrt(252.0) * 1.12)),
            )
        quotes_by_ts.append((ts, step_quotes))

    anon: DeterministicAnonymizer | None = None
    if anonymize:
        anon = DeterministicAnonymizer(seed=seed, symbols=symbols)
        quotes_by_ts = [
            (ts + anon.time_shift_seconds, {anon.symbol_map[s]: anon.anonymize_quote(q) for s, q in qs.items()})
            for ts, qs in quotes_by_ts
        ]
        news_events = [anon.anonymize_news(ev) for ev in news_events]
        instruments = {
            anon.symbol_map[s]: InstrumentSpec(
                symbol=anon.symbol_map[s],
                asset_class=sp.asset_class,
                underlying=anon.symbol_map[s],
                sector=sp.sector,
                short_borrow_bps_annual=sp.short_borrow_bps_annual,
            )
            for s, sp in instruments.items()
        }
        regime_by_ts = {ts + anon.time_shift_seconds: reg for ts, reg in regime_by_ts.items()}
        bench = anon.symbol_map["SPY"]
    else:
        bench = "SPY"

    stream = PointInTimeReplayStream(
        quotes_by_timestamp=quotes_by_ts,
        news_events=news_events,
        instruments=instruments,
        benchmark_symbol=bench,
        regime_by_timestamp=regime_by_ts,
    )
    return stream, instruments, anon
