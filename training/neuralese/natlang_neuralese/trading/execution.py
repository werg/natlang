"""Institutional OMS / EMS / RMS and deterministic multi-asset Paper & Shadow Execution Engine.

Supports:
  - Full order suite: MARKET, LIMIT, STOP, STOP_LIMIT, TRAILING_STOP, MOC, TWAP, VWAP, ICEBERG,
    POST_ONLY, plus OCO, OTO, BRACKET, and atomic MULTI-LEG COMBO contingencies.
  - Microstructure-realistic fill simulation: half-spread crossing, Almgren-Chriss square-root
    market impact, max volume-participation caps, partial fills, commissions, exchange/regulatory
    fees, annual short-borrow accrual, and perpetual futures funding payments.
  - Hard crisp Pre-Trade Risk Management System (RMS) strictly outside model control: single-name
    weight, sector cap, gross/net leverage, dollar delta/gamma/vega caps, fat-finger price collar,
    restricted list, cash buffer, and daily/total drawdown kill-switch.
  - Instant ``fork_shadow()`` cloning so live RL can evaluate ``G`` parallel candidate trade plans
    against the exact same future market tape for zero-beta counterfactual GRPO groups.
"""
from __future__ import annotations

import copy
import math
import uuid
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime
from enum import Enum
from typing import Any
from zoneinfo import ZoneInfo

from .instruments import (
    AssetClass,
    InstrumentSpec,
    MultiLegStrategy,
    OptionRight,
    price_option_instrument,
)

_US_EASTERN = ZoneInfo("America/New_York")


class OrderSide(str, Enum):
    BUY = "buy"
    SELL = "sell"


class OrderType(str, Enum):
    MARKET = "market"
    LIMIT = "limit"
    STOP = "stop"
    STOP_LIMIT = "stop_limit"
    TRAILING_STOP = "trailing_stop"
    MOC = "moc"
    TWAP = "twap"
    VWAP = "vwap"
    ICEBERG = "iceberg"
    POST_ONLY = "post_only"


class TimeInForce(str, Enum):
    DAY = "day"
    GTC = "gtc"
    IOC = "ioc"
    FOK = "fok"


class OrderStatus(str, Enum):
    PENDING = "pending"
    OPEN = "open"
    PARTIALLY_FILLED = "partially_filled"
    FILLED = "filled"
    CANCELLED = "cancelled"
    REJECTED = "rejected"


class ContingencyType(str, Enum):
    NONE = "none"
    OCO = "oco"
    OTO = "oto"
    BRACKET = "bracket"
    COMBO = "combo"


@dataclass(frozen=True)
class MarketQuote:
    """Point-in-time market bar + quote + microstructure state for one instrument."""

    symbol: str
    timestamp: float
    open: float
    high: float
    low: float
    close: float
    volume: float = 100_000.0
    bid: float | None = None
    ask: float | None = None
    adv: float | None = None
    daily_vol: float = 0.02
    implied_vol: float | None = None
    funding_rate: float = 0.0
    underlying_spot: float | None = None

    @property
    def mid(self) -> float:
        if self.bid is not None and self.ask is not None and self.ask >= self.bid > 0.0:
            return 0.5 * (self.bid + self.ask)
        return float(self.close)

    @property
    def half_spread(self) -> float:
        if self.bid is not None and self.ask is not None and self.ask >= self.bid > 0.0:
            return 0.5 * (self.ask - self.bid)
        # Realistic dollar-liquidity-sensitive fallback half-spread (1.5 bps deep, 3.5 bps moderate, 10 bps thin)
        dollar_vol = float(self.volume) * float(self.close)
        if self.volume >= 100_000 or dollar_vol >= 5_000_000.0:
            liq_bps = 1.5
        elif self.volume >= 10_000 or dollar_vol >= 500_000.0:
            liq_bps = 3.5
        else:
            liq_bps = 10.0
        return self.close * (liq_bps * 1e-4)

    @property
    def effective_bid(self) -> float:
        return self.bid if (self.bid is not None and self.bid > 0.0) else max(1e-6, self.close - self.half_spread)

    @property
    def effective_ask(self) -> float:
        return self.ask if (self.ask is not None and self.ask > 0.0) else (self.close + self.half_spread)


@dataclass
class Order:
    """Full-featured OMS order."""

    symbol: str
    side: OrderSide
    qty: float
    order_type: OrderType = OrderType.MARKET
    limit_price: float | None = None
    stop_price: float | None = None
    trail_pct: float | None = None
    tif: TimeInForce = TimeInForce.GTC
    contingency: ContingencyType = ContingencyType.NONE
    group_id: str | None = None
    parent_order_id: str | None = None
    display_qty: float | None = None  # for ICEBERG
    slices_total: int = 1             # for TWAP / VWAP
    slices_done: int = 0
    horizon_seconds: float | None = None
    strategy_tag: str = ""
    thesis: str = ""
    order_id: str = field(default_factory=lambda: f"ord_{uuid.uuid4().hex[:12]}")
    created_ts: float = 0.0
    status: OrderStatus = OrderStatus.PENDING
    filled_qty: float = 0.0
    avg_fill_price: float = 0.0
    total_commission: float = 0.0
    total_slippage_cost: float = 0.0
    reject_reason: str = ""
    trail_anchor: float | None = None
    triggered: bool = False

    @property
    def remaining_qty(self) -> float:
        return max(0.0, self.qty - self.filled_qty)

    @property
    def signed_remaining(self) -> float:
        return self.remaining_qty if self.side == OrderSide.BUY else -self.remaining_qty

    def to_dict(self) -> dict[str, Any]:
        return {
            "order_id": self.order_id,
            "symbol": self.symbol,
            "side": self.side.value,
            "qty": self.qty,
            "order_type": self.order_type.value,
            "limit_price": self.limit_price,
            "stop_price": self.stop_price,
            "trail_pct": self.trail_pct,
            "tif": self.tif.value,
            "contingency": self.contingency.value,
            "group_id": self.group_id,
            "status": self.status.value,
            "filled_qty": self.filled_qty,
            "avg_fill_price": self.avg_fill_price,
            "total_commission": self.total_commission,
            "total_slippage_cost": self.total_slippage_cost,
            "reject_reason": self.reject_reason,
            "horizon_seconds": self.horizon_seconds,
            "strategy_tag": self.strategy_tag,
        }


