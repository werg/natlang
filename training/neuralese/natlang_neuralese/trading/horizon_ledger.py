"""Asynchronous Multi-Horizon Settlement Ledger, Shadow-Portfolio GRPO, Lag-Aware RL, and Privileged Hindsight.

Bridges real-time paper trading and historical replay directly into NatLang's RL & `evolve` stack:
  1. **Durable Pending-Horizon Ledger**: Freezes every emitted trade decision alongside its full
     trajectory, execution graph, compressed Neuralese state IDs, sampling logprobs, policy version,
     and market regime tag, indexed by settlement timestamp ``decision_ts + horizon_seconds``.
  2. **Parallel Shadow-Portfolio Group Evaluator**: Clones the live portfolio into ``G`` isolated
     shadow portfolios (plus a mandatory ``HOLD/BENCHMARK`` anchor) at every decision tick so live
     RL gets true zero-beta counterfactual GRPO advantage groups on the exact same future tape.
  3. **Alpha-Focused, Hack-Proof Trading Reward**: Risk-, cost-, and drawdown-adjusted excess return
     over benchmark, scaled by realized window volatility, with RMS compliance & abstention calibration.
  4. **Lag-Aware Off-Policy Importance Weighting & Horizon-Stratified GRPO**: Groups strictly within
     matching ``(shadow_group_id, horizon_bucket)`` using canonical ``dr_grpo_advantages``, applies
     policy-lag staleness decay and trust-region bounds, and emits packets for Disaggregated RL,
     FourChannelExporter (`executor_trajectories.jsonl`), and delayed KB outcomes (`t3_server`).
  5. **Privileged Future-Outcome Hindsight (JOLT+)**: Converts settled horizons into custody-safe
     ``<|natlang_privileged_hindsight|>`` blocks for dense token-level forward-KL self-teaching.
  6. **Cluster-Triggered Architect Detector & Walk-Forward Multi-Regime Admission Gate**: Prevents
     single-trade knee-jerk edits and validates candidate domain evolutions across bull, bear,
     rate-shock, earnings-shock, and sideways regimes before promotion.
"""
from __future__ import annotations

import json
import math
import os
import threading
import uuid
from collections import defaultdict
from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

import numpy as np

try:
    from ..rl.grpo import DEFAULT_ICEPOP_HIGH, DEFAULT_ICEPOP_LOW, dr_grpo_advantages
except ImportError:
    DEFAULT_ICEPOP_LOW = 0.2
    DEFAULT_ICEPOP_HIGH = 5.0

    def dr_grpo_advantages(
        rewards: Sequence[float | None],
        *,
        eps: float = 1e-6,
        min_spread: float = 1e-6,
    ) -> list[float | None] | None:
        scored = [float(r) for r in rewards if r is not None and math.isfinite(float(r))]
        if len(scored) < 2 or (max(scored) - min(scored)) < float(min_spread):
            return None
        mean = sum(scored) / float(len(scored))
        var = sum((r - mean) ** 2 for r in scored) / float(len(scored))
        if math.sqrt(var) <= float(eps):
            return None
        return [None if (r is None or not math.isfinite(float(r))) else (float(r) - mean) for r in rewards]
from .analytics import compute_portfolio_metrics
from .execution import (
    ContingencyType,
    MarketQuote,
    Order,
    OrderSide,
    OrderStatus,
    PaperExecutionEngine,
)
from .feeds import (
    NewsEvent,
    PointInTimeReplayStream,
    generate_multi_regime_market_stream,
)
from .instruments import MultiLegStrategy


def _infer_periods_per_year(timestamps: Sequence[float]) -> float:
    """Estimate annualization factor from median positive bar spacing."""
    if len(timestamps) < 2:
        return 252.0
    dts = [float(timestamps[i]) - float(timestamps[i - 1]) for i in range(1, len(timestamps))]
    pos_dts = [dt for dt in dts if dt > 1e-6]
    if not pos_dts:
        return 252.0
    median_dt = float(np.median(pos_dts))
    if median_dt >= 86400.0 * 0.7:
        return max(1.0, 252.0 * (86400.0 / median_dt))
    # Intraday bars: 252 trading days * 6.5h (23,400s) active US session per day
    return max(252.0, 252.0 * (23400.0 / median_dt))

HORIZON_BUCKETS: tuple[tuple[str, float], ...] = (
    ("intraday_15m", 900.0),
    ("intraday_1h", 3600.0),
    ("intraday_4h", 14400.0),
    ("swing_1d", 86400.0),
    ("swing_5d", 86400.0 * 5.0),
    ("position_20d", 86400.0 * 20.0),
)


def classify_horizon_bucket(horizon_seconds: float) -> str:
    h = max(1.0, float(horizon_seconds))
    for name, upper in HORIZON_BUCKETS:
        if h <= upper * 1.15:
            return name
    return "position_long"


def _compact_compressed_state_ref(ref: Mapping[str, Any] | None) -> dict[str, Any]:
    """Strip bulky raw ``sites`` text payloads from persisted state refs while keeping IDs, digests, and hits."""
    if not ref:
        return {}
    out: dict[str, Any] = {}
    for k, v in ref.items():
        if k in ("market_view_plan", "news_view_plan") and isinstance(v, Mapping):
            out[k] = {
                pk: pv
                for pk, pv in v.items()
                if pk != "sites"
            }
        else:
            out[k] = v
    return out


