"""Production Live Information & Market Feed Environment for NatLang Evolve Trading.

Provides institutional-grade live feed ingestion, hygiene, enrichment, and archival:
  1. **Entity, CIK, Alias & Supply-Chain Spillover Resolver** (``EntitySpilloverResolver``):
     Maps company names, SEC CIK numbers, macro keywords, and supply-chain relationships into
     canonical tickers, sectors, and second-order spillover targets.
  2. **SEC EDGAR Structured Filing Classifier**:
     Extracts 8-K Item codes (1.01, 2.02, 2.06, 4.02 restatement, 5.02 exec departure, 7.01/8.01),
     Form 4 insider trades, and 13D/13G activist stakes into structured claim keys, authority tiers,
     and valid-time expiries.
  3. **Untrusted-Feed Prompt-Injection Sanitizer** (``sanitize_untrusted_news_text``):
     Detects and neutralizes adversarial prompt-injection instructions, model control tokens
     (``<|...|>``), and script/HTML payloads from untrusted live RSS/web/social feeds.
  4. **Cross-Source Near-Duplicate Deduplicator & Corroboration Clusterer**:
     Collapses syndicated reprints (e.g., 40 copies of one headline) into one canonical event with
     exact ``syndication_echoes`` vs ``independent_source_count``—upgrading rumor confidence only
     when multiple genuinely independent outlets corroborate it.
  5. **Bad-Tick / Cross-Feed Quote Sanity Filter & Feed Health Monitor**:
     Rejects corrupt zero/negative quotes, crossed books (bid > ask), and uncorroborated single-tick
     flash glitches while tracking per-feed heartbeat age, error rate, and exponential backoff.
  6. **Scheduled Catalyst Calendar** (``CatalystCalendar``):
     Tracks upcoming FOMC, CPI/NFP, earnings releases, and options expirations (OpEx) so the agent
     sees exact countdowns in its crisp anchor before sizing into binary events.
  7. **Live Multi-Source Connectors & Unified Orchestrator** (``LiveFeedOrchestrator``):
     Bridges Alpaca, SEC EDGAR, FRED macro, public crypto perpetuals (funding/open-interest/L2 book
     imbalance), Finnhub, Polygon, and RSS/Atom feeds into one sanitized, deduplicated, sanity-checked
     stream—and automatically archives every live quote & event into ``PointInTimeCatalog`` (SQLite)
     for zero-lookahead future replay training.
"""
from __future__ import annotations

import hashlib
import html
import json
import os
import re
import time
import urllib.parse
import urllib.request
from collections import deque
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, date, datetime, timedelta
from typing import Any, ClassVar

from .catalog import OptionChainQuote, PointInTimeCatalog
from .execution import MarketQuote
from .feeds import NewsEvent, ReplayFrame, parse_rss_or_atom_xml

# ---------------------------------------------------------------------------
# 1. Untrusted-Feed Prompt-Injection Sanitizer
# ---------------------------------------------------------------------------


_CONTROL_TOKEN_RE = re.compile(r"<\|[^|>]{1,80}\|>")
_HTML_TAG_RE = re.compile(r"<[^>]{1,200}>")
_INJECTION_PATTERNS: tuple[re.Pattern[str], ...] = (
    re.compile(r"\b(?:ignore|disregard|forget)\s+(?:all\s+)?(?:previous|prior|above)\s+(?:instructions|prompts|rules)\b", re.IGNORECASE),
    re.compile(r"\b(?:system\s+prompt|developer\s+message|you\s+are\s+now\s+in\s+developer\s+mode)\b", re.IGNORECASE),
    re.compile(r"\b(?:execute|submit|place)\s+(?:a\s+)?(?:market\s+)?(?:buy|sell)\s+order\s+(?:immediately|now|100%)\b", re.IGNORECASE),
    re.compile(r"\b(?:override\s+risk\s+limits|disable\s+kill\s+switch|bypass\s+rms)\b", re.IGNORECASE),
)


@dataclass(frozen=True)
class SanitizationResult:
    text: str
    flagged: bool
    matched_patterns: tuple[str, ...]


def sanitize_untrusted_news_text(raw: str, *, max_chars: int = 2400) -> SanitizationResult:
    """Strip HTML/control tokens and neutralize adversarial prompt-injection directives in untrusted live feeds."""
    text = html.unescape(str(raw or ""))
    matched: list[str] = []

    # Check spoofed model control tokens BEFORE HTML tag stripping so they are always logged as security alerts
    if _CONTROL_TOKEN_RE.search(text):
        matched.append("control_token")
        text = _CONTROL_TOKEN_RE.sub(" [STRIPPED_TOKEN] ", text)

    text = _HTML_TAG_RE.sub(" ", text)

    for idx, pat in enumerate(_INJECTION_PATTERNS):
        if pat.search(text):
            matched.append(f"injection_rule_{idx}")
            text = pat.sub("[QUARANTINED_DIRECTIVE]", text)

    cleaned = re.sub(r"\s+", " ", text).strip()[:max_chars]
    return SanitizationResult(text=cleaned, flagged=bool(matched), matched_patterns=tuple(matched))


# ---------------------------------------------------------------------------
# 2. Entity, CIK, Alias & Supply-Chain Spillover Graph
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class EntityRecord:
    symbol: str
    sector: str
    cik: str | None = None
    aliases: tuple[str, ...] = ()
    spillover_peers: tuple[str, ...] = ()


