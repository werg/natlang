"""Institutional portfolio analytics, factor attribution, risk optimization, and market features.

Implements production-grade quantitative tooling in pure NumPy (with optional Riskfolio-Lib / Qlib
interoperability):
  - Performance & risk metrics: excess alpha vs benchmark, Sharpe, Sortino, Calmar, Information
    Ratio, Omega, Max Drawdown & duration, historical/parametric VaR & CVaR, OLS factor attribution
    (separating idiosyncratic alpha from market/sector beta).
  - Portfolio construction: Ledoit-Wolf shrinkage covariance, Hierarchical Risk Parity (HRP via
    single-linkage clustering + quasi-diagonalization + recursive bisection), Black-Litterman
    posterior blending natural-language agent views with market equilibrium, volatility targeting,
    and fractional Kelly sizing.
  - Multi-horizon technical & microstructure feature suite for market compression and alpha research.
"""
from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np


@dataclass(frozen=True)
class PortfolioMetrics:
    total_return: float
    benchmark_return: float
    excess_return: float
    annualized_return: float
    annualized_vol: float
    sharpe: float
    sortino: float
    calmar: float
    information_ratio: float
    omega: float
    max_drawdown: float
    max_drawdown_duration: int
    var_95: float
    cvar_95: float
    hit_rate: float
    profit_factor: float
    ols_alpha_annualized: float
    ols_beta: float
    factor_r_squared: float
    alpha_t_stat: float

    def to_dict(self) -> dict[str, float | int]:
        return {
            "total_return": self.total_return,
            "benchmark_return": self.benchmark_return,
            "excess_return": self.excess_return,
            "annualized_return": self.annualized_return,
            "annualized_vol": self.annualized_vol,
            "sharpe": self.sharpe,
            "sortino": self.sortino,
            "calmar": self.calmar,
            "information_ratio": self.information_ratio,
            "omega": self.omega,
            "max_drawdown": self.max_drawdown,
            "max_drawdown_duration": self.max_drawdown_duration,
            "var_95": self.var_95,
            "cvar_95": self.cvar_95,
            "hit_rate": self.hit_rate,
            "profit_factor": self.profit_factor,
            "ols_alpha_annualized": self.ols_alpha_annualized,
            "ols_beta": self.ols_beta,
            "factor_r_squared": self.factor_r_squared,
            "alpha_t_stat": self.alpha_t_stat,
        }


def factor_attribution_ols(
    strategy_returns: Sequence[float] | np.ndarray,
    factor_matrix: np.ndarray,
    *,
    periods_per_year: float = 252.0,
) -> dict[str, Any]:
    """Multi-factor OLS regression ``r_s = alpha + B @ F + eps`` separating true alpha from factor beta."""
    y = np.asarray(strategy_returns, dtype=np.float64).reshape(-1)
    x_raw = np.asarray(factor_matrix, dtype=np.float64)
    if x_raw.ndim == 1:
        x_raw = x_raw.reshape(-1, 1)
    n = min(len(y), x_raw.shape[0])
    if n < 3:
        return {
            "alpha_per_period": 0.0,
            "alpha_annualized": 0.0,
            "betas": [0.0] * x_raw.shape[1],
            "r_squared": 0.0,
            "alpha_t_stat": 0.0,
            "idiosyncratic_vol": 0.0,
        }
    y = y[:n]
    X = np.column_stack([np.ones(n, dtype=np.float64), x_raw[:n]])
    # Ridge-stabilized least squares for collinearity safety
    xtx = X.T @ X + 1e-10 * np.eye(X.shape[1])
    coef = np.linalg.solve(xtx, X.T @ y)
    fitted = X @ coef
    resid = y - fitted
    ss_res = float(np.sum(resid ** 2))
    ss_tot = float(np.sum((y - np.mean(y)) ** 2))
    r2 = 0.0 if ss_tot <= 1e-15 else max(0.0, min(1.0, 1.0 - ss_res / ss_tot))
    dof = max(1, n - X.shape[1])
    sigma2 = ss_res / dof
    cov_coef = sigma2 * np.linalg.inv(xtx)
    se_alpha = math.sqrt(max(1e-18, float(cov_coef[0, 0])))
    alpha_t = float(coef[0] / se_alpha) if se_alpha > 1e-12 else 0.0
    return {
        "alpha_per_period": float(coef[0]),
        "alpha_annualized": float(coef[0] * periods_per_year),
        "betas": [float(b) for b in coef[1:]],
        "r_squared": r2,
        "alpha_t_stat": alpha_t,
        "idiosyncratic_vol": float(math.sqrt(max(0.0, sigma2) * periods_per_year)),
    }