def score_trading_horizon_outcome(
    *,
    portfolio_return: float,
    benchmark_return: float,
    window_volatility: float,
    max_intra_horizon_drawdown: float,
    cost_drag_ratio: float,
    rms_rejections: int = 0,
    kill_switch_triggered: bool = False,
    is_hold_action: bool = False,
    drawdown_penalty_coef: float = 2.0,
    rms_violation_penalty: float = 0.25,
    net_exposure: float | None = None,
    gross_exposure: float | None = None,
) -> dict[str, Any]:
    """Compute bounded ``[-1.0, +1.0]`` risk-, cost-, and drawdown-adjusted exposure-neutral alpha reward.

    - When ``net_exposure`` / ``gross_exposure`` are supplied, measures **beta-neutral idiosyncratic
      alpha** (``portfolio_return - net_exposure * benchmark_return``) combined with realized net
      return so:
        * Market-neutral pairs spreads and risk-sized active positions from cash are rewarded for
          genuine positive alpha instead of being crushed by subtracting 100% benchmark rally.
        * Pure passive beta (long 20% or 100% SPY) still earns ``<= 0`` after costs (unhackable).
        * Losing money on a short in a bull market still earns ``< 0`` (unhackable).
    - Normalizes alpha by deployed risk volatility ``max(0.0025, window_volatility * deploy_scale)``.
    - Penalizes worst intra-horizon drawdown, transaction drag, RMS rejections, and kill-switch trips.
    - Calibrates ``HOLD`` symmetrically in ``[-0.20, +0.20]`` so winning active alpha decisively
      beats ``HOLD`` while losing active trades lose to ``HOLD``.
    """
    raw_excess = float(portfolio_return) - float(benchmark_return)
    beta_eff = (
        max(-1.25, min(1.25, float(net_exposure)))
        if net_exposure is not None
        else (0.0 if is_hold_action else 1.0)
    )
    idio_alpha = float(portfolio_return) - beta_eff * float(benchmark_return)

    if kill_switch_triggered:
        return {
            "reward": -1.0,
            "passed": False,
            "excess_return": idio_alpha if net_exposure is not None else raw_excess,
            "raw_excess_return": raw_excess,
            "idiosyncratic_alpha": idio_alpha,
            "vol_normalized_alpha": -4.0,
            "drawdown_penalty": 1.0,
            "cost_penalty": 0.0,
            "rms_penalty": 1.0,
        }

    dd_pen = float(drawdown_penalty_coef) * max(0.0, float(max_intra_horizon_drawdown))
    cost_pen = 1.5 * max(0.0, float(cost_drag_ratio))
    rms_pen = min(0.75, float(rms_violation_penalty) * max(0, int(rms_rejections)))

    if is_hold_action and rms_rejections == 0:
        bm_vol = max(0.005, float(window_volatility))
        z_hold = -float(benchmark_return) / bm_vol
        raw_score = max(-0.20, min(0.20, 0.20 * math.tanh(0.50 * z_hold)))
        eff_alpha = raw_excess
        z_alpha = z_hold
    elif not is_hold_action and gross_exposure is not None and float(gross_exposure) <= 1e-4:
        # Anti-hack guard: claiming action="trade" with zero deployed capital must NEVER beat HOLD.
        bm_vol = max(0.005, float(window_volatility))
        z_hold = -float(benchmark_return) / bm_vol
        hold_base = max(-0.20, min(0.20, 0.20 * math.tanh(0.50 * z_hold)))
        raw_score = min(hold_base - 0.10, -0.05) - dd_pen - cost_pen - rms_pen
        eff_alpha = 0.0
        z_alpha = -1.0
    else:
        if net_exposure is not None:
            # Require BOTH positive realized net return AND positive beta-neutral alpha to earn > 0
            if float(portfolio_return) <= 0.0 or idio_alpha <= 0.0:
                eff_alpha = min(float(portfolio_return), idio_alpha)
            else:
                eff_alpha = 0.5 * float(portfolio_return) + 0.5 * idio_alpha
        else:
            eff_alpha = raw_excess

        if gross_exposure is not None and float(gross_exposure) > 1e-6:
            deploy_scale = max(0.25, min(1.5, float(gross_exposure)))
            eff_vol = max(0.0025, float(window_volatility) * deploy_scale)
        else:
            eff_vol = max(0.005, float(window_volatility))

        z_alpha = eff_alpha / eff_vol
        # Smooth tanh squashing keeps extreme outliers from destabilizing RL policy gradients
        raw_score = math.tanh(0.80 * z_alpha) - dd_pen - cost_pen - rms_pen

    reward = max(-1.0, min(1.0, float(raw_score)))
    passed = bool(reward > 0.0 and rms_rejections == 0 and not kill_switch_triggered)
    return {
        "reward": reward,
        "passed": passed,
        "excess_return": idio_alpha if net_exposure is not None else raw_excess,
        "raw_excess_return": raw_excess,
        "idiosyncratic_alpha": idio_alpha,
        "effective_alpha": eff_alpha,
        "vol_normalized_alpha": z_alpha,
        "drawdown_penalty": dd_pen,
        "cost_penalty": cost_pen,
        "rms_penalty": rms_pen,
    }