@dataclass(frozen=True)
class Fill:
    fill_id: str
    order_id: str
    symbol: str
    side: OrderSide
    qty: float
    price: float
    benchmark_mid: float
    commission: float
    slippage_cost: float
    timestamp: float
    liquidity_role: str  # "maker" | "taker"

    def to_dict(self) -> dict[str, Any]:
        return {
            "fill_id": self.fill_id,
            "order_id": self.order_id,
            "symbol": self.symbol,
            "side": self.side.value,
            "qty": self.qty,
            "price": self.price,
            "benchmark_mid": self.benchmark_mid,
            "commission": self.commission,
            "slippage_cost": self.slippage_cost,
            "timestamp": self.timestamp,
            "liquidity_role": self.liquidity_role,
        }


@dataclass
class Position:
    symbol: str
    qty: float = 0.0
    avg_cost: float = 0.0
    realized_pnl: float = 0.0
    accrued_borrow_cost: float = 0.0
    accrued_funding_pnl: float = 0.0
    last_price: float = 0.0

    def market_value(self, spec: InstrumentSpec, price: float | None = None) -> float:
        px = self.last_price if price is None else float(price)
        return self.qty * px * spec.multiplier

    def unrealized_pnl(self, spec: InstrumentSpec, price: float | None = None) -> float:
        px = self.last_price if price is None else float(price)
        return self.qty * (px - self.avg_cost) * spec.multiplier


@dataclass(frozen=True)
class SlippageAndCostModel:
    """Almgren-Chriss square-root market impact + spread + exchange/regulatory fee model."""

    impact_coeff: float = 0.15
    max_volume_participation: float = 0.10
    commission_per_unit: float = 0.005
    min_commission: float = 1.0
    commission_bps: float = 0.5
    sec_sell_fee_bps: float = 0.278
    maker_rebate_bps: float = 0.2

    def estimate_fill(
        self,
        *,
        order: Order,
        quote: MarketQuote,
        spec: InstrumentSpec,
        qty: float,
        maker: bool = False,
        base_price: float | None = None,
    ) -> tuple[float, float, float]:
        """Return ``(exec_price, commission, slippage_cost)``."""
        mid = quote.mid if base_price is None else float(base_price)
        vol_bar = max(1.0, float(quote.volume))
        participation = min(1.0, abs(qty) / vol_bar)
        # Almgren-Chriss temporary + permanent impact: k * sigma * sqrt(Q / V)
        impact_frac = 0.0 if maker else self.impact_coeff * max(0.002, quote.daily_vol) * math.sqrt(participation)
        if maker:
            half_sp = 0.0
        elif quote.bid is not None and quote.ask is not None and quote.ask >= quote.bid > 0.0:
            half_sp = 0.5 * (quote.ask - quote.bid)
        else:
            # Account for contract multiplier when estimating fallback spread for futures/derivatives
            dollar_vol = vol_bar * mid * max(1.0, float(spec.multiplier))
            liq_bps = 1.5 if (vol_bar >= 100_000 or dollar_vol >= 5_000_000.0) else (
                3.5 if (vol_bar >= 10_000 or dollar_vol >= 500_000.0) else 10.0
            )
            half_sp = mid * (liq_bps * 1e-4)

        if order.side == OrderSide.BUY:
            raw_px = mid + half_sp + mid * impact_frac
            if order.limit_price is not None and order.order_type in (OrderType.LIMIT, OrderType.STOP_LIMIT, OrderType.POST_ONLY):
                raw_px = min(raw_px, order.limit_price)
        else:
            raw_px = max(1e-6, mid - half_sp - mid * impact_frac)
            if order.limit_price is not None and order.order_type in (OrderType.LIMIT, OrderType.STOP_LIMIT, OrderType.POST_ONLY):
                raw_px = max(raw_px, order.limit_price)

        exec_px = spec.round_price(raw_px)
        notional = abs(qty) * exec_px * spec.multiplier
        if spec.asset_class in (AssetClass.CRYPTO_SPOT, AssetClass.CRYPTO_PERP):
            fee_bps = -self.maker_rebate_bps if maker else max(self.commission_bps, 4.0)
            commission = notional * (fee_bps * 1e-4)
        else:
            per_unit = abs(qty) * self.commission_per_unit
            bps_fee = notional * (self.commission_bps * 1e-4)
            commission = max(self.min_commission, per_unit, bps_fee)
            if order.side == OrderSide.SELL and spec.asset_class in (AssetClass.EQUITY, AssetClass.ETF):
                commission += notional * (self.sec_sell_fee_bps * 1e-4)

        slip_per_unit = (exec_px - mid) if order.side == OrderSide.BUY else (mid - exec_px)
        slippage_cost = max(0.0, slip_per_unit) * abs(qty) * spec.multiplier
        return exec_px, float(commission), float(slippage_cost)


@dataclass(frozen=True)
class RiskLimits:
    """Hard institutional pre-trade & portfolio risk guardrails enforced outside the model."""

    max_single_position_weight: float = 0.20
    max_sector_weight: float = 0.40
    max_gross_leverage: float = 2.00
    max_net_leverage: float = 1.25
    max_portfolio_delta_ratio: float = 1.25
    max_portfolio_gamma_ratio: float = 0.25
    max_portfolio_vega_ratio: float = 0.08
    fat_finger_collar_pct: float = 0.12
    min_cash_buffer_ratio: float = 0.02
    daily_drawdown_kill_pct: float = 0.05
    max_drawdown_kill_pct: float = 0.15
    restricted_symbols: frozenset[str] = frozenset()
    allow_shorting: bool = True
    allow_options: bool = True
    allow_futures: bool = True


@dataclass(frozen=True)
class RiskCheckResult:
    approved: bool
    violations: tuple[str, ...] = ()