def compute_portfolio_metrics(
    equity_series: Sequence[float] | np.ndarray,
    benchmark_series: Sequence[float] | np.ndarray | None = None,
    *,
    periods_per_year: float = 252.0,
    risk_free_annual: float = 0.04,
) -> PortfolioMetrics:
    """Compute full institutional risk, return, drawdown, VaR/CVaR, and alpha/beta metrics."""
    eq = np.asarray(equity_series, dtype=np.float64).reshape(-1)
    if len(eq) < 2:
        return PortfolioMetrics(0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0)

    rets = np.diff(eq) / np.maximum(1e-12, eq[:-1])
    total_ret = float(eq[-1] / max(1e-12, eq[0]) - 1.0)
    n = len(rets)
    rf_per_period = risk_free_annual / max(1.0, periods_per_year)

    if benchmark_series is not None and len(benchmark_series) >= len(eq):
        bm = np.asarray(benchmark_series[: len(eq)], dtype=np.float64)
        bm_rets = np.diff(bm) / np.maximum(1e-12, bm[:-1])
        bm_total = float(bm[-1] / max(1e-12, bm[0]) - 1.0)
    else:
        bm_rets = np.zeros_like(rets)
        bm_total = 0.0

    excess_total = total_ret - bm_total
    ann_ret = float((1.0 + total_ret) ** (periods_per_year / max(1.0, n)) - 1.0) if total_ret > -0.9999 else -1.0
    std = float(np.std(rets, ddof=1)) if n > 1 else 0.0
    ann_vol = std * math.sqrt(periods_per_year)

    excess_rf = rets - rf_per_period
    sharpe = float((np.mean(excess_rf) / std) * math.sqrt(periods_per_year)) if std > 1e-12 else 0.0

    downside = np.minimum(0.0, excess_rf)
    down_std = float(np.sqrt(np.mean(downside ** 2)))
    sortino = (
        float((np.mean(excess_rf) / down_std) * math.sqrt(periods_per_year))
        if (std > 1e-12 and down_std > 1e-12)
        else 0.0
    )

    active = rets - bm_rets
    te = float(np.std(active, ddof=1)) if n > 1 else 0.0
    info_ratio = float((np.mean(active) / te) * math.sqrt(periods_per_year)) if te > 1e-12 else 0.0

    # Max drawdown and duration
    peaks = np.maximum.accumulate(eq)
    dds = (peaks - eq) / np.maximum(1e-12, peaks)
    max_dd = float(np.max(dds))
    cur_dur = 0
    max_dur = 0
    for d in dds:
        if d > 1e-12:
            cur_dur += 1
            max_dur = max(max_dur, cur_dur)
        else:
            cur_dur = 0

    calmar = float(ann_ret / max_dd) if max_dd > 1e-9 else 0.0

    gains = rets[rets > 0.0]
    losses = -rets[rets < 0.0]
    hit_rate = float(np.mean(rets > 0.0))
    sum_losses = float(np.sum(losses))
    profit_factor = float(np.sum(gains) / sum_losses) if sum_losses > 1e-12 else (float("inf") if len(gains) > 0 else 0.0)
    if not math.isfinite(profit_factor):
        profit_factor = 10.0

    pos_excess = float(np.sum(np.maximum(0.0, excess_rf)))
    neg_excess = float(np.sum(np.maximum(0.0, -excess_rf)))
    omega = float(pos_excess / neg_excess) if neg_excess > 1e-12 else (10.0 if pos_excess > 0.0 else 1.0)

    # Historical 95% VaR and CVaR (positive loss convention)
    sorted_rets = np.sort(rets)
    idx_5 = max(0, math.floor(0.05 * len(sorted_rets)))
    var_95 = float(max(0.0, -sorted_rets[idx_5]))
    tail = sorted_rets[: max(1, idx_5 + 1)]
    cvar_95 = float(max(0.0, -np.mean(tail)))

    ols = factor_attribution_ols(rets, bm_rets.reshape(-1, 1), periods_per_year=periods_per_year)
    return PortfolioMetrics(
        total_return=total_ret,
        benchmark_return=bm_total,
        excess_return=excess_total,
        annualized_return=ann_ret,
        annualized_vol=ann_vol,
        sharpe=sharpe,
        sortino=sortino,
        calmar=calmar,
        information_ratio=info_ratio,
        omega=omega,
        max_drawdown=max_dd,
        max_drawdown_duration=max_dur,
        var_95=var_95,
        cvar_95=cvar_95,
        hit_rate=hit_rate,
        profit_factor=profit_factor,
        ols_alpha_annualized=float(ols["alpha_annualized"]),
        ols_beta=float(ols["betas"][0]),
        factor_r_squared=float(ols["r_squared"]),
        alpha_t_stat=float(ols["alpha_t_stat"]),
    )


