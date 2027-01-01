"""Tests for installed venue SDKs, resilient WebSocket reconnect/gap-backfill, order callbacks, option chains, and Parquet bridge."""
from __future__ import annotations

import asyncio
import json
import sys
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(REPO_ROOT / "training" / "neuralese"))

from natlang_neuralese.trading import (
    AlpacaVenueAdapter,
    BrokerSlippageAuditor,
    MarketQuote,
    NautilusTraderBridge,
    OptionChainQuote,
    OrderStatusEvent,
    PointInTimeCatalog,
    ResilientWebSocketStream,
    venue_sdk_status,
)


def test_option_chain_point_in_time_catalog_provenance_and_parquet_bridge(tmp_path: Path):
    cat = PointInTimeCatalog(tmp_path / "opts.sqlite")
    t0 = 1_735_830_600.0
    t1 = t0 + 86400.0

    cat.ingest_quotes([
        MarketQuote("SPY", t0, 500, 502, 499, 501, volume=5_000_000.0),
        MarketQuote("SPY", t1, 501, 505, 500, 504, volume=4_800_000.0),
    ])
    cat.ingest_option_chains([
        OptionChainQuote(t0, "SPY", "SPY_250221_C_500", t0 + 30 * 86400, 500.0, "call", 10.2, 10.4, 10.3, implied_vol=0.18, delta=0.52, underlying_spot=501.0),
        OptionChainQuote(t1, "SPY", "SPY_250221_C_500", t0 + 30 * 86400, 500.0, "call", 12.1, 12.3, 12.2, implied_vol=0.19, delta=0.58, underlying_spot=504.0),
    ])
    cat.record_provenance(
        record_id="test_src",
        source="unit_test",
        license_tier="public_research",
        ingested_ts=t1,
        row_count=2,
        min_ts=t0,
        max_ts=t1,
    )

    # Strict point-in-time option chain lookup at t0 MUST NOT see t1!
    snap_t0 = cat.query_option_chain_at("SPY", as_of_ts=t0 + 10.0)
    assert len(snap_t0) == 1 and snap_t0[0].last == 10.3
    snap_t1 = cat.query_option_chain_at("SPY", as_of_ts=t1 + 10.0)
    assert len(snap_t1) == 1 and snap_t1[0].last == 12.2

    stats = cat.stats()
    assert stats["bars"] == 2 and stats["option_quotes"] == 2 and len(stats["provenance"]) == 1

    # NautilusTrader / Qlib Parquet export verification (runs when pyarrow is installed)
    try:
        import pyarrow.parquet as pq
    except ImportError:
        pytest.skip("pyarrow not installed in this interpreter")
    pq_res = NautilusTraderBridge.export_catalog_bars_to_parquet(cat, tmp_path / "parquet")
    assert pq_res["symbols_exported"] == 1
    table = pq.read_table(pq_res["files"]["SPY"])
    assert table.num_rows == 2 and "ts_event_ns" in table.column_names


def test_alpaca_trade_update_callbacks_and_slippage_audit():
    auditor = BrokerSlippageAuditor(alert_mean_adverse_bps=5.0)
    adapter = AlpacaVenueAdapter(api_key="test", api_secret="secret", paper=True, slippage_auditor=auditor)
    adapter._shadow_expected_price["cid_99"] = 100.00
    seen: list[OrderStatusEvent] = []
    adapter.order_callbacks.append(seen.append)

    ev = adapter.handle_trade_update({
        "event": "fill",
        "order": {
            "id": "alp_1",
            "client_order_id": "cid_99",
            "symbol": "NVDA",
            "side": "buy",
            "status": "filled",
            "filled_qty": "50",
            "filled_avg_price": "100.12",
        },
    })
    assert ev.venue == "alpaca" and ev.filled_qty == 50.0 and len(seen) == 1
    asum = auditor.summary()
    assert asum["count"] == 1 and asum["mean_adverse_bps"] > 10.0 and asum["model_optimistic_alert"] is True