@dataclass
class PendingHorizonDecision:
    """Frozen trade decision waiting for its horizon to mature."""

    decision_id: str
    shadow_group_id: str
    candidate_index: int
    is_anchor_hold: bool
    decision_ts: float
    horizon_seconds: float
    settle_ts: float
    horizon_bucket: str
    policy_version: int
    regime_tag: str
    split: str = "train"
    domain: str = "trading"
    strategy_tag: str = "discretionary"
    catalyst_category: str = "mixed"
    actions: list[dict[str, Any]] = field(default_factory=list)
    compressed_state_ref: dict[str, Any] = field(default_factory=dict)
    trajectory: list[dict[str, Any]] = field(default_factory=list)
    execution_graph: list[dict[str, Any]] = field(default_factory=list)
    sampling_logprobs: list[float] = field(default_factory=list)
    retrieved_kb_ids: list[str] = field(default_factory=list)
    start_equity: float = 1_000_000.0
    benchmark_symbol: str = "SPY"
    benchmark_start_price: float = 0.0
    benchmark_anchored: bool = True
    start_total_costs: float = 0.0
    start_rms_rejections: int = 0
    window_vol_estimate: float = 0.015
    checkpoint_offsets: list[float] = field(default_factory=list)
    checkpoints_recorded: list[dict[str, Any]] = field(default_factory=list)
    settled: bool = False
    settled_ts: float | None = None
    settlement_result: dict[str, Any] | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema": "natlang.trading.pending-horizon/1",
            "decision_id": self.decision_id,
            "shadow_group_id": self.shadow_group_id,
            "candidate_index": self.candidate_index,
            "is_anchor_hold": self.is_anchor_hold,
            "decision_ts": self.decision_ts,
            "horizon_seconds": self.horizon_seconds,
            "settle_ts": self.settle_ts,
            "horizon_bucket": self.horizon_bucket,
            "policy_version": self.policy_version,
            "regime_tag": self.regime_tag,
            "split": self.split,
            "domain": self.domain,
            "strategy_tag": self.strategy_tag,
            "catalyst_category": self.catalyst_category,
            "actions": self.actions,
            "compressed_state_ref": self.compressed_state_ref,
            "trajectory": self.trajectory,
            "execution_graph": self.execution_graph,
            "sampling_logprobs": self.sampling_logprobs,
            "retrieved_kb_ids": self.retrieved_kb_ids,
            "start_equity": self.start_equity,
            "benchmark_symbol": self.benchmark_symbol,
            "benchmark_start_price": self.benchmark_start_price,
            "benchmark_anchored": self.benchmark_anchored,
            "start_total_costs": self.start_total_costs,
            "start_rms_rejections": self.start_rms_rejections,
            "window_vol_estimate": self.window_vol_estimate,
            "checkpoint_offsets": self.checkpoint_offsets,
            "checkpoints_recorded": self.checkpoints_recorded,
            "settled": self.settled,
            "settled_ts": self.settled_ts,
            "settlement_result": self.settlement_result,
        }

    @classmethod
    def from_dict(cls, row: Mapping[str, Any]) -> PendingHorizonDecision:
        return cls(
            decision_id=str(row["decision_id"]),
            shadow_group_id=str(row["shadow_group_id"]),
            candidate_index=int(row.get("candidate_index", 0)),
            is_anchor_hold=bool(row.get("is_anchor_hold", False)),
            decision_ts=float(row["decision_ts"]),
            horizon_seconds=float(row["horizon_seconds"]),
            settle_ts=float(row["settle_ts"]),
            horizon_bucket=str(row.get("horizon_bucket") or classify_horizon_bucket(float(row["horizon_seconds"]))),
            policy_version=int(row.get("policy_version", 0)),
            regime_tag=str(row.get("regime_tag") or "unknown"),
            split=str(row.get("split") or "train"),
            domain=str(row.get("domain") or "trading"),
            strategy_tag=str(row.get("strategy_tag") or "discretionary"),
            catalyst_category=str(row.get("catalyst_category") or "mixed"),
            actions=list(row.get("actions") or []),
            compressed_state_ref=dict(row.get("compressed_state_ref") or {}),
            trajectory=list(row.get("trajectory") or []),
            execution_graph=list(row.get("execution_graph") or []),
            sampling_logprobs=[float(x) for x in (row.get("sampling_logprobs") or [])],
            retrieved_kb_ids=[str(x) for x in (row.get("retrieved_kb_ids") or [])],
            start_equity=float(row.get("start_equity", 1_000_000.0)),
            benchmark_symbol=str(row.get("benchmark_symbol") or "SPY"),
            benchmark_start_price=float(row.get("benchmark_start_price", 0.0)),
            benchmark_anchored=bool(row.get("benchmark_anchored", float(row.get("benchmark_start_price", 0.0)) > 0.0)),
            start_total_costs=float(row.get("start_total_costs", 0.0)),
            start_rms_rejections=int(row.get("start_rms_rejections", 0)),
            window_vol_estimate=float(row.get("window_vol_estimate", 0.015)),
            checkpoint_offsets=[float(x) for x in (row.get("checkpoint_offsets") or [])],
            checkpoints_recorded=list(row.get("checkpoints_recorded") or []),
            settled=bool(row.get("settled", False)),
            settled_ts=None if row.get("settled_ts") is None else float(row["settled_ts"]),
            settlement_result=None if row.get("settlement_result") is None else dict(row["settlement_result"]),
        )


class PendingHorizonLedger:
    """Thread-safe, crash-safe JSONL-backed durable ledger for pending and settled multi-horizon trades."""

    def __init__(self, ledger_path: str | Path) -> None:
        self.path = Path(ledger_path)
        self.path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.RLock()
        self._records: dict[str, PendingHorizonDecision] = {}
        self._load()

    def _load(self) -> None:
        if not self.path.is_file():
            return
        with self.path.open("r", encoding="utf-8") as fh:
            for line in fh:
                s = line.strip()
                if not s:
                    continue
                try:
                    obj = json.loads(s)
                    rec = PendingHorizonDecision.from_dict(obj)
                    self._records[rec.decision_id] = rec
                except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
                    _ = exc
                    continue

    def _append_atomic(self, rec: PendingHorizonDecision) -> None:
        line = json.dumps(rec.to_dict(), ensure_ascii=False) + "\n"
        with self.path.open("a", encoding="utf-8") as fh:
            fh.write(line)
            fh.flush()
            os.fsync(fh.fileno())

    def register(self, decision: PendingHorizonDecision) -> PendingHorizonDecision:
        with self._lock:
            self._records[decision.decision_id] = decision
            self._append_atomic(decision)
            return decision

    def pending(self) -> list[PendingHorizonDecision]:
        with self._lock:
            return [r for r in self._records.values() if not r.settled]

    def settled(self) -> list[PendingHorizonDecision]:
        with self._lock:
            return [r for r in self._records.values() if r.settled]

    def due_at(self, now_ts: float) -> list[PendingHorizonDecision]:
        with self._lock:
            return [r for r in self._records.values() if (not r.settled) and r.settle_ts <= float(now_ts)]

    def mark_settled(self, decision_id: str, *, settled_ts: float, result: dict[str, Any]) -> PendingHorizonDecision:
        with self._lock:
            rec = self._records[decision_id]
            rec.settled = True
            rec.settled_ts = float(settled_ts)
            rec.settlement_result = dict(result)
            self._append_atomic(rec)
            return rec

    def record_checkpoint(self, decision_id: str, checkpoint: dict[str, Any]) -> None:
        with self._lock:
            rec = self._records[decision_id]
            rec.checkpoints_recorded.append(dict(checkpoint))
            self._append_atomic(rec)


# ---------------------------------------------------------------------------
# Parallel Shadow-Portfolio Group Evaluator (Zero-Beta Live GRPO)
# ---------------------------------------------------------------------------


@dataclass
class BracketOrderSpec:
    """Structured OTO/OCO bracket order specification (entry + stop-loss + take-profit)."""

    symbol: str
    side: OrderSide
    qty: float
    stop_loss_price: float
    take_profit_price: float
    entry_limit_price: float | None = None
    horizon_seconds: float | None = None
    strategy_tag: str = ""
    thesis: str = ""


