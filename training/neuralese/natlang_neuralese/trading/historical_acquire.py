"""Real Multi-Source Historical Data Acquisition & Licensing Pipeline into ``PointInTimeCatalog``.

Acquires genuine historical market microstructure, options chains, corporate actions, and point-in-time
news/filings from both open institutional archives (zero API key needed) and licensed commercial vendors:
  1. **Multi-Year Market Bars & Corporate Actions**:
     - Free / Open: **Stooq** daily/multi-year OHLCV, **Yahoo Finance** (`yfinance`) OHLCV + splits + dividends.
     - Licensed / Survivorship-Free: **Databento** (`databento` SDK — XNAS/XNYS/GLBX/OPRA),
       **Polygon / Massive** (including delisted tickers), **Tiingo**, and **Interactive Brokers** (`ib_async`).
  2. **Point-in-Time Options Chains**:
     - **Databento OPRA** (`opra.pillar`), **Polygon** options snapshots, and **Yahoo Finance** live/current
       chain snapshots with computed Black-Scholes Greeks when missing.
  3. **Real Historical News, SEC Filings & Global Macro**:
     - **SEC EDGAR Bulk Submissions API** (`https://data.sec.gov/submissions/CIK{cik}.json`): real multi-year
       8-K (with exact Item codes), 10-Q, 10-K, Form 4, and SC 13D/13G filings stamped to exact acceptance time.
     - **GDELT v2 15-Minute Global Events/Tone Archives** (`data.gdeltproject.org/gdeltv2/`): real global macro
       and geopolitical tone streams parsed straight from compressed TSV ZIP bundles.
     - **FNSPID (Financial News & Stock Price Integration Dataset)**: bounded streaming download from Hugging
       Face (`Zihan1004/FNSPID`) or local CSV/Parquet ingestion.
"""
from __future__ import annotations

import csv
import io
import json
import math
import os
import re
import time
import urllib.parse
import urllib.request
import zipfile
from collections.abc import Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

from .catalog import OptionChainQuote, PointInTimeCatalog
from .execution import MarketQuote
from .feeds import AUTHORITY_RANK_BY_CATEGORY, NewsEvent, load_fnspid_news_csv
from .instruments import OptionRight, black_scholes_greeks, implied_volatility
from .live_feeds import (
    DEFAULT_ENTITY_GRAPH,
    EntitySpilloverResolver,
    enrich_sec_edgar_event,
)
from .production_oms import CorporateAction

DEFAULT_SEC_USER_AGENT = os.environ.get("SEC_EDGAR_USER_AGENT", "NatLangTradingResearch/1.0 research@natlang.ai")
DEFAULT_UNIVERSE_SYMBOLS: tuple[str, ...] = (
    "SPY", "QQQ", "TLT", "GLD", "NVDA", "MSFT", "AAPL", "AMD", "JPM", "GS", "XOM", "LLY",
)


def _date_to_ts(raw: str) -> float:
    s = str(raw or "").strip()
    if not s:
        return 0.0
    if "T" in s:
        try:
            iso = s[:-1] + "+00:00" if s.endswith("Z") else s
            dt = datetime.fromisoformat(iso)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=UTC)
            return dt.timestamp()
        except ValueError:
            pass
    for fmt in ("%Y-%m-%d", "%Y%m%d%H%M%S", "%Y%m%d"):
        try:
            return datetime.strptime(s[: len(fmt.replace("%Y", "YYYY").replace("%m", "MM").replace("%d", "DD").replace("%H", "HH").replace("%M", "MM").replace("%S", "SS"))], fmt).replace(tzinfo=UTC).timestamp()
        except ValueError:
            continue
    return 0.0


def _next_month_ym(year: int, month: int) -> tuple[int, int]:
    return (year + 1, 1) if month == 12 else (year, month + 1)


_FRED_EVENT_ID_RE = re.compile(r"^fred_([A-Za-z0-9_]+)_(\d{4}-\d{2}-\d{2})$")


def compute_fred_publication_ts(
    series_id: str,
    obs_date_str: str,
    *,
    realtime_start: str | None = None,
) -> float:
    """Compute a strictly conservative point-in-time publication UTC timestamp for a FRED observation.

    Eliminates FRED look-ahead bias where monthly series are dated on the 1st of the reference month
    and daily EOD market/yield/credit series were previously stamped before US market open.

    - Monthly releases:
        - ``UNRATE``, ``PAYEMS``: 10th of ``month + 1`` at 13:30 UTC (strictly after 1st Friday release).
        - ``CPIAUCSL``: 18th of ``month + 1`` at 13:30 UTC (covers 10th–16th CPI release window).
        - ``INDPRO``: 20th of ``month + 1`` at 14:15 UTC.
        - ``UMCSENT``: 28th of reference month at 15:00 UTC (final Michigan release).
    - Weekly series:
        - ``ICSA``: ``obs_date + 5 days`` at 13:30 UTC (Thursday release after reference Saturday).
    - Daily EOD market/yield/credit series (``DGS10``, ``DGS2``, ``DGS30``, ``T10Y2Y``, ``T10YIE``,
      ``BAMLH0A0HYM2``, ``BAMLC0A0CM``, ``VIXCLS``, ``DTWEXBGS``, ``DFF``, and default):
        - ``obs_date`` at 22:00 UTC (strictly after US market close).
    - When ALFRED ``realtime_start`` is provided, returns ``max(conservative_ts, realtime_start_ts)``.
    """
    date_part = str(obs_date_str or "").strip()[:10]
    try:
        obs_dt = datetime.strptime(date_part, "%Y-%m-%d").replace(tzinfo=UTC)
    except ValueError:
        return 0.0

    sid = str(series_id or "").strip().upper()
    if sid in ("UNRATE", "PAYEMS"):
        y, m = _next_month_ym(obs_dt.year, obs_dt.month)
        release_tod_s = 13.5 * 3600.0
        conservative_ts = datetime(y, m, 10, 13, 30, tzinfo=UTC).timestamp()
    elif sid == "CPIAUCSL":
        y, m = _next_month_ym(obs_dt.year, obs_dt.month)
        release_tod_s = 13.5 * 3600.0
        conservative_ts = datetime(y, m, 18, 13, 30, tzinfo=UTC).timestamp()
    elif sid == "INDPRO":
        y, m = _next_month_ym(obs_dt.year, obs_dt.month)
        release_tod_s = 14.25 * 3600.0
        conservative_ts = datetime(y, m, 20, 14, 15, tzinfo=UTC).timestamp()
    elif sid == "UMCSENT":
        release_tod_s = 15.0 * 3600.0
        conservative_ts = datetime(obs_dt.year, obs_dt.month, 28, 15, 0, tzinfo=UTC).timestamp()
    elif sid == "ICSA":
        release_tod_s = 13.5 * 3600.0
        conservative_ts = (datetime(obs_dt.year, obs_dt.month, obs_dt.day, 13, 30, tzinfo=UTC) + timedelta(days=5)).timestamp()
    else:
        # Daily EOD market/yield/credit series (DGS10, DGS2, DGS30, T10Y2Y, T10YIE,
        # BAMLH0A0HYM2, BAMLC0A0CM, VIXCLS, DTWEXBGS, DFF, etc.): after US market close
        release_tod_s = 22.0 * 3600.0
        conservative_ts = datetime(obs_dt.year, obs_dt.month, obs_dt.day, 22, 0, tzinfo=UTC).timestamp()

    rt_raw = str(realtime_start or "").strip()
    if rt_raw:
        rt_ts = _date_to_ts(rt_raw)
        if rt_ts > 0.0:
            if "T" not in rt_raw:
                rt_ts += release_tod_s
            return max(conservative_ts, rt_ts)
    return conservative_ts


# ---------------------------------------------------------------------------
# 1. Real Multi-Year Equity / ETF Bars & Corporate Actions
# ---------------------------------------------------------------------------


def acquire_stooq_bars(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str],
    *,
    start_date: str = "2020-01-01",
    end_date: str | None = None,
    timeout_s: float = 15.0,
) -> dict[str, Any]:
    """Download real multi-year daily OHLCV bars from Stooq (free, zero API key) into ``PointInTimeCatalog``."""
    start_ts = _date_to_ts(start_date)
    end_ts = _date_to_ts(end_date) if end_date else datetime.now(UTC).timestamp()
    total_bars = 0
    per_symbol: dict[str, int] = {}
    errors: dict[str, str] = {}

    for sym in symbols:
        stooq_sym = f"{sym.lower().replace('.', '-')}.us"
        url = f"https://stooq.com/q/d/l/?s={urllib.parse.quote(stooq_sym)}&i=d"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": DEFAULT_SEC_USER_AGENT})
            with urllib.request.urlopen(req, timeout=timeout_s) as resp:
                text = resp.read().decode("utf-8", errors="ignore")
            quotes: list[MarketQuote] = []
            reader = csv.DictReader(io.StringIO(text))
            for row in reader:
                ts = _date_to_ts(row.get("Date") or "")
                if ts <= 0.0 or ts < start_ts or ts > end_ts:
                    continue
                # Stamp daily close at 21:00 UTC (US 16:00 ET close)
                bar_ts = ts + 21.0 * 3600.0
                close = float(row.get("Close") or 0.0)
                if close <= 0.0:
                    continue
                quotes.append(
                    MarketQuote(
                        symbol=sym.upper(),
                        timestamp=bar_ts,
                        open=float(row.get("Open") or close),
                        high=float(row.get("High") or close),
                        low=float(row.get("Low") or close),
                        close=close,
                        volume=max(1.0, float(row.get("Volume") or 100_000.0)),
                    )
                )
            if quotes:
                catalog.ingest_quotes(quotes)
                catalog.register_symbol_lifecycle(sym.upper(), listed_ts=quotes[0].timestamp)
                per_symbol[sym.upper()] = len(quotes)
                total_bars += len(quotes)
        except (OSError, ValueError) as exc:
            errors[sym.upper()] = str(exc)

    lo, hi = catalog.time_bounds()
    if total_bars > 0:
        catalog.record_provenance(
            record_id=f"stooq_daily_{int(time.time())}",
            source="stooq.com",
            license_tier="public_research",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=total_bars,
            min_ts=lo,
            max_ts=hi,
            details={"symbols": per_symbol},
        )
    return {"source": "stooq", "total_bars": total_bars, "per_symbol": per_symbol, "errors": errors}