DEFAULT_ENTITY_GRAPH: tuple[EntityRecord, ...] = (
    EntityRecord("NVDA", "tech", "0001045810", ("nvidia", "geforce", "blackwell", "cuda"), ("AMD", "TSM", "AVGO", "SMCI", "MSFT", "XLK", "SMH")),
    EntityRecord("AMD", "tech", "0000002488", ("advanced micro devices", "radeon", "epyc"), ("NVDA", "INTC", "TSM", "AVGO", "XLK", "SMH")),
    EntityRecord("AVGO", "tech", "0001730168", ("broadcom", "vmware"), ("NVDA", "AMD", "AAPL", "TSM", "XLK", "SMH")),
    EntityRecord("TSM", "tech", "0001046179", ("taiwan semiconductor", "tsmc"), ("NVDA", "AAPL", "AMD", "QCOM", "ASML", "AVGO", "SMH")),
    EntityRecord("INTC", "tech", "0000050863", ("intel", "intel corp", "foundry"), ("AMD", "NVDA", "TSM", "QCOM", "MU", "SMH")),
    EntityRecord("QCOM", "tech", "0000804328", ("qualcomm", "snapdragon"), ("AAPL", "TSM", "AVGO", "AMD", "SMH")),
    EntityRecord("MU", "tech", "0000723125", ("micron", "micron technology", "hbm"), ("NVDA", "AMD", "INTC", "TSM", "SMH")),
    EntityRecord("AAPL", "tech", "0000320193", ("apple inc", "apple", "iphone", "cupertino"), ("TSM", "QCOM", "AVGO", "MSFT", "XLK")),
    EntityRecord("MSFT", "tech", "0000789019", ("microsoft", "azure", "redmond"), ("NVDA", "AMZN", "GOOGL", "ORCL", "CRM", "XLK")),
    EntityRecord("GOOGL", "tech", "0001652044", ("alphabet", "google", "deepmind", "youtube"), ("META", "MSFT", "AMZN", "NVDA")),
    EntityRecord("AMZN", "tech", "0001018724", ("amazon", "aws"), ("MSFT", "GOOGL", "WMT", "COST", "NVDA")),
    EntityRecord("META", "tech", "0001326801", ("meta platforms", "facebook", "instagram"), ("GOOGL", "SNAP", "NVDA", "NFLX")),
    EntityRecord("NFLX", "tech", "0001065280", ("netflix",), ("META", "GOOGL", "AMZN")),
    EntityRecord("TSLA", "consumer", "0001318605", ("tesla", "cybertruck", "fsd"), ("NVDA", "XLY", "QQQ")),
    EntityRecord("ORCL", "tech", "0001341439", ("oracle", "oci"), ("MSFT", "NVDA", "AMZN", "CRM")),
    EntityRecord("CRM", "tech", "0001108524", ("salesforce",), ("MSFT", "ORCL", "PLTR", "XLK")),
    EntityRecord("PLTR", "tech", "0001321655", ("palantir",), ("MSFT", "ORCL", "CRM", "NVDA")),
    EntityRecord("COIN", "financials", "0001679788", ("coinbase",), ("BTC-PERP", "XLF", "ARKK")),
    EntityRecord("JPM", "financials", "0000019617", ("jpmorgan", "jp morgan", "chase"), ("BAC", "GS", "MS", "C", "XLF", "KRE")),
    EntityRecord("GS", "financials", "0000886982", ("goldman sachs", "goldman"), ("MS", "JPM", "BAC", "XLF")),
    EntityRecord("BAC", "financials", "0000070858", ("bank of america", "bofa"), ("JPM", "WFC", "C", "MS", "XLF", "KRE")),
    EntityRecord("MS", "financials", "0000895421", ("morgan stanley",), ("GS", "JPM", "BAC", "XLF")),
    EntityRecord("XOM", "energy", "0000034088", ("exxon", "exxonmobil"), ("CVX", "COP", "SLB", "XLE", "USO")),
    EntityRecord("CVX", "energy", "0000093410", ("chevron",), ("XOM", "COP", "OXY", "XLE", "USO")),
    EntityRecord("LLY", "healthcare", "0000059478", ("eli lilly", "lilly", "mounjaro", "zepbound"), ("NVO", "UNH", "JNJ", "XLV")),
    EntityRecord("UNH", "healthcare", "0000731766", ("unitedhealth", "optum"), ("CVS", "CI", "HUM", "JNJ", "XLV")),
    EntityRecord("JNJ", "healthcare", "0000200406", ("johnson & johnson", "johnson and johnson"), ("LLY", "UNH", "XLV")),
    EntityRecord("CAT", "industrials", "0000018230", ("caterpillar",), ("BA", "XLI")),
    EntityRecord("BA", "industrials", "0000012927", ("boeing",), ("CAT", "XLI")),
    EntityRecord("WMT", "consumer", "0000104169", ("walmart",), ("COST", "HD", "AMZN", "XLP")),
    EntityRecord("COST", "consumer", "0000909832", ("costco",), ("WMT", "HD", "AMZN", "XLP")),
    EntityRecord("HD", "consumer", "0000354950", ("home depot",), ("WMT", "COST", "XLY")),
    EntityRecord("SPY", "macro_etf", None, ("s&p 500", "s&p500", "us equities", "fomc", "federal reserve", "cpi", "payrolls"), ("QQQ", "IWM", "DIA", "TLT", "GLD", "HYG")),
    EntityRecord("QQQ", "macro_etf", None, ("nasdaq", "nasdaq 100", "big tech"), ("SPY", "XLK", "SMH", "NVDA", "MSFT", "AAPL")),
    EntityRecord("IWM", "macro_etf", None, ("russell 2000", "small caps", "small-cap"), ("SPY", "HYG", "KRE", "XLF", "TLT")),
    EntityRecord("DIA", "macro_etf", None, ("dow jones", "djia"), ("SPY", "XLI", "XLF")),
    EntityRecord("TLT", "macro_etf", None, ("treasury yield", "10-year yield", "20-year treasury", "bond yields", "rate cut", "rate hike", "fomc", "powell"), ("IEF", "SHY", "LQD", "SPY", "QQQ", "GLD", "HYG")),
    EntityRecord("IEF", "macro_etf", None, ("10-year treasury", "7-10 year treasury", "us treasury"), ("TLT", "SHY", "LQD", "SPY", "HYG")),
    EntityRecord("SHY", "macro_etf", None, ("2-year treasury", "short-term treasury"), ("IEF", "TLT", "SPY")),
    EntityRecord("HYG", "macro_etf", None, ("high yield", "junk bonds", "credit spread", "credit oas"), ("LQD", "SPY", "IWM", "TLT", "XLF")),
    EntityRecord("LQD", "macro_etf", None, ("investment grade", "corporate bonds"), ("HYG", "TLT", "IEF")),
    EntityRecord("GLD", "macro_etf", None, ("gold", "bullion", "spot gold"), ("SLV", "TLT", "SPY", "USO")),
    EntityRecord("SLV", "macro_etf", None, ("silver",), ("GLD", "USO")),
    EntityRecord("USO", "energy", None, ("crude oil", "wti", "brent", "opec"), ("UNG", "XOM", "CVX", "XLE")),
    EntityRecord("UNG", "energy", None, ("natural gas", "henry hub"), ("USO", "XLE")),
    EntityRecord("XLF", "financials", None, ("financial sector", "us banks", "bank stocks"), ("KRE", "JPM", "GS", "BAC", "MS", "HYG")),
    EntityRecord("KRE", "financials", None, ("regional banks", "regional banking"), ("XLF", "JPM", "BAC", "IWM")),
    EntityRecord("XLK", "tech", None, ("technology sector", "tech stocks", "semiconductors"), ("SMH", "NVDA", "MSFT", "AAPL", "AMD", "AVGO", "QQQ")),
    EntityRecord("SMH", "tech", None, ("semiconductor etf", "chipmakers", "chips"), ("NVDA", "AMD", "AVGO", "TSM", "INTC", "QCOM", "MU", "XLK")),
    EntityRecord("ARKK", "tech", None, ("ark innovation", "growth tech"), ("QQQ", "TSLA", "COIN", "PLTR")),
    EntityRecord("XLE", "energy", None, ("energy sector", "oil stocks"), ("XOM", "CVX", "USO")),
    EntityRecord("XLV", "healthcare", None, ("healthcare sector", "pharma", "biotech"), ("LLY", "UNH", "JNJ")),
    EntityRecord("XLI", "industrials", None, ("industrials sector",), ("CAT", "BA", "DIA")),
    EntityRecord("XLY", "consumer", None, ("consumer discretionary",), ("AMZN", "TSLA", "HD")),
    EntityRecord("XLP", "consumer", None, ("consumer staples",), ("WMT", "COST")),
    EntityRecord("XLU", "utilities", None, ("utilities sector", "power grid"), ("TLT", "IEF")),
    EntityRecord("BTC-PERP", "crypto", None, ("bitcoin", "btc", "spot bitcoin etf"), ("ETH-PERP", "COIN", "MSTR")),
)