# ---------------------------------------------------------------------------
# Institutional Portfolio Construction (Ledoit-Wolf, HRP, Black-Litterman, Kelly)
# ---------------------------------------------------------------------------


def ledoit_wolf_covariance(returns: np.ndarray) -> np.ndarray:
    """Analytical Ledoit-Wolf shrinkage covariance estimator (shrinks toward scaled identity)."""
    X = np.asarray(returns, dtype=np.float64)
    if X.ndim != 2 or X.shape[0] < 2:
        p = 1 if X.ndim < 2 else X.shape[1]
        return np.eye(p, dtype=np.float64) * 1e-4
    t, p = X.shape
    Xc = X - np.mean(X, axis=0, keepdims=True)
    sample = (Xc.T @ Xc) / float(t)
    mu = float(np.trace(sample)) / float(p)
    target = mu * np.eye(p, dtype=np.float64)
    delta2 = float(np.sum((sample - target) ** 2))
    if delta2 <= 1e-18:
        return sample
    # Estimate sum of squared off-sample errors
    x2 = Xc ** 2
    phi = float(np.sum((x2.T @ x2) / float(t) - sample ** 2)) / float(t)
    shrinkage = max(0.0, min(1.0, phi / delta2))
    cov = shrinkage * target + (1.0 - shrinkage) * sample
    return 0.5 * (cov + cov.T) + 1e-10 * np.eye(p)


def hierarchical_risk_parity(
    returns: np.ndarray,
    symbols: Sequence[str],
    *,
    max_weight: float = 1.0,
) -> dict[str, float]:
    """Hierarchical Risk Parity (López de Prado): distance clustering + quasi-diag + recursive bisection."""
    n = len(symbols)
    if n == 0:
        return {}
    if n == 1:
        return {symbols[0]: 1.0}

    cov = ledoit_wolf_covariance(returns)
    diag = np.sqrt(np.maximum(1e-12, np.diag(cov)))
    corr = np.clip(cov / np.outer(diag, diag), -1.0, 1.0)
    dist = np.sqrt(np.maximum(0.0, 0.5 * (1.0 - corr)))

    # Pure-NumPy single-linkage agglomerative clustering producing a leaf ordering
    clusters: dict[int, list[int]] = {i: [i] for i in range(n)}
    next_id = n
    active = list(range(n))

    def _cluster_dist(a: list[int], b: list[int]) -> float:
        return float(np.min(dist[np.ix_(a, b)]))

    while len(active) > 1:
        best_pair = (active[0], active[1])
        best_d = float("inf")
        for i_idx in range(len(active)):
            for j_idx in range(i_idx + 1, len(active)):
                ci, cj = active[i_idx], active[j_idx]
                d_val = _cluster_dist(clusters[ci], clusters[cj])
                if d_val < best_d:
                    best_d = d_val
                    best_pair = (ci, cj)
        c1, c2 = best_pair
        clusters[next_id] = clusters[c1] + clusters[c2]
        active.remove(c1)
        active.remove(c2)
        active.append(next_id)
        next_id += 1

    order = clusters[active[0]]

    def _cluster_var(idxs: list[int]) -> float:
        sub = cov[np.ix_(idxs, idxs)]
        inv_diag = 1.0 / np.maximum(1e-12, np.diag(sub))
        w = inv_diag / np.sum(inv_diag)
        return float(w @ sub @ w)

    weights = np.ones(n, dtype=np.float64)
    blocks: list[list[int]] = [order]
    while blocks:
        next_blocks: list[list[int]] = []
        for blk in blocks:
            if len(blk) <= 1:
                continue
            mid = len(blk) // 2
            left = blk[:mid]
            right = blk[mid:]
            v_l = _cluster_var(left)
            v_r = _cluster_var(right)
            alpha = 1.0 - v_l / max(1e-12, v_l + v_r)
            weights[left] *= alpha
            weights[right] *= (1.0 - alpha)
            if len(left) > 1:
                next_blocks.append(left)
            if len(right) > 1:
                next_blocks.append(right)
        blocks = next_blocks

    # Iterative capped simplex projection: clip to max_weight and redistribute excess to uncapped weights
    eff_max = max(float(max_weight), 1.0 / float(n))
    weights = np.maximum(0.0, weights)
    total_w = float(np.sum(weights))
    weights = (weights / total_w) if total_w > 1e-12 else (np.ones(n, dtype=np.float64) / float(n))
    if eff_max < 1.0 - 1e-12:
        capped = np.zeros(n, dtype=bool)
        for _ in range(n + 2):
            over = (~capped) & (weights > eff_max + 1e-15)
            if not np.any(over):
                break
            capped |= over
            weights[capped] = eff_max
            remaining_mass = max(0.0, 1.0 - float(np.sum(weights[capped])))
            free = ~capped
            if not np.any(free):
                break
            free_sum = float(np.sum(weights[free]))
            if free_sum > 1e-15:
                weights[free] *= remaining_mass / free_sum
            else:
                weights[free] = remaining_mass / float(np.sum(free))
        weights = np.minimum(weights, eff_max)
        s = float(np.sum(weights))
        if s > 1e-12:
            weights = weights / s
    return {sym: float(weights[i]) for i, sym in enumerate(symbols)}