def acquire_yfinance_bars_and_actions(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str],
    *,
    period: str = "5y",
    interval: str = "1d",
) -> dict[str, Any]:
    """Download real OHLCV bars plus real splits & dividends via ``yfinance`` into ``PointInTimeCatalog``."""
    import yfinance as yf  # optional dependency installed in .venv-trading

    total_bars = 0
    total_cas = 0
    per_symbol: dict[str, int] = {}
    errors: dict[str, str] = {}

    for sym in symbols:
        try:
            ticker = yf.Ticker(sym)
            hist = ticker.history(period=period, interval=interval, auto_adjust=False, actions=True)
            quotes: list[MarketQuote] = []
            cas: list[CorporateAction] = []
            for dt_idx, row in hist.iterrows():
                ts = float(dt_idx.timestamp())
                close = float(row.get("Close", 0.0) or 0.0)
                if close <= 0.0:
                    continue
                quotes.append(
                    MarketQuote(
                        symbol=sym.upper(),
                        timestamp=ts,
                        open=float(row.get("Open", close) or close),
                        high=float(row.get("High", close) or close),
                        low=float(row.get("Low", close) or close),
                        close=close,
                        volume=max(1.0, float(row.get("Volume", 100_000.0) or 100_000.0)),
                    )
                )
                div = float(row.get("Dividends", 0.0) or 0.0)
                if div > 0.0:
                    cas.append(CorporateAction(f"yf_div_{sym}_{int(ts)}", sym.upper(), ts, "dividend", cash_per_share=div))
                spl = float(row.get("Stock Splits", 0.0) or 0.0)
                if spl > 0.0 and abs(spl - 1.0) > 1e-6:
                    cas.append(CorporateAction(f"yf_spl_{sym}_{int(ts)}", sym.upper(), ts, "split", ratio=spl))
            if quotes:
                catalog.ingest_quotes(quotes)
                catalog.register_symbol_lifecycle(sym.upper(), listed_ts=quotes[0].timestamp)
                per_symbol[sym.upper()] = len(quotes)
                total_bars += len(quotes)
            if cas:
                catalog.ingest_corporate_actions(cas)
                total_cas += len(cas)
        except (OSError, ValueError, RuntimeError, KeyError) as exc:
            errors[sym.upper()] = str(exc)

    if total_bars > 0:
        lo, hi = catalog.time_bounds()
        catalog.record_provenance(
            record_id=f"yfinance_{interval}_{int(time.time())}",
            source="yfinance",
            license_tier="public_research",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=total_bars,
            min_ts=lo,
            max_ts=hi,
            details={"symbols": per_symbol, "corporate_actions": total_cas},
        )
    return {"source": "yfinance", "total_bars": total_bars, "corporate_actions": total_cas, "per_symbol": per_symbol, "errors": errors}


def acquire_yfinance_option_chains(
    catalog: PointInTimeCatalog,
    underlyings: Sequence[str],
    *,
    max_expiries_per_symbol: int = 3,
    rate: float = 0.045,
) -> dict[str, Any]:
    """Capture real option chain snapshots (strikes, expiries, bid/ask, IV, Greeks, volume, OI) via ``yfinance``."""
    import yfinance as yf

    now_ts = datetime.now(UTC).timestamp()
    total_quotes = 0
    per_symbol: dict[str, int] = {}
    errors: dict[str, str] = {}

    for sym in underlyings:
        try:
            tk = yf.Ticker(sym)
            expiries = list(tk.options or ())[:max_expiries_per_symbol]
            info_hist = tk.history(period="5d")
            spot = float(info_hist["Close"].iloc[-1]) if len(info_hist) > 0 else 0.0
            if spot <= 0.0 or not expiries:
                continue
            batch: list[OptionChainQuote] = []
            for exp_str in expiries:
                exp_ts = _date_to_ts(exp_str) + 21.0 * 3600.0
                t_yrs = max(1e-5, (exp_ts - now_ts) / (365.25 * 86400.0))
                chain = tk.option_chain(exp_str)
                for right_name, df in (("call", chain.calls), ("put", chain.puts)):
                    opt_right = OptionRight.CALL if right_name == "call" else OptionRight.PUT
                    for _, r in df.iterrows():
                        strike = float(r.get("strike", 0.0) or 0.0)
                        if strike <= 0.0:
                            continue
                        bid = max(0.0, float(r.get("bid", 0.0) or 0.0))
                        ask = max(0.0, float(r.get("ask", 0.0) or 0.0))
                        last = max(0.0, float(r.get("lastPrice", 0.0) or 0.0))
                        iv_raw = float(r.get("impliedVolatility", 0.0) or 0.0)
                        iv = iv_raw if 0.01 <= iv_raw <= 5.0 else None
                        g = black_scholes_greeks(spot, strike, t_yrs, rate, iv or 0.25, opt_right)
                        vol_v = float(r.get("volume", 0.0) or 0.0)
                        oi_v = float(r.get("openInterest", 0.0) or 0.0)
                        batch.append(
                            OptionChainQuote(
                                timestamp=now_ts,
                                underlying=sym.upper(),
                                contract_symbol=str(r.get("contractSymbol") or f"{sym}_{exp_str}_{right_name}_{strike:g}"),
                                expiry_ts=exp_ts,
                                strike=strike,
                                option_right=right_name,
                                bid=bid,
                                ask=ask,
                                last=last,
                                implied_vol=iv,
                                delta=g.delta,
                                gamma=g.gamma,
                                theta=g.theta,
                                vega=g.vega,
                                volume=0.0 if math.isnan(vol_v) else vol_v,
                                open_interest=0.0 if math.isnan(oi_v) else oi_v,
                                underlying_spot=spot,
                            )
                        )
            if batch:
                catalog.ingest_option_chains(batch)
                per_symbol[sym.upper()] = len(batch)
                total_quotes += len(batch)
        except (OSError, ValueError, RuntimeError, KeyError) as exc:
            errors[sym.upper()] = str(exc)

    if total_quotes > 0:
        catalog.record_provenance(
            record_id=f"yfinance_options_{int(now_ts)}",
            source="yfinance_options",
            license_tier="public_research",
            ingested_ts=now_ts,
            row_count=total_quotes,
            min_ts=now_ts,
            max_ts=now_ts,
            details={"underlyings": per_symbol},
        )
    return {"source": "yfinance_options", "total_option_quotes": total_quotes, "per_symbol": per_symbol, "errors": errors}


# ---------------------------------------------------------------------------
# 2. Commercial / Licensed Vendor Acquirers (Databento, Polygon/Massive, Tiingo)
# ---------------------------------------------------------------------------


def estimate_databento_cost(
    *,
    dataset: str,
    schema: str,
    symbols: Sequence[str],
    start: str,
    end: str,
    stype_in: str = "raw_symbol",
    api_key: str | None = None,
) -> float:
    """Return exact USD cost quote from Databento Metadata API before spending any credits."""
    import databento as db

    key = api_key or os.environ.get("DATABENTO_API_KEY", "")
    if not key:
        raise RuntimeError("DATABENTO_API_KEY not configured")
    client = db.Historical(key)
    return float(
        client.metadata.get_cost(
            dataset=dataset,
            schema=schema,
            symbols=list(symbols),
            stype_in=stype_in,
            start=start,
            end=end,
        )
    )


