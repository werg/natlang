"""Production OMS Durability (SQLite WAL), Corporate Actions, Derivative Expiry, Market Hours, and Broker Reconciliation.

Hardens ``PaperExecutionEngine`` and ``ShadowPortfolioGroupManager`` for uninterrupted 24/7 live paper
and multi-week replay operation:
  1. **SQLite WAL Durable State Store**: Crash-safe atomic persistence for primary + shadow engines,
     idempotent ``client_order_id`` deduplication, fills, corporate actions, and kill-switch state.
  2. **Corporate Actions & Contract Lifecycle**:
     - Stock splits (adjusts shares, cost basis, open limit/stop prices, and quote marks without
       triggering false drawdown kill-switches).
     - Cash dividends (credits longs, debits short payment-in-lieu).
     - Option expiration settlement (auto-exercise ITM, expire OTM worthless, release margin).
     - Futures contract expiry cash settlement.
  3. **Live Safety Guards**:
     - Quote staleness circuit-breaker (blocks risk-increasing orders on stale/frozen quotes).
     - Order-rate & notional-velocity throttle (prevents runaway agent loops).
     - Market session calendar (US equities regular/extended/closed + 24/7 crypto + futures).
  4. **Broker Reconciliation**:
     - Compares local OMS positions/cash against live broker account snapshot (Alpaca/IBKR/CCXT)
       and halts new risk-increasing orders if drift exceeds tolerances until reconciled.
"""
from __future__ import annotations

import functools
import json
import math
import pickle
import sqlite3
import threading
from collections import deque
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

from .execution import (
    MarketQuote,
    Order,
    OrderSide,
    OrderStatus,
    PaperExecutionEngine,
    Position,
)
from .instruments import AssetClass, InstrumentSpec, OptionRight, infer_instrument_spec

# ---------------------------------------------------------------------------
# Market Session Calendar
# ---------------------------------------------------------------------------

_US_EASTERN = ZoneInfo("America/New_York")


def _nth_weekday_of_month(year: int, month: int, weekday: int, n: int) -> date:
    """Return the n-th occurrence (1-indexed) of ``weekday`` (0=Mon..6=Sun) in (year, month)."""
    first = date(year, month, 1)
    offset = (weekday - first.weekday()) % 7
    return first + timedelta(days=offset + 7 * (n - 1))