def test_resilient_websocket_reconnect_sequence_gap_and_rest_backfill():
    websockets = pytest.importorskip("websockets")

    async def _run() -> None:
        conn_count = {"n": 0}
        received: list[dict[str, object]] = []
        backfills: list[tuple[float, float]] = []

        async def _server_handler(ws) -> None:
            conn_count["n"] += 1
            await ws.recv()  # consume subscribe message
            if conn_count["n"] == 1:
                await ws.send(json.dumps({"seq": 1, "sym": "SPY", "px": 500.0}))
                # Force abrupt disconnect to test reconnect + backfill
                await ws.close(code=1011, reason="simulated drop")
            else:
                # Jump seq 1 -> 4 to trigger sequence-gap detection + backfill!
                await ws.send(json.dumps({"seq": 4, "sym": "SPY", "px": 502.0}))
                await ws.send(json.dumps({"seq": 5, "sym": "SPY", "px": 502.5}))

        async def _backfill(t_from: float, t_to: float) -> int:
            backfills.append((t_from, t_to))
            return 2

        async with websockets.serve(_server_handler, "127.0.0.1", 0) as server:
            port = server.sockets[0].getsockname()[1]
            stream = ResilientWebSocketStream(
                name="test_ws",
                url=f"ws://127.0.0.1:{port}",
                subscribe_payloads=[{"action": "subscribe", "symbols": ["SPY"]}],
                on_message=received.append,
                backfill_fn=_backfill,
                seq_field="seq",
                heartbeat_timeout_s=5.0,
                base_backoff_s=0.05,
                max_backoff_s=0.2,
            )
            metrics = await stream.run(max_messages=3)
            assert metrics.messages_received == 3
            assert metrics.reconnects >= 1
            assert metrics.gaps_detected == 1
            assert metrics.backfill_calls >= 2  # once on reconnect, once on seq gap
            assert len(received) == 3 and len(backfills) >= 2

    asyncio.run(_run())


def test_venue_sdk_status_reports_installed_packages_cleanly():
    status = venue_sdk_status()
    assert set(status.keys()) == {"alpaca_py", "ccxt", "ib_async", "databento", "nautilus_trader"}
    # When running inside `.venv-trading`, all 5 production SDKs must be installed and importable
    if ".venv-trading" in sys.executable:
        assert all(status.values()), f"Expected all venue SDKs in .venv-trading, got {status}"


def test_compute_fred_publication_ts_eliminates_lookahead_and_respects_realtime_start():
    from datetime import UTC, datetime

    from natlang_neuralese.trading.historical_acquire import compute_fred_publication_ts

    # Monthly releases: FRED dates them on the 1st of reference month -> must shift past real-world release
    payems_nov = compute_fred_publication_ts("PAYEMS", "2026-11-01")
    assert payems_nov == datetime(2026, 12, 10, 13, 30, tzinfo=UTC).timestamp()

    # Year rollover for December reference month
    unrate_dec = compute_fred_publication_ts("UNRATE", "2026-12-01")
    assert unrate_dec == datetime(2027, 1, 10, 13, 30, tzinfo=UTC).timestamp()

    cpi_nov = compute_fred_publication_ts("CPIAUCSL", "2026-11-01")
    assert cpi_nov == datetime(2026, 12, 18, 13, 30, tzinfo=UTC).timestamp()

    indpro_nov = compute_fred_publication_ts("INDPRO", "2026-11-01")
    assert indpro_nov == datetime(2026, 12, 20, 14, 15, tzinfo=UTC).timestamp()

    umcsent_nov = compute_fred_publication_ts("UMCSENT", "2026-11-01")
    assert umcsent_nov == datetime(2026, 11, 28, 15, 0, tzinfo=UTC).timestamp()

    # Weekly ICSA: Saturday reference -> Thursday (+5 days) at 13:30 UTC
    icsa = compute_fred_publication_ts("ICSA", "2026-11-07")
    assert icsa == datetime(2026, 11, 12, 13, 30, tzinfo=UTC).timestamp()

    # Daily EOD market/yield/credit series -> strictly after US market close (22:00 UTC), NEVER 13:30 UTC
    for daily_sid in ("DGS10", "DGS2", "DGS30", "T10Y2Y", "T10YIE", "BAMLH0A0HYM2", "BAMLC0A0CM", "VIXCLS", "DTWEXBGS", "DFF"):
        ts = compute_fred_publication_ts(daily_sid, "2026-11-05")
        assert ts == datetime(2026, 11, 5, 22, 0, tzinfo=UTC).timestamp(), f"Wrong EOD ts for {daily_sid}"

    # ALFRED realtime_start: max(conservative_ts, realtime_start_ts)
    delayed = compute_fred_publication_ts("PAYEMS", "2026-11-01", realtime_start="2026-12-15")
    assert delayed == datetime(2026, 12, 15, 13, 30, tzinfo=UTC).timestamp()
    earlier = compute_fred_publication_ts("PAYEMS", "2026-11-01", realtime_start="2026-12-04")
    assert earlier == datetime(2026, 12, 10, 13, 30, tzinfo=UTC).timestamp()