def acquire_databento_bars(
    catalog: PointInTimeCatalog,
    *,
    dataset: str = "EQUS.MINI",
    schema: str = "ohlcv-1h",
    symbols: Sequence[str] = DEFAULT_UNIVERSE_SYMBOLS,
    start: str = "2026-10-01",
    end: str = "2026-12-30",
    stype_in: str = "raw_symbol",
    max_cost_usd: float = 2.0,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire cost-guarded survivorship-bias-free bars or continuous futures from Databento (`DATABENTO_API_KEY`)."""
    import databento as db

    key = api_key or os.environ.get("DATABENTO_API_KEY", "")
    if not key:
        raise RuntimeError("DATABENTO_API_KEY not configured")
    client = db.Historical(key)
    est_cost = float(
        client.metadata.get_cost(
            dataset=dataset,
            schema=schema,
            symbols=list(symbols),
            stype_in=stype_in,
            start=start,
            end=end,
        )
    )
    if est_cost > float(max_cost_usd):
        raise RuntimeError(
            f"Databento pull refused by max_cost_usd guard: estimated ${est_cost:.4f} > cap ${max_cost_usd:.4f} "
            f"(dataset={dataset}, schema={schema}, symbols={len(symbols)}, {start}..{end})."
        )
    data = client.timeseries.get_range(
        dataset=dataset,
        schema=schema,
        symbols=list(symbols),
        stype_in=stype_in,
        start=start,
        end=end,
    )
    df = data.to_df()
    quotes: list[MarketQuote] = []
    for ts_idx, row in df.iterrows():
        sym = str(row.get("symbol") or "").upper()
        close = float(row.get("close", 0.0) or 0.0)
        if not sym or close <= 0.0:
            continue
        quotes.append(
            MarketQuote(
                symbol=sym,
                timestamp=float(ts_idx.timestamp()),
                open=float(row.get("open", close) or close),
                high=float(row.get("high", close) or close),
                low=float(row.get("low", close) or close),
                close=close,
                volume=max(1.0, float(row.get("volume", 1.0) or 1.0)),
            )
        )
    count = catalog.ingest_quotes(quotes)
    catalog.record_provenance(
        record_id=f"databento_{dataset}_{schema}_{int(time.time())}",
        source=f"databento:{dataset}",
        license_tier="commercial_databento",
        ingested_ts=datetime.now(UTC).timestamp(),
        row_count=count,
        details={"schema": schema, "stype_in": stype_in, "start": start, "end": end, "estimated_cost_usd": round(est_cost, 6)},
    )
    return {"source": f"databento:{dataset}", "bars_ingested": count, "estimated_cost_usd": round(est_cost, 6)}


def acquire_databento_opra_options(
    catalog: PointInTimeCatalog,
    *,
    underlying: str,
    spot_price: float,
    start: str,
    end: str,
    schema: str = "ohlcv-1d",
    moneyness_band: float = 0.08,
    min_dte_days: int = 5,
    max_dte_days: int = 60,
    max_contracts: int = 40,
    max_cost_usd: float = 1.0,
    risk_free_rate: float = 0.045,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Cost-efficient point-in-time OPRA options importer: filters ATM/near-ATM contracts via `definition` first."""
    import databento as db

    key = api_key or os.environ.get("DATABENTO_API_KEY", "")
    if not key:
        raise RuntimeError("DATABENTO_API_KEY not configured")
    client = db.Historical(key)
    und = underlying.upper().strip()
    parent_sym = f"{und}.OPT"

    def_end = (datetime.fromisoformat(start) + timedelta(days=1)).strftime("%Y-%m-%d")
    def_cost = float(
        client.metadata.get_cost(
            dataset="OPRA.PILLAR",
            schema="definition",
            symbols=[parent_sym],
            stype_in="parent",
            start=start,
            end=def_end,
        )
    )
    if def_cost > float(max_cost_usd):
        raise RuntimeError(f"OPRA definition cost ${def_cost:.4f} exceeds max_cost_usd=${max_cost_usd:.4f}")
    def_df = client.timeseries.get_range(
        dataset="OPRA.PILLAR",
        schema="definition",
        symbols=[parent_sym],
        stype_in="parent",
        start=start,
        end=def_end,
    ).to_df()

    start_ts = _date_to_ts(start)
    selected_meta: dict[str, tuple[float, float, str]] = {}
    scored_contracts: list[tuple[float, str, float, float, str]] = []
    for _, row in def_df.iterrows():
        raw_sym = str(row.get("raw_symbol") or row.get("symbol") or "").strip()
        ic = str(row.get("instrument_class") or "").upper()
        if not raw_sym or ic not in ("C", "P"):
            continue
        strike = float(row.get("strike_price") or 0.0)
        exp_raw = row.get("expiration")
        if strike <= 0.0 or exp_raw is None:
            continue
        try:
            exp_ts = float(exp_raw.timestamp()) if hasattr(exp_raw, "timestamp") else _date_to_ts(str(exp_raw))
        except (TypeError, ValueError):
            continue
        dte_days = (exp_ts - start_ts) / 86400.0
        if not (min_dte_days <= dte_days <= max_dte_days):
            continue
        moneyness = abs(strike - spot_price) / max(1e-6, spot_price)
        if moneyness > moneyness_band:
            continue
        right = "call" if ic == "C" else "put"
        scored_contracts.append((moneyness + 0.0005 * abs(dte_days - 30.0), raw_sym, strike, exp_ts, right))

    scored_contracts.sort(key=lambda t: t[0])
    for _, raw_sym, strike, exp_ts, right in scored_contracts[: max(1, int(max_contracts))]:
        selected_meta[raw_sym] = (strike, exp_ts, right)

    if not selected_meta:
        return {
            "source": "databento:OPRA.PILLAR",
            "underlying": und,
            "contracts_selected": 0,
            "option_quotes_ingested": 0,
            "estimated_cost_usd": round(def_cost, 6),
        }

    bar_cost = float(
        client.metadata.get_cost(
            dataset="OPRA.PILLAR",
            schema=schema,
            symbols=list(selected_meta.keys()),
            stype_in="raw_symbol",
            start=start,
            end=end,
        )
    )
    total_cost = def_cost + bar_cost
    if total_cost > float(max_cost_usd):
        raise RuntimeError(
            f"OPRA pull refused by max_cost_usd guard: estimated ${total_cost:.4f} > cap ${max_cost_usd:.4f}"
        )

    bar_df = client.timeseries.get_range(
        dataset="OPRA.PILLAR",
        schema=schema,
        symbols=list(selected_meta.keys()),
        stype_in="raw_symbol",
        start=start,
        end=end,
    ).to_df()

    out_quotes: list[OptionChainQuote] = []
    for ts_idx, row in bar_df.iterrows():
        raw_sym = str(row.get("symbol") or "").strip()
        if raw_sym not in selected_meta:
            continue
        strike, exp_ts, right_str = selected_meta[raw_sym]
        close = float(row.get("close") or 0.0)
        if close <= 0.0:
            continue
        ts = float(ts_idx.timestamp())
        t_years = max(1.0 / 365.0, (exp_ts - ts) / (365.0 * 86400.0))
        opt_right = OptionRight.CALL if right_str == "call" else OptionRight.PUT
        iv = implied_volatility(
            market_price=close,
            spot=spot_price,
            strike=strike,
            time_to_expiry_years=t_years,
            rate=risk_free_rate,
            right=opt_right,
        )
        greeks = black_scholes_greeks(
            spot=spot_price,
            strike=strike,
            time_to_expiry_years=t_years,
            rate=risk_free_rate,
            sigma=iv if (iv is not None and iv > 0.01) else 0.35,
            right=opt_right,
        )
        out_quotes.append(
            OptionChainQuote(
                timestamp=ts,
                underlying=und,
                contract_symbol=raw_sym,
                expiry_ts=exp_ts,
                strike=strike,
                option_right=right_str,
                bid=max(0.01, close * 0.99),
                ask=close * 1.01,
                last=close,
                implied_vol=float(iv) if iv is not None else 0.35,
                delta=float(greeks.delta),
                gamma=float(greeks.gamma),
                theta=float(greeks.theta),
                vega=float(greeks.vega),
                volume=max(0.0, float(row.get("volume") or 0.0)),
                open_interest=0.0,
                underlying_spot=spot_price,
            )
        )

    ingested = catalog.ingest_option_chains(out_quotes)
    catalog.record_provenance(
        record_id=f"databento_opra_{und}_{int(time.time())}",
        source="databento:OPRA.PILLAR",
        license_tier="commercial_databento_opra",
        ingested_ts=datetime.now(UTC).timestamp(),
        row_count=ingested,
        details={
            "underlying": und,
            "schema": schema,
            "contracts_selected": len(selected_meta),
            "start": start,
            "end": end,
            "estimated_cost_usd": round(total_cost, 6),
        },
    )
    return {
        "source": "databento:OPRA.PILLAR",
        "underlying": und,
        "contracts_selected": len(selected_meta),
        "option_quotes_ingested": ingested,
        "estimated_cost_usd": round(total_cost, 6),
    }


def acquire_polygon_bars(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str],
    *,
    start_date: str = "2022-01-01",
    end_date: str = "2025-01-01",
    timespan: str = "day",
    multiplier: int = 1,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire survivorship-bias-free Polygon / Massive aggregates (`POLYGON_API_KEY`)."""
    key = api_key or os.environ.get("POLYGON_API_KEY") or os.environ.get("MASSIVE_API_KEY", "")
    if not key:
        raise RuntimeError("POLYGON_API_KEY / MASSIVE_API_KEY not configured")
    total = 0
    for sym in symbols:
        url = (
            f"https://api.polygon.io/v2/aggs/ticker/{urllib.parse.quote(sym.upper())}/range/"
            f"{int(multiplier)}/{urllib.parse.quote(timespan)}/{start_date}/{end_date}"
            f"?adjusted=false&sort=asc&limit=50000&apiKey={urllib.parse.quote(key)}"
        )
        with urllib.request.urlopen(url, timeout=20.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        quotes = [
            MarketQuote(
                symbol=sym.upper(),
                timestamp=float(r["t"]) / 1000.0,
                open=float(r["o"]),
                high=float(r["h"]),
                low=float(r["l"]),
                close=float(r["c"]),
                volume=max(1.0, float(r.get("v", 1.0))),
            )
            for r in (payload.get("results") or [])
            if float(r.get("c", 0.0)) > 0.0
        ]
        total += catalog.ingest_quotes(quotes)
    catalog.record_provenance(
        record_id=f"polygon_{timespan}_{int(time.time())}",
        source="polygon.io",
        license_tier="commercial_polygon",
        ingested_ts=datetime.now(UTC).timestamp(),
        row_count=total,
        details={"symbols": list(symbols), "start": start_date, "end": end_date},
    )
    return {"source": "polygon", "bars_ingested": total}


def acquire_tiingo_bars(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str],
    *,
    start_date: str = "2020-01-01",
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire Tiingo historical EOD bars + splits/dividends (`TIINGO_API_KEY`)."""
    key = api_key or os.environ.get("TIINGO_API_KEY", "")
    if not key:
        raise RuntimeError("TIINGO_API_KEY not configured")
    total_bars = 0
    total_cas = 0
    for sym in symbols:
        url = f"https://api.tiingo.com/tiingo/daily/{urllib.parse.quote(sym.upper())}/prices?startDate={start_date}&token={urllib.parse.quote(key)}"
        req = urllib.request.Request(url, headers={"Content-Type": "application/json", "User-Agent": DEFAULT_SEC_USER_AGENT})
        with urllib.request.urlopen(req, timeout=20.0) as resp:
            rows = json.loads(resp.read().decode("utf-8"))
        quotes: list[MarketQuote] = []
        cas: list[CorporateAction] = []
        for r in rows if isinstance(rows, list) else []:
            ts = _date_to_ts(str(r.get("date") or ""))
            close = float(r.get("close") or 0.0)
            if ts <= 0.0 or close <= 0.0:
                continue
            quotes.append(
                MarketQuote(
                    symbol=sym.upper(),
                    timestamp=ts + 21.0 * 3600.0,
                    open=float(r.get("open") or close),
                    high=float(r.get("high") or close),
                    low=float(r.get("low") or close),
                    close=close,
                    volume=max(1.0, float(r.get("volume") or 1.0)),
                )
            )
            if float(r.get("divCash") or 0.0) > 0.0:
                cas.append(CorporateAction(f"tiingo_div_{sym}_{int(ts)}", sym.upper(), ts, "dividend", cash_per_share=float(r["divCash"])))
            sf = float(r.get("splitFactor") or 1.0)
            if abs(sf - 1.0) > 1e-6:
                cas.append(CorporateAction(f"tiingo_spl_{sym}_{int(ts)}", sym.upper(), ts, "split", ratio=sf))
        total_bars += catalog.ingest_quotes(quotes)
        total_cas += catalog.ingest_corporate_actions(cas)
    catalog.record_provenance(
        record_id=f"tiingo_daily_{int(time.time())}",
        source="tiingo.com",
        license_tier="tiingo_api",
        ingested_ts=datetime.now(UTC).timestamp(),
        row_count=total_bars,
        details={"symbols": list(symbols), "start": start_date, "corporate_actions": total_cas},
    )
    return {"source": "tiingo", "bars_ingested": total_bars, "corporate_actions": total_cas}


# ---------------------------------------------------------------------------
# 3. Real Historical News, Bulk SEC EDGAR Submissions, GDELT v2, and FNSPID
# ---------------------------------------------------------------------------


def acquire_sec_edgar_bulk_submissions(
    catalog: PointInTimeCatalog,
    *,
    symbols: Sequence[str] | None = None,
    allowed_forms: frozenset[str] = frozenset({"8-K", "8-K/A", "10-Q", "10-K", "4", "SC 13D", "SC 13G"}),
    max_filings_per_symbol: int = 80,
    user_agent: str = DEFAULT_SEC_USER_AGENT,
    throttle_seconds: float = 0.15,
) -> dict[str, Any]:
    """Pull real multi-year SEC EDGAR filings (8-K with item codes, 10-Q, 10-K, Form 4, 13D/G) via SEC JSON API."""
    resolver = EntitySpilloverResolver()
    target_syms = {s.upper() for s in symbols} if symbols else None
    entities = [
        e for e in DEFAULT_ENTITY_GRAPH
        if e.cik and (target_syms is None or e.symbol in target_syms)
    ]

    total = 0
    per_symbol: dict[str, int] = {}
    errors: dict[str, str] = {}

    for ent in entities:
        cik10 = str(ent.cik).zfill(10)
        url = f"https://data.sec.gov/submissions/CIK{cik10}.json"
        try:
            req = urllib.request.Request(url, headers={"User-Agent": user_agent, "Accept-Encoding": "identity"})
            with urllib.request.urlopen(req, timeout=20.0) as resp:
                data = json.loads(resp.read().decode("utf-8"))
            recent = (data.get("filings") or {}).get("recent") or {}
            forms = recent.get("form") or []
            acc_dates = recent.get("acceptanceDateTime") or []
            filing_dates = recent.get("filingDate") or []
            acc_nums = recent.get("accessionNumber") or []
            items_list = recent.get("items") or []
            prim_docs = recent.get("primaryDocDescription") or []

            events: list[NewsEvent] = []
            for idx, form in enumerate(forms):
                if len(events) >= max_filings_per_symbol:
                    break
                form_s = str(form or "").strip().upper()
                if form_s not in allowed_forms:
                    continue
                acc_raw = str(acc_dates[idx] if idx < len(acc_dates) else "").strip()
                filing_raw = str(filing_dates[idx] if idx < len(filing_dates) else "").strip()
                if acc_raw:
                    ts = _date_to_ts(acc_raw)
                    if ts > 0.0 and "T" not in acc_raw and (int(round(ts)) % 86400 == 0):
                        ts += 22.0 * 3600.0
                elif filing_raw:
                    ts = _date_to_ts(filing_raw)
                    if ts > 0.0 and "T" not in filing_raw:
                        # Stamp date-only SEC filingDate fallback after US market close (22:00 UTC), never 00:00 UTC
                        ts += 22.0 * 3600.0
                else:
                    ts = 0.0
                if ts <= 0.0:
                    continue
                acc_no = str(acc_nums[idx] if idx < len(acc_nums) else f"{cik10}_{idx}")
                items_raw = items_list[idx] if idx < len(items_list) else []
                item_str = ", ".join(f"Item {x}" for x in items_raw) if isinstance(items_raw, list) and items_raw else ""
                doc_desc = str(prim_docs[idx] if idx < len(prim_docs) else "").strip()
                headline = f"SEC {form_s} Filing for {ent.symbol} (CIK {cik10})" + (f" - {item_str}" if item_str else "")
                body = f"{data.get('name', ent.symbol)} filed {form_s} ({doc_desc or 'official disclosure'}) acc={acc_no}."
                raw_ev = NewsEvent(
                    event_id=f"sec_{acc_no}",
                    timestamp=ts,
                    source="sec_edgar",
                    headline=headline,
                    body=body,
                    symbols=(ent.symbol,),
                    sectors=(ent.sector,),
                    category="filing_8k" if form_s.startswith("8-K") else f"filing_{form_s.lower().replace(' ', '_')}",
                    authority_tier=4,
                    importance=0.85 if form_s.startswith("8-K") else 0.72,
                )
                events.append(enrich_sec_edgar_event(raw_ev, resolver))

            if events:
                catalog.ingest_news(events)
                per_symbol[ent.symbol] = len(events)
                total += len(events)
            if throttle_seconds > 0.0:
                time.sleep(throttle_seconds)
        except (OSError, ValueError, KeyError) as exc:
            errors[ent.symbol] = str(exc)

    if total > 0:
        catalog.record_provenance(
            record_id=f"sec_edgar_bulk_{int(time.time())}",
            source="data.sec.gov/submissions",
            license_tier="public_domain_sec",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=total,
            details={"per_symbol": per_symbol},
        )
    return {"source": "sec_edgar_bulk", "filings_ingested": total, "per_symbol": per_symbol, "errors": errors}


def acquire_gdelt_v2_latest(
    catalog: PointInTimeCatalog,
    *,
    max_events: int = 250,
    timeout_s: float = 20.0,
) -> dict[str, Any]:
    """Download the latest live GDELT v2 15-minute global event/tone ZIP bundle and ingest top macro shocks."""
    with urllib.request.urlopen("http://data.gdeltproject.org/gdeltv2/lastupdate.txt", timeout=timeout_s) as resp:
        manifest = resp.read().decode("utf-8", errors="ignore")
    export_url = ""
    for line in manifest.splitlines():
        parts = line.strip().split()
        if len(parts) >= 3 and parts[2].endswith(".export.CSV.zip"):
            export_url = parts[2]
            break
    if not export_url:
        raise RuntimeError("GDELT v2 lastupdate.txt did not list an .export.CSV.zip URL")

    with urllib.request.urlopen(export_url, timeout=timeout_s) as resp:
        zip_bytes = resp.read()

    events: list[NewsEvent] = []
    with zipfile.ZipFile(io.BytesIO(zip_bytes)) as zf:
        csv_name = zf.namelist()[0]
        with zf.open(csv_name) as fh:
            for idx, raw_line in enumerate(io.TextIOWrapper(fh, encoding="utf-8", errors="ignore")):
                if len(events) >= max_events:
                    break
                cols = raw_line.rstrip("\r\n").split("\t")
                if len(cols) < 59:
                    continue
                try:
                    goldstein = float(cols[30] or 0.0)
                    tone = float(cols[34] or 0.0)
                    num_mentions = int(float(cols[31] or 1))
                except ValueError:
                    continue
                # Filter to higher-salience macro/geopolitical items so catalog stays high signal
                if num_mentions < 5 and abs(goldstein) < 4.0:
                    continue
                ts = _date_to_ts(cols[59] if len(cols) > 59 else cols[1]) or datetime.now(UTC).timestamp()
                actor1 = cols[6] or cols[5] or "GLOBAL"
                actor2 = cols[16] or cols[15] or ""
                code = cols[26] or "EVENT"
                src_url = cols[60] if len(cols) > 60 else ""
                ev_id = f"gdelt2_{cols[0] or idx}"
                events.append(
                    NewsEvent(
                        event_id=ev_id,
                        timestamp=ts,
                        source="gdelt_v2",
                        headline=f"GDELT Macro [{code}]: {actor1} -> {actor2} (mentions={num_mentions}, tone={tone:+.2f}, goldstein={goldstein:+.1f})".strip(),
                        body=src_url[:300],
                        symbols=("SPY", "TLT", "GLD"),
                        sectors=("macro_etf",),
                        category="gdelt",
                        sentiment_hint=max(-1.0, min(1.0, tone / 10.0)),
                        importance=min(1.0, 0.45 + min(0.45, num_mentions / 50.0)),
                        authority_tier=2,
                        metadata={"goldstein": goldstein, "tone": tone, "mentions": num_mentions, "event_code": code},
                    )
                )

    count = catalog.ingest_news(events)
    if count > 0:
        catalog.record_provenance(
            record_id=f"gdelt_v2_{int(time.time())}",
            source=export_url,
            license_tier="public_open_gdelt",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=count,
            details={"export_url": export_url},
        )
    return {"source": "gdelt_v2", "events_ingested": count, "export_url": export_url}


def acquire_fnspid_slice(
    catalog: PointInTimeCatalog,
    *,
    local_csv_path: str | Path | None = None,
    hf_url: str = "https://huggingface.co/datasets/Zihan1004/FNSPID/resolve/main/Stock_news/nasdaq_exteral_data.csv",
    max_rows: int = 2000,
    max_download_bytes: int = 8 * 1024 * 1024,
    timeout_s: float = 20.0,
) -> dict[str, Any]:
    """Ingest a local FNSPID CSV or stream a disk-bounded prefix directly from Hugging Face `Zihan1004/FNSPID`."""
    if local_csv_path is not None:
        events = load_fnspid_news_csv(local_csv_path, max_rows=max_rows)
        count = catalog.ingest_news(events)
        if count > 0:
            catalog.record_provenance(
                record_id=f"fnspid_local_{int(time.time())}",
                source=str(local_csv_path),
                license_tier="academic_fnspid",
                ingested_ts=datetime.now(UTC).timestamp(),
                row_count=count,
            )
        return {"source": str(local_csv_path), "events_ingested": count}

    req = urllib.request.Request(hf_url, headers={"User-Agent": DEFAULT_SEC_USER_AGENT, "Range": f"bytes=0-{int(max_download_bytes) - 1}"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:
        raw = resp.read(int(max_download_bytes)).decode("utf-8", errors="ignore")
    # Drop final partial line cleanly
    lines = raw.splitlines()
    if len(lines) > 2:
        lines = lines[:-1]
    reader = csv.DictReader(io.StringIO("\n".join(lines)))
    events: list[NewsEvent] = []
    for idx, row in enumerate(reader):
        if len(events) >= max_rows:
            break
        ts = _date_to_ts(str(row.get("Date") or row.get("date") or ""))
        headline = str(row.get("Article_title") or row.get("title") or "").strip()
        if ts <= 0.0 or not headline:
            continue
        sym = str(row.get("Stock_symbol") or row.get("stock") or "").strip().upper()
        body = str(row.get("Lsa_summary") or row.get("Article") or "").strip()[:1500]
        src = str(row.get("Publisher") or "fnspid").strip()
        events.append(
            NewsEvent(
                event_id=f"fnspid_hf_{idx}_{int(ts)}",
                timestamp=ts,
                source=src,
                headline=headline,
                body=body,
                symbols=(sym,) if sym else (),
                category="news",
                importance=0.65,
                authority_tier=2,
            )
        )
    count = catalog.ingest_news(events)
    if count > 0:
        catalog.record_provenance(
            record_id=f"fnspid_hf_{int(time.time())}",
            source=hf_url,
            license_tier="academic_fnspid",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=count,
        )
    return {"source": hf_url, "events_ingested": count}


ENRICHED_UNIVERSE_SYMBOLS: tuple[str, ...] = (
    "SPY", "QQQ", "IWM", "TLT", "IEF", "HYG", "GLD", "USO", "XLF", "XLK", "XLE", "XLV",
    "NVDA", "AMD", "AVGO", "AAPL", "MSFT", "META", "GOOGL", "AMZN", "JPM", "GS", "XOM", "LLY",
)

ENRICHED_EQUITY_SYMBOLS: tuple[str, ...] = (
    "NVDA", "AMD", "AVGO", "AAPL", "MSFT", "META", "GOOGL", "AMZN", "JPM", "GS", "XOM", "LLY",
)

ENRICHED_INTRADAY_FLAGSHIPS: tuple[str, ...] = (
    "SPY", "QQQ", "NVDA", "AMD", "AAPL", "MSFT", "TLT", "LLY",
)

INSTITUTIONAL_56_UNIVERSE: tuple[str, ...] = (
    "SPY", "QQQ", "IWM", "DIA", "TLT", "IEF", "SHY", "HYG", "LQD", "GLD", "SLV", "USO", "UNG",
    "XLF", "XLK", "XLE", "XLV", "XLI", "XLY", "XLP", "XLU", "SMH", "ARKK", "KRE",
    "NVDA", "AMD", "AVGO", "TSM", "INTC", "QCOM", "MU", "AAPL", "MSFT", "META", "GOOGL", "AMZN",
    "NFLX", "TSLA", "ORCL", "CRM", "PLTR", "COIN",
    "JPM", "GS", "BAC", "MS", "XOM", "CVX", "LLY", "UNH", "JNJ", "CAT", "BA", "WMT", "COST", "HD",
)

INSTITUTIONAL_EQUITIES_32: tuple[str, ...] = (
    "NVDA", "AMD", "AVGO", "TSM", "INTC", "QCOM", "MU", "AAPL", "MSFT", "META", "GOOGL", "AMZN",
    "NFLX", "TSLA", "ORCL", "CRM", "PLTR", "COIN",
    "JPM", "GS", "BAC", "MS", "XOM", "CVX", "LLY", "UNH", "JNJ", "CAT", "BA", "WMT", "COST", "HD",
)

DELISTED_SURVIVORSHIP_10: tuple[str, ...] = (
    "SIVB", "FRC", "ATVI", "VMW", "PXD", "SGEN", "TWTR", "SPLK", "HES", "DFS",
)

CME_MACRO_FUTURES_10: tuple[str, ...] = (
    "ES.c.0", "NQ.c.0", "RTY.c.0", "ZN.c.0", "ZB.c.0",
    "GC.c.0", "CL.c.0", "NG.c.0", "6E.c.0", "6J.c.0",
)

_FRED_HISTORICAL_SPECS: tuple[tuple[str, str, float, tuple[str, ...]], ...] = (
    ("DGS10", "US 10Y Treasury Yield", 0.05, ("TLT", "IEF", "SPY", "QQQ")),
    ("DGS2", "US 2Y Treasury Yield", 0.05, ("TLT", "SHY", "IEF", "SPY", "XLF")),
    ("DGS30", "US 30Y Treasury Yield", 0.06, ("TLT", "SPY", "XLU")),
    ("T10Y2Y", "US 10Y-2Y Yield Curve Spread", 0.04, ("TLT", "XLF", "KRE", "JPM", "GS", "SPY")),
    ("T10YIE", "US 10Y Breakeven Inflation Rate", 0.04, ("TLT", "GLD", "USO", "SPY")),
    ("BAMLH0A0HYM2", "US High-Yield Credit OAS", 0.08, ("HYG", "SPY", "IWM", "XLF", "KRE")),
    ("BAMLC0A0CM", "US Investment-Grade Corporate OAS", 0.04, ("LQD", "HYG", "SPY")),
    ("VIXCLS", "CBOE VIX Close", 1.25, ("SPY", "QQQ", "IWM")),
    ("DTWEXBGS", "Trade Weighted Broad US Dollar Index", 0.45, ("GLD", "SLV", "USO", "SPY", "QQQ")),
    ("DFF", "Effective Federal Funds Rate", 0.05, ("TLT", "SHY", "SPY", "XLF")),
    ("CPIAUCSL", "US Consumer Price Index (CPI)", 0.0, ("SPY", "TLT", "GLD", "QQQ")),
    ("UNRATE", "US Unemployment Rate", 0.0, ("SPY", "IWM", "TLT")),
    ("PAYEMS", "US Nonfarm Payrolls", 0.0, ("SPY", "QQQ", "TLT", "IWM")),
    ("ICSA", "US Weekly Initial Jobless Claims", 8000.0, ("SPY", "IWM", "TLT", "XLY")),
    ("INDPRO", "US Industrial Production Index", 0.0, ("XLI", "CAT", "SPY")),
    ("UMCSENT", "University of Michigan Consumer Sentiment", 0.0, ("XLY", "WMT", "COST", "SPY")),
)

_TIER3_NEWS_SOURCES: frozenset[str] = frozenset(
    {"reuters", "bloomberg", "wsj", "wall street journal", "cnbc", "financial times", "ft", "ap", "associated press", "barron's", "dow jones", "benzinga"}
)


def acquire_fred_historical_macro(
    catalog: PointInTimeCatalog,
    *,
    start_date: str = "2020-01-01",
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire multi-year historical FRED macro prints (rates, curve, credit OAS, VIX, CPI, jobs)."""
    key = api_key or os.environ.get("FRED_API_KEY", "")
    if not key:
        raise RuntimeError("FRED_API_KEY not configured")
    events: list[NewsEvent] = []
    per_series: dict[str, int] = {}
    for series_id, label, min_abs_delta, syms in _FRED_HISTORICAL_SPECS:
        url = (
            "https://api.stlouisfed.org/fred/series/observations?"
            + urllib.parse.urlencode(
                {
                    "series_id": series_id,
                    "api_key": key,
                    "file_type": "json",
                    "observation_start": start_date,
                    "sort_order": "asc",
                    "limit": 5000,
                }
            )
        )
        req = urllib.request.Request(url, headers={"User-Agent": DEFAULT_SEC_USER_AGENT})
        with urllib.request.urlopen(req, timeout=20.0) as resp:
            payload = json.loads(resp.read().decode("utf-8"))
        payload_rt = str(payload.get("realtime_start") or "").strip()
        obs = [o for o in (payload.get("observations") or []) if o.get("value") not in (None, "", ".")]
        kept = 0
        prev_val: float | None = None
        for row in obs:
            try:
                val = float(row["value"])
            except (TypeError, ValueError):
                continue
            obs_date = str(row.get("date") or "").strip()
            row_rt = str(row.get("realtime_start") or "").strip()
            # Use per-observation ALFRED realtime_start when present and not merely the query-level echo date
            use_rt = row_rt if (row_rt and (not payload_rt or row_rt != payload_rt)) else None
            release_ts = compute_fred_publication_ts(series_id, obs_date, realtime_start=use_rt)
            if release_ts <= 0.0:
                continue
            delta = 0.0 if prev_val is None else (val - prev_val)
            is_material = prev_val is not None and (min_abs_delta <= 0.0 or abs(delta) >= min_abs_delta)
            if is_material:
                imp = min(0.95, 0.72 + (0.15 if min_abs_delta <= 0.0 else 0.08 * (abs(delta) / max(1e-6, min_abs_delta))))
                events.append(
                    NewsEvent(
                        event_id=f"fred_{series_id}_{obs_date}",
                        timestamp=release_ts,
                        source="fred_macro",
                        headline=f"FRED {label} ({series_id}): {val:.3f} (delta {delta:+.3f} vs prior {prev_val:.3f})",
                        body=f"Official Federal Reserve Economic Data release {series_id} for {obs_date}: {val:.3f}.",
                        symbols=syms,
                        sectors=("macro_etf",),
                        category="macro",
                        importance=imp,
                        authority_tier=4,
                        claim_key=f"fred:{series_id}",
                        claim_value=f"{val:.3f}",
                    )
                )
                kept += 1
            prev_val = val
        per_series[series_id] = kept
    count = catalog.ingest_news(events)
    if count > 0:
        catalog.record_provenance(
            record_id=f"fred_hist_{int(time.time())}",
            source="api.stlouisfed.org/fred",
            license_tier="public_fred",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=count,
            details={"start_date": start_date, "per_series": per_series},
        )
    return {"source": "fred_historical", "events_ingested": count, "per_series": per_series}


def acquire_finnhub_company_news_history(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str] = ENRICHED_EQUITY_SYMBOLS,
    *,
    days_back: int = 180,
    chunk_days: int = 60,
    max_per_chunk: int = 80,
    min_interval_s: float = 1.1,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire real timestamped historical company news from Finnhub (`/company-news`) with polite pacing."""
    key = api_key or os.environ.get("FINNHUB_API_KEY", "")
    if not key:
        raise RuntimeError("FINNHUB_API_KEY not configured")
    now_dt = datetime.now(UTC)
    events: list[NewsEvent] = []
    seen_ids: set[str] = set()
    per_symbol: dict[str, int] = {}
    last_call = 0.0

    for raw_sym in symbols:
        sym = raw_sym.upper()
        sym_count = 0
        offset = 0
        while offset < days_back:
            end_dt = now_dt - timedelta(days=offset)
            start_dt = now_dt - timedelta(days=min(days_back, offset + chunk_days))
            wait = min_interval_s - (time.monotonic() - last_call)
            if wait > 0.0:
                time.sleep(wait)
            url = (
                "https://finnhub.io/api/v1/company-news?"
                + urllib.parse.urlencode(
                    {
                        "symbol": sym,
                        "from": start_dt.strftime("%Y-%m-%d"),
                        "to": end_dt.strftime("%Y-%m-%d"),
                        "token": key,
                    }
                )
            )
            req = urllib.request.Request(url, headers={"User-Agent": DEFAULT_SEC_USER_AGENT})
            last_call = time.monotonic()
            try:
                with urllib.request.urlopen(req, timeout=20.0) as resp:
                    rows = json.loads(resp.read().decode("utf-8"))
            except (OSError, ValueError):
                rows = []
            if isinstance(rows, list):
                # Take top recent + highest-authority articles per chunk
                for it in rows[:max_per_chunk]:
                    if not isinstance(it, dict):
                        continue
                    hl = str(it.get("headline") or "").strip()
                    ts = float(it.get("datetime") or 0.0)
                    if not hl or ts <= 0.0:
                        continue
                    eid = f"finnhub_{it.get('id') or f'{sym}_{int(ts)}_{len(events)}'}"
                    if eid in seen_ids:
                        continue
                    seen_ids.add(eid)
                    src_name = str(it.get("source") or "finnhub").strip()
                    auth = 3 if src_name.lower() in _TIER3_NEWS_SOURCES else 2
                    rel_raw = str(it.get("related") or sym)
                    syms = tuple(dict.fromkeys([sym] + [s.strip().upper() for s in rel_raw.split(",") if s.strip()]))
                    events.append(
                        NewsEvent(
                            event_id=eid,
                            timestamp=ts,
                            source=f"finnhub:{src_name}",
                            headline=hl[:300],
                            body=str(it.get("summary") or "")[:1500],
                            symbols=syms[:6],
                            category="news",
                            importance=0.72 if auth >= 3 else 0.60,
                            authority_tier=auth,
                        )
                    )
                    sym_count += 1
            offset += chunk_days
        per_symbol[sym] = sym_count

    count = catalog.ingest_news(events)
    if count > 0:
        catalog.record_provenance(
            record_id=f"finnhub_company_{int(time.time())}",
            source="finnhub.io/api/v1/company-news",
            license_tier="finnhub_free_api",
            ingested_ts=datetime.now(UTC).timestamp(),
            row_count=count,
            details={"days_back": days_back, "per_symbol": per_symbol},
        )
    return {"source": "finnhub_company_news", "events_ingested": count, "per_symbol": per_symbol}


def acquire_massive_intraday_rate_limited(
    catalog: PointInTimeCatalog,
    symbols: Sequence[str] = ENRICHED_INTRADAY_FLAGSHIPS,
    *,
    days_back: int = 45,
    multiplier: int = 15,
    timespan: str = "minute",
    min_interval_s: float = 12.6,
    api_key: str | None = None,
) -> dict[str, Any]:
    """Acquire Massive (Polygon) intraday bars respecting free-tier 5 req/min pacing."""
    key = api_key or os.environ.get("POLYGON_API_KEY") or os.environ.get("MASSIVE_API_KEY", "")
    if not key:
        raise RuntimeError("POLYGON_API_KEY / MASSIVE_API_KEY not configured")
    end_dt = datetime.now(UTC)
    start_dt = end_dt - timedelta(days=int(days_back))
    start_s = start_dt.strftime("%Y-%m-%d")
    end_s = end_dt.strftime("%Y-%m-%d")
    total = 0
    per_symbol: dict[str, int] = {}
    last_call = 0.0

    for idx, raw_sym in enumerate(symbols):
        sym = raw_sym.upper()
        if idx > 0:
            wait = min_interval_s - (time.monotonic() - last_call)
            if wait > 0.0:
                time.sleep(wait)
        last_call = time.monotonic()
        try:
            res = acquire_polygon_bars(
                catalog,
                [sym],
                start_date=start_s,
                end_date=end_s,
                timespan=timespan,
                multiplier=multiplier,
                api_key=key,
            )
            n = int(res.get("bars_ingested", 0))
            per_symbol[sym] = n
            total += n
        except (OSError, ValueError) as exc:
            per_symbol[sym] = -1
            catalog.record_provenance(
                record_id=f"massive_err_{sym}_{int(time.time())}",
                source="polygon.io",
                license_tier="commercial_polygon",
                ingested_ts=datetime.now(UTC).timestamp(),
                row_count=0,
                details={"symbol": sym, "error": str(exc)},
            )
    return {
        "source": "massive_intraday",
        "timespan": f"{multiplier}{timespan[0]}",
        "start_date": start_s,
        "end_date": end_s,
        "bars_ingested": total,
        "per_symbol": per_symbol,
    }


def enrich_historical_catalog(
    db_path: str | Path,
    *,
    symbols: Sequence[str] = ENRICHED_UNIVERSE_SYMBOLS,
    equity_symbols: Sequence[str] = ENRICHED_EQUITY_SYMBOLS,
    intraday_symbols: Sequence[str] = ENRICHED_INTRADAY_FLAGSHIPS,
    start_date: str = "2020-01-01",
    finnhub_days_back: int = 180,
    intraday_days_back: int = 45,
    intraday_multiplier: int = 15,
    max_sec_per_symbol: int = 120,
    include_intraday: bool = True,
    include_options: bool = True,
    include_gdelt: bool = True,
    include_fnspid_hf: bool = True,
    export_parquet_dir: str | Path | None = None,
) -> dict[str, Any]:
    """Build a multi-provider enriched historical PIT catalog using all configured credentials.

    Combines:
    - Tiingo clean multi-year daily bars + splits/dividends (falling back to Yahoo/Stooq if no key)
    - Massive (Polygon) rate-limited intraday bars (15m/5m) across flagship symbols
    - FRED multi-year historical macro prints (yields, curve, credit OAS, VIX, Fed Funds, CPI, jobs)
    - Finnhub timestamped company news history across all core equities
    - Bulk SEC EDGAR 8-K/10-Q/10-K/Form-4/13D filings
    - Yahoo real options chains, GDELT v2, and FNSPID historical news
    """
    catalog = PointInTimeCatalog(db_path)
    report: dict[str, Any] = {"db_path": str(catalog.db_path), "steps": {}}

    # 1. Clean multi-year daily bars + exact splits/dividends (Tiingo first, Yahoo fallback)
    if os.environ.get("TIINGO_API_KEY"):
        try:
            report["steps"]["tiingo_daily"] = acquire_tiingo_bars(catalog, symbols, start_date=start_date)
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["tiingo_error"] = str(exc)
    else:
        try:
            report["steps"]["yfinance_daily"] = acquire_yfinance_bars_and_actions(catalog, symbols, period="5y", interval="1d")
        except (ImportError, OSError, ValueError) as exc:
            report["steps"]["yfinance_error"] = str(exc)

    # 2. FRED multi-year historical macro regime events
    if os.environ.get("FRED_API_KEY"):
        try:
            report["steps"]["fred_macro"] = acquire_fred_historical_macro(catalog, start_date=start_date)
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["fred_error"] = str(exc)

    # 3. Finnhub historical company news across core equities
    if os.environ.get("FINNHUB_API_KEY"):
        try:
            report["steps"]["finnhub_company_news"] = acquire_finnhub_company_news_history(
                catalog,
                equity_symbols,
                days_back=finnhub_days_back,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["finnhub_error"] = str(exc)

    # 4. Bulk SEC EDGAR submissions (8-K, 10-Q, 10-K, Form 4, 13D/13G)
    try:
        report["steps"]["sec_edgar"] = acquire_sec_edgar_bulk_submissions(
            catalog,
            symbols=equity_symbols,
            max_filings_per_symbol=max_sec_per_symbol,
        )
    except (OSError, ValueError, RuntimeError) as exc:
        report["steps"]["sec_error"] = str(exc)

    # 5. Massive / Polygon intraday bars (polite 5 req/min pacing)
    if include_intraday and (os.environ.get("MASSIVE_API_KEY") or os.environ.get("POLYGON_API_KEY")):
        try:
            report["steps"]["massive_intraday"] = acquire_massive_intraday_rate_limited(
                catalog,
                intraday_symbols,
                days_back=intraday_days_back,
                multiplier=intraday_multiplier,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["massive_error"] = str(exc)

    # 6. Real option chain snapshots
    if include_options:
        try:
            opt_syms = [s for s in ("SPY", "QQQ", "NVDA", "AAPL", "MSFT", "AMD") if s in symbols]
            report["steps"]["options_yfinance"] = acquire_yfinance_option_chains(catalog, opt_syms, max_expiries_per_symbol=2)
        except (ImportError, OSError, ValueError) as exc:
            report["steps"]["options_error"] = str(exc)

    # 7. GDELT v2 + FNSPID slice
    if include_gdelt:
        try:
            report["steps"]["gdelt_v2"] = acquire_gdelt_v2_latest(catalog, max_events=250)
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["gdelt_error"] = str(exc)

    if include_fnspid_hf:
        try:
            report["steps"]["fnspid_hf"] = acquire_fnspid_slice(catalog, max_rows=2000)
        except (OSError, ValueError) as exc:
            report["steps"]["fnspid_error"] = str(exc)

    if export_parquet_dir:
        try:
            from .venue_adapters import NautilusTraderBridge

            report["steps"]["parquet_export"] = NautilusTraderBridge.export_catalog_bars_to_parquet(
                catalog,
                export_parquet_dir,
            )
        except (ImportError, OSError, ValueError) as exc:
            report["steps"]["parquet_error"] = str(exc)

    report["catalog_stats"] = catalog.stats()
    return report


def _lookup_catalog_spot_near(catalog: PointInTimeCatalog, symbol: str, target_date: str) -> float | None:
    """Return closing price of ``symbol`` nearest to ``target_date`` (strictly <= target_date + 3d)."""
    ts = _date_to_ts(target_date) + 3.0 * 86400.0
    with catalog._connect() as conn:
        row = conn.execute(
            "SELECT close FROM market_bars WHERE symbol = ? AND ts <= ? ORDER BY ts DESC LIMIT 1",
            (symbol.upper(), ts),
        ).fetchone()
    return float(row[0]) if row and row[0] is not None else None


def record_delisted_lifecycles(
    catalog: PointInTimeCatalog,
    delisted_symbols: Sequence[str] = DELISTED_SURVIVORSHIP_10,
) -> dict[str, Any]:
    """Populate ``symbol_lifecycle`` and ``delist`` corporate actions using each symbol's final bar close price."""
    recorded: dict[str, dict[str, Any]] = {}
    delist_actions: list[CorporateAction] = []
    with catalog._connect() as conn:
        for raw_sym in delisted_symbols:
            sym = raw_sym.upper()
            row = conn.execute(
                "SELECT MIN(ts), MAX(ts), COUNT(*) FROM market_bars WHERE symbol = ?",
                (sym,),
            ).fetchone()
            if not row or not row[2]:
                continue
            lo, hi = float(row[0]), float(row[1])
            close_row = conn.execute(
                "SELECT close FROM market_bars WHERE symbol = ? AND ts = ? LIMIT 1",
                (sym, hi),
            ).fetchone()
            final_close = float(close_row[0]) if close_row and close_row[0] is not None else 0.0
            conn.execute(
                """
                INSERT OR REPLACE INTO symbol_lifecycle (symbol, listed_ts, delisted_ts, sector)
                VALUES (?, ?, ?, ?)
                """,
                (sym, lo, hi, "delisted_historical"),
            )
            delist_actions.append(
                CorporateAction(
                    action_id=f"delist_{sym}_{int(hi)}",
                    symbol=sym,
                    effective_ts=hi,
                    kind="delist",
                    ratio=1.0,
                    cash_per_share=final_close,
                )
            )
            recorded[sym] = {
                "listed_ts": lo,
                "delisted_ts": hi,
                "final_close": final_close,
                "bars": int(row[2]),
            }
    if delist_actions:
        catalog.ingest_corporate_actions(delist_actions)
    return {
        "delisted_lifecycles_recorded": len(recorded),
        "delist_actions_inserted": len(delist_actions),
        "symbols": recorded,
    }


def repair_catalog_pit_timestamps(db_path: str | Path) -> dict[str, int]:
    """Idempotently repair look-ahead timestamps, missing delist actions, and NULL authority tiers in a catalog DB.

    Repairs:
    1. All ``fred_*`` ``news_events`` timestamps -> ``compute_fred_publication_ts(series_id, obs_date)``.
    2. Any ``sec_*`` ``news_events`` stamped at exact midnight UTC (``ts % 86400 == 0``) -> ``+ 22:00 UTC``.
    3. Any ``symbol_lifecycle`` delistings missing a ``delist`` row in ``corporate_actions``.
    4. Any ``news_events`` with ``authority_tier IS NULL`` backfilled from source/category defaults.
    """
    catalog = PointInTimeCatalog(db_path)
    fred_repaired = 0
    sec_repaired = 0
    delist_added = 0
    auth_backfilled = 0

    with catalog._connect() as conn:
        # 1. Repair FRED timestamps
        fred_rows = conn.execute(
            "SELECT event_id, ts, effective_from_ts FROM news_events WHERE event_id LIKE 'fred_%'"
        ).fetchall()
        for event_id, cur_ts, eff_ts in fred_rows:
            m = _FRED_EVENT_ID_RE.match(str(event_id))
            if not m:
                continue
            series_id, obs_date = m.group(1), m.group(2)
            target_ts = compute_fred_publication_ts(series_id, obs_date)
            if target_ts <= 0.0 or abs(float(cur_ts) - target_ts) <= 1e-6:
                continue
            new_eff = target_ts if (eff_ts is not None and abs(float(eff_ts) - float(cur_ts)) <= 1e-6) else eff_ts
            conn.execute(
                "UPDATE news_events SET ts = ?, effective_from_ts = ? WHERE event_id = ?",
                (target_ts, new_eff, str(event_id)),
            )
            fred_repaired += 1

        # 2. Repair SEC midnight 00:00:00 UTC timestamps -> 22:00:00 UTC
        sec_rows = conn.execute(
            "SELECT event_id, ts, effective_from_ts FROM news_events WHERE event_id LIKE 'sec_%'"
        ).fetchall()
        for event_id, cur_ts, eff_ts in sec_rows:
            ts_f = float(cur_ts)
            if abs(ts_f - round(ts_f)) <= 1e-6 and (int(round(ts_f)) % 86400 == 0):
                target_ts = ts_f + 22.0 * 3600.0
                new_eff = target_ts if (eff_ts is not None and abs(float(eff_ts) - ts_f) <= 1e-6) else eff_ts
                conn.execute(
                    "UPDATE news_events SET ts = ?, effective_from_ts = ? WHERE event_id = ?",
                    (target_ts, new_eff, str(event_id)),
                )
                sec_repaired += 1

        # 3. Insert missing delist corporate actions for symbol_lifecycle delistings
        delisted_rows = conn.execute(
            "SELECT symbol, delisted_ts FROM symbol_lifecycle WHERE delisted_ts IS NOT NULL"
        ).fetchall()
        for sym_raw, delisted_ts_raw in delisted_rows:
            sym = str(sym_raw).upper()
            delisted_ts = float(delisted_ts_raw)
            existing = conn.execute(
                "SELECT 1 FROM corporate_actions WHERE symbol = ? AND kind = 'delist' LIMIT 1",
                (sym,),
            ).fetchone()
            if existing is not None:
                continue
            close_row = conn.execute(
                "SELECT close FROM market_bars WHERE symbol = ? AND ts <= ? ORDER BY ts DESC LIMIT 1",
                (sym, delisted_ts),
            ).fetchone()
            if close_row is None:
                close_row = conn.execute(
                    "SELECT close FROM market_bars WHERE symbol = ? ORDER BY ts DESC LIMIT 1",
                    (sym,),
                ).fetchone()
            final_close = float(close_row[0]) if close_row and close_row[0] is not None else 0.0
            conn.execute(
                """
                INSERT OR REPLACE INTO corporate_actions
                (action_id, symbol, effective_ts, kind, ratio, cash_per_share)
                VALUES (?, ?, ?, 'delist', 1.0, ?)
                """,
                (f"delist_{sym}_{int(delisted_ts)}", sym, delisted_ts, final_close),
            )
            delist_added += 1

        # 4. Backfill NULL authority_tier in news_events
        null_auth_rows = conn.execute(
            "SELECT event_id, source, category FROM news_events WHERE authority_tier IS NULL"
        ).fetchall()
        for event_id, source_raw, category_raw in null_auth_rows:
            src = str(source_raw or "").strip().lower()
            cat = str(category_raw or "news").strip().lower()
            if cat.startswith("filing_") or "sec" in src or "fred" in src:
                tier = 4
            elif any(w in src for w in _TIER3_NEWS_SOURCES):
                tier = 3
            else:
                tier = int(AUTHORITY_RANK_BY_CATEGORY.get(cat, 2))
            conn.execute(
                "UPDATE news_events SET authority_tier = ? WHERE event_id = ?",
                (tier, str(event_id)),
            )
            auth_backfilled += 1

    return {
        "fred_timestamps_repaired": fred_repaired,
        "sec_timestamps_repaired": sec_repaired,
        "delist_actions_added": delist_added,
        "authority_tiers_backfilled": auth_backfilled,
        "total_repaired": fred_repaired + sec_repaired + delist_added + auth_backfilled,
    }


def build_scaled_institutional_archive(
    out_dir: str | Path,
    *,
    max_total_databento_usd: float = 10.0,
    daily_start_date: str = "2018-01-01",
    finnhub_days_back: int = 365,
    fnspid_max_rows: int = 15_000,
    max_sec_per_symbol: int = 200,
    include_opra_multi_regime: bool = True,
    include_intraday_1m: bool = True,
) -> dict[str, Any]:
    """Scale up to a full multi-year survivorship-bias-free institutional SQLite + Parquet archive.

    Produces two clean catalogs under ``out_dir``:
    - ``institutional_real_pit.sqlite`` (+ ``institutional_parquet/``): 56 equities/ETFs (9yr Tiingo
      daily + ~4yr Databento consolidated 1h), 10 historical delisted/failed/acquired stocks with
      lifecycle timestamps, 10 CME macro futures (9yr daily + 5yr 1h), multi-regime OPRA point-in-time
      options chains, 16 FRED macro series (9yr), 32-company SEC EDGAR filings, 20-company Finnhub
      1yr news, 15,000 FNSPID rows, and GDELT v2.
    - ``intraday_1m_pit.sqlite``: dedicated 90-day Databento 1-minute exchange bars across 8 flagship
      symbols + synced recent news/SEC/FRED events for fast 1-minute microstructure & intraday OPSD.

    Enforces ``max_total_databento_usd`` across all Databento calls combined.
    """
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    main_db = out / "institutional_real_pit.sqlite"
    intraday_db = out / "intraday_1m_pit.sqlite"
    parquet_dir = out / "institutional_parquet"

    cat = PointInTimeCatalog(main_db)
    report: dict[str, Any] = {
        "main_db": str(main_db),
        "intraday_1m_db": str(intraday_db),
        "max_total_databento_usd": float(max_total_databento_usd),
        "databento_spent_usd": 0.0,
        "steps": {},
    }

    def _remaining_db_budget() -> float:
        return max(0.0, float(max_total_databento_usd) - float(report["databento_spent_usd"]))

    # 1. Free/Tiingo 9-year clean daily bars + exact splits/dividends across 56 symbols
    if os.environ.get("TIINGO_API_KEY"):
        try:
            report["steps"]["tiingo_56sym_daily"] = acquire_tiingo_bars(
                cat,
                INSTITUTIONAL_56_UNIVERSE,
                start_date=daily_start_date,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["tiingo_error"] = str(exc)

    # 2. FRED 16-series 9-year macro regime prints
    if os.environ.get("FRED_API_KEY"):
        try:
            report["steps"]["fred_16series_macro"] = acquire_fred_historical_macro(
                cat,
                start_date=daily_start_date,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["fred_error"] = str(exc)

    # 3. Bulk SEC EDGAR filings across 32 single-name equities
    try:
        report["steps"]["sec_edgar_32sym"] = acquire_sec_edgar_bulk_submissions(
            cat,
            symbols=INSTITUTIONAL_EQUITIES_32,
            max_filings_per_symbol=max_sec_per_symbol,
        )
    except (OSError, ValueError, RuntimeError) as exc:
        report["steps"]["sec_error"] = str(exc)

    # 4. Finnhub 365-day company news across 20 flagship equities (chunked by 90d = 80 calls @ 1.05s)
    if os.environ.get("FINNHUB_API_KEY"):
        try:
            fh_syms = INSTITUTIONAL_EQUITIES_32[:20]
            report["steps"]["finnhub_20sym_1yr"] = acquire_finnhub_company_news_history(
                cat,
                fh_syms,
                days_back=finnhub_days_back,
                chunk_days=90,
                max_per_chunk=120,
                min_interval_s=1.05,
            )
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["finnhub_error"] = str(exc)

    # 5. FNSPID 15,000 multi-year financial news rows + GDELT v2
    try:
        report["steps"]["fnspid_15k"] = acquire_fnspid_slice(
            cat,
            max_rows=fnspid_max_rows,
            max_download_bytes=25_000_000,
        )
    except (OSError, ValueError) as exc:
        report["steps"]["fnspid_error"] = str(exc)

    try:
        report["steps"]["gdelt_v2"] = acquire_gdelt_v2_latest(cat, max_events=400)
    except (OSError, ValueError, RuntimeError) as exc:
        report["steps"]["gdelt_error"] = str(exc)

    # 6. Databento institutional pulls (all strictly pre-quoted & capped by remaining USD budget!)
    if os.environ.get("DATABENTO_API_KEY"):
        # 6a. 56-symbol US Equities consolidated 1-hour bars (~4 years: 2023-03-28 -> 2026-12-31, ~$0.84)
        try:
            res = acquire_databento_bars(
                cat,
                dataset="EQUS.MINI",
                schema="ohlcv-1h",
                symbols=INSTITUTIONAL_56_UNIVERSE,
                stype_in="raw_symbol",
                start="2023-03-28",
                end="2026-12-31",
                max_cost_usd=min(1.50, _remaining_db_budget()),
            )
            report["databento_spent_usd"] += float(res.get("estimated_cost_usd", 0.0))
            report["steps"]["databento_equs_56sym_1h"] = res
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["databento_equs_error"] = str(exc)

        # 6b. 10 Historical Delisted/Failed/Acquired Stocks (2020-2026, ~$0.02 -> survivorship-bias-free!)
        try:
            res = acquire_databento_bars(
                cat,
                dataset="XNAS.ITCH",
                schema="ohlcv-1d",
                symbols=DELISTED_SURVIVORSHIP_10,
                stype_in="raw_symbol",
                start="2020-01-01",
                end="2026-12-31",
                max_cost_usd=min(0.25, _remaining_db_budget()),
            )
            report["databento_spent_usd"] += float(res.get("estimated_cost_usd", 0.0))
            report["steps"]["databento_delisted_10"] = res
            report["steps"]["delisted_lifecycles"] = record_delisted_lifecycles(cat, DELISTED_SURVIVORSHIP_10)
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["databento_delisted_error"] = str(exc)

        # 6c. 10 CME Global Macro Futures — 9yr daily (2018-2026, ~$0.27) + 5yr hourly (2022-2026, ~$2.57)
        try:
            res_d = acquire_databento_bars(
                cat,
                dataset="GLBX.MDP3",
                schema="ohlcv-1d",
                symbols=CME_MACRO_FUTURES_10,
                stype_in="continuous",
                start="2018-01-01",
                end="2026-12-31",
                max_cost_usd=min(0.50, _remaining_db_budget()),
            )
            report["databento_spent_usd"] += float(res_d.get("estimated_cost_usd", 0.0))
            report["steps"]["databento_cme_10fut_daily"] = res_d
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["databento_cme_daily_error"] = str(exc)

        try:
            res_h = acquire_databento_bars(
                cat,
                dataset="GLBX.MDP3",
                schema="ohlcv-1h",
                symbols=CME_MACRO_FUTURES_10,
                stype_in="continuous",
                start="2022-01-01",
                end="2026-12-31",
                max_cost_usd=min(3.50, _remaining_db_budget()),
            )
            report["databento_spent_usd"] += float(res_h.get("estimated_cost_usd", 0.0))
            report["steps"]["databento_cme_10fut_1h"] = res_h
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["databento_cme_1h_error"] = str(exc)

        # 6d. Multi-Regime Point-in-Time OPRA Options across 4 historical windows x 6 liquid underlyings
        if include_opra_multi_regime:
            opra_windows = (
                ("2025-03-10", "2025-03-21"),
                ("2025-09-15", "2025-09-26"),
                ("2026-04-13", "2026-04-24"),
                ("2026-12-14", "2026-12-30"),
            )
            opra_underlyings = ("SPY", "QQQ", "NVDA", "AAPL", "MSFT", "AMD")
            opra_results: list[dict[str, Any]] = []
            for w_start, w_end in opra_windows:
                for und in opra_underlyings:
                    rem = _remaining_db_budget()
                    if rem < 0.35:
                        break
                    spot = _lookup_catalog_spot_near(cat, und, w_start)
                    if spot is None or spot <= 0.0:
                        continue
                    try:
                        ores = acquire_databento_opra_options(
                            cat,
                            underlying=und,
                            spot_price=spot,
                            start=w_start,
                            end=w_end,
                            schema="ohlcv-1d",
                            max_contracts=36,
                            max_cost_usd=min(0.40, rem),
                        )
                        report["databento_spent_usd"] += float(ores.get("estimated_cost_usd", 0.0))
                        opra_results.append(ores)
                    except (OSError, ValueError, RuntimeError) as exc:
                        opra_results.append({"underlying": und, "start": w_start, "error": str(exc)})
            report["steps"]["databento_opra_multi_regime"] = {
                "pulls_attempted": len(opra_results),
                "total_option_quotes": sum(int(r.get("option_quotes_ingested", 0)) for r in opra_results),
                "total_cost_usd": round(sum(float(r.get("estimated_cost_usd", 0.0)) for r in opra_results), 4),
                "details": opra_results,
            }

        # 6e. Dedicated 90-day 1-Minute Exchange Intraday Archive (8 flagship symbols, ~$0.14)
        if include_intraday_1m and _remaining_db_budget() >= 0.25:
            cat_1m = PointInTimeCatalog(intraday_db)
            try:
                res_1m = acquire_databento_bars(
                    cat_1m,
                    dataset="EQUS.MINI",
                    schema="ohlcv-1m",
                    symbols=ENRICHED_INTRADAY_FLAGSHIPS,
                    stype_in="raw_symbol",
                    start="2026-10-01",
                    end="2026-12-31",
                    max_cost_usd=min(0.50, _remaining_db_budget()),
                )
                report["databento_spent_usd"] += float(res_1m.get("estimated_cost_usd", 0.0))
                # Mirror recent 100 days of news/SEC/FRED/Finnhub events into the 1-minute DB for fast intraday OPSD
                lo_1m, hi_1m = cat_1m.time_bounds()
                synced_news = cat.news_between(lo_1m - 10.0 * 86400.0, hi_1m + 86400.0, limit=10_000)
                n_synced = cat_1m.ingest_news(synced_news)
                report["steps"]["intraday_1m_archive"] = {
                    **res_1m,
                    "news_events_synced": n_synced,
                    "stats": cat_1m.stats(),
                }
            except (OSError, ValueError, RuntimeError) as exc:
                report["steps"]["intraday_1m_error"] = str(exc)

    # 7. Export all main bars to NautilusTrader/Qlib Parquet
    try:
        from .venue_adapters import NautilusTraderBridge

        report["steps"]["parquet_export"] = NautilusTraderBridge.export_catalog_bars_to_parquet(
            cat,
            parquet_dir,
        )
    except (ImportError, OSError, ValueError) as exc:
        report["steps"]["parquet_error"] = str(exc)

    report["databento_spent_usd"] = round(float(report["databento_spent_usd"]), 4)
    report["main_catalog_stats"] = cat.stats()
    return report


def build_real_historical_catalog(
    db_path: str | Path,
    *,
    symbols: Sequence[str] = DEFAULT_UNIVERSE_SYMBOLS,
    start_date: str = "2021-01-01",
    include_options: bool = True,
    include_sec: bool = True,
    include_gdelt: bool = True,
    include_fnspid_hf: bool = False,
    max_sec_per_symbol: int = 60,
    max_gdelt_events: int = 200,
) -> dict[str, Any]:
    """One-shot real historical data acquirer populating a complete point-in-time SQLite catalog."""
    catalog = PointInTimeCatalog(db_path)
    report: dict[str, Any] = {"db_path": str(catalog.db_path), "steps": {}}

    # Prefer yfinance (includes real splits & dividends), falling back to Stooq if needed
    try:
        yf_res = acquire_yfinance_bars_and_actions(catalog, symbols, period="5y", interval="1d")
        report["steps"]["bars_yfinance"] = yf_res
        missing = [s for s in symbols if s.upper() not in yf_res["per_symbol"]]
    except ImportError:
        missing = list(symbols)

    if missing:
        report["steps"]["bars_stooq"] = acquire_stooq_bars(catalog, missing, start_date=start_date)

    if include_options:
        try:
            opt_syms = [s for s in symbols if s.upper() in {"SPY", "QQQ", "NVDA", "AAPL", "MSFT"}][:4]
            report["steps"]["options_yfinance"] = acquire_yfinance_option_chains(catalog, opt_syms, max_expiries_per_symbol=2)
        except (ImportError, OSError, ValueError) as exc:
            report["steps"]["options_error"] = str(exc)

    if include_sec:
        report["steps"]["sec_edgar"] = acquire_sec_edgar_bulk_submissions(
            catalog,
            symbols=symbols,
            max_filings_per_symbol=max_sec_per_symbol,
        )

    if include_gdelt:
        try:
            report["steps"]["gdelt_v2"] = acquire_gdelt_v2_latest(catalog, max_events=max_gdelt_events)
        except (OSError, ValueError, RuntimeError) as exc:
            report["steps"]["gdelt_error"] = str(exc)

    if include_fnspid_hf:
        try:
            report["steps"]["fnspid_hf"] = acquire_fnspid_slice(catalog, max_rows=1000)
        except (OSError, ValueError) as exc:
            report["steps"]["fnspid_error"] = str(exc)

    report["catalog_stats"] = catalog.stats()
    return report