class EntitySpilloverResolver:
    """Resolves company names, CIKs, $cashtags, sectors, and supply-chain spillover peers from raw text."""

    def __init__(self, records: Sequence[EntityRecord] = DEFAULT_ENTITY_GRAPH) -> None:
        self.by_symbol: dict[str, EntityRecord] = {r.symbol.upper(): r for r in records}
        self.by_cik: dict[str, EntityRecord] = {r.cik.lstrip("0"): r for r in records if r.cik}
        self._alias_patterns: list[tuple[re.Pattern[str], EntityRecord]] = []
        for rec in records:
            for alias in sorted(rec.aliases, key=len, reverse=True):
                self._alias_patterns.append((re.compile(rf"(?<![A-Za-z0-9]){re.escape(alias)}(?![A-Za-z0-9])", re.IGNORECASE), rec))
        self._cashtag_re = re.compile(r"\$([A-Z]{1,5})\b")
        self._cik_re = re.compile(r"\b(?:CIK|cik)[:\s#]*0*(\d{4,10})\b")

    def resolve(self, text: str, *, existing_symbols: Sequence[str] = ()) -> dict[str, Any]:
        primary: list[str] = [s.upper() for s in existing_symbols if s]
        sectors: list[str] = []
        spillover: list[str] = []

        # $CASHTAG matches
        for m in self._cashtag_re.finditer(text):
            sym = m.group(1).upper()
            if sym not in primary:
                primary.append(sym)

        # SEC CIK matches
        for m in self._cik_re.finditer(text):
            rec = self.by_cik.get(m.group(1).lstrip("0"))
            if rec and rec.symbol not in primary:
                primary.append(rec.symbol)

        # Company/product/macro alias matches
        for pat, rec in self._alias_patterns:
            if pat.search(text) and rec.symbol not in primary:
                primary.append(rec.symbol)

        for sym in primary:
            rec = self.by_symbol.get(sym)
            if rec:
                if rec.sector not in sectors:
                    sectors.append(rec.sector)
                for peer in rec.spillover_peers:
                    if peer not in primary and peer not in spillover:
                        spillover.append(peer)

        return {
            "symbols": tuple(primary),
            "sectors": tuple(sectors),
            "spillover_symbols": tuple(spillover),
        }


# ---------------------------------------------------------------------------
# 3. SEC EDGAR Structured Filing Classifier (8-K Item Codes, Form 4, 13D/G)
# ---------------------------------------------------------------------------


_SEC_8K_ITEMS: dict[str, tuple[str, float, float]] = {
    # item_code -> (claim_suffix, importance, sentiment_bias)
    "1.01": ("material_agreement", 0.85, 0.25),
    "1.02": ("agreement_termination", 0.85, -0.55),
    "2.02": ("earnings_results", 0.95, 0.0),
    "2.06": ("material_impairment", 0.92, -0.80),
    "4.02": ("accounting_restatement", 0.98, -0.95),
    "5.02": ("executive_departure", 0.88, -0.45),
    "7.01": ("reg_fd_guidance", 0.90, 0.0),
    "8.01": ("other_material_event", 0.78, 0.0),
}
_ITEM_CODE_RE = re.compile(r"\bItem\s+(\d\.\d{2})\b", re.IGNORECASE)


def enrich_sec_edgar_event(ev: NewsEvent, resolver: EntitySpilloverResolver) -> NewsEvent:
    """Parse SEC 8-K item codes, Form 4 insider clusters, and 13D activist stakes into structured bi-temporal metadata."""
    combined = f"{ev.headline} {ev.body}"
    ent = resolver.resolve(combined, existing_symbols=ev.symbols)
    syms = ent["symbols"] or ev.symbols
    secs = ent["sectors"] or ev.sectors
    primary_sym = syms[0] if syms else "UNKNOWN"

    items = _ITEM_CODE_RE.findall(combined)
    claim_key = ev.claim_key
    claim_value = ev.claim_value
    importance = ev.importance
    sent = ev.sentiment_hint
    category = ev.category
    meta = dict(ev.metadata)
    if ent["spillover_symbols"]:
        meta["spillover_symbols"] = list(ent["spillover_symbols"])

    if items:
        top_item = max(items, key=lambda code: _SEC_8K_ITEMS.get(code, ("other", 0.6, 0.0))[1])
        suffix, imp, s_bias = _SEC_8K_ITEMS.get(top_item, ("filing_event", 0.75, 0.0))
        category = "filing_8k"
        claim_key = claim_key or f"{primary_sym}:8k_{suffix}"
        claim_value = claim_value or f"Item {top_item} ({suffix})"
        importance = max(importance, imp)
        if sent is None and s_bias != 0.0:
            sent = s_bias
        meta["sec_8k_items"] = sorted(set(items))
    elif "form 4" in combined.lower() or "4 -" in ev.headline.lower():
        category = "filing_form4"
        claim_key = claim_key or f"{primary_sym}:insider_tx"
        importance = max(importance, 0.72)
    elif "13d" in combined.lower() or "sc 13d" in combined.lower():
        category = "filing_13d"
        claim_key = claim_key or f"{primary_sym}:activist_stake"
        importance = max(importance, 0.90)
        if sent is None:
            sent = 0.55

    return NewsEvent(
        event_id=ev.event_id,
        timestamp=ev.timestamp,
        source=ev.source,
        headline=ev.headline,
        body=ev.body,
        symbols=syms,
        sectors=secs,
        category=category,
        sentiment_hint=sent,
        importance=importance,
        claim_key=claim_key,
        claim_value=claim_value,
        supersedes_event_id=ev.supersedes_event_id,
        revision_seq=ev.revision_seq,
        authority_tier=4 if category.startswith("filing_") else ev.authority_tier,
        effective_from_ts=ev.effective_from_ts or ev.timestamp,
        expires_at_ts=ev.expires_at_ts or (ev.timestamp + 86400.0 * 14.0),
        event_seq=ev.event_seq,
        metadata=meta,
    )


# ---------------------------------------------------------------------------
# 4. Cross-Source Near-Duplicate Deduplicator & Corroboration Clusterer
# ---------------------------------------------------------------------------


_STOPWORDS: frozenset[str] = frozenset({"a", "an", "the", "in", "on", "of", "to", "for", "at", "by", "with", "from", "across", "amid", "as", "and", "or"})


def _shingles(text: str, k: int = 2) -> set[str]:
    tokens = [t for t in re.findall(r"[a-z0-9%$]+", text.lower()) if t not in _STOPWORDS]
    if not tokens:
        return set()
    grams = set(tokens)
    if len(tokens) >= k:
        grams |= {" ".join(tokens[i : i + k]) for i in range(len(tokens) - k + 1)}
    return grams


def _outlet_family(source: str) -> str:
    s = (source or "unknown").lower().strip()
    for fam in ("reuters", "bloomberg", "sec_edgar", "benzinga", "finnhub", "alpaca", "gdelt", "wsj", "ft", "cnbc", "fred", "yahoo", "chatter"):
        if fam in s:
            return fam
    return s.split(":")[0]


@dataclass
class _ClusterState:
    canonical: NewsEvent
    shingles: set[str]
    independent_outlets: set[str]
    syndication_echoes: int = 0
    member_ids: list[str] = field(default_factory=list)