def test_acquire_fred_sec_delisted_and_idempotent_pit_repair(tmp_path: Path, monkeypatch):
    import io
    from datetime import UTC, datetime

    from natlang_neuralese.trading.feeds import NewsEvent
    from natlang_neuralese.trading.historical_acquire import (
        acquire_fred_historical_macro,
        acquire_sec_edgar_bulk_submissions,
        compute_fred_publication_ts,
        record_delisted_lifecycles,
        repair_catalog_pit_timestamps,
    )

    cat = PointInTimeCatalog(tmp_path / "pit_acq.sqlite")

    class _FakeResp:
        def __init__(self, payload: dict):
            self._buf = io.BytesIO(json.dumps(payload).encode("utf-8"))

        def read(self) -> bytes:
            return self._buf.read()

        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

    # 1. Mock FRED API for PAYEMS (with ALFRED delayed realtime_start) and DGS10 (with query-echo realtime_start)
    def _fake_fred_urlopen(req, timeout=20.0):
        url = req.full_url if hasattr(req, "full_url") else str(req)
        if "series_id=PAYEMS" in url:
            return _FakeResp(
                {
                    "realtime_start": "2026-12-30",
                    "observations": [
                        {"date": "2026-10-01", "value": "159000", "realtime_start": "2026-11-06"},
                        {"date": "2026-11-01", "value": "159250", "realtime_start": "2026-12-14"},
                    ],
                }
            )
        if "series_id=DGS10" in url:
            return _FakeResp(
                {
                    "realtime_start": "2026-12-30",
                    "observations": [
                        {"date": "2026-11-04", "value": "4.20", "realtime_start": "2026-12-30"},
                        {"date": "2026-11-05", "value": "4.35", "realtime_start": "2026-12-30"},
                    ],
                }
            )
        return _FakeResp({"observations": []})

    monkeypatch.setattr("urllib.request.urlopen", _fake_fred_urlopen)
    fred_res = acquire_fred_historical_macro(cat, start_date="2026-10-01", api_key="test-key")
    assert fred_res["events_ingested"] == 2
    ev_by_id = {e.event_id: e for e in cat.news_between(0.0, 2_000_000_000.0, limit=50)}
    # PAYEMS took max(Dec 10 13:30, Dec 14 13:30) = Dec 14 13:30 UTC
    assert ev_by_id["fred_PAYEMS_2026-11-01"].timestamp == datetime(2026, 12, 14, 13, 30, tzinfo=UTC).timestamp()
    # DGS10 ignored query-echo realtime_start=2026-12-30 and stamped at 2026-11-05 22:00 UTC
    assert ev_by_id["fred_DGS10_2026-11-05"].timestamp == datetime(2026, 11, 5, 22, 0, tzinfo=UTC).timestamp()

    # 2. Mock SEC EDGAR bulk submissions: one with acceptanceDateTime, one falling back to filingDate
    def _fake_sec_urlopen(req, timeout=20.0):
        return _FakeResp(
            {
                "name": "NVIDIA CORP",
                "filings": {
                    "recent": {
                        "form": ["8-K", "10-Q"],
                        "acceptanceDateTime": ["2026-11-05T20:15:00.000Z", ""],
                        "filingDate": ["2026-11-05", "2026-11-06"],
                        "accessionNumber": ["0001045810-26-000001", "0001045810-26-000002"],
                        "items": [["2.02"], []],
                        "primaryDocDescription": ["8-K", "10-Q"],
                    }
                },
            }
        )

    monkeypatch.setattr("urllib.request.urlopen", _fake_sec_urlopen)
    sec_res = acquire_sec_edgar_bulk_submissions(cat, symbols=["NVDA"], throttle_seconds=0.0)
    assert sec_res["filings_ingested"] == 2
    ev_by_id = {e.event_id: e for e in cat.news_between(0.0, 2_000_000_000.0, limit=50)}
    assert ev_by_id["sec_0001045810-26-000001"].timestamp == datetime(2026, 11, 5, 20, 15, 0, tzinfo=UTC).timestamp()
    # Fallback filingDate stamped at 22:00 UTC (NEVER 00:00 UTC!)
    assert ev_by_id["sec_0001045810-26-000002"].timestamp == datetime(2026, 11, 6, 22, 0, 0, tzinfo=UTC).timestamp()

    # 3. record_delisted_lifecycles also inserts a 'delist' corporate action at final bar close price
    t_sivb_1 = datetime(2023, 3, 8, 21, 0, tzinfo=UTC).timestamp()
    t_sivb_2 = datetime(2023, 3, 9, 21, 0, tzinfo=UTC).timestamp()
    cat.ingest_quotes(
        [
            MarketQuote("SIVB", t_sivb_1, 265.0, 268.0, 260.0, 262.0, volume=2_000_000.0),
            MarketQuote("SIVB", t_sivb_2, 180.0, 185.0, 100.0, 106.04, volume=18_000_000.0),
        ]
    )
    delist_res = record_delisted_lifecycles(cat, delisted_symbols=["SIVB"])
    assert delist_res["delisted_lifecycles_recorded"] == 1
    assert delist_res["delist_actions_inserted"] == 1
    with cat._connect() as conn:
        ca_row = conn.execute(
            "SELECT kind, effective_ts, cash_per_share FROM corporate_actions WHERE symbol = 'SIVB'"
        ).fetchone()
    assert ca_row is not None
    assert ca_row[0] == "delist"
    assert abs(float(ca_row[1]) - t_sivb_2) < 1e-6
    assert abs(float(ca_row[2]) - 106.04) < 1e-6

    # 4. repair_catalog_pit_timestamps fixes all 4 legacy defects idempotently
    legacy_db = tmp_path / "legacy_repair.sqlite"
    lcat = PointInTimeCatalog(legacy_db)
    t_nov1_1330 = datetime(2026, 11, 1, 13, 30, tzinfo=UTC).timestamp()
    t_nov5_1330 = datetime(2026, 11, 5, 13, 30, tzinfo=UTC).timestamp()
    t_sec_midnight = datetime(2026, 11, 6, 0, 0, tzinfo=UTC).timestamp()
    t_sec_intraday = datetime(2026, 11, 6, 16, 45, tzinfo=UTC).timestamp()
    lcat.ingest_news(
        [
            NewsEvent("fred_PAYEMS_2026-11-01", t_nov1_1330, "fred_macro", "PAYEMS", "", ("SPY",), category="macro", authority_tier=None),
            NewsEvent("fred_DGS10_2026-11-05", t_nov5_1330, "fred_macro", "DGS10", "", ("TLT",), category="macro", authority_tier=4),
            NewsEvent("sec_legacy_midnight", t_sec_midnight, "sec_edgar", "SEC 10-Q", "", ("NVDA",), category="filing_10q", authority_tier=None),
            NewsEvent("sec_exact_intraday", t_sec_intraday, "sec_edgar", "SEC 8-K", "", ("NVDA",), category="filing_8k", authority_tier=4),
            NewsEvent("wire_null_tier", t_sec_intraday, "finnhub:reuters", "Reuters alert", "", ("NVDA",), category="news", authority_tier=None),
        ]
    )
    t_frc_end = datetime(2023, 5, 1, 21, 0, tzinfo=UTC).timestamp()
    lcat.ingest_quotes([MarketQuote("FRC", t_frc_end, 4.0, 4.5, 3.0, 3.51, volume=50_000_000.0)])
    lcat.register_symbol_lifecycle("FRC", listed_ts=t_frc_end - 86400.0, delisted_ts=t_frc_end, sector="financials")

    rep1 = repair_catalog_pit_timestamps(legacy_db)
    assert rep1["fred_timestamps_repaired"] == 2
    assert rep1["sec_timestamps_repaired"] == 1
    assert rep1["delist_actions_added"] == 1
    assert rep1["authority_tiers_backfilled"] == 3
    assert rep1["total_repaired"] == 7

    repaired_ev = {e.event_id: e for e in lcat.news_between(0.0, 2_000_000_000.0, limit=50)}
    assert repaired_ev["fred_PAYEMS_2026-11-01"].timestamp == compute_fred_publication_ts("PAYEMS", "2026-11-01")
    assert repaired_ev["fred_DGS10_2026-11-05"].timestamp == compute_fred_publication_ts("DGS10", "2026-11-05")
    assert repaired_ev["sec_legacy_midnight"].timestamp == datetime(2026, 11, 6, 22, 0, tzinfo=UTC).timestamp()
    assert repaired_ev["sec_exact_intraday"].timestamp == t_sec_intraday
    assert repaired_ev["fred_PAYEMS_2026-11-01"].authority_tier == 4
    assert repaired_ev["sec_legacy_midnight"].authority_tier == 4
    assert repaired_ev["wire_null_tier"].authority_tier == 3

    with lcat._connect() as conn:
        frc_ca = conn.execute(
            "SELECT kind, cash_per_share FROM corporate_actions WHERE symbol = 'FRC'"
        ).fetchone()
    assert frc_ca is not None and frc_ca[0] == "delist" and abs(float(frc_ca[1]) - 3.51) < 1e-6

    # Second run MUST be a complete no-op (strictly idempotent)
    rep2 = repair_catalog_pit_timestamps(legacy_db)
    assert rep2["total_repaired"] == 0
    assert rep2 == {
        "fred_timestamps_repaired": 0,
        "sec_timestamps_repaired": 0,
        "delist_actions_added": 0,
        "authority_tiers_backfilled": 0,
        "total_repaired": 0,
    }