def black_litterman_weights(
    *,
    symbols: Sequence[str],
    cov: np.ndarray,
    market_weights: Sequence[float] | np.ndarray,
    views: Sequence[Mapping[str, Any]],
    risk_aversion: float = 2.5,
    tau: float = 0.05,
    max_gross: float = 1.5,
) -> dict[str, float]:
    """Blend equilibrium market prior with structured agent views ``{weights: {sym: w}, expected_return, confidence}``."""
    n = len(symbols)
    if n == 0:
        return {}
    sym_idx = {s: i for i, s in enumerate(symbols)}
    sigma = np.asarray(cov, dtype=np.float64)
    w_mkt = np.asarray(market_weights, dtype=np.float64).reshape(-1)
    w_mkt = w_mkt / max(1e-12, float(np.sum(np.abs(w_mkt))))
    pi = risk_aversion * (sigma @ w_mkt)

    if not views:
        mu_post = pi
    else:
        p_rows: list[np.ndarray] = []
        q_vals: list[float] = []
        omega_diag: list[float] = []
        for v in views:
            row = np.zeros(n, dtype=np.float64)
            w_map = v.get("weights") or {}
            for s, val in w_map.items():
                if s in sym_idx:
                    row[sym_idx[s]] = float(val)
            if np.linalg.norm(row) <= 1e-12:
                continue
            p_rows.append(row)
            q_vals.append(float(v.get("expected_return", 0.0)))
            conf = min(0.99, max(0.05, float(v.get("confidence", 0.5))))
            # Higher confidence -> smaller view uncertainty Omega
            base_var = float(row @ (tau * sigma) @ row)
            omega_diag.append(max(1e-8, base_var * ((1.0 - conf) / conf)))

        if not p_rows:
            mu_post = pi
        else:
            P = np.vstack(p_rows)
            Q = np.asarray(q_vals, dtype=np.float64)
            Omega = np.diag(omega_diag)
            tau_sigma_inv = np.linalg.inv(tau * sigma + 1e-10 * np.eye(n))
            omega_inv = np.linalg.inv(Omega + 1e-10 * np.eye(len(q_vals)))
            lhs = tau_sigma_inv + P.T @ omega_inv @ P
            rhs = tau_sigma_inv @ pi + P.T @ omega_inv @ Q
            mu_post = np.linalg.solve(lhs, rhs)

    raw_w = np.linalg.solve(risk_aversion * (sigma + 1e-8 * np.eye(n)), mu_post)
    gross = float(np.sum(np.abs(raw_w)))
    if gross > max_gross and gross > 1e-12:
        raw_w = raw_w * (max_gross / gross)
    return {s: float(raw_w[i]) for i, s in enumerate(symbols)}


def fractional_kelly_size(
    *,
    expected_return: float,
    volatility: float,
    kelly_fraction: float = 0.25,
    max_weight: float = 0.20,
) -> float:
    """Signed fractional Kelly position weight bounded by ``[-max_weight, +max_weight]``."""
    var = max(1e-8, float(volatility) ** 2)
    raw = float(kelly_fraction) * (float(expected_return) / var)
    return float(max(-max_weight, min(max_weight, raw)))


# ---------------------------------------------------------------------------
# Crisp Technical & Cross-Sectional Market Features
# ---------------------------------------------------------------------------