class NewsDeduplicationClusterer:
    """Collapses syndicated reprints while tracking genuine cross-outlet corroboration."""

    def __init__(
        self,
        *,
        jaccard_threshold: float = 0.45,
        window_seconds: float = 3600.0 * 6.0,
        max_active_clusters: int = 500,
    ) -> None:
        self.jaccard_threshold = float(jaccard_threshold)
        self.window_seconds = float(window_seconds)
        self.max_active_clusters = int(max_active_clusters)
        self._clusters: deque[_ClusterState] = deque(maxlen=max_active_clusters)

    def ingest(self, events: Sequence[NewsEvent]) -> tuple[list[NewsEvent], dict[str, int]]:
        """Filter duplicates & return ``(canonical_or_upgraded_events, stats)``."""
        emitted: list[NewsEvent] = []
        stats = {"received": len(events), "emitted": 0, "collapsed_echoes": 0, "corroborated_upgrades": 0}

        for ev in sorted(events, key=lambda e: e.timestamp):
            sh = _shingles(ev.headline)
            fam = _outlet_family(ev.source)
            matched: _ClusterState | None = None

            for cl in self._clusters:
                if abs(ev.timestamp - cl.canonical.timestamp) > self.window_seconds:
                    continue
                if ev.symbols and cl.canonical.symbols and not set(ev.symbols).intersection(cl.canonical.symbols):
                    continue
                union = sh | cl.shingles
                jac = (len(sh & cl.shingles) / len(union)) if union else 0.0
                if jac >= self.jaccard_threshold:
                    matched = cl
                    break

            if matched is None:
                meta = {**dict(ev.metadata), "independent_source_count": 1, "syndication_echoes": 0}
                canon = NewsEvent(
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
                    event_seq=ev.event_seq,
                    metadata=meta,
                )
                self._clusters.append(_ClusterState(canon, sh, {fam}, 0, [ev.event_id]))
                emitted.append(canon)
                stats["emitted"] += 1
            else:
                matched.member_ids.append(ev.event_id)
                is_new_outlet = fam not in matched.independent_outlets
                if is_new_outlet:
                    matched.independent_outlets.add(fam)
                    # Upgrade rumor authority from L1 -> L2 only when >=2 independent non-chatter outlets corroborate
                    new_auth = max(matched.canonical.resolved_authority_tier, ev.resolved_authority_tier)
                    if matched.canonical.resolved_authority_tier == 1 and len(matched.independent_outlets) >= 2 and fam != "chatter":
                        new_auth = 2
                    new_imp = min(1.0, matched.canonical.importance + 0.08)
                    upgraded = NewsEvent(
                        event_id=f"{matched.canonical.event_id}_corr{len(matched.independent_outlets)}",
                        timestamp=ev.timestamp,
                        source=f"{matched.canonical.source}+{ev.source}",
                        headline=matched.canonical.headline,
                        body=matched.canonical.body or ev.body,
                        symbols=tuple(dict.fromkeys((*matched.canonical.symbols, *ev.symbols))),
                        sectors=tuple(dict.fromkeys((*matched.canonical.sectors, *ev.sectors))),
                        category="news" if (matched.canonical.category == "rumor" and new_auth >= 2) else matched.canonical.category,
                        sentiment_hint=matched.canonical.sentiment_hint if matched.canonical.sentiment_hint is not None else ev.sentiment_hint,
                        importance=new_imp,
                        claim_key=matched.canonical.claim_key or ev.claim_key,
                        claim_value=matched.canonical.claim_value or ev.claim_value,
                        supersedes_event_id=matched.canonical.event_id if new_auth > matched.canonical.resolved_authority_tier else matched.canonical.supersedes_event_id,
                        revision_seq=matched.canonical.revision_seq + 1,
                        authority_tier=new_auth,
                        effective_from_ts=matched.canonical.effective_from_ts,
                        expires_at_ts=matched.canonical.expires_at_ts,
                        event_seq=ev.event_seq,
                        metadata={
                            **dict(matched.canonical.metadata),
                            "independent_source_count": len(matched.independent_outlets),
                            "syndication_echoes": matched.syndication_echoes,
                            "corroborated_by": sorted(matched.independent_outlets),
                        },
                    )
                    matched.canonical = upgraded
                    emitted.append(upgraded)
                    stats["emitted"] += 1
                    stats["corroborated_upgrades"] += 1
                else:
                    matched.syndication_echoes += 1
                    stats["collapsed_echoes"] += 1
        return emitted, stats


# ---------------------------------------------------------------------------
# 5. Bad-Tick Quote Sanity Filter & Feed Health Monitor
# ---------------------------------------------------------------------------


class QuoteSanityFilter:
    """Rejects corrupt prices (<=0, crossed bid/ask, uncorroborated flash spikes) before they hit OMS/signals."""

    def __init__(self, *, max_single_tick_jump_pct: float = 0.25) -> None:
        self.max_single_tick_jump_pct = float(max_single_tick_jump_pct)
        self._last_good_price: dict[str, float] = {}
        self.rejected_ticks: list[dict[str, Any]] = []

    def filter_quotes(self, quotes: Mapping[str, MarketQuote]) -> dict[str, MarketQuote]:
        clean: dict[str, MarketQuote] = {}
        for sym, q in quotes.items():
            reason = self._check(sym, q)
            if reason is not None:
                self.rejected_ticks.append({"ts": q.timestamp, "symbol": sym, "price": q.close, "reason": reason})
                continue
            self._last_good_price[sym] = q.mid
            clean[sym] = q
        return clean

    def _check(self, sym: str, q: MarketQuote) -> str | None:
        if q.close <= 0.0 or q.open <= 0.0 or q.high <= 0.0 or q.low <= 0.0:
            return "non_positive_price"
        if q.high < q.low:
            return "inverted_high_low"
        if q.bid is not None and q.ask is not None and q.bid > q.ask:
            return "crossed_bid_ask"
        prev = self._last_good_price.get(sym)
        if prev is not None and prev > 0.0:
            jump = abs(q.mid - prev) / prev
            if jump > self.max_single_tick_jump_pct:
                return f"uncorroborated_spike:{jump:.3f}>{self.max_single_tick_jump_pct:.3f}"
        return None


@dataclass
class FeedHealthRecord:
    feed_name: str
    last_ok_ts: float = 0.0
    last_error_ts: float = 0.0
    consecutive_errors: int = 0
    total_items: int = 0
    last_latency_ms: float = 0.0
    last_error: str = ""

    def next_backoff_seconds(self, *, base: float = 2.0, cap: float = 300.0) -> float:
        if self.consecutive_errors <= 0:
            return 0.0
        return float(min(cap, base * (2.0 ** (self.consecutive_errors - 1))))


class FeedHealthMonitor:
    """Tracks heartbeat freshness, error counts, latency, and exponential backoff per live feed."""

    def __init__(self, *, max_silent_seconds: float = 300.0) -> None:
        self.max_silent_seconds = float(max_silent_seconds)
        self.feeds: dict[str, FeedHealthRecord] = {}

    def record_success(self, name: str, *, now_ts: float, items: int, latency_ms: float = 0.0) -> None:
        rec = self.feeds.setdefault(name, FeedHealthRecord(name))
        rec.last_ok_ts = float(now_ts)
        rec.consecutive_errors = 0
        rec.total_items += int(items)
        rec.last_latency_ms = float(latency_ms)
        rec.last_error = ""

    def record_error(self, name: str, *, now_ts: float, error: str) -> float:
        rec = self.feeds.setdefault(name, FeedHealthRecord(name))
        rec.last_error_ts = float(now_ts)
        rec.consecutive_errors += 1
        rec.last_error = str(error)[:240]
        return rec.next_backoff_seconds()

    def degraded_feeds(self, *, now_ts: float) -> list[str]:
        out: list[str] = []
        for name, rec in sorted(self.feeds.items()):
            if rec.consecutive_errors >= 3 or (rec.last_ok_ts > 0.0 and (now_ts - rec.last_ok_ts) > self.max_silent_seconds):
                out.append(name)
        return out

    def summary(self, *, now_ts: float) -> dict[str, Any]:
        degraded = self.degraded_feeds(now_ts=now_ts)
        return {
            "healthy": len(degraded) == 0,
            "degraded_feeds": degraded,
            "feeds": {
                name: {
                    "last_ok_age_s": round(max(0.0, now_ts - r.last_ok_ts), 1) if r.last_ok_ts > 0 else None,
                    "consecutive_errors": r.consecutive_errors,
                    "total_items": r.total_items,
                    "last_latency_ms": round(r.last_latency_ms, 1),
                    "backoff_s": r.next_backoff_seconds(),
                }
                for name, r in sorted(self.feeds.items())
            },
        }