@dataclass
class CandidateTradePlan:
    """One candidate trade plan sampled at a decision tick for counterfactual shadow evaluation."""

    orders: list[Order] = field(default_factory=list)
    bracket_specs: list[BracketOrderSpec] = field(default_factory=list)
    strategies: list[MultiLegStrategy] = field(default_factory=list)
    horizon_seconds: float = 3600.0 * 4
    strategy_tag: str = "discretionary"
    catalyst_category: str = "mixed"
    is_hold: bool = False
    trajectory: list[dict[str, Any]] = field(default_factory=list)
    execution_graph: list[dict[str, Any]] = field(default_factory=list)
    sampling_logprobs: list[float] = field(default_factory=list)
    retrieved_kb_ids: list[str] = field(default_factory=list)
    thesis: str = ""


class ShadowPortfolioGroupManager:
    """Maintains parallel shadow portfolios per decision tick and settles complete GRPO groups asynchronously."""

    def __init__(
        self,
        *,
        ledger: PendingHorizonLedger,
        benchmark_symbol: str = "SPY",
    ) -> None:
        self.ledger = ledger
        self.benchmark_symbol = benchmark_symbol
        self._shadows: dict[str, PaperExecutionEngine] = {}
        self._equity_paths: dict[str, list[float]] = {}
        self._benchmark_paths: dict[str, list[float]] = {}
        self._timestamps: dict[str, list[float]] = {}
        self._gross_paths: dict[str, list[float]] = {}
        self._net_paths: dict[str, list[float]] = {}
        self._news_since_entry: dict[str, list[NewsEvent]] = defaultdict(list)

    def open_shadow_group(
        self,
        *,
        base_engine: PaperExecutionEngine,
        candidates: Sequence[CandidateTradePlan],
        policy_version: int,
        regime_tag: str,
        compressed_state_ref: Mapping[str, Any] | None = None,
        split: str = "train",
        include_hold_anchor: bool = True,
    ) -> tuple[str, list[PendingHorizonDecision]]:
        """Fork ``base_engine`` into ``G`` shadow portfolios (+ optional mandatory ``HOLD`` anchor per horizon bucket)."""
        group_id = f"shg_{int(base_engine.now_ts)}_{uuid.uuid4().hex[:8]}"
        plans = list(candidates)
        if include_hold_anchor:
            if not plans:
                plans.append(
                    CandidateTradePlan(
                        horizon_seconds=14400.0,
                        strategy_tag="hold_anchor",
                        catalyst_category="anchor",
                        is_hold=True,
                        thesis="Mandatory zero-cost HOLD/BENCHMARK counterfactual anchor",
                    )
                )
            else:
                bucket_horizons: dict[str, float] = {}
                hold_buckets: set[str] = set()
                for p in plans:
                    b = classify_horizon_bucket(p.horizon_seconds)
                    if b not in bucket_horizons:
                        bucket_horizons[b] = float(p.horizon_seconds)
                    if p.is_hold:
                        hold_buckets.add(b)
                for bucket, rep_h in bucket_horizons.items():
                    if bucket not in hold_buckets:
                        plans.append(
                            CandidateTradePlan(
                                horizon_seconds=rep_h,
                                strategy_tag="hold_anchor",
                                catalyst_category="anchor",
                                is_hold=True,
                                thesis=f"Mandatory zero-cost HOLD/BENCHMARK counterfactual anchor ({bucket})",
                            )
                        )

        bm_q = base_engine.quotes.get(self.benchmark_symbol)
        bm_anchored = bool(bm_q is not None and bm_q.mid > 0.0)
        bm_start = float(bm_q.mid) if bm_anchored else 0.0
        base_eq = base_engine.equity()
        base_total_costs = (
            float(base_engine.total_commissions)
            + float(base_engine.total_slippage)
            + float(base_engine.total_borrow_cost)
        )
        base_rms_rejections = int(base_engine.rms_rejections)
        compact_state_ref = _compact_compressed_state_ref(compressed_state_ref)
        decisions: list[PendingHorizonDecision] = []

        for idx, plan in enumerate(plans):
            dec_id = f"{group_id}_c{idx}"
            shadow = base_engine.fork_shadow(dec_id)
            submitted_actions: list[dict[str, Any]] = []

            if not plan.is_hold:
                order_id_map: dict[str, str] = {}
                group_id_map: dict[str, str] = {}
                referenced_parents = {
                    o.parent_order_id for o in plan.orders if o.parent_order_id is not None
                }
                for ord_obj in plan.orders:
                    # Handle standalone bracket-encoded Order carrying stop_price + limit_price
                    if (
                        ord_obj.contingency == ContingencyType.BRACKET
                        and ord_obj.stop_price is not None
                        and ord_obj.limit_price is not None
                        and ord_obj.order_id not in referenced_parents
                    ):
                        entry, sl, tp = shadow.submit_bracket_order(
                            symbol=ord_obj.symbol,
                            side=ord_obj.side,
                            qty=ord_obj.qty,
                            stop_loss_price=ord_obj.stop_price,
                            take_profit_price=ord_obj.limit_price,
                            horizon_seconds=ord_obj.horizon_seconds or plan.horizon_seconds,
                            strategy_tag=ord_obj.strategy_tag or plan.strategy_tag,
                            thesis=ord_obj.thesis or plan.thesis,
                        )
                        order_id_map[ord_obj.order_id] = entry.order_id
                        submitted_actions.extend([entry.to_dict(), sl.to_dict(), tp.to_dict()])
                        continue

                    mapped_group: str | None = None
                    if ord_obj.group_id is not None:
                        if ord_obj.group_id not in group_id_map:
                            group_id_map[ord_obj.group_id] = f"{ord_obj.group_id}_{dec_id}"
                        mapped_group = group_id_map[ord_obj.group_id]
                    mapped_parent = (
                        order_id_map.get(ord_obj.parent_order_id, ord_obj.parent_order_id)
                        if ord_obj.parent_order_id is not None
                        else None
                    )

                    # Fresh copy preserving contingency / group_id / parent_order_id
                    o_copy = Order(
                        symbol=ord_obj.symbol,
                        side=ord_obj.side,
                        qty=ord_obj.qty,
                        order_type=ord_obj.order_type,
                        limit_price=ord_obj.limit_price,
                        stop_price=ord_obj.stop_price,
                        trail_pct=ord_obj.trail_pct,
                        tif=ord_obj.tif,
                        contingency=ord_obj.contingency,
                        group_id=mapped_group,
                        parent_order_id=mapped_parent,
                        slices_total=ord_obj.slices_total,
                        display_qty=ord_obj.display_qty,
                        horizon_seconds=ord_obj.horizon_seconds or plan.horizon_seconds,
                        strategy_tag=ord_obj.strategy_tag or plan.strategy_tag,
                        thesis=ord_obj.thesis or plan.thesis,
                    )
                    order_id_map[ord_obj.order_id] = o_copy.order_id

                    if mapped_parent is not None and mapped_parent in shadow.orders:
                        parent = shadow.orders[mapped_parent]
                        o_copy.created_ts = shadow.now_ts
                        if parent.status == OrderStatus.REJECTED:
                            o_copy.status = OrderStatus.CANCELLED
                        elif parent.status == OrderStatus.FILLED:
                            o_copy.status = OrderStatus.OPEN
                        else:
                            o_copy.status = OrderStatus.PENDING
                        shadow.orders[o_copy.order_id] = o_copy
                        submitted_actions.append(o_copy.to_dict())
                    else:
                        res = shadow.submit_order(o_copy)
                        submitted_actions.append(res.to_dict())

                for brk in plan.bracket_specs:
                    if isinstance(brk, Mapping):
                        side_val = brk.get("side", OrderSide.BUY)
                        side_enum = side_val if isinstance(side_val, OrderSide) else OrderSide(str(side_val).lower())
                        entry, sl, tp = shadow.submit_bracket_order(
                            symbol=str(brk["symbol"]),
                            side=side_enum,
                            qty=float(brk["qty"]),
                            stop_loss_price=float(brk["stop_loss_price"]),
                            take_profit_price=float(brk["take_profit_price"]),
                            entry_limit_price=None if brk.get("entry_limit_price") is None else float(brk["entry_limit_price"]),
                            horizon_seconds=float(brk.get("horizon_seconds") or plan.horizon_seconds),
                            strategy_tag=str(brk.get("strategy_tag") or plan.strategy_tag),
                            thesis=str(brk.get("thesis") or plan.thesis),
                        )
                    else:
                        entry, sl, tp = shadow.submit_bracket_order(
                            symbol=brk.symbol,
                            side=brk.side,
                            qty=brk.qty,
                            stop_loss_price=brk.stop_loss_price,
                            take_profit_price=brk.take_profit_price,
                            entry_limit_price=brk.entry_limit_price,
                            horizon_seconds=brk.horizon_seconds or plan.horizon_seconds,
                            strategy_tag=brk.strategy_tag or plan.strategy_tag,
                            thesis=brk.thesis or plan.thesis,
                        )
                    submitted_actions.extend([entry.to_dict(), sl.to_dict(), tp.to_dict()])

                for strat in plan.strategies:
                    res_list = shadow.submit_multi_leg_strategy(strat)
                    submitted_actions.extend(o.to_dict() for o in res_list)

            # Compute intermediate checkpoint offsets for multi-day horizons
            ckpts: list[float] = []
            if plan.horizon_seconds >= 86400.0:
                ckpts = [plan.horizon_seconds * 0.25, plan.horizon_seconds * 0.5]

            vol_est = max(0.006, (bm_q.daily_vol if bm_q else 0.015) * math.sqrt(max(0.05, plan.horizon_seconds / 86400.0)))
            dec = PendingHorizonDecision(
                decision_id=dec_id,
                shadow_group_id=group_id,
                candidate_index=idx,
                is_anchor_hold=plan.is_hold,
                decision_ts=base_engine.now_ts,
                horizon_seconds=float(plan.horizon_seconds),
                settle_ts=base_engine.now_ts + float(plan.horizon_seconds),
                horizon_bucket=classify_horizon_bucket(plan.horizon_seconds),
                policy_version=int(policy_version),
                regime_tag=str(regime_tag),
                split=split,
                strategy_tag=plan.strategy_tag,
                catalyst_category=plan.catalyst_category,
                actions=submitted_actions,
                compressed_state_ref=compact_state_ref,
                trajectory=list(plan.trajectory),
                execution_graph=list(plan.execution_graph),
                sampling_logprobs=list(plan.sampling_logprobs),
                retrieved_kb_ids=list(plan.retrieved_kb_ids),
                start_equity=base_eq,
                benchmark_symbol=self.benchmark_symbol,
                benchmark_start_price=bm_start,
                benchmark_anchored=bm_anchored,
                start_total_costs=base_total_costs,
                start_rms_rejections=base_rms_rejections,
                window_vol_estimate=vol_est,
                checkpoint_offsets=ckpts,
            )
            self.ledger.register(dec)
            self._shadows[dec_id] = shadow
            # Record pre-fill start equity so entry commissions & slippage are captured in return
            self._equity_paths[dec_id] = [base_eq]
            self._benchmark_paths[dec_id] = [bm_start] if bm_anchored else []
            self._timestamps[dec_id] = [base_engine.now_ts]
            sh_eq = max(1e-6, shadow.equity())
            sh_greeks = shadow.portfolio_greeks()
            self._gross_paths[dec_id] = [float(sh_greeks["gross_notional"]) / sh_eq]
            self._net_paths[dec_id] = [float(sh_greeks["dollar_delta"]) / sh_eq]
            decisions.append(dec)

        return group_id, decisions

    def on_market_step(
        self,
        quotes: Mapping[str, MarketQuote],
        new_events: Sequence[NewsEvent] = (),
        *,
        is_session_close: bool = False,
    ) -> list[PendingHorizonDecision]:
        """Advance every active shadow portfolio and settle any horizons that matured at this timestamp."""
        if not quotes:
            return []
        now_ts = max(q.timestamp for q in quotes.values())
        bm_q = quotes.get(self.benchmark_symbol)
        bm_px = bm_q.mid if bm_q else None

        newly_settled: list[PendingHorizonDecision] = []
        for dec in list(self.ledger.pending()):
            shadow = self._shadows.get(dec.decision_id)
            if shadow is None:
                continue
            shadow.on_market_update(quotes, is_session_close=is_session_close)
            cur_eq = shadow.equity()
            self._equity_paths[dec.decision_id].append(cur_eq)
            sh_greeks = shadow.portfolio_greeks()
            denom_eq = max(1e-6, cur_eq)
            self._gross_paths.setdefault(dec.decision_id, []).append(float(sh_greeks["gross_notional"]) / denom_eq)
            self._net_paths.setdefault(dec.decision_id, []).append(float(sh_greeks["dollar_delta"]) / denom_eq)
            bm_path = self._benchmark_paths[dec.decision_id]
            if bm_px is not None and bm_px > 0.0:
                if not dec.benchmark_anchored or dec.benchmark_start_price <= 0.0:
                    # Anchor lazily on first real benchmark quote instead of dividing by a synthetic 100.0 placeholder
                    dec.benchmark_start_price = float(bm_px)
                    dec.benchmark_anchored = True
                    bm_path[:] = [float(bm_px)] * len(self._equity_paths[dec.decision_id])
                else:
                    bm_path.append(float(bm_px))
            elif bm_path:
                # Forward-fill last known benchmark price on mixed-schedule ticks (e.g. CME futures / 24/7 crypto)
                bm_path.append(bm_path[-1])
            ts_path = self._timestamps.setdefault(dec.decision_id, [dec.decision_ts])
            ts_path.append(now_ts)
            if new_events:
                self._news_since_entry[dec.decision_id].extend(new_events)

            # Intermediate checkpoints for slow multi-day horizons
            elapsed = now_ts - dec.decision_ts
            recorded_count = len(dec.checkpoints_recorded)
            if recorded_count < len(dec.checkpoint_offsets) and elapsed >= dec.checkpoint_offsets[recorded_count]:
                eff_bm_px = bm_path[-1] if bm_path else dec.benchmark_start_price
                bm_ret_ckpt = (
                    (eff_bm_px / dec.benchmark_start_price) - 1.0
                    if (dec.benchmark_anchored and dec.benchmark_start_price > 0.0 and eff_bm_px > 0.0)
                    else 0.0
                )
                self.ledger.record_checkpoint(
                    dec.decision_id,
                    {
                        "ts": now_ts,
                        "elapsed_seconds": elapsed,
                        "mark_return": (cur_eq / max(1e-6, dec.start_equity)) - 1.0,
                        "benchmark_return": bm_ret_ckpt,
                    },
                )

            if now_ts >= dec.settle_ts:
                eq_path = self._equity_paths[dec.decision_id]
                periods_per_year = _infer_periods_per_year(ts_path)
                use_bm = dec.benchmark_anchored and len(bm_path) == len(eq_path) and all(p > 0.0 for p in bm_path)
                metrics = compute_portfolio_metrics(
                    eq_path,
                    bm_path if use_bm else None,
                    periods_per_year=periods_per_year,
                )
                # Charge only incremental costs and RMS rejections incurred during THIS horizon (never prior lifetime totals)
                cum_costs = float(shadow.total_commissions) + float(shadow.total_slippage) + float(shadow.total_borrow_cost)
                horizon_costs = max(0.0, cum_costs - float(dec.start_total_costs))
                horizon_rms = max(0, int(shadow.rms_rejections) - int(dec.start_rms_rejections))
                cost_ratio = horizon_costs / max(1e-6, dec.start_equity)
                gross_hist = self._gross_paths.get(dec.decision_id) or []
                net_hist = self._net_paths.get(dec.decision_id) or []
                avg_gross = float(np.mean(gross_hist)) if gross_hist else 0.0
                avg_net = float(np.mean(net_hist)) if net_hist else 0.0
                scored = score_trading_horizon_outcome(
                    portfolio_return=metrics.total_return,
                    benchmark_return=metrics.benchmark_return,
                    window_volatility=dec.window_vol_estimate,
                    max_intra_horizon_drawdown=metrics.max_drawdown,
                    cost_drag_ratio=cost_ratio,
                    rms_rejections=horizon_rms,
                    kill_switch_triggered=shadow.kill_switch_active,
                    is_hold_action=dec.is_anchor_hold,
                    net_exposure=avg_net,
                    gross_exposure=avg_gross,
                )
                hindsight_block = build_privileged_market_hindsight(
                    decision=dec,
                    realized_metrics={
                        **metrics.to_dict(),
                        "idiosyncratic_alpha": scored["idiosyncratic_alpha"],
                        "avg_gross_exposure": avg_gross,
                        "avg_net_exposure": avg_net,
                    },
                    post_entry_events=self._news_since_entry.get(dec.decision_id, ()),
                    end_quotes=quotes,
                )
                result = {
                    **scored,
                    "metrics": metrics.to_dict(),
                    "periods_per_year": periods_per_year,
                    "end_equity": cur_eq,
                    "avg_gross_exposure": avg_gross,
                    "avg_net_exposure": avg_net,
                    "cost_drag_ratio": cost_ratio,
                    "horizon_costs_usd": horizon_costs,
                    "rms_rejections": horizon_rms,
                    "benchmark_anchored": use_bm,
                    "kill_switch_active": shadow.kill_switch_active,
                    "privileged_hindsight_block": hindsight_block,
                }
                settled_rec = self.ledger.mark_settled(dec.decision_id, settled_ts=now_ts, result=result)
                newly_settled.append(settled_rec)
                self._shadows.pop(dec.decision_id, None)
                self._equity_paths.pop(dec.decision_id, None)
                self._benchmark_paths.pop(dec.decision_id, None)
                self._timestamps.pop(dec.decision_id, None)
                self._gross_paths.pop(dec.decision_id, None)
                self._net_paths.pop(dec.decision_id, None)
                self._news_since_entry.pop(dec.decision_id, None)

        return newly_settled