def compute_symbol_features(
    closes: Sequence[float] | np.ndarray,
    highs: Sequence[float] | np.ndarray | None = None,
    lows: Sequence[float] | np.ndarray | None = None,
    volumes: Sequence[float] | np.ndarray | None = None,
) -> dict[str, float]:
    """Compute compact institutional price/vol/momentum/microstructure features for one symbol."""
    c = np.asarray(closes, dtype=np.float64)
    n = len(c)
    if n < 2:
        return {"last": float(c[-1]) if n else 0.0, "ret_1": 0.0, "ret_5": 0.0, "ret_20": 0.0, "realized_vol": 0.02, "rsi_14": 50.0, "zscore_20": 0.0, "vol_zscore": 0.0}

    rets = np.diff(c) / np.maximum(1e-12, c[:-1])
    ret_1 = float(rets[-1])
    ret_5 = float(c[-1] / max(1e-12, c[max(0, n - 6)]) - 1.0)
    ret_20 = float(c[-1] / max(1e-12, c[max(0, n - 21)]) - 1.0)
    win = rets[-min(20, len(rets)):]
    realized_vol = float(np.std(win, ddof=1) * math.sqrt(252.0)) if len(win) > 1 else 0.20

    # RSI-14
    rsi_win = rets[-min(14, len(rets)):]
    avg_gain = float(np.mean(np.maximum(0.0, rsi_win)))
    avg_loss = float(np.mean(np.maximum(0.0, -rsi_win)))
    rsi = 100.0 if avg_loss <= 1e-12 and avg_gain > 0.0 else (50.0 if avg_loss <= 1e-12 else 100.0 - 100.0 / (1.0 + avg_gain / avg_loss))

    # 20-bar Bollinger z-score
    c_win = c[-min(20, n):]
    c_std = float(np.std(c_win))
    zscore_20 = float((c[-1] - np.mean(c_win)) / c_std) if c_std > 1e-12 else 0.0

    # Volume z-score
    vol_z = 0.0
    if volumes is not None and len(volumes) >= 5:
        v = np.asarray(volumes[-min(20, len(volumes)):], dtype=np.float64)
        v_std = float(np.std(v[:-1])) if len(v) > 2 else 0.0
        vol_z = float((v[-1] - np.mean(v[:-1])) / v_std) if v_std > 1e-12 else 0.0

    # Parkinson range volatility if highs/lows provided
    parkinson_vol = realized_vol
    if highs is not None and lows is not None and len(highs) >= 2 and len(lows) >= 2:
        h = np.asarray(highs[-min(20, len(highs)):], dtype=np.float64)
        l = np.asarray(lows[-min(20, len(lows)):], dtype=np.float64)
        hl = np.log(np.maximum(1e-12, h) / np.maximum(1e-12, l))
        parkinson_vol = float(math.sqrt(max(0.0, float(np.mean(hl ** 2)) / (4.0 * math.log(2.0))) * 252.0))

    return {
        "last": float(c[-1]),
        "ret_1": ret_1,
        "ret_5": ret_5,
        "ret_20": ret_20,
        "realized_vol": realized_vol,
        "parkinson_vol": parkinson_vol,
        "rsi_14": rsi,
        "zscore_20": zscore_20,
        "vol_zscore": vol_z,
    }


def pairs_spread_zscore(
    series_a: Sequence[float] | np.ndarray,
    series_b: Sequence[float] | np.ndarray,
    *,
    lookback: int = 30,
) -> dict[str, float]:
    """Estimate OLS hedge ratio & spread z-score for statistical arbitrage pairs trading."""
    a = np.log(np.maximum(1e-12, np.asarray(series_a, dtype=np.float64)[-lookback:]))
    b = np.log(np.maximum(1e-12, np.asarray(series_b, dtype=np.float64)[-lookback:]))
    n = min(len(a), len(b))
    if n < 5:
        return {"hedge_ratio": 1.0, "spread": 0.0, "zscore": 0.0, "half_life": float("inf")}
    a, b = a[-n:], b[-n:]
    X = np.column_stack([np.ones(n), b])
    coef = np.linalg.lstsq(X, a, rcond=None)[0]
    hedge = float(coef[1])
    spread = a - (coef[0] + hedge * b)
    std = float(np.std(spread, ddof=1))
    z = float((spread[-1] - np.mean(spread)) / std) if std > 1e-12 else 0.0
    # AR(1) mean-reversion half-life estimate
    ds = np.diff(spread)
    s_lag = spread[:-1]
    denom = float(np.dot(s_lag, s_lag))
    lam = float(np.dot(s_lag, ds) / denom) if denom > 1e-12 else 0.0
    half_life = float(-math.log(2.0) / lam) if lam < -1e-6 else float("inf")
    return {
        "hedge_ratio": hedge,
        "spread": float(spread[-1]),
        "zscore": z,
        "half_life": half_life,
    }