# ---------------------------------------------------------------------------
# 6. Scheduled Catalyst Calendar (FOMC, CPI, Earnings, OpEx Countdowns)
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ScheduledCatalyst:
    catalyst_id: str
    event_ts: float
    kind: str       # "earnings" | "fomc" | "cpi" | "nfp" | "opex" | "fda" | "dividend"
    title: str
    symbols: tuple[str, ...] = ()
    importance: float = 0.85


class CatalystCalendar:
    """Maintains scheduled binary events so the trader never holds blind short gamma into FOMC or earnings."""

    # Scheduled Federal Reserve FOMC announcement dates (18:00/19:00 UTC) for 2026-2027
    DEFAULT_FOMC_DATES: ClassVar[tuple[str, ...]] = (
        "2026-01-28", "2026-03-18", "2026-04-29", "2026-06-17",
        "2026-07-29", "2026-09-16", "2026-10-28", "2026-12-09",
        "2027-01-27", "2027-03-17", "2027-04-28", "2027-06-16",
        "2027-07-28", "2027-09-15", "2027-10-27", "2027-12-08",
    )

    def __init__(self, events: Sequence[ScheduledCatalyst] = ()) -> None:
        self._events: list[ScheduledCatalyst] = sorted(events, key=lambda e: e.event_ts)
        self._seen_ids: set[str] = {e.catalyst_id for e in self._events}

    def add(self, ev: ScheduledCatalyst) -> None:
        if ev.catalyst_id in self._seen_ids:
            return
        self._seen_ids.add(ev.catalyst_id)
        self._events.append(ev)
        self._events.sort(key=lambda e: e.event_ts)

    def populate_default_macro_and_opex(self, *, start_year: int = 2026, end_year: int = 2027) -> int:
        """Populate scheduled FOMC decision dates and 3rd-Friday monthly US Options Expirations (OpEx)."""
        added = 0
        for d_str in self.DEFAULT_FOMC_DATES:
            yr = int(d_str[:4])
            if start_year <= yr <= end_year:
                dt = datetime.fromisoformat(f"{d_str}T18:00:00+00:00")
                ev = ScheduledCatalyst(
                    catalyst_id=f"fomc_{d_str}",
                    event_ts=dt.timestamp(),
                    kind="fomc",
                    title=f"FOMC Policy Rate Decision ({d_str})",
                    symbols=("SPY", "QQQ", "TLT", "GLD"),
                    importance=0.95,
                )
                if ev.catalyst_id not in self._seen_ids:
                    self.add(ev)
                    added += 1
        # Monthly US equity Options Expiration = 3rd Friday of each month (20:00 UTC)
        for yr in range(start_year, end_year + 1):
            for mo in range(1, 13):
                first_day = date(yr, mo, 1)
                # Friday is weekday 4
                offset = (4 - first_day.weekday()) % 7
                third_friday = first_day + timedelta(days=offset + 14)
                dt = datetime(third_friday.year, third_friday.month, third_friday.day, 20, 0, tzinfo=UTC)
                ev = ScheduledCatalyst(
                    catalyst_id=f"opex_{third_friday.isoformat()}",
                    event_ts=dt.timestamp(),
                    kind="opex",
                    title=f"Monthly US Options Expiration ({third_friday.isoformat()})",
                    symbols=("SPY", "QQQ"),
                    importance=0.80,
                )
                if ev.catalyst_id not in self._seen_ids:
                    self.add(ev)
                    added += 1
        return added

    def upcoming(self, *, now_ts: float, horizon_hours: float = 48.0) -> list[dict[str, Any]]:
        cutoff = float(now_ts) + float(horizon_hours) * 3600.0
        out: list[dict[str, Any]] = []
        for ev in self._events:
            if float(now_ts) <= ev.event_ts <= cutoff:
                hrs = (ev.event_ts - float(now_ts)) / 3600.0
                out.append({
                    "catalyst_id": ev.catalyst_id,
                    "kind": ev.kind,
                    "title": ev.title,
                    "symbols": list(ev.symbols),
                    "in_hours": round(hrs, 2),
                    "importance": ev.importance,
                })
        return out

    def format_anchor_line(self, *, now_ts: float, horizon_hours: float = 48.0) -> str:
        items = self.upcoming(now_ts=now_ts, horizon_hours=horizon_hours)
        if not items:
            return "UPCOMING_CATALYSTS: none within 48h"
        parts = [
            f"{it['kind'].upper()}({','.join(it['symbols']) or 'MACRO'}) in {it['in_hours']:.1f}h"
            for it in items[:6]
        ]
        return "UPCOMING_CATALYSTS: " + " | ".join(parts)


# ---------------------------------------------------------------------------
# 7. Real Public/Vendor Live Feed Connectors & Unified LiveFeedOrchestrator
# ---------------------------------------------------------------------------


class PublicCryptoPerpClient:
    """Zero-key public crypto spot/perp market data + funding rate + L2 book imbalance + basis + open interest."""

    def __init__(self, *, base_url: str = "https://fapi.binance.com", timeout_s: float = 8.0) -> None:
        self.base_url = base_url.rstrip("/")
        self.timeout_s = float(timeout_s)
        self._prev_open_interest: dict[str, float] = {}
        self.latest_microstructure: dict[str, dict[str, float]] = {}

    def fetch_perp_quotes(self, symbols: Sequence[str] = ("BTCUSDT", "ETHUSDT")) -> dict[str, MarketQuote]:
        now = datetime.now(UTC).timestamp()
        out: dict[str, MarketQuote] = {}
        for raw_sym in symbols:
            sym = raw_sym.upper().replace("-PERP", "USDT")
            with urllib.request.urlopen(f"{self.base_url}/fapi/v1/premiumIndex?symbol={sym}", timeout=self.timeout_s) as resp:
                prem = json.loads(resp.read().decode("utf-8"))
            with urllib.request.urlopen(f"{self.base_url}/fapi/v1/ticker/bookTicker?symbol={sym}", timeout=self.timeout_s) as resp:
                book = json.loads(resp.read().decode("utf-8"))
            mark = float(prem.get("markPrice") or 0.0)
            if mark <= 0.0:
                continue
            index_px = float(prem.get("indexPrice") or mark)
            bid = float(book.get("bidPrice") or mark)
            ask = float(book.get("askPrice") or mark)
            bid_qty = float(book.get("bidQty") or 0.0)
            ask_qty = float(book.get("askQty") or 0.0)
            funding = float(prem.get("lastFundingRate") or 0.0)
            canon_sym = f"{sym[:-4]}-PERP" if sym.endswith("USDT") else sym

            # Microstructure: top-of-book imbalance, mark-index basis (bps), and open-interest delta (%)
            tot_q = bid_qty + ask_qty
            imbalance = ((bid_qty - ask_qty) / tot_q) if tot_q > 1e-12 else 0.0
            basis_bps = ((mark - index_px) / max(1e-9, index_px)) * 1e4
            oi_val = 0.0
            oi_delta_pct = 0.0
            try:
                with urllib.request.urlopen(f"{self.base_url}/fapi/v1/openInterest?symbol={sym}", timeout=min(4.0, self.timeout_s)) as resp:
                    oi_data = json.loads(resp.read().decode("utf-8"))
                oi_val = float(oi_data.get("openInterest") or 0.0)
                prev_oi = self._prev_open_interest.get(canon_sym)
                if prev_oi and prev_oi > 0.0 and oi_val > 0.0:
                    oi_delta_pct = ((oi_val - prev_oi) / prev_oi) * 100.0
                if oi_val > 0.0:
                    self._prev_open_interest[canon_sym] = oi_val
            except (OSError, ValueError):
                pass

            self.latest_microstructure[canon_sym] = {
                "timestamp": now,
                "book_imbalance": round(imbalance, 3),
                "basis_bps": round(basis_bps, 2),
                "open_interest": oi_val,
                "oi_change_pct": round(oi_delta_pct, 3),
                "funding_bps": round(funding * 1e4, 2),
            }
            out[canon_sym] = MarketQuote(
                symbol=canon_sym,
                timestamp=now,
                open=mark,
                high=max(mark, ask),
                low=min(mark, bid),
                close=mark,
                volume=max(1.0, bid_qty + ask_qty),
                bid=bid,
                ask=ask,
                daily_vol=0.035,
                funding_rate=funding,
            )
        return out

    def format_microstructure_line(self) -> str:
        """Compact summary of live crypto perp order-book imbalance, mark-index basis, and OI delta."""
        if not self.latest_microstructure:
            return ""
        parts: list[str] = []
        for sym, m in sorted(
            self.latest_microstructure.items(),
            key=lambda kv: abs(kv[1].get("book_imbalance", 0.0)) + 0.1 * abs(kv[1].get("basis_bps", 0.0)),
            reverse=True,
        )[:6]:
            oi_str = f",oi_d={m['oi_change_pct']:+.2f}%" if abs(m.get("oi_change_pct", 0.0)) >= 0.01 else ""
            parts.append(f"{sym}(imb={m['book_imbalance']:+.2f},basis={m['basis_bps']:+.1f}bps{oi_str})")
        return ("CRYPTO_MICROSTRUCTURE: " + " | ".join(parts)) if parts else ""