# ---------------------------------------------------------------------------
# Privileged Future-Outcome Hindsight (JOLT+) + Lag-Aware Horizon-Stratified GRPO
# ---------------------------------------------------------------------------


def build_privileged_market_hindsight(
    *,
    decision: PendingHorizonDecision,
    realized_metrics: Mapping[str, Any],
    post_entry_events: Sequence[NewsEvent],
    end_quotes: Mapping[str, MarketQuote],
) -> str:
    """Build a custody-safe privileged hindsight block for JOLT+ forward-KL self-teaching.

    Strictly stripped from student views; seen ONLY by the self-teacher twin during RL updates.
    """
    ret = float(realized_metrics.get("total_return", 0.0))
    bm = float(realized_metrics.get("benchmark_return", 0.0))
    idio = float(realized_metrics.get("idiosyncratic_alpha", realized_metrics.get("excess_return", ret - bm)))
    mdd = float(realized_metrics.get("max_drawdown", 0.0))
    gross = float(realized_metrics.get("avg_gross_exposure", 0.0))
    net = float(realized_metrics.get("avg_net_exposure", 0.0))
    top_post_news = sorted(post_entry_events, key=lambda e: e.importance, reverse=True)[:5]
    news_lines = [f"- [{e.category}|{','.join(e.symbols)}] {e.headline}" for e in top_post_news]
    summary = (
        f"HORIZON_AUTOPSY horizon={decision.horizon_bucket} regime={decision.regime_tag} "
        f"strategy={decision.strategy_tag} gross={gross:.2f}x net={net:+.2f}x\n"
        f"Realized portfolio return={ret:+.2%}, benchmark={bm:+.2%}, beta-neutral alpha={idio:+.2%}, "
        f"max intra-horizon drawdown={mdd:.2%}.\n"
        f"Action assessment: {'profitable risk-adjusted alpha' if (ret > 0 and idio > 0 and mdd < 0.05) else 'negative or uncompensated beta-adjusted alpha; prefer tighter sizing, market-neutral hedge, or HOLD'}.\n"
        + ("Key events during horizon:\n" + "\n".join(news_lines) if news_lines else "No major post-entry news shocks.")
    )
    return f"<|natlang_privileged_hindsight|>\n{summary}\n</|natlang_privileged_hindsight|>"