def _last_weekday_of_month(year: int, month: int, weekday: int) -> date:
    """Return the last occurrence of ``weekday`` (0=Mon..6=Sun) in (year, month)."""
    next_month = date(year + (month // 12), (month % 12) + 1, 1)
    last_day = next_month - timedelta(days=1)
    offset = (last_day.weekday() - weekday) % 7
    return last_day - timedelta(days=offset)


def _observed_us_holiday(d: date, *, observe_saturday_prev_year: bool = True) -> tuple[date, ...]:
    """Return actual date plus NYSE observed weekday if holiday falls on a weekend."""
    if d.weekday() == 5:  # Saturday -> observed Friday
        obs = d - timedelta(days=1)
        if not observe_saturday_prev_year and obs.year != d.year:
            return (d,)
        return (d, obs)
    if d.weekday() == 6:  # Sunday -> observed Monday
        return (d, d + timedelta(days=1))
    return (d,)


@functools.lru_cache(maxsize=64)
def _us_market_holidays(year: int) -> frozenset[tuple[int, int, int]]:
    """Major US equity/options market holidays (actual and NYSE-observed dates) for ``year``."""
    dates: list[date] = []
    # Fixed-date holidays (with weekend observation)
    dates.extend(_observed_us_holiday(date(year, 1, 1), observe_saturday_prev_year=False))  # New Year's Day
    dates.extend(_observed_us_holiday(date(year, 6, 19)))                                   # Juneteenth
    dates.extend(_observed_us_holiday(date(year, 7, 4)))                                    # Independence Day
    dates.extend(_observed_us_holiday(date(year, 12, 25)))                                  # Christmas Day
    # Floating US market holidays
    dates.append(_nth_weekday_of_month(year, 1, 0, 3))   # MLK Day (3rd Mon Jan)
    dates.append(_nth_weekday_of_month(year, 2, 0, 3))   # Presidents' Day (3rd Mon Feb)
    dates.append(_last_weekday_of_month(year, 5, 0))     # Memorial Day (Last Mon May)
    dates.append(_nth_weekday_of_month(year, 9, 0, 1))   # Labor Day (1st Mon Sep)
    dates.append(_nth_weekday_of_month(year, 11, 3, 4))  # Thanksgiving (4th Thu Nov)
    return frozenset((d.year, d.month, d.day) for d in dates)


def classify_market_session(
    timestamp: float,
    asset_class: AssetClass = AssetClass.EQUITY,
    *,
    extra_holidays_ymd: frozenset[tuple[int, int, int]] = frozenset(),
) -> str:
    """Classify active market session using DST-aware ``America/New_York`` time (crypto 24/7)."""
    if asset_class in (AssetClass.CRYPTO_SPOT, AssetClass.CRYPTO_PERP):
        return "24_7_OPEN"
    dt_et = datetime.fromtimestamp(float(timestamp), tz=_US_EASTERN)
    ymd_et = (dt_et.year, dt_et.month, dt_et.day)
    if ymd_et in extra_holidays_ymd or ymd_et in _us_market_holidays(dt_et.year):
        return "HOLIDAY_CLOSED"
    wd = dt_et.weekday()  # 0=Mon..6=Sun
    if asset_class in (AssetClass.FUTURE, AssetClass.FX):
        # Globex / FX closed Fri 17:00 ET to Sun 18:00 ET
        if wd == 5 or (wd == 4 and dt_et.hour >= 17) or (wd == 6 and dt_et.hour < 18):
            return "WEEKEND_CLOSED"
        return "GLOBEX_OPEN"
    # US Equities / ETFs / Options in exact DST-aware Eastern Time
    if wd >= 5:
        return "WEEKEND_CLOSED"
    mins_et = dt_et.hour * 60 + dt_et.minute
    if 4 * 60 <= mins_et < 9 * 60 + 30:
        return "PRE_MARKET"
    if 9 * 60 + 30 <= mins_et < 16 * 60:
        return "REGULAR"
    if 16 * 60 <= mins_et < 20 * 60:
        return "AFTER_HOURS"
    return "OVERNIGHT_CLOSED"


# ---------------------------------------------------------------------------
# Corporate Actions & Derivative Lifecycle Engine
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class CorporateAction:
    action_id: str
    symbol: str
    effective_ts: float
    kind: str  # "split" | "dividend" | "delist"
    ratio: float = 1.0          # e.g., 10.0 for a 10-for-1 forward split, 0.1 for 1-for-10 reverse
    cash_per_share: float = 0.0 # dividend amount or delisting cash settlement price


def apply_corporate_action(engine: PaperExecutionEngine, action: CorporateAction) -> dict[str, Any]:
    """Apply split, dividend, or delisting cleanly without triggering false drawdown kill-switches."""
    sym = action.symbol
    pos = engine.positions.get(sym)
    q = engine.quotes.get(sym)
    summary: dict[str, Any] = {"action_id": action.action_id, "symbol": sym, "kind": action.kind, "applied": False}

    if action.kind == "split":
        ratio = float(action.ratio)
        if ratio <= 0.0 or not math.isfinite(ratio):
            raise ValueError(f"Invalid split ratio: {ratio}")
        if pos is not None and abs(pos.qty) > 1e-12:
            pos.qty *= ratio
            pos.avg_cost /= ratio
            pos.last_price /= ratio
        if q is not None:
            engine.quotes[sym] = MarketQuote(
                symbol=q.symbol,
                timestamp=max(q.timestamp, action.effective_ts),
                open=q.open / ratio,
                high=q.high / ratio,
                low=q.low / ratio,
                close=q.close / ratio,
                volume=q.volume * ratio,
                bid=None if q.bid is None else q.bid / ratio,
                ask=None if q.ask is None else q.ask / ratio,
                adv=None if q.adv is None else q.adv * ratio,
                daily_vol=q.daily_vol,
                implied_vol=q.implied_vol,
                funding_rate=q.funding_rate,
                underlying_spot=q.underlying_spot,
            )
        # Adjust open order quantities and limit/stop prices
        for o in engine.orders.values():
            if o.symbol == sym and o.status in (OrderStatus.OPEN, OrderStatus.PENDING, OrderStatus.PARTIALLY_FILLED):
                o.qty *= ratio
                o.filled_qty *= ratio
                if o.limit_price is not None:
                    o.limit_price /= ratio
                if o.stop_price is not None:
                    o.stop_price /= ratio
                if o.trail_anchor is not None:
                    o.trail_anchor /= ratio
        summary["applied"] = True
        summary["ratio"] = ratio

    elif action.kind == "dividend":
        cash_ps = float(action.cash_per_share)
        if pos is not None and abs(pos.qty) > 1e-12:
            spec = engine.instruments.get(sym)
            mult = spec.multiplier if spec else 1.0
            # Longs receive dividend; shorts pay payment-in-lieu
            cash_delta = pos.qty * cash_ps * mult
            engine.cash += cash_delta
            pos.realized_pnl += cash_delta
            summary["applied"] = True
            summary["cash_delta"] = cash_delta

    elif action.kind == "delist":
        settle_px = float(action.cash_per_share)
        if pos is not None and abs(pos.qty) > 1e-12:
            spec = engine.instruments.get(sym)
            mult = spec.multiplier if spec else 1.0
            proceeds = pos.qty * settle_px * mult
            realized = pos.qty * (settle_px - pos.avg_cost) * mult
            engine.cash += proceeds
            pos.realized_pnl += realized
            pos.qty = 0.0
            pos.avg_cost = 0.0
            summary["applied"] = True
            summary["settlement_proceeds"] = proceeds
        for o in engine.orders.values():
            if o.symbol == sym and o.status in (OrderStatus.OPEN, OrderStatus.PENDING, OrderStatus.PARTIALLY_FILLED):
                o.status = OrderStatus.CANCELLED
                o.reject_reason = "symbol_delisted"

    engine.audit_log.append({"ts": action.effective_ts, "event": "corporate_action", **summary})
    return summary


def settle_expired_derivatives(engine: PaperExecutionEngine, *, now_ts: float) -> list[dict[str, Any]]:
    """Auto-settle expired options (ITM cash settlement / OTM expire worthless) and expired futures."""
    settled: list[dict[str, Any]] = []
    for sym, pos in list(engine.positions.items()):
        if abs(pos.qty) <= 1e-12:
            continue
        spec = engine.instruments.get(sym)
        if spec is None or spec.expiry_ts is None or float(now_ts) < float(spec.expiry_ts):
            continue

        if spec.asset_class == AssetClass.OPTION and spec.strike is not None and spec.option_right is not None:
            spot = engine.mark_price(spec.root_underlying)
            if spot <= 0.0:
                q = engine.quotes.get(sym)
                spot = q.underlying_spot if (q and q.underlying_spot) else spec.strike
            intrinsic = (
                max(0.0, spot - spec.strike)
                if spec.option_right == OptionRight.CALL
                else max(0.0, spec.strike - spot)
            )
            payoff = pos.qty * intrinsic * spec.multiplier
            realized = pos.qty * (intrinsic - pos.avg_cost) * spec.multiplier
            engine.cash += payoff
            pos.realized_pnl += realized
            closed_qty = pos.qty
            pos.qty = 0.0
            pos.avg_cost = 0.0
            pos.last_price = intrinsic
            rec = {
                "symbol": sym,
                "asset_class": "option",
                "closed_qty": closed_qty,
                "underlying_spot": spot,
                "strike": spec.strike,
                "intrinsic": intrinsic,
                "cash_settlement": payoff,
                "realized_pnl": realized,
                "itm": intrinsic > 0.0,
            }
            settled.append(rec)
            engine.audit_log.append({"ts": now_ts, "event": "option_expiry_settlement", **rec})

        elif spec.asset_class == AssetClass.FUTURE:
            mark = engine.mark_price(sym)
            realized = pos.qty * (mark - pos.avg_cost) * spec.multiplier
            engine.cash += realized
            pos.realized_pnl += realized
            closed_qty = pos.qty
            pos.qty = 0.0
            pos.avg_cost = 0.0
            rec = {
                "symbol": sym,
                "asset_class": "future",
                "closed_qty": closed_qty,
                "settlement_price": mark,
                "realized_pnl": realized,
            }
            settled.append(rec)
            engine.audit_log.append({"ts": now_ts, "event": "future_expiry_settlement", **rec})

    # Cancel any resting orders on expired contracts
    for o in engine.orders.values():
        spec = engine.instruments.get(o.symbol)
        if (
            spec is not None
            and spec.expiry_ts is not None
            and float(now_ts) >= float(spec.expiry_ts)
            and o.status in (OrderStatus.OPEN, OrderStatus.PENDING, OrderStatus.PARTIALLY_FILLED)
        ):
            o.status = OrderStatus.CANCELLED
            o.reject_reason = "contract_expired"
    return settled


# ---------------------------------------------------------------------------
# Live Safety Controller: Staleness Circuit-Breaker, Throttles, Idempotency & Reconciliation
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class LiveSafetyConfig:
    max_quote_staleness_seconds: float = 120.0
    max_orders_per_minute: int = 30
    max_notional_per_minute_ratio: float = 0.50  # fraction of equity
    position_drift_tolerance_qty: float = 1e-4
    cash_drift_tolerance_ratio: float = 0.005
    enforce_market_hours: bool = False
    allow_extended_hours: bool = True


@dataclass(frozen=True)
class ReconciliationReport:
    ok: bool
    cash_drift: float
    position_drifts: dict[str, dict[str, float]]
    reasons: tuple[str, ...]


class ProductionOrderGuard:
    """Wraps ``PaperExecutionEngine`` with idempotency, staleness checks, rate throttles, and broker reconciliation."""

    def __init__(
        self,
        engine: PaperExecutionEngine,
        *,
        config: LiveSafetyConfig | None = None,
        state_store: DurableTradingStateStore | None = None,
        idempotency_key: str | None = None,
    ) -> None:
        self.engine = engine
        self.config = config or LiveSafetyConfig()
        self.state_store = state_store
        self._idempotency_kv_key = idempotency_key or f"client_order_ids:{engine.portfolio_id}"
        self._client_order_ids: dict[str, str] = {}  # client_order_id -> order_id
        if self.state_store is not None:
            persisted = self.state_store.get_kv(self._idempotency_kv_key, default={})
            if isinstance(persisted, Mapping):
                self._client_order_ids = {str(k): str(v) for k, v in persisted.items()}
        self._order_timestamps: deque[float] = deque()
        self._notional_window: deque[tuple[float, float]] = deque()
        self.reconciliation_halted: bool = False
        self.reconciliation_halt_reason: str = ""

    def _persist_client_order_ids(self, *, ts: float) -> None:
        if self.state_store is not None:
            self.state_store.put_kv(self._idempotency_kv_key, dict(self._client_order_ids), ts=ts)

    def submit_idempotent(
        self,
        order: Order,
        *,
        client_order_id: str,
        wall_now_ts: float | None = None,
    ) -> Order:
        """Submit an order with strict client-ID deduplication and live operational circuit-breakers."""
        if client_order_id in self._client_order_ids:
            existing_id = self._client_order_ids[client_order_id]
            existing = self.engine.orders.get(existing_id)
            if existing is not None:
                return existing
            order.order_id = existing_id
            order.status = OrderStatus.REJECTED
            order.reject_reason = f"duplicate_client_order_id:{client_order_id}"
            self.engine.orders[existing_id] = order
            return order

        now = float(self.engine.now_ts if wall_now_ts is None else wall_now_ts)
        q = self.engine.quotes.get(order.symbol)
        spec = self.engine.instruments.get(order.symbol) or InstrumentSpec.equity(order.symbol)

        # Check if order is strictly risk-reducing (exits are always allowed unless quote missing)
        cur_qty = self.engine.positions[order.symbol].qty if order.symbol in self.engine.positions else 0.0
        signed = order.qty if order.side == OrderSide.BUY else -order.qty
        next_qty = cur_qty + signed
        is_exit = abs(next_qty) < abs(cur_qty) and (
            abs(next_qty) <= 1e-12 or cur_qty == 0.0 or math.copysign(1.0, next_qty) == math.copysign(1.0, cur_qty)
        )

        reject_reasons: list[str] = []
        if self.reconciliation_halted and not is_exit:
            reject_reasons.append(f"broker_reconciliation_halted:{self.reconciliation_halt_reason}")

        if q is None:
            reject_reasons.append(f"missing_quote:{order.symbol}")
        else:
            age = max(0.0, now - q.timestamp)
            if age > self.config.max_quote_staleness_seconds and not is_exit:
                reject_reasons.append(f"stale_quote:{age:.1f}s>{self.config.max_quote_staleness_seconds:.1f}s")

        if self.config.enforce_market_hours and not is_exit:
            sess = classify_market_session(now, spec.asset_class)
            closed_set = {"HOLIDAY_CLOSED", "WEEKEND_CLOSED", "OVERNIGHT_CLOSED"}
            if not self.config.allow_extended_hours:
                closed_set |= {"PRE_MARKET", "AFTER_HOURS"}
            if sess in closed_set:
                reject_reasons.append(f"market_closed:{sess}")

        # Sliding 60s order-rate & notional-velocity throttles (only prune if no prior hard rejection)
        if not reject_reasons:
            while self._order_timestamps and (now - self._order_timestamps[0]) > 60.0:
                self._order_timestamps.popleft()
            while self._notional_window and (now - self._notional_window[0][0]) > 60.0:
                self._notional_window.popleft()

        if len(self._order_timestamps) >= self.config.max_orders_per_minute and not is_exit:
            reject_reasons.append(f"order_rate_throttle:{len(self._order_timestamps)}/min")

        est_notional = abs(order.qty) * (q.mid if q else 0.0) * spec.multiplier
        recent_notional = sum(v for _, v in self._notional_window)
        eq = max(1e-6, self.engine.equity())
        if ((recent_notional + est_notional) / eq) > self.config.max_notional_per_minute_ratio and not is_exit:
            reject_reasons.append(
                f"notional_velocity_throttle:{(recent_notional + est_notional) / eq:.2f}>{self.config.max_notional_per_minute_ratio:.2f}"
            )

        if reject_reasons:
            order.status = OrderStatus.REJECTED
            order.reject_reason = "; ".join(reject_reasons)
            order.created_ts = now
            self.engine.orders[order.order_id] = order
            self.engine.rms_rejections += 1
            self._client_order_ids[client_order_id] = order.order_id
            self._persist_client_order_ids(ts=now)
            return order

        res = self.engine.submit_order(order)
        self._client_order_ids[client_order_id] = res.order_id
        self._persist_client_order_ids(ts=now)
        self._order_timestamps.append(now)
        self._notional_window.append((now, est_notional))
        return res

    def reconcile_with_broker_snapshot(
        self,
        *,
        broker_cash: float,
        broker_positions: Mapping[str, float],
        auto_adopt_on_drift: bool = False,
        reconciled_symbols: Sequence[str] | set[str] | None = None,
    ) -> ReconciliationReport:
        """Compare local OMS against live paper/real broker snapshot; halt new entries on material drift.

        When ``reconciled_symbols`` is provided (multi-venue portfolios where this broker only
        custodies a subset of symbols, e.g. US equities on Alpaca while crypto perps are simulated
        locally), reconciliation scopes position drift checks and adoption strictly to
        ``reconciled_symbols | set(broker_positions.keys())`` and preserves non-broker positions
        and local cash accounting while non-broker positions are open.
        """
        reasons: list[str] = []
        scoped_syms = (
            {str(s).upper() for s in reconciled_symbols} | {str(s).upper() for s in broker_positions.keys()}
            if reconciled_symbols is not None
            else None
        )
        has_unscoped_local_positions = (
            scoped_syms is not None
            and any(
                str(s).upper() not in scoped_syms and abs(p.qty) > self.config.position_drift_tolerance_qty
                for s, p in self.engine.positions.items()
            )
        )

        cash_drift = float(broker_cash) - float(self.engine.cash)
        eq = max(1.0, self.engine.equity())
        if not has_unscoped_local_positions and abs(cash_drift) / eq > self.config.cash_drift_tolerance_ratio:
            reasons.append(f"cash_drift:${cash_drift:+.2f}")

        drifts: dict[str, dict[str, float]] = {}
        local_syms = {
            s
            for s, p in self.engine.positions.items()
            if abs(p.qty) > self.config.position_drift_tolerance_qty
            and (scoped_syms is None or str(s).upper() in scoped_syms)
        }
        all_syms = set(broker_positions.keys()) | local_syms
        for sym in sorted(all_syms):
            b_qty = float(broker_positions.get(sym, 0.0))
            l_qty = self.engine.positions[sym].qty if sym in self.engine.positions else 0.0
            diff = b_qty - l_qty
            if abs(diff) > self.config.position_drift_tolerance_qty:
                drifts[sym] = {"broker_qty": b_qty, "local_qty": l_qty, "diff": diff}
                reasons.append(f"pos_drift:{sym}({diff:+.4f})")

        ok = len(reasons) == 0
        if not ok:
            if auto_adopt_on_drift:
                if not has_unscoped_local_positions:
                    self.engine.cash = float(broker_cash)
                for sym, info in drifts.items():
                    b_qty = info["broker_qty"]
                    if sym not in self.engine.instruments:
                        self.engine.register_instrument(infer_instrument_spec(sym))
                    if sym in self.engine.positions:
                        self.engine.positions[sym].qty = b_qty
                        if abs(b_qty) <= 1e-12:
                            self.engine.positions[sym].qty = 0.0
                            self.engine.positions[sym].avg_cost = 0.0
                    elif abs(b_qty) > 1e-12:
                        mark = self.engine.mark_price(sym)
                        self.engine.positions[sym] = Position(
                            symbol=sym,
                            qty=b_qty,
                            avg_cost=mark,
                            last_price=mark,
                        )
                self.reconciliation_halted = False
                self.reconciliation_halt_reason = ""
            else:
                self.reconciliation_halted = True
                self.reconciliation_halt_reason = "; ".join(reasons)
        else:
            self.reconciliation_halted = False
            self.reconciliation_halt_reason = ""

        return ReconciliationReport(
            ok=ok,
            cash_drift=cash_drift,
            position_drifts=drifts,
            reasons=tuple(reasons),
        )


# ---------------------------------------------------------------------------
# SQLite WAL Crash-Safe Durable State Store (Primary + Active Shadow Portfolios)
# ---------------------------------------------------------------------------


class DurableTradingStateStore:
    """Crash-safe SQLite WAL persistence for primary engine, active shadow portfolios, and metadata."""

    def __init__(self, db_path: str | Path) -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), timeout=30.0)
        conn.execute("PRAGMA journal_mode=WAL;")
        conn.execute("PRAGMA synchronous=FULL;")
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS engine_snapshots (
                    portfolio_id TEXT PRIMARY KEY,
                    role TEXT NOT NULL,
                    updated_ts REAL NOT NULL,
                    state_blob BLOB NOT NULL
                );
                CREATE TABLE IF NOT EXISTS kv_state (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL,
                    updated_ts REAL NOT NULL
                );
                """
            )

    def save_engine(self, engine: PaperExecutionEngine, *, role: str = "primary") -> None:
        blob = pickle.dumps(engine, protocol=pickle.HIGHEST_PROTOCOL)
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO engine_snapshots (portfolio_id, role, updated_ts, state_blob)
                VALUES (?, ?, ?, ?)
                ON CONFLICT(portfolio_id) DO UPDATE SET
                    role=excluded.role,
                    updated_ts=excluded.updated_ts,
                    state_blob=excluded.state_blob
                """,
                (engine.portfolio_id, str(role), float(engine.now_ts), blob),
            )

    def load_engine(self, portfolio_id: str) -> PaperExecutionEngine | None:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT state_blob FROM engine_snapshots WHERE portfolio_id = ?",
                (portfolio_id,),
            ).fetchone()
            if row is None:
                return None
            return pickle.loads(row[0])

    def load_all_shadows(self) -> dict[str, PaperExecutionEngine]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT portfolio_id, state_blob FROM engine_snapshots WHERE role = 'shadow'"
            ).fetchall()
            return {str(pid): pickle.loads(blob) for pid, blob in rows}

    def delete_engine(self, portfolio_id: str) -> None:
        with self._lock, self._connect() as conn:
            conn.execute("DELETE FROM engine_snapshots WHERE portfolio_id = ?", (portfolio_id,))

    def put_kv(self, key: str, value: Any, *, ts: float = 0.0) -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                """
                INSERT INTO kv_state (key, value_json, updated_ts)
                VALUES (?, ?, ?)
                ON CONFLICT(key) DO UPDATE SET value_json=excluded.value_json, updated_ts=excluded.updated_ts
                """,
                (str(key), json.dumps(value, ensure_ascii=False), float(ts)),
            )

    def get_kv(self, key: str, default: Any = None) -> Any:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT value_json FROM kv_state WHERE key = ?", (str(key),)).fetchone()
            if row is None:
                return default
            return json.loads(row[0])