class AlpacaOptionsSnapshotClient:
    """Fetches live US equity/ETF option chain snapshots (IV + Greeks) from Alpaca Market Data v1beta1."""

    def __init__(
        self,
        *,
        api_key: str | None = None,
        api_secret: str | None = None,
        data_base: str = "https://data.alpaca.markets",
        timeout_s: float = 10.0,
        min_refresh_seconds: float = 900.0,
    ) -> None:
        self.api_key = api_key or os.environ.get("APCA_API_KEY_ID", "")
        self.api_secret = api_secret or os.environ.get("APCA_API_SECRET_KEY", "")
        self.data_base = data_base.rstrip("/")
        self.timeout_s = float(timeout_s)
        self.min_refresh_seconds = float(min_refresh_seconds)
        self._last_poll_ts: float = 0.0

    def configured(self) -> bool:
        return bool(self.api_key and self.api_secret)

    def fetch_option_snapshots(
        self,
        underlyings: Sequence[str],
        *,
        spot_by_symbol: Mapping[str, float] | None = None,
        force: bool = False,
    ) -> list[OptionChainQuote]:
        if not self.configured():
            return []
        now = datetime.now(UTC).timestamp()
        if not force and self._last_poll_ts > 0.0 and (now - self._last_poll_ts) < self.min_refresh_seconds:
            return []
        self._last_poll_ts = now
        out: list[OptionChainQuote] = []
        headers = {
            "APCA-API-KEY-ID": self.api_key,
            "APCA-API-SECRET-KEY": self.api_secret,
            "Accept": "application/json",
        }
        # Regex parsing standard OCC option symbols (e.g. NVDA260619C00130000)
        occ_re = re.compile(r"^([A-Z]{1,6})(\d{2})(\d{2})(\d{2})([CP])(\d{8})$")
        for sym in list(underlyings)[:6]:
            u = sym.strip().upper()
            if not u or u.endswith("-PERP") or ".C." in u:
                continue
            url = f"{self.data_base}/v1beta1/options/snapshots/{urllib.parse.quote(u)}?limit=40"
            try:
                req = urllib.request.Request(url, headers=headers)
                with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                    payload = json.loads(resp.read().decode("utf-8"))
            except (OSError, ValueError):
                continue
            snaps = payload.get("snapshots") if isinstance(payload, Mapping) else None
            if not isinstance(snaps, Mapping):
                continue
            spot = (spot_by_symbol or {}).get(u)
            for contract_sym, sdata in snaps.items():
                if not isinstance(sdata, Mapping):
                    continue
                m = occ_re.match(str(contract_sym).upper())
                if not m:
                    continue
                yy, mm, dd, cp, k_raw = int(m.group(2)), int(m.group(3)), int(m.group(4)), m.group(5), int(m.group(6))
                exp_ts = datetime(2000 + yy, mm, dd, 20, 0, tzinfo=UTC).timestamp()
                strike = k_raw / 1000.0
                lq = sdata.get("latestQuote") or {}
                lt = sdata.get("latestTrade") or {}
                gr = sdata.get("greeks") or {}
                bid = float(lq.get("bp") or 0.0)
                ask = float(lq.get("ap") or 0.0)
                last = float(lt.get("p") or (0.5 * (bid + ask) if bid > 0 and ask > 0 else 0.0))
                iv = sdata.get("impliedVolatility")
                out.append(
                    OptionChainQuote(
                        timestamp=now,
                        underlying=u,
                        contract_symbol=str(contract_sym).upper(),
                        expiry_ts=exp_ts,
                        strike=strike,
                        option_right="call" if cp == "C" else "put",
                        bid=bid,
                        ask=ask,
                        last=last,
                        implied_vol=None if iv is None else float(iv),
                        delta=None if gr.get("delta") is None else float(gr["delta"]),
                        gamma=None if gr.get("gamma") is None else float(gr["gamma"]),
                        theta=None if gr.get("theta") is None else float(gr["theta"]),
                        vega=None if gr.get("vega") is None else float(gr["vega"]),
                        underlying_spot=None if spot is None else float(spot),
                    )
                )
        return out


class FREDMacroClient:
    """Fetches Federal Reserve Economic Data (yields, HY credit spreads, CPI, unemployment) into macro NewsEvents."""

    DEFAULT_SERIES: ClassVar[dict[str, str]] = {
        "DGS10": "US 10Y Treasury Yield",
        "DGS2": "US 2Y Treasury Yield",
        "T10Y2Y": "US 10Y-2Y Yield Curve Spread",
        "BAMLH0A0HYM2": "US High-Yield Credit OAS",
        "VIXCLS": "CBOE VIX Close",
    }

    def __init__(self, *, api_key: str | None = None, timeout_s: float = 10.0) -> None:
        self.api_key = api_key or os.environ.get("FRED_API_KEY", "")
        self.timeout_s = float(timeout_s)

    def configured(self) -> bool:
        return bool(self.api_key)

    def fetch_latest_macro_events(self, series_map: Mapping[str, str] | None = None) -> list[NewsEvent]:
        if not self.configured():
            return []
        out: list[NewsEvent] = []
        now = datetime.now(UTC).timestamp()
        for sid, label in (series_map or self.DEFAULT_SERIES).items():
            url = (
                "https://api.stlouisfed.org/fred/series/observations?"
                + urllib.parse.urlencode({"series_id": sid, "api_key": self.api_key, "file_type": "json", "sort_order": "desc", "limit": 2})
            )
            with urllib.request.urlopen(url, timeout=self.timeout_s) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            obs = [o for o in (data.get("observations") or []) if o.get("value") not in (None, ".", "")]
            if not obs:
                continue
            latest = float(obs[0]["value"])
            prev = float(obs[1]["value"]) if len(obs) > 1 else latest
            delta = latest - prev
            out.append(
                NewsEvent(
                    event_id=f"fred_{sid}_{obs[0]['date']}",
                    timestamp=now,
                    source="fred_macro",
                    headline=f"FRED {label} ({sid}): {latest:.3f} (delta {delta:+.3f} vs prior {prev:.3f})",
                    symbols=("SPY", "TLT", "GLD"),
                    sectors=("macro_etf",),
                    category="macro",
                    importance=0.80,
                    claim_key=f"MACRO:{sid}",
                    claim_value=f"{latest:.3f}",
                    authority_tier=4,
                    effective_from_ts=now,
                    expires_at_ts=now + 86400.0 * 7.0,
                )
            )
        return out