def build_lag_aware_grpo_batch(
    settled_decisions: Sequence[PendingHorizonDecision],
    *,
    current_policy_version: int,
    max_policy_lag: int = 32,
    lag_decay_gamma: float = 0.96,
    base_clip_low: float = DEFAULT_ICEPOP_LOW,
    base_clip_high: float = DEFAULT_ICEPOP_HIGH,
) -> dict[str, Any]:
    """Assemble horizon-stratified, lag-aware Dr. GRPO training datums from settled shadow groups.

    Guarantees:
      - Never mixes distinct horizons inside the same advantage group.
      - Uses canonical ``dr_grpo_advantages`` (centered, no std-dev explosion).
      - Applies exponential staleness weighting ``gamma ** lag`` and tightens importance-sampling
        clip bounds as policy lag grows; drops decisions whose lag exceeds ``max_policy_lag``.
      - Excludes non-``train`` splits fail-closed.
    """
    grouped: dict[tuple[str, str], list[PendingHorizonDecision]] = defaultdict(list)
    skipped_holdout = 0
    skipped_stale = 0

    for rec in settled_decisions:
        if not rec.settled or rec.settlement_result is None:
            continue
        if rec.split != "train":
            skipped_holdout += 1
            continue
        lag = max(0, int(current_policy_version) - int(rec.policy_version))
        if lag > int(max_policy_lag):
            skipped_stale += 1
            continue
        grouped[(rec.shadow_group_id, rec.horizon_bucket)].append(rec)

    datums: list[dict[str, Any]] = []
    skipped_zero_spread = 0

    for (group_id, bucket), members in sorted(grouped.items()):
        rewards = [float(m.settlement_result["reward"]) for m in members]
        advs = dr_grpo_advantages(rewards, min_spread=1e-5)
        if advs is None:
            skipped_zero_spread += 1
            continue

        for rec, adv in zip(members, advs):
            if adv is None:
                continue
            lag = max(0, int(current_policy_version) - int(rec.policy_version))
            lag_weight = float(lag_decay_gamma ** lag)
            # Tighten importance clipping monotonically with policy lag
            tighten = max(0.25, lag_weight)
            clip_low = 1.0 - (1.0 - float(base_clip_low)) * tighten
            clip_high = 1.0 + (float(base_clip_high) - 1.0) * tighten
            datums.append({
                "schema": "natlang.trading.rl-datum/1",
                "decision_id": rec.decision_id,
                "shadow_group_id": group_id,
                "horizon_bucket": bucket,
                "regime_tag": rec.regime_tag,
                "policy_version": rec.policy_version,
                "policy_lag": lag,
                "lag_weight": lag_weight,
                "clip_low": clip_low,
                "clip_high": clip_high,
                "reward": float(rec.settlement_result["reward"]),
                "advantage": float(adv),
                "weighted_advantage": float(adv) * lag_weight,
                "is_anchor_hold": rec.is_anchor_hold,
                "compressed_state_ref": rec.compressed_state_ref,
                "trajectory": rec.trajectory,
                "execution_graph": rec.execution_graph,
                "sampling_logprobs": rec.sampling_logprobs,
                "privileged_hindsight_block": rec.settlement_result.get("privileged_hindsight_block"),
                "kb_delayed_outcome": {
                    "task_id": rec.decision_id,
                    "group": group_id,
                    "reward": float(rec.settlement_result["reward"]),
                    "passed": bool(rec.settlement_result["passed"]),
                    "split": "student_train",
                    "retrieved_kb_ids": rec.retrieved_kb_ids,
                },
            })

    return {
        "schema": "natlang.trading.grpo-batch/1",
        "current_policy_version": int(current_policy_version),
        "datum_count": len(datums),
        "group_count": len({d["shadow_group_id"] for d in datums}),
        "skipped_holdout": skipped_holdout,
        "skipped_stale": skipped_stale,
        "skipped_zero_spread": skipped_zero_spread,
        "datums": datums,
    }