class RiskManagementSystem:
    """Crisp pre-trade & continuous portfolio risk guardrails."""

    def __init__(self, limits: RiskLimits | None = None) -> None:
        self.limits = limits or RiskLimits()

    def check_order(
        self,
        *,
        order: Order,
        spec: InstrumentSpec,
        quote: MarketQuote,
        engine: PaperExecutionEngine,
    ) -> RiskCheckResult:
        violations: list[str] = []
        lim = self.limits

        equity = max(1e-6, engine.equity())
        cur_pos = engine.positions.get(order.symbol)
        cur_qty = cur_pos.qty if cur_pos else 0.0
        signed_delta = order.qty if order.side == OrderSide.BUY else -order.qty
        new_qty = cur_qty + signed_delta
        is_risk_reducing = abs(new_qty) < abs(cur_qty) and (
            abs(new_qty) <= 1e-12 or cur_qty == 0.0 or math.copysign(1.0, new_qty) == math.copysign(1.0, cur_qty)
        )

        if engine.kill_switch_active and not is_risk_reducing:
            violations.append(f"kill_switch_active:{engine.kill_switch_reason}")
        if order.symbol in lim.restricted_symbols:
            violations.append(f"restricted_symbol:{order.symbol}")
        if order.qty <= 0.0 or not math.isfinite(order.qty):
            violations.append("non_positive_qty")
        if spec.asset_class == AssetClass.OPTION and not lim.allow_options:
            violations.append("options_disabled")
        if spec.asset_class == AssetClass.FUTURE and not lim.allow_futures:
            violations.append("futures_disabled")

        ref_px = quote.mid
        if order.limit_price is not None and ref_px > 0.0:
            dev = abs(order.limit_price - ref_px) / ref_px
            if dev > lim.fat_finger_collar_pct:
                violations.append(f"fat_finger_limit_collar:{dev:.3f}>{lim.fat_finger_collar_pct:.3f}")

        if new_qty < 0.0 and not is_risk_reducing and (not lim.allow_shorting or not spec.shortable):
            violations.append(f"shorting_disallowed:{order.symbol}")

        if not is_risk_reducing:
            # Projected exposures
            new_notional = abs(new_qty) * ref_px * spec.multiplier
            if spec.asset_class != AssetClass.OPTION and (new_notional / equity) > lim.max_single_position_weight + 1e-9:
                violations.append(
                    f"max_single_position_weight:{new_notional / equity:.3f}>{lim.max_single_position_weight:.3f}"
                )

            gross = 0.0
            net = 0.0
            sector_exp = 0.0
            for sym, pos in engine.positions.items():
                sp = engine.instruments.get(sym)
                if sp is None:
                    continue
                q_val = new_qty if sym == order.symbol else pos.qty
                px_val = ref_px if sym == order.symbol else engine.mark_price(sym)
                mv = q_val * px_val * sp.multiplier
                gross += abs(mv)
                net += mv
                if sp.sector == spec.sector:
                    sector_exp += abs(mv)
            if order.symbol not in engine.positions:
                mv = new_qty * ref_px * spec.multiplier
                gross += abs(mv)
                net += mv
                sector_exp += abs(mv)

            if (gross / equity) > lim.max_gross_leverage + 1e-9:
                violations.append(f"max_gross_leverage:{gross / equity:.3f}>{lim.max_gross_leverage:.3f}")
            if (abs(net) / equity) > lim.max_net_leverage + 1e-9:
                violations.append(f"max_net_leverage:{abs(net) / equity:.3f}>{lim.max_net_leverage:.3f}")
            if (sector_exp / equity) > lim.max_sector_weight + 1e-9:
                violations.append(f"max_sector_weight:{sector_exp / equity:.3f}>{lim.max_sector_weight:.3f}")

            # Margin sufficiency check
            req_margin = engine.projected_initial_margin(order.symbol, new_qty, ref_px)
            if req_margin > equity * (1.0 - lim.min_cash_buffer_ratio) + 1e-6:
                violations.append(f"insufficient_margin:{req_margin:.2f}>{equity * (1.0 - lim.min_cash_buffer_ratio):.2f}")

            # Portfolio Greeks guardrail (delta / gamma / vega)
            greeks = engine.portfolio_greeks(override_qty={order.symbol: new_qty})
            if abs(greeks["dollar_delta"]) / equity > lim.max_portfolio_delta_ratio + 1e-9:
                violations.append(f"max_portfolio_delta:{abs(greeks['dollar_delta']) / equity:.3f}>{lim.max_portfolio_delta_ratio:.3f}")
            if abs(greeks["dollar_gamma"]) / equity > lim.max_portfolio_gamma_ratio + 1e-9:
                violations.append(f"max_portfolio_gamma:{abs(greeks['dollar_gamma']) / equity:.3f}>{lim.max_portfolio_gamma_ratio:.3f}")
            if abs(greeks["dollar_vega"]) / equity > lim.max_portfolio_vega_ratio + 1e-9:
                violations.append(f"max_portfolio_vega:{abs(greeks['dollar_vega']) / equity:.3f}>{lim.max_portfolio_vega_ratio:.3f}")

        return RiskCheckResult(approved=len(violations) == 0, violations=tuple(violations))