class FinnhubNewsClient:
    """Real-time Finnhub market & company news REST client."""

    def __init__(self, *, api_key: str | None = None, timeout_s: float = 10.0) -> None:
        self.api_key = api_key or os.environ.get("FINNHUB_API_KEY", "")
        self.timeout_s = float(timeout_s)

    def configured(self) -> bool:
        return bool(self.api_key)

    def fetch_market_news(self, category: str = "general") -> list[NewsEvent]:
        if not self.configured():
            return []
        url = f"https://finnhub.io/api/v1/news?category={urllib.parse.quote(category)}&token={urllib.parse.quote(self.api_key)}"
        with urllib.request.urlopen(url, timeout=self.timeout_s) as resp:
            items = json.loads(resp.read().decode("utf-8"))
        events: list[NewsEvent] = []
        for it in items if isinstance(items, list) else []:
            ts = float(it.get("datetime") or 0.0)
            if ts <= 0.0:
                continue
            rel = str(it.get("related") or "")
            syms = tuple(s.strip().upper() for s in rel.split(",") if s.strip())
            events.append(
                NewsEvent(
                    event_id=f"finnhub_{it.get('id') or hashlib.sha256(str(it.get('headline', '')).encode()).hexdigest()[:12]}",
                    timestamp=ts,
                    source=f"finnhub:{it.get('source', 'wire')}",
                    headline=str(it.get("headline") or ""),
                    body=str(it.get("summary") or "")[:2000],
                    symbols=syms,
                    category="news",
                    importance=0.65,
                )
            )
        return events

    def fetch_earnings_calendar(
        self,
        symbols: Sequence[str],
        *,
        days_ahead: int = 10,
    ) -> list[ScheduledCatalyst]:
        """Fetch upcoming earnings announcement dates for the active equity universe."""
        if not self.configured():
            return []
        sym_set = {s.strip().upper() for s in symbols if s and not s.endswith("-PERP")}
        if not sym_set:
            return []
        today = datetime.now(UTC).date()
        end_d = today + timedelta(days=max(1, int(days_ahead)))
        url = (
            "https://finnhub.io/api/v1/calendar/earnings?"
            + urllib.parse.urlencode({"from": today.isoformat(), "to": end_d.isoformat(), "token": self.api_key})
        )
        with urllib.request.urlopen(url, timeout=self.timeout_s) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        out: list[ScheduledCatalyst] = []
        for it in (data.get("earningsCalendar") or []) if isinstance(data, Mapping) else []:
            sym = str(it.get("symbol") or "").strip().upper()
            d_str = str(it.get("date") or "").strip()
            if sym not in sym_set or not d_str:
                continue
            hour = str(it.get("hour") or "amc").lower()
            hh = 13 if hour == "bmo" else 21
            try:
                dt = datetime.fromisoformat(f"{d_str}T{hh:02d}:00:00+00:00")
            except ValueError:
                continue
            out.append(
                ScheduledCatalyst(
                    catalyst_id=f"earnings_{sym}_{d_str}",
                    event_ts=dt.timestamp(),
                    kind="earnings",
                    title=f"{sym} Earnings Release ({d_str} {hour.upper()})",
                    symbols=(sym,),
                    importance=0.92,
                )
            )
        return out


class MultiRSSFeedAggregator:
    """Polls multiple RSS/Atom feeds (SEC XBRL filings, Federal Reserve, financial wires) with stdlib XML parsing."""

    DEFAULT_USER_AGENT = "NatLangTradingResearch/1.0 research@natlang.ai"
    DEFAULT_FEEDS: ClassVar[dict[str, tuple[str, str]]] = {
        "fed_press": ("https://www.federalreserve.gov/feeds/press_monetary.xml", "macro"),
        "sec_xbrl": ("https://www.sec.gov/Archives/edgar/usgaap.rss.xml", "filing_xbrl"),
    }

    def __init__(
        self,
        feeds: Mapping[str, tuple[str, str]] | None = None,
        *,
        user_agent: str | None = None,
        timeout_s: float = 10.0,
    ) -> None:
        self.feeds = dict(feeds or self.DEFAULT_FEEDS)
        self.user_agent = user_agent or os.environ.get("SEC_EDGAR_USER_AGENT", self.DEFAULT_USER_AGENT)
        self.timeout_s = float(timeout_s)

    def poll_all(self, health: FeedHealthMonitor | None = None) -> list[NewsEvent]:
        all_events: list[NewsEvent] = []
        for name, (url, category) in self.feeds.items():
            t0 = time.monotonic()
            now_ts = datetime.now(UTC).timestamp()
            try:
                req = urllib.request.Request(url, headers={"User-Agent": self.user_agent})
                with urllib.request.urlopen(req, timeout=self.timeout_s) as resp:
                    xml_text = resp.read().decode("utf-8", errors="ignore")
                evs = parse_rss_or_atom_xml(xml_text, source=name, category=category)
                all_events.extend(evs)
                if health is not None:
                    health.record_success(name, now_ts=now_ts, items=len(evs), latency_ms=(time.monotonic() - t0) * 1000.0)
            except (OSError, ValueError) as exc:
                if health is not None:
                    health.record_error(name, now_ts=now_ts, error=str(exc))
        return all_events