def export_settled_to_four_channel(
    settled_decisions: Sequence[PendingHorizonDecision],
    out_dir: str | Path,
) -> Path:
    """Export settled ``train`` decisions to NatLang's ``executor_trajectories.jsonl`` four-channel stream."""
    out = Path(out_dir)
    out.mkdir(parents=True, exist_ok=True)
    target = out / "executor_trajectories.jsonl"
    now_iso = datetime.now(UTC).isoformat().replace("+00:00", "Z")
    with target.open("a", encoding="utf-8") as fh:
        for rec in settled_decisions:
            if not rec.settled or rec.settlement_result is None or rec.split != "train":
                continue
            row = {
                "schema": "natlang.train.executor/v1",
                "timestamp": now_iso,
                "domain": rec.domain,
                "taskId": rec.decision_id,
                "taskFamily": f"trading_{rec.horizon_bucket}",
                "sourceGroup": rec.shadow_group_id,
                "split": "train",
                "attemptId": rec.decision_id,
                "attemptIndex": rec.candidate_index,
                "mountedPackages": ["domain-trading"],
                "mountedCapabilities": ["multi-asset-execution", "firehose-compression"],
                "exercisedCapabilities": [rec.strategy_tag],
                "retrievedKbIds": rec.retrieved_kb_ids,
                "prompt": str(rec.compressed_state_ref.get("crisp_portfolio_anchor") or ""),
                "actions": rec.actions,
                "passed": bool(rec.settlement_result["passed"]),
                "reward": float(rec.settlement_result["reward"]),
                "criticalFailure": bool(rec.settlement_result.get("kill_switch_active", False)),
                "strongerModelAssisted": False,
                "compiledHit": False,
                "turns": max(1, len(rec.trajectory)),
                "tokens": 0,
                "milestones": [],
                "verifierSummary": (
                    f"horizon={rec.horizon_bucket} excess={rec.settlement_result['excess_return']:+.4f} "
                    f"reward={rec.settlement_result['reward']:+.4f}"
                ),
                "trajectory": rec.trajectory,
                "executionGraph": rec.execution_graph,
                "horizonMs": round(rec.horizon_seconds * 1000.0),
                "settledAt": rec.settled_ts,
                "shadowGroupId": rec.shadow_group_id,
                "policyVersion": rec.policy_version,
                "regimeTag": rec.regime_tag,
                "portfolioMetrics": rec.settlement_result.get("metrics"),
            }
            fh.write(json.dumps(row, ensure_ascii=False) + "\n")
    return target