# ---------------------------------------------------------------------------
# Broker vs Shadow Fill Slippage Calibration Auditor
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class SlippageAuditRecord:
    timestamp: float
    symbol: str
    side: str
    qty: float
    shadow_fill_price: float
    broker_fill_price: float
    adverse_drift_bps: float  # > 0 means broker fill was WORSE than simulated shadow fill


class BrokerSlippageAuditor:
    """Tracks live paper/real broker fills vs simulated shadow fills to catch optimistic slippage assumptions."""

    def __init__(self, *, alert_mean_adverse_bps: float = 10.0) -> None:
        self.alert_mean_adverse_bps = float(alert_mean_adverse_bps)
        self.records: list[SlippageAuditRecord] = []

    def record_comparison(
        self,
        *,
        timestamp: float,
        symbol: str,
        side: OrderSide | str,
        qty: float,
        shadow_fill_price: float,
        broker_fill_price: float,
    ) -> SlippageAuditRecord:
        s_val = side.value if isinstance(side, OrderSide) else str(side).lower()
        ref = max(1e-9, float(shadow_fill_price))
        if s_val == "buy":
            drift_bps = ((float(broker_fill_price) - ref) / ref) * 1e4
        else:
            drift_bps = ((ref - float(broker_fill_price)) / ref) * 1e4
        rec = SlippageAuditRecord(
            timestamp=float(timestamp),
            symbol=symbol,
            side=s_val,
            qty=float(qty),
            shadow_fill_price=float(shadow_fill_price),
            broker_fill_price=float(broker_fill_price),
            adverse_drift_bps=float(drift_bps),
        )
        self.records.append(rec)
        return rec

    def summary(self) -> dict[str, Any]:
        if not self.records:
            return {"count": 0, "mean_adverse_bps": 0.0, "max_adverse_bps": 0.0, "model_optimistic_alert": False}
        drifts = [r.adverse_drift_bps for r in self.records]
        mean_d = sum(drifts) / len(drifts)
        max_d = max(drifts)
        return {
            "count": len(self.records),
            "mean_adverse_bps": round(mean_d, 3),
            "max_adverse_bps": round(max_d, 3),
            "model_optimistic_alert": bool(mean_d > self.alert_mean_adverse_bps),
        }