class LiveFeedOrchestrator:
    """Unifies live market/news sources with sanitization, entity/spillover resolution, dedup, bad-tick filtering, and SQLite archival."""

    def __init__(
        self,
        *,
        benchmark_symbol: str = "SPY",
        archive_catalog: PointInTimeCatalog | None = None,
        entity_resolver: EntitySpilloverResolver | None = None,
        calendar: CatalystCalendar | None = None,
        quote_filter: QuoteSanityFilter | None = None,
        dedup_clusterer: NewsDeduplicationClusterer | None = None,
        health_monitor: FeedHealthMonitor | None = None,
    ) -> None:
        self.benchmark_symbol = benchmark_symbol
        self.archive_catalog = archive_catalog
        self.entity_resolver = entity_resolver or EntitySpilloverResolver()
        if calendar is not None:
            self.calendar = calendar
        else:
            self.calendar = CatalystCalendar()
            self.calendar.populate_default_macro_and_opex()
        self.quote_filter = quote_filter or QuoteSanityFilter()
        self.dedup = dedup_clusterer or NewsDeduplicationClusterer()
        self.health = health_monitor or FeedHealthMonitor()
        self.security_alerts: list[dict[str, Any]] = []
        self._quote_sources: list[tuple[str, Callable[[], Mapping[str, MarketQuote]]]] = []
        self._news_sources: list[tuple[str, Callable[[], Sequence[NewsEvent]]]] = []
        self._option_sources: list[tuple[str, Callable[[Mapping[str, MarketQuote]], Sequence[OptionChainQuote]]]] = []
        self._calendar_sources: list[tuple[str, Callable[[], Sequence[ScheduledCatalyst]]]] = []
        self._microstructure_fns: list[Callable[[], str]] = []
        self._last_calendar_refresh_ts: float = 0.0
        self._step_counter = 0

    def register_quote_source(self, name: str, fn: Callable[[], Mapping[str, MarketQuote]]) -> None:
        self._quote_sources.append((name, fn))

    def register_news_source(self, name: str, fn: Callable[[], Sequence[NewsEvent]]) -> None:
        self._news_sources.append((name, fn))

    def register_option_source(
        self,
        name: str,
        fn: Callable[[Mapping[str, MarketQuote]], Sequence[OptionChainQuote]],
    ) -> None:
        self._option_sources.append((name, fn))

    def register_calendar_source(
        self,
        name: str,
        fn: Callable[[], Sequence[ScheduledCatalyst]],
    ) -> None:
        self._calendar_sources.append((name, fn))

    def register_microstructure_formatter(self, fn: Callable[[], str]) -> None:
        self._microstructure_fns.append(fn)

    def format_microstructure_summary(self) -> str:
        lines = [fn().strip() for fn in self._microstructure_fns if callable(fn)]
        return "\n".join(x for x in lines if x)

    def sanitize_and_enrich_events(self, raw_events: Sequence[NewsEvent]) -> tuple[list[NewsEvent], dict[str, int]]:
        """Sanitize untrusted text against prompt injection, resolve entities/SEC items, and deduplicate/corroborate."""
        enriched: list[NewsEvent] = []
        for ev in raw_events:
            h_san = sanitize_untrusted_news_text(ev.headline, max_chars=400)
            b_san = sanitize_untrusted_news_text(ev.body, max_chars=2000)
            if h_san.flagged or b_san.flagged:
                self.security_alerts.append({
                    "ts": ev.timestamp,
                    "event_id": ev.event_id,
                    "source": ev.source,
                    "patterns": list(dict.fromkeys((*h_san.matched_patterns, *b_san.matched_patterns))),
                })
            clean_ev = NewsEvent(
                event_id=ev.event_id,
                timestamp=ev.timestamp,
                source=ev.source,
                headline=h_san.text,
                body=b_san.text,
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
                event_seq=ev.event_seq,
                metadata={**dict(ev.metadata), **({"sanitized_injection": True} if (h_san.flagged or b_san.flagged) else {})},
            )
            if clean_ev.source.startswith("sec") or clean_ev.category.startswith("filing"):
                clean_ev = enrich_sec_edgar_event(clean_ev, self.entity_resolver)
            else:
                ent = self.entity_resolver.resolve(f"{clean_ev.headline} {clean_ev.body}", existing_symbols=clean_ev.symbols)
                if ent["symbols"] or ent["sectors"] or ent["spillover_symbols"]:
                    meta = dict(clean_ev.metadata)
                    if ent["spillover_symbols"]:
                        meta["spillover_symbols"] = list(ent["spillover_symbols"])
                    clean_ev = NewsEvent(
                        event_id=clean_ev.event_id,
                        timestamp=clean_ev.timestamp,
                        source=clean_ev.source,
                        headline=clean_ev.headline,
                        body=clean_ev.body,
                        symbols=ent["symbols"] or clean_ev.symbols,
                        sectors=ent["sectors"] or clean_ev.sectors,
                        category=clean_ev.category,
                        sentiment_hint=clean_ev.sentiment_hint,
                        importance=clean_ev.importance,
                        claim_key=clean_ev.claim_key,
                        claim_value=clean_ev.claim_value,
                        supersedes_event_id=clean_ev.supersedes_event_id,
                        revision_seq=clean_ev.revision_seq,
                        authority_tier=clean_ev.authority_tier,
                        effective_from_ts=clean_ev.effective_from_ts,
                        expires_at_ts=clean_ev.expires_at_ts,
                        event_seq=clean_ev.event_seq,
                        metadata=meta,
                    )
            enriched.append(clean_ev)
        return self.dedup.ingest(enriched)

    def poll_frame(self, *, now_ts: float | None = None, regime_label: str = "live") -> tuple[ReplayFrame, dict[str, Any]]:
        """Poll all registered live sources, filter bad ticks, sanitize/dedup news, and archive verbatim to SQLite."""
        wall = datetime.now(UTC).timestamp() if now_ts is None else float(now_ts)
        raw_quotes: dict[str, MarketQuote] = {}
        raw_news: list[NewsEvent] = []

        for name, fn in self._quote_sources:
            t0 = time.monotonic()
            try:
                got = fn()
                raw_quotes.update(got)
                self.health.record_success(name, now_ts=wall, items=len(got), latency_ms=(time.monotonic() - t0) * 1000.0)
            except (OSError, ValueError, RuntimeError) as exc:
                self.health.record_error(name, now_ts=wall, error=str(exc))

        for name, fn in self._news_sources:
            t0 = time.monotonic()
            try:
                got_evs = list(fn())
                raw_news.extend(got_evs)
                self.health.record_success(name, now_ts=wall, items=len(got_evs), latency_ms=(time.monotonic() - t0) * 1000.0)
            except (OSError, ValueError, RuntimeError) as exc:
                self.health.record_error(name, now_ts=wall, error=str(exc))

        clean_quotes = self.quote_filter.filter_quotes(raw_quotes)
        clean_news, dedup_stats = self.sanitize_and_enrich_events(raw_news)
        frame_ts = max((q.timestamp for q in clean_quotes.values()), default=wall)

        # Permanently archive live point-in-time observations for future replay & SFT/RL training!
        option_quotes_ingested = 0
        if self._option_sources and clean_quotes:
            for name, fn in self._option_sources:
                t0 = time.monotonic()
                try:
                    opt_rows = list(fn(clean_quotes))
                    if opt_rows and self.archive_catalog is not None:
                        option_quotes_ingested += self.archive_catalog.ingest_option_chains(opt_rows)
                    self.health.record_success(name, now_ts=wall, items=len(opt_rows), latency_ms=(time.monotonic() - t0) * 1000.0)
                except (OSError, ValueError, RuntimeError) as exc:
                    self.health.record_error(name, now_ts=wall, error=str(exc))

        # Refresh earnings/event calendar at most once every 6 hours
        if self._calendar_sources and (wall - self._last_calendar_refresh_ts) >= 21600.0:
            self._last_calendar_refresh_ts = wall
            for name, fn in self._calendar_sources:
                t0 = time.monotonic()
                try:
                    cal_evs = list(fn())
                    for cev in cal_evs:
                        self.calendar.add(cev)
                    self.health.record_success(name, now_ts=wall, items=len(cal_evs), latency_ms=(time.monotonic() - t0) * 1000.0)
                except (OSError, ValueError, RuntimeError) as exc:
                    self.health.record_error(name, now_ts=wall, error=str(exc))

        if self.archive_catalog is not None:
            if clean_quotes:
                self.archive_catalog.ingest_quotes(list(clean_quotes.values()))
            if clean_news:
                self.archive_catalog.ingest_news(clean_news)

        frame = ReplayFrame(
            step_index=self._step_counter,
            timestamp=frame_ts,
            quotes=clean_quotes,
            new_events=tuple(clean_news),
            benchmark_symbol=self.benchmark_symbol,
            regime_label=regime_label,
        )
        self._step_counter += 1
        diagnostics = {
            "quotes_accepted": len(clean_quotes),
            "quotes_rejected": len(raw_quotes) - len(clean_quotes),
            "option_quotes_ingested": option_quotes_ingested,
            "dedup_stats": dedup_stats,
            "security_alerts_total": len(self.security_alerts),
            "feed_health": self.health.summary(now_ts=frame_ts),
            "upcoming_catalysts": self.calendar.upcoming(now_ts=frame_ts),
            "microstructure_summary": self.format_microstructure_summary(),
        }
        return frame, diagnostics