# ---------------------------------------------------------------------------
# Cluster-Triggered Architect Detector & Walk-Forward Multi-Regime Gate
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class FailureCluster:
    regime_tag: str
    horizon_bucket: str
    strategy_tag: str
    sample_count: int
    mean_reward: float
    mean_excess_return: float
    win_rate: float
    t_stat: float
    recommended_action: str


def detect_failure_clusters(
    settled_decisions: Sequence[PendingHorizonDecision],
    *,
    min_samples: int = 8,
    max_mean_reward: float = -0.05,
    min_negative_t_stat: float = -1.5,
) -> list[FailureCluster]:
    """Trigger living-domain Architect ONLY on statistically meaningful settled cohorts (never single trades)."""
    buckets: dict[tuple[str, str, str], list[PendingHorizonDecision]] = defaultdict(list)
    for rec in settled_decisions:
        if not rec.settled or rec.settlement_result is None or rec.is_anchor_hold:
            continue
        buckets[(rec.regime_tag, rec.horizon_bucket, rec.strategy_tag)].append(rec)

    clusters: list[FailureCluster] = []
    for (regime, hb, strat), recs in sorted(buckets.items()):
        if len(recs) < int(min_samples):
            continue
        rews = np.array([float(r.settlement_result["reward"]) for r in recs], dtype=np.float64)
        alphas = np.array([float(r.settlement_result["excess_return"]) for r in recs], dtype=np.float64)
        mean_r = float(np.mean(rews))
        std_r = float(np.std(rews, ddof=1)) if len(rews) > 1 else 0.0
        se = std_r / math.sqrt(len(rews)) if std_r > 1e-12 else 0.0
        t_stat = float(mean_r / se) if se > 1e-12 else (-10.0 if mean_r < 0 else 0.0)
        if mean_r <= float(max_mean_reward) and t_stat <= float(min_negative_t_stat):
            clusters.append(
                FailureCluster(
                    regime_tag=regime,
                    horizon_bucket=hb,
                    strategy_tag=strat,
                    sample_count=len(recs),
                    mean_reward=mean_r,
                    mean_excess_return=float(np.mean(alphas)),
                    win_rate=float(np.mean(rews > 0.0)),
                    t_stat=t_stat,
                    recommended_action=(
                        f"Invoke living-domain Architect on {strat} in {regime} ({hb}): "
                        f"n={len(recs)}, mean_reward={mean_r:+.3f}, t={t_stat:.2f}"
                    ),
                )
            )
    clusters.sort(key=lambda c: c.mean_reward)
    return clusters


def evaluate_walk_forward_admission(
    *,
    baseline_policy_fn: Callable[[PointInTimeReplayStream, dict[str, Any]], float],
    candidate_policy_fn: Callable[[PointInTimeReplayStream, dict[str, Any]], float],
    regimes: Sequence[str] = ("bull_trend", "bear_drawdown", "macro_rate_shock", "earnings_shock", "sideways_mean_revert"),
    seed_base: int = 100,
    num_steps_per_regime: int = 40,
    min_aggregate_lift: float = 0.0,
    max_single_regime_regression: float = 0.15,
    num_trials: int = 1,
    min_deflated_sharpe_prob: float = 0.0,
) -> dict[str, Any]:
    """Gate domain-evolution promotion on multi-regime anonymized walk-forward replay + Deflated Sharpe."""
    from .catalog import deflated_sharpe_ratio

    per_regime: dict[str, dict[str, float]] = {}
    base_scores: list[float] = []
    cand_scores: list[float] = []
    deltas: list[float] = []
    worst_delta = float("inf")

    for idx, regime in enumerate(regimes):
        seed = seed_base + idx * 31
        stream_b, inst_b, _ = generate_multi_regime_market_stream(
            seed=seed, num_steps=num_steps_per_regime, regimes=(regime,), anonymize=True
        )
        stream_c, inst_c, _ = generate_multi_regime_market_stream(
            seed=seed, num_steps=num_steps_per_regime, regimes=(regime,), anonymize=True
        )
        sb = float(baseline_policy_fn(stream_b, inst_b))
        sc = float(candidate_policy_fn(stream_c, inst_c))
        delta = sc - sb
        worst_delta = min(worst_delta, delta)
        base_scores.append(sb)
        cand_scores.append(sc)
        deltas.append(delta)
        per_regime[regime] = {"baseline": sb, "candidate": sc, "delta": delta}

    mean_base = float(np.mean(base_scores)) if base_scores else 0.0
    mean_cand = float(np.mean(cand_scores)) if cand_scores else 0.0
    agg_lift = mean_cand - mean_base
    dsr_info = deflated_sharpe_ratio(deltas, num_trials=max(1, int(num_trials)))
    admitted = bool(
        agg_lift >= float(min_aggregate_lift)
        and worst_delta >= -float(max_single_regime_regression)
        and (float(min_deflated_sharpe_prob) <= 0.0 or dsr_info["dsr"] >= float(min_deflated_sharpe_prob))
    )
    return {
        "admitted": admitted,
        "mean_baseline": mean_base,
        "mean_candidate": mean_cand,
        "aggregate_lift": agg_lift,
        "worst_regime_delta": worst_delta,
        "deflated_sharpe_prob": dsr_info["dsr"],
        "num_trials": int(num_trials),
        "per_regime": per_regime,
    }