class PaperExecutionEngine:
    """Deterministic multi-asset OMS/EMS/RMS engine with shadow-portfolio cloning."""

    def __init__(
        self,
        *,
        initial_cash: float = 1_000_000.0,
        risk_limits: RiskLimits | None = None,
        cost_model: SlippageAndCostModel | None = None,
        rate: float = 0.045,
        portfolio_id: str | None = None,
    ) -> None:
        self.portfolio_id = portfolio_id or f"pf_{uuid.uuid4().hex[:8]}"
        self.initial_cash = float(initial_cash)
        self.cash = float(initial_cash)
        self.rate = float(rate)
        self.rms = RiskManagementSystem(risk_limits)
        self.cost_model = cost_model or SlippageAndCostModel()
        self.instruments: dict[str, InstrumentSpec] = {}
        self.positions: dict[str, Position] = {}
        self.quotes: dict[str, MarketQuote] = {}
        self.orders: dict[str, Order] = {}
        self.fills: list[Fill] = []
        self.audit_log: list[dict[str, Any]] = []
        self.equity_curve: list[tuple[float, float]] = []
        self.now_ts: float = 0.0
        self.high_water_mark: float = float(initial_cash)
        self.day_start_equity: float = float(initial_cash)
        self.current_day_bucket: int | None = None
        self.kill_switch_active: bool = False
        self.kill_switch_reason: str = ""
        self.total_traded_notional: float = 0.0
        self.total_commissions: float = 0.0
        self.total_slippage: float = 0.0
        self.total_borrow_cost: float = 0.0
        self.total_funding_pnl: float = 0.0
        self.rms_rejections: int = 0

    def register_instrument(self, spec: InstrumentSpec) -> None:
        self.instruments[spec.symbol] = spec

    def fork_shadow(self, shadow_id: str) -> PaperExecutionEngine:
        """Clone complete portfolio, open orders, quotes, and risk state for parallel counterfactual evaluation."""
        cloned = copy.deepcopy(self)
        cloned.portfolio_id = shadow_id
        return cloned

    def mark_price(self, symbol: str) -> float:
        q = self.quotes.get(symbol)
        if q is not None:
            return q.mid
        pos = self.positions.get(symbol)
        if pos is not None and pos.last_price > 0.0:
            return pos.last_price
        return 0.0

    def equity(self) -> float:
        total = self.cash
        for sym, pos in self.positions.items():
            if abs(pos.qty) <= 1e-12:
                continue
            spec = self.instruments.get(sym)
            if spec is None:
                continue
            px = self.mark_price(sym)
            if spec.asset_class in (AssetClass.FUTURE, AssetClass.CRYPTO_PERP):
                total += pos.unrealized_pnl(spec, px)
            else:
                total += pos.market_value(spec, px)
        return float(total)

    def _position_initial_margin(self, spec: InstrumentSpec, qty: float, px: float) -> float:
        abs_qty = abs(qty)
        if abs_qty <= 1e-12:
            return 0.0
        if spec.asset_class == AssetClass.OPTION:
            if qty > 0.0:
                return float(abs_qty * px * spec.multiplier)
            spot = self.mark_price(spec.root_underlying)
            if spot <= 0.0:
                q = self.quotes.get(spec.symbol)
                spot = (
                    q.underlying_spot
                    if (q is not None and q.underlying_spot is not None)
                    else float(spec.strike or 0.0)
                )
            strike = float(spec.strike or 0.0)
            if spec.option_right == OptionRight.CALL:
                otm = max(0.0, strike - spot)
            elif spec.option_right == OptionRight.PUT:
                otm = max(0.0, spot - strike)
            else:
                otm = 0.0
            per_share = max(px + 0.20 * spot - otm, px + 0.10 * strike, px)
            return float(abs_qty * spec.multiplier * per_share)
        return float(abs_qty * px * spec.multiplier * spec.initial_margin_rate)

    def projected_initial_margin(self, override_symbol: str | None = None, override_qty: float | None = None, override_price: float | None = None) -> float:
        margin = 0.0
        seen: set[str] = set()
        for sym, pos in self.positions.items():
            spec = self.instruments.get(sym)
            if spec is None:
                continue
            qty = override_qty if (sym == override_symbol and override_qty is not None) else pos.qty
            px = override_price if (sym == override_symbol and override_price is not None) else self.mark_price(sym)
            seen.add(sym)
            if abs(qty) > 1e-12:
                margin += self._position_initial_margin(spec, qty, px)
        if override_symbol is not None and override_symbol not in seen and override_qty is not None and abs(override_qty) > 1e-12:
            spec = self.instruments.get(override_symbol)
            if spec is not None:
                px = override_price if override_price is not None else self.mark_price(override_symbol)
                margin += self._position_initial_margin(spec, override_qty, px)
        return float(margin)

    def portfolio_greeks(self, override_qty: Mapping[str, float] | None = None) -> dict[str, float]:
        totals = {"dollar_delta": 0.0, "dollar_gamma": 0.0, "dollar_theta": 0.0, "dollar_vega": 0.0, "gross_notional": 0.0, "net_notional": 0.0}
        all_syms = set(self.positions.keys()) | set((override_qty or {}).keys())
        for sym in all_syms:
            spec = self.instruments.get(sym)
            if spec is None:
                continue
            qty = float(override_qty[sym]) if (override_qty and sym in override_qty) else (self.positions[sym].qty if sym in self.positions else 0.0)
            if abs(qty) <= 1e-12:
                continue
            px = self.mark_price(sym)
            if spec.asset_class == AssetClass.OPTION:
                q = self.quotes.get(sym)
                spot = (
                    q.underlying_spot
                    if (q and q.underlying_spot is not None)
                    else self.mark_price(spec.root_underlying)
                )
                spot = max(1e-6, spot if spot > 0.0 else (spec.strike or 100.0))
                iv = (q.implied_vol if (q and q.implied_vol is not None) else 0.25)
                g = price_option_instrument(spec, spot=spot, now_ts=self.now_ts, sigma=iv, rate=self.rate)
                totals["dollar_delta"] += qty * g.delta * spot * spec.multiplier
                totals["dollar_gamma"] += qty * g.gamma * (spot * spot) * 0.01 * spec.multiplier
                totals["dollar_theta"] += qty * g.theta * spec.multiplier
                totals["dollar_vega"] += qty * g.vega * spec.multiplier
                mv = qty * px * spec.multiplier
                totals["gross_notional"] += abs(mv)
                totals["net_notional"] += mv
            else:
                mv = qty * px * spec.multiplier
                totals["dollar_delta"] += mv
                totals["gross_notional"] += abs(mv)
                totals["net_notional"] += mv
        return totals

    def submit_order(self, order: Order) -> Order:
        spec = self.instruments.get(order.symbol)
        if spec is None:
            spec = InstrumentSpec.equity(order.symbol)
            self.register_instrument(spec)
        order.qty = abs(spec.round_qty(order.qty))
        order.created_ts = self.now_ts
        quote = self.quotes.get(order.symbol)
        if quote is None:
            order.status = OrderStatus.REJECTED
            order.reject_reason = f"no_market_quote:{order.symbol}"
            self.orders[order.order_id] = order
            self.rms_rejections += 1
            self._sync_bracket_children(order)
            return order

        rc = self.rms.check_order(order=order, spec=spec, quote=quote, engine=self)
        if not rc.approved:
            order.status = OrderStatus.REJECTED
            order.reject_reason = "; ".join(rc.violations)
            self.orders[order.order_id] = order
            self.rms_rejections += 1
            self.audit_log.append({
                "ts": self.now_ts,
                "event": "order_rejected",
                "order_id": order.order_id,
                "symbol": order.symbol,
                "reasons": list(rc.violations),
            })
            self._sync_bracket_children(order)
            return order

        if order.order_type == OrderType.TRAILING_STOP and order.trail_pct:
            order.trail_anchor = quote.mid
            order.stop_price = (
                quote.mid * (1.0 - order.trail_pct)
                if order.side == OrderSide.SELL
                else quote.mid * (1.0 + order.trail_pct)
            )
        order.status = OrderStatus.OPEN
        self.orders[order.order_id] = order
        self.audit_log.append({
            "ts": self.now_ts,
            "event": "order_accepted",
            "order_id": order.order_id,
            "symbol": order.symbol,
            "side": order.side.value,
            "qty": order.qty,
            "order_type": order.order_type.value,
        })

        # Immediate matching attempt ONLY for strictly marketable orders (no retroactive intrabar look-ahead)
        if order.order_type in (OrderType.MARKET, OrderType.LIMIT, OrderType.POST_ONLY, OrderType.ICEBERG):
            self._try_match_order(order, quote, spec, is_close=False, at_submission=True)
        return order

    def _sync_bracket_children(self, parent: Order) -> None:
        """Activate/resize bracket child orders on partial/full fills; cancel children if unfilled parent is cancelled/rejected."""
        if parent.filled_qty > 1e-12 and parent.status in (
            OrderStatus.PARTIALLY_FILLED,
            OrderStatus.FILLED,
            OrderStatus.CANCELLED,
        ):
            for child in self.orders.values():
                if child.parent_order_id != parent.order_id:
                    continue
                if child.status == OrderStatus.PENDING:
                    child.qty = parent.filled_qty
                    child.status = OrderStatus.OPEN
                elif child.status in (OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED):
                    child.qty = max(child.filled_qty, parent.filled_qty)
        elif parent.status in (OrderStatus.CANCELLED, OrderStatus.REJECTED):
            for child in self.orders.values():
                if child.parent_order_id != parent.order_id:
                    continue
                if child.status in (OrderStatus.PENDING, OrderStatus.OPEN):
                    child.status = OrderStatus.CANCELLED
                    child.reject_reason = "parent_cancelled_or_rejected"

    def submit_bracket_order(
        self,
        *,
        symbol: str,
        side: OrderSide,
        qty: float,
        stop_loss_price: float,
        take_profit_price: float,
        entry_limit_price: float | None = None,
        horizon_seconds: float | None = None,
        strategy_tag: str = "",
        thesis: str = "",
    ) -> tuple[Order, Order, Order]:
        """Submit an institutional OTO/OCO Bracket order (entry + stop-loss + take-profit)."""
        group = f"brk_{uuid.uuid4().hex[:10]}"
        entry = Order(
            symbol=symbol,
            side=side,
            qty=qty,
            order_type=OrderType.LIMIT if entry_limit_price is not None else OrderType.MARKET,
            limit_price=entry_limit_price,
            contingency=ContingencyType.BRACKET,
            group_id=group,
            horizon_seconds=horizon_seconds,
            strategy_tag=strategy_tag,
            thesis=thesis,
        )
        exit_side = OrderSide.SELL if side == OrderSide.BUY else OrderSide.BUY
        sl = Order(
            symbol=symbol,
            side=exit_side,
            qty=qty,
            order_type=OrderType.STOP,
            stop_price=stop_loss_price,
            contingency=ContingencyType.OCO,
            group_id=group,
            parent_order_id=entry.order_id,
            strategy_tag=strategy_tag,
        )
        tp = Order(
            symbol=symbol,
            side=exit_side,
            qty=qty,
            order_type=OrderType.LIMIT,
            limit_price=take_profit_price,
            contingency=ContingencyType.OCO,
            group_id=group,
            parent_order_id=entry.order_id,
            strategy_tag=strategy_tag,
        )
        sl.status = OrderStatus.PENDING
        tp.status = OrderStatus.PENDING
        self.orders[sl.order_id] = sl
        self.orders[tp.order_id] = tp
        self.submit_order(entry)
        self._sync_bracket_children(entry)
        return entry, sl, tp

    def submit_multi_leg_strategy(self, strategy: MultiLegStrategy) -> list[Order]:
        """Atomically pre-check and submit all legs of a multi-leg strategy (vertical, condor, pairs, spread)."""
        group = f"cmb_{uuid.uuid4().hex[:10]}"
        specs_and_orders: list[tuple[InstrumentSpec, Order]] = []
        for leg in strategy.legs:
            spec = leg.instrument
            self.register_instrument(spec)
            side = OrderSide.BUY if leg.ratio > 0 else OrderSide.SELL
            ord_obj = Order(
                symbol=spec.symbol,
                side=side,
                qty=abs(spec.round_qty(leg.ratio)),
                order_type=OrderType.MARKET,
                contingency=ContingencyType.COMBO,
                group_id=group,
                horizon_seconds=strategy.horizon_seconds,
                strategy_tag=strategy.strategy_type,
                thesis=strategy.thesis,
            )
            quote = self.quotes.get(spec.symbol)
            if quote is None and spec.asset_class == AssetClass.OPTION and spec.root_underlying in self.quotes:
                # Synthesize option mark quote from underlying if option chain quote absent
                uq = self.quotes[spec.root_underlying]
                iv = leg.implied_vol if leg.implied_vol is not None else max(0.15, uq.daily_vol * math.sqrt(252.0))
                g = price_option_instrument(spec, spot=uq.mid, now_ts=self.now_ts, sigma=iv, rate=self.rate)
                quote = MarketQuote(
                    symbol=spec.symbol,
                    timestamp=self.now_ts,
                    open=g.price,
                    high=g.price,
                    low=g.price,
                    close=g.price,
                    volume=max(500.0, uq.volume * 0.01),
                    daily_vol=uq.daily_vol * 4.0,
                    implied_vol=iv,
                    underlying_spot=uq.mid,
                )
                self.quotes[spec.symbol] = quote
            specs_and_orders.append((spec, ord_obj))

        # Full atomic RMS & stacked-margin validation across all legs of the combo
        lim = self.rms.limits
        eq = max(1e-6, self.equity())
        violations: list[str] = []

        override_qty: dict[str, float] = {}
        for spec, o in specs_and_orders:
            if spec.symbol not in self.quotes:
                violations.append(f"missing_quote:{spec.symbol}")
            if o.qty <= 0.0 or not math.isfinite(o.qty):
                violations.append(f"non_positive_qty:{spec.symbol}")
            if spec.symbol in lim.restricted_symbols or spec.root_underlying in lim.restricted_symbols:
                violations.append(f"restricted_symbol:{spec.symbol}")
            if spec.asset_class == AssetClass.OPTION and not lim.allow_options:
                violations.append("options_disabled")
            if spec.asset_class == AssetClass.FUTURE and not lim.allow_futures:
                violations.append("futures_disabled")
            cur = override_qty.get(
                spec.symbol,
                self.positions[spec.symbol].qty if spec.symbol in self.positions else 0.0,
            )
            delta = o.qty if o.side == OrderSide.BUY else -o.qty
            override_qty[spec.symbol] = cur + delta

        all_risk_reducing = bool(override_qty)
        for sym, new_qty in override_qty.items():
            cur_qty = self.positions[sym].qty if sym in self.positions else 0.0
            leg_rr = abs(new_qty) < abs(cur_qty) and (
                abs(new_qty) <= 1e-12 or cur_qty == 0.0 or math.copysign(1.0, new_qty) == math.copysign(1.0, cur_qty)
            )
            if not leg_rr:
                all_risk_reducing = False
            spec = self.instruments.get(sym)
            if (
                spec is not None
                and spec.asset_class != AssetClass.OPTION
                and new_qty < 0.0
                and not leg_rr
                and (not lim.allow_shorting or not spec.shortable)
            ):
                violations.append(f"shorting_disallowed:{sym}")

        if self.kill_switch_active and not all_risk_reducing:
            violations.append(f"kill_switch_active:{self.kill_switch_reason}")

        if not all_risk_reducing:
            spot_map = {sym: q.mid for sym, q in self.quotes.items()}
            combo_margin = strategy.estimated_initial_margin(spot_by_symbol=spot_map, now_ts=self.now_ts, rate=self.rate)
            stacked_margin = self.projected_initial_margin() + combo_margin
            if stacked_margin > eq * (1.0 - lim.min_cash_buffer_ratio) + 1e-6:
                violations.append(
                    f"insufficient_margin:{stacked_margin:.2f}>{eq * (1.0 - lim.min_cash_buffer_ratio):.2f}"
                )

            gross = 0.0
            net = 0.0
            sector_exp: dict[str, float] = {}
            all_syms = set(self.positions.keys()) | set(override_qty.keys())
            for sym in all_syms:
                sp = self.instruments.get(sym)
                if sp is None:
                    continue
                q_val = override_qty[sym] if sym in override_qty else self.positions[sym].qty
                if abs(q_val) <= 1e-12:
                    continue
                px_val = self.mark_price(sym)
                mv = q_val * px_val * sp.multiplier
                gross += abs(mv)
                net += mv
                sector_exp[sp.sector] = sector_exp.get(sp.sector, 0.0) + abs(mv)
                if (
                    sym in override_qty
                    and sp.asset_class != AssetClass.OPTION
                    and (abs(mv) / eq) > lim.max_single_position_weight + 1e-9
                ):
                    violations.append(
                        f"max_single_position_weight:{sym}:{abs(mv) / eq:.3f}>{lim.max_single_position_weight:.3f}"
                    )

            if (gross / eq) > lim.max_gross_leverage + 1e-9:
                violations.append(f"max_gross_leverage:{gross / eq:.3f}>{lim.max_gross_leverage:.3f}")
            if (abs(net) / eq) > lim.max_net_leverage + 1e-9:
                violations.append(f"max_net_leverage:{abs(net) / eq:.3f}>{lim.max_net_leverage:.3f}")
            for sec in sorted({spec.sector for spec, _ in specs_and_orders}):
                if (sector_exp.get(sec, 0.0) / eq) > lim.max_sector_weight + 1e-9:
                    violations.append(f"max_sector_weight:{sec}:{sector_exp[sec] / eq:.3f}>{lim.max_sector_weight:.3f}")

            greeks = self.portfolio_greeks(override_qty=override_qty)
            if abs(greeks["dollar_delta"]) / eq > lim.max_portfolio_delta_ratio + 1e-9:
                violations.append(
                    f"max_portfolio_delta:{abs(greeks['dollar_delta']) / eq:.3f}>{lim.max_portfolio_delta_ratio:.3f}"
                )
            if abs(greeks["dollar_gamma"]) / eq > lim.max_portfolio_gamma_ratio + 1e-9:
                violations.append(
                    f"max_portfolio_gamma:{abs(greeks['dollar_gamma']) / eq:.3f}>{lim.max_portfolio_gamma_ratio:.3f}"
                )
            if abs(greeks["dollar_vega"]) / eq > lim.max_portfolio_vega_ratio + 1e-9:
                violations.append(
                    f"max_portfolio_vega:{abs(greeks['dollar_vega']) / eq:.3f}>{lim.max_portfolio_vega_ratio:.3f}"
                )

        if violations:
            reason = "; ".join(dict.fromkeys(violations))
            out: list[Order] = []
            for _, o in specs_and_orders:
                o.status = OrderStatus.REJECTED
                o.reject_reason = reason
                o.created_ts = self.now_ts
                self.orders[o.order_id] = o
                out.append(o)
            self.rms_rejections += 1
            self.audit_log.append({
                "ts": self.now_ts,
                "event": "combo_rejected",
                "group_id": group,
                "reasons": list(dict.fromkeys(violations)),
            })
            return out

        submitted: list[Order] = []
        for spec, o in specs_and_orders:
            q = self.quotes[spec.symbol]
            o.status = OrderStatus.OPEN
            o.created_ts = self.now_ts
            self.orders[o.order_id] = o
            self._try_match_order(o, q, spec, is_close=False, at_submission=True)
            submitted.append(o)
        return submitted

    def cancel_order(self, order_id: str) -> bool:
        o = self.orders.get(order_id)
        if o is None or o.status not in (OrderStatus.OPEN, OrderStatus.PENDING, OrderStatus.PARTIALLY_FILLED):
            return False
        o.status = OrderStatus.CANCELLED
        self._sync_bracket_children(o)
        return True

    def on_market_update(self, quotes: Mapping[str, MarketQuote], *, is_session_close: bool = False) -> list[Fill]:
        """Advance engine clock with new point-in-time quotes, accrue carry/funding, match orders, and enforce RMS."""
        if not quotes:
            return []
        max_ts = max(q.timestamp for q in quotes.values())
        if self.now_ts > 0.0 and max_ts < self.now_ts:
            raise ValueError(f"Point-in-time violation: quote timestamp {max_ts} < engine clock {self.now_ts}")

        # Detect US Eastern calendar date change BEFORE applying the new bar's gap
        dt_et = datetime.fromtimestamp(float(max_ts), tz=_US_EASTERN)
        day_bucket = dt_et.year * 10000 + dt_et.month * 100 + dt_et.day
        if self.current_day_bucket is None or day_bucket != self.current_day_bucket:
            prior_close_eq = self.equity()
            self.current_day_bucket = day_bucket
            self.day_start_equity = prior_close_eq

        dt_seconds = max(0.0, max_ts - self.now_ts) if self.now_ts > 0.0 else 0.0
        self.now_ts = max_ts

        # Update quotes and last prices
        for sym, q in quotes.items():
            self.quotes[sym] = q
            if sym in self.positions:
                self.positions[sym].last_price = q.mid

        # Live mark-to-market repricing for open option positions whose underlying moved
        for sym, pos in self.positions.items():
            if abs(pos.qty) <= 1e-12 or sym in quotes:
                continue
            spec = self.instruments.get(sym)
            if (
                spec is None
                or spec.asset_class != AssetClass.OPTION
                or spec.strike is None
                or spec.expiry_ts is None
                or spec.option_right is None
                or spec.root_underlying not in quotes
            ):
                continue
            uq = quotes[spec.root_underlying]
            prev_q = self.quotes.get(sym)
            iv = (
                prev_q.implied_vol
                if (prev_q is not None and prev_q.implied_vol is not None and prev_q.implied_vol > 0.0)
                else max(0.15, uq.daily_vol * math.sqrt(252.0))
            )
            g = price_option_instrument(spec, spot=uq.mid, now_ts=self.now_ts, sigma=iv, rate=self.rate)
            self.quotes[sym] = MarketQuote(
                symbol=sym,
                timestamp=self.now_ts,
                open=g.price,
                high=g.price,
                low=g.price,
                close=g.price,
                volume=prev_q.volume if prev_q is not None else max(500.0, uq.volume * 0.01),
                daily_vol=uq.daily_vol * 4.0,
                implied_vol=iv,
                underlying_spot=uq.mid,
            )
            pos.last_price = g.price

        # Accrue short borrow & perpetual funding over elapsed time
        if dt_seconds > 0.0:
            self._accrue_carry(dt_seconds)

        # Match open orders
        new_fills: list[Fill] = []
        open_orders = [
            o for o in self.orders.values()
            if o.status in (OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED)
        ]
        for o in open_orders:
            if o.status not in (OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED):
                continue
            q = self.quotes.get(o.symbol)
            spec = self.instruments.get(o.symbol)
            if q is None or spec is None:
                continue
            f = self._try_match_order(o, q, spec, is_close=is_session_close, at_submission=False)
            if f is not None:
                new_fills.append(f)

        # Session-close DAY expiration
        if is_session_close:
            for o in self.orders.values():
                if o.status in (OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED) and o.tif == TimeInForce.DAY:
                    o.status = OrderStatus.CANCELLED
                    self._sync_bracket_children(o)

        # Mark equity curve & drawdown kill-switch monitoring
        eq = self.equity()
        self.equity_curve.append((self.now_ts, eq))
        self.high_water_mark = max(self.high_water_mark, eq)

        total_dd = (self.high_water_mark - eq) / max(1e-6, self.high_water_mark)
        daily_dd = (self.day_start_equity - eq) / max(1e-6, self.day_start_equity)
        if not self.kill_switch_active:
            if daily_dd >= self.rms.limits.daily_drawdown_kill_pct:
                self.kill_switch_active = True
                self.kill_switch_reason = f"daily_drawdown:{daily_dd:.4f}"
            elif total_dd >= self.rms.limits.max_drawdown_kill_pct:
                self.kill_switch_active = True
                self.kill_switch_reason = f"max_drawdown:{total_dd:.4f}"

        return new_fills

    def _accrue_carry(self, dt_seconds: float) -> None:
        year_frac = dt_seconds / (365.25 * 86400.0)
        for sym, pos in self.positions.items():
            if abs(pos.qty) <= 1e-12:
                continue
            spec = self.instruments.get(sym)
            q = self.quotes.get(sym)
            if spec is None or q is None:
                continue
            # Short stock borrow fee
            if pos.qty < 0.0 and spec.short_borrow_bps_annual > 0.0:
                notional = abs(pos.qty) * q.mid * spec.multiplier
                cost = notional * (spec.short_borrow_bps_annual * 1e-4) * year_frac
                self.cash -= cost
                pos.accrued_borrow_cost += cost
                self.total_borrow_cost += cost
            # Crypto perpetual funding
            if spec.asset_class == AssetClass.CRYPTO_PERP and q.funding_rate != 0.0:
                interval_sec = max(60.0, spec.funding_interval_hours * 3600.0)
                notional = pos.qty * q.mid * spec.multiplier
                # Positive funding: longs pay shorts
                funding_pnl = -notional * q.funding_rate * (dt_seconds / interval_sec)
                self.cash += funding_pnl
                pos.accrued_funding_pnl += funding_pnl
                self.total_funding_pnl += funding_pnl

    def _try_match_order(
        self,
        order: Order,
        quote: MarketQuote,
        spec: InstrumentSpec,
        *,
        is_close: bool,
        at_submission: bool = False,
    ) -> Fill | None:
        rem = order.remaining_qty
        if rem <= 1e-12:
            order.status = OrderStatus.FILLED
            return None

        # Update trailing stop anchor
        if order.order_type == OrderType.TRAILING_STOP and order.trail_pct:
            if order.side == OrderSide.SELL:
                anchor = max(order.trail_anchor or quote.high, quote.high)
                order.trail_anchor = anchor
                order.stop_price = max(order.stop_price or 0.0, anchor * (1.0 - order.trail_pct))
            else:
                anchor = min(order.trail_anchor or quote.low, quote.low)
                order.trail_anchor = anchor
                order.stop_price = min(order.stop_price or float("inf"), anchor * (1.0 + order.trail_pct))

        # Trigger check for stop / stop-limit / trailing-stop / MOC / limit / post-only
        maker = False
        base_price: float | None = None
        if order.order_type in (OrderType.STOP, OrderType.STOP_LIMIT, OrderType.TRAILING_STOP):
            sp = order.stop_price
            if sp is None:
                return None
            newly_triggered = False
            if not order.triggered:
                hit = (quote.high >= sp) if order.side == OrderSide.BUY else (quote.low <= sp)
                if not hit:
                    return None
                order.triggered = True
                newly_triggered = True
            if order.order_type == OrderType.STOP_LIMIT and order.limit_price is not None:
                limit_hit = (quote.low <= order.limit_price) if order.side == OrderSide.BUY else (quote.high >= order.limit_price)
                if not limit_hit:
                    return None
            if newly_triggered:
                # Gap-through realism: fill off worst of stop_price and quote.open plus slippage
                if order.side == OrderSide.SELL:
                    base_price = min(sp, quote.open) if quote.open < sp else sp
                else:
                    base_price = max(sp, quote.open) if quote.open > sp else sp
        elif order.order_type == OrderType.MOC:
            if not is_close:
                return None
        elif order.order_type in (OrderType.LIMIT, OrderType.POST_ONLY, OrderType.ICEBERG):
            if order.limit_price is None:
                return None
            if at_submission:
                crosses = (
                    (order.limit_price >= quote.effective_ask)
                    if order.side == OrderSide.BUY
                    else (order.limit_price <= quote.effective_bid)
                )
                if order.order_type == OrderType.POST_ONLY:
                    if crosses:
                        order.status = OrderStatus.CANCELLED
                        order.reject_reason = "post_only_would_cross"
                        self._sync_bracket_children(order)
                        return None
                    if order.tif in (TimeInForce.IOC, TimeInForce.FOK):
                        order.status = OrderStatus.CANCELLED
                        self._sync_bracket_children(order)
                    # Passive POST_ONLY rests OPEN until bar t+1 (no retroactive bar-t fill)
                    return None
                # LIMIT / ICEBERG at submission: ONLY fill immediately if strictly marketable (as taker)
                if not crosses:
                    if order.tif in (TimeInForce.IOC, TimeInForce.FOK):
                        order.status = OrderStatus.CANCELLED
                        self._sync_bracket_children(order)
                    return None
                maker = False
            else:
                if order.order_type == OrderType.POST_ONLY:
                    maker = True
                limit_hit = (quote.low <= order.limit_price) if order.side == OrderSide.BUY else (quote.high >= order.limit_price)
                if not limit_hit:
                    if order.tif in (TimeInForce.IOC, TimeInForce.FOK):
                        order.status = OrderStatus.CANCELLED
                        self._sync_bracket_children(order)
                    return None
                # Resting limit that didn't cross open gets maker fill
                maker = maker or ((order.limit_price < quote.open) if order.side == OrderSide.BUY else (order.limit_price > quote.open))

        # Volume participation & slicing cap
        max_bar_qty = max(spec.lot_size, quote.volume * self.cost_model.max_volume_participation)
        target_slice = rem
        if order.order_type in (OrderType.TWAP, OrderType.VWAP) and order.slices_total > 1:
            slices_left = max(1, order.slices_total - order.slices_done)
            target_slice = rem / slices_left
            order.slices_done += 1
        elif order.order_type == OrderType.ICEBERG and order.display_qty is not None:
            target_slice = min(rem, order.display_qty)

        fill_qty = spec.round_qty(min(rem, target_slice, max_bar_qty))
        if order.tif == TimeInForce.FOK and fill_qty + 1e-9 < rem:
            order.status = OrderStatus.CANCELLED
            self._sync_bracket_children(order)
            return None
        if fill_qty <= 1e-12:
            return None

        exec_px, commission, slip_cost = self.cost_model.estimate_fill(
            order=order, quote=quote, spec=spec, qty=fill_qty, maker=maker, base_price=base_price
        )
        fill = Fill(
            fill_id=f"fl_{uuid.uuid4().hex[:12]}",
            order_id=order.order_id,
            symbol=order.symbol,
            side=order.side,
            qty=fill_qty,
            price=exec_px,
            benchmark_mid=quote.mid,
            commission=commission,
            slippage_cost=slip_cost,
            timestamp=self.now_ts,
            liquidity_role="maker" if maker else "taker",
        )
        self._apply_fill(order, fill, spec)
        return fill

    def _apply_fill(self, order: Order, fill: Fill, spec: InstrumentSpec) -> None:
        prev_filled = order.filled_qty
        order.filled_qty += fill.qty
        order.avg_fill_price = (
            (order.avg_fill_price * prev_filled + fill.price * fill.qty) / max(1e-12, order.filled_qty)
        )
        order.total_commission += fill.commission
        order.total_slippage_cost += fill.slippage_cost
        order.status = OrderStatus.FILLED if order.remaining_qty <= 1e-9 else OrderStatus.PARTIALLY_FILLED
        if order.tif == TimeInForce.IOC and order.remaining_qty > 1e-9:
            order.status = OrderStatus.CANCELLED

        pos = self.positions.get(order.symbol)
        if pos is None:
            pos = Position(symbol=order.symbol, last_price=fill.price)
            self.positions[order.symbol] = pos

        signed_qty = fill.qty if fill.side == OrderSide.BUY else -fill.qty
        old_qty = pos.qty
        new_qty = old_qty + signed_qty

        # Cash & realized PnL accounting
        notional = fill.qty * fill.price * spec.multiplier
        self.total_traded_notional += notional
        self.total_commissions += fill.commission
        self.total_slippage += fill.slippage_cost
        self.cash -= fill.commission

        if spec.asset_class not in (AssetClass.FUTURE, AssetClass.CRYPTO_PERP):
            if fill.side == OrderSide.BUY:
                self.cash -= notional
            else:
                self.cash += notional

        if old_qty == 0.0 or math.copysign(1.0, old_qty) == math.copysign(1.0, signed_qty):
            total_abs = abs(old_qty) + abs(signed_qty)
            pos.avg_cost = (abs(old_qty) * pos.avg_cost + abs(signed_qty) * fill.price) / max(1e-12, total_abs)
            pos.qty = new_qty
        else:
            closed_qty = min(abs(old_qty), abs(signed_qty))
            direction = 1.0 if old_qty > 0.0 else -1.0
            realized = direction * closed_qty * (fill.price - pos.avg_cost) * spec.multiplier
            pos.realized_pnl += realized
            if spec.asset_class in (AssetClass.FUTURE, AssetClass.CRYPTO_PERP):
                self.cash += realized
            pos.qty = new_qty
            if abs(new_qty) <= 1e-12:
                pos.qty = 0.0
                pos.avg_cost = 0.0
            elif math.copysign(1.0, new_qty) != math.copysign(1.0, old_qty):
                pos.avg_cost = fill.price

        pos.last_price = fill.price
        self.fills.append(fill)

        # Activate/resize child bracket orders on partial or full parent fill
        self._sync_bracket_children(order)

        # Cancel OCO sibling (and any remaining partially-filled parent) when an OCO exit fills
        if order.status == OrderStatus.FILLED:
            for other in self.orders.values():
                if other.order_id == order.order_id:
                    continue
                if (
                    order.contingency == ContingencyType.OCO
                    and other.contingency == ContingencyType.OCO
                    and order.group_id is not None
                    and other.group_id == order.group_id
                    and other.status in (OrderStatus.OPEN, OrderStatus.PENDING, OrderStatus.PARTIALLY_FILLED)
                ):
                    other.status = OrderStatus.CANCELLED
                elif (
                    order.parent_order_id is not None
                    and other.order_id == order.parent_order_id
                    and other.status in (OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED)
                ):
                    other.status = OrderStatus.CANCELLED

    def snapshot_summary(self) -> dict[str, Any]:
        eq = self.equity()
        greeks = self.portfolio_greeks()
        open_positions = {}
        for sym, pos in self.positions.items():
            if abs(pos.qty) <= 1e-12:
                continue
            spec = self.instruments.get(sym)
            px = self.mark_price(sym)
            mv = pos.market_value(spec, px) if spec else pos.qty * px
            open_positions[sym] = {
                "qty": round(pos.qty, 6),
                "avg_cost": round(pos.avg_cost, 4),
                "mark": round(px, 4),
                "market_value": round(mv, 2),
                "weight": round(mv / max(1e-6, eq), 4),
                "unrealized_pnl": round(pos.unrealized_pnl(spec, px) if spec else 0.0, 2),
            }
        return {
            "portfolio_id": self.portfolio_id,
            "timestamp": self.now_ts,
            "equity": round(eq, 2),
            "cash": round(self.cash, 2),
            "return_pct": round((eq / max(1e-6, self.initial_cash) - 1.0) * 100.0, 4),
            "gross_leverage": round(greeks["gross_notional"] / max(1e-6, eq), 4),
            "net_leverage": round(greeks["net_notional"] / max(1e-6, eq), 4),
            "dollar_delta": round(greeks["dollar_delta"], 2),
            "dollar_gamma": round(greeks["dollar_gamma"], 2),
            "dollar_theta": round(greeks["dollar_theta"], 2),
            "dollar_vega": round(greeks["dollar_vega"], 2),
            "kill_switch_active": self.kill_switch_active,
            "rms_rejections": self.rms_rejections,
            "total_commissions": round(self.total_commissions, 2),
            "total_slippage": round(self.total_slippage, 2),
            "total_borrow_cost": round(self.total_borrow_cost, 2),
            "positions": open_positions,
        }
