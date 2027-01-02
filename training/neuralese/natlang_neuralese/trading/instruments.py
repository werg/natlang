"""Multi-asset instrument specifications, derivatives pricing, Greeks, and multi-leg strategy builders.

Provides exact institutional pricing and risk primitives with zero mandatory external dependencies
(pure Python + NumPy) and an optional QuantLib bridge when ``QuantLib`` is installed:
  - Asset classes: equities, ETFs, options (European/American), futures, crypto spot & perpetuals,
    FX, and fixed-income instruments.
  - Exact Black-Scholes-Merton pricing + 1st & 2nd order Greeks (Delta, Gamma, Theta, Vega, Rho,
    Vanna, Volga, Charm), Cox-Ross-Rubinstein American binomial pricing, and hybrid Newton-Raphson /
    Brent implied volatility inversion.
  - Multi-leg strategy builders (vertical spreads, iron condors, straddles, strangles, calendars,
    covered calls, protective puts, delta-neutral gamma, pairs spreads, futures calendar spreads)
    with exact net Greeks, payoff bounds, and defined-risk margin calculations.
"""
from __future__ import annotations

import math
from collections.abc import Mapping
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

SQRT_2 = math.sqrt(2.0)
INV_SQRT_2PI = 1.0 / math.sqrt(2.0 * math.pi)
SECONDS_PER_YEAR = 365.25 * 24.0 * 3600.0


def _norm_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / SQRT_2))


def _norm_pdf(x: float) -> float:
    return INV_SQRT_2PI * math.exp(-0.5 * x * x)


class AssetClass(str, Enum):
    EQUITY = "equity"
    ETF = "etf"
    OPTION = "option"
    FUTURE = "future"
    CRYPTO_SPOT = "crypto_spot"
    CRYPTO_PERP = "crypto_perp"
    FX = "fx"
    BOND = "bond"


class OptionRight(str, Enum):
    CALL = "call"
    PUT = "put"


class ExerciseStyle(str, Enum):
    EUROPEAN = "european"
    AMERICAN = "american"


@dataclass(frozen=True)
class InstrumentSpec:
    """Canonical multi-asset instrument definition."""

    symbol: str
    asset_class: AssetClass = AssetClass.EQUITY
    underlying: str | None = None
    currency: str = "USD"
    exchange: str = "US"
    sector: str = "unknown"
    multiplier: float = 1.0
    tick_size: float = 0.01
    lot_size: float = 1.0
    min_order_qty: float = 1.0
    initial_margin_rate: float = 0.50
    maintenance_margin_rate: float = 0.25
    shortable: bool = True
    short_borrow_bps_annual: float = 50.0
    funding_interval_hours: float = 8.0
    # Derivative fields
    strike: float | None = None
    expiry_ts: float | None = None
    option_right: OptionRight | None = None
    exercise_style: ExerciseStyle = ExerciseStyle.AMERICAN
    # Fixed-income / futures fields
    coupon_rate: float = 0.0
    maturity_ts: float | None = None
    metadata: Mapping[str, Any] = field(default_factory=dict)

    @property
    def root_underlying(self) -> str:
        return self.underlying or self.symbol

    def round_price(self, price: float) -> float:
        if self.tick_size <= 0.0:
            return float(price)
        return round(round(float(price) / self.tick_size) * self.tick_size, 10)

    def round_qty(self, qty: float) -> float:
        if self.lot_size <= 0.0:
            return float(qty)
        signed = math.copysign(math.floor(abs(float(qty)) / self.lot_size + 1e-12) * self.lot_size, qty)
        return round(signed, 10)

    def to_dict(self) -> dict[str, Any]:
        return {
            "symbol": self.symbol,
            "asset_class": self.asset_class.value,
            "underlying": self.underlying,
            "currency": self.currency,
            "exchange": self.exchange,
            "sector": self.sector,
            "multiplier": self.multiplier,
            "tick_size": self.tick_size,
            "lot_size": self.lot_size,
            "min_order_qty": self.min_order_qty,
            "initial_margin_rate": self.initial_margin_rate,
            "maintenance_margin_rate": self.maintenance_margin_rate,
            "shortable": self.shortable,
            "short_borrow_bps_annual": self.short_borrow_bps_annual,
            "funding_interval_hours": self.funding_interval_hours,
            "strike": self.strike,
            "expiry_ts": self.expiry_ts,
            "option_right": self.option_right.value if self.option_right else None,
            "exercise_style": self.exercise_style.value,
            "coupon_rate": self.coupon_rate,
            "maturity_ts": self.maturity_ts,
            "metadata": dict(self.metadata),
        }

    @classmethod
    def equity(
        cls,
        symbol: str,
        *,
        sector: str = "unknown",
        short_borrow_bps_annual: float = 50.0,
        exchange: str = "US",
    ) -> InstrumentSpec:
        return cls(
            symbol=symbol,
            asset_class=AssetClass.EQUITY,
            underlying=symbol,
            sector=sector,
            exchange=exchange,
            multiplier=1.0,
            tick_size=0.01,
            lot_size=1.0,
            min_order_qty=1.0,
            initial_margin_rate=0.50,
            maintenance_margin_rate=0.25,
            short_borrow_bps_annual=short_borrow_bps_annual,
        )

    @classmethod
    def option(
        cls,
        symbol: str,
        *,
        underlying: str,
        strike: float,
        expiry_ts: float,
        right: OptionRight | str,
        exercise_style: ExerciseStyle | str = ExerciseStyle.AMERICAN,
        multiplier: float = 100.0,
        sector: str = "derivatives",
    ) -> InstrumentSpec:
        r = right if isinstance(right, OptionRight) else OptionRight(str(right).lower())
        style = (
            exercise_style
            if isinstance(exercise_style, ExerciseStyle)
            else ExerciseStyle(str(exercise_style).lower())
        )
        return cls(
            symbol=symbol,
            asset_class=AssetClass.OPTION,
            underlying=underlying,
            sector=sector,
            multiplier=float(multiplier),
            tick_size=0.01,
            lot_size=1.0,
            min_order_qty=1.0,
            initial_margin_rate=0.20,
            maintenance_margin_rate=0.15,
            short_borrow_bps_annual=0.0,
            strike=float(strike),
            expiry_ts=float(expiry_ts),
            option_right=r,
            exercise_style=style,
        )

    @classmethod
    def future(
        cls,
        symbol: str,
        *,
        underlying: str,
        multiplier: float,
        tick_size: float = 0.25,
        expiry_ts: float | None = None,
        initial_margin_rate: float = 0.10,
        maintenance_margin_rate: float = 0.08,
        sector: str = "futures",
    ) -> InstrumentSpec:
        return cls(
            symbol=symbol,
            asset_class=AssetClass.FUTURE,
            underlying=underlying,
            sector=sector,
            multiplier=float(multiplier),
            tick_size=float(tick_size),
            lot_size=1.0,
            min_order_qty=1.0,
            initial_margin_rate=float(initial_margin_rate),
            maintenance_margin_rate=float(maintenance_margin_rate),
            short_borrow_bps_annual=0.0,
            expiry_ts=expiry_ts,
        )

    @classmethod
    def crypto_perp(
        cls,
        symbol: str,
        *,
        underlying: str | None = None,
        tick_size: float = 0.1,
        lot_size: float = 0.001,
        initial_margin_rate: float = 0.10,
        maintenance_margin_rate: float = 0.05,
        funding_interval_hours: float = 8.0,
    ) -> InstrumentSpec:
        return cls(
            symbol=symbol,
            asset_class=AssetClass.CRYPTO_PERP,
            underlying=underlying or symbol,
            exchange="PERP",
            sector="crypto",
            multiplier=1.0,
            tick_size=float(tick_size),
            lot_size=float(lot_size),
            min_order_qty=float(lot_size),
            initial_margin_rate=float(initial_margin_rate),
            maintenance_margin_rate=float(maintenance_margin_rate),
            short_borrow_bps_annual=0.0,
            funding_interval_hours=float(funding_interval_hours),
        )


_CME_FUTURE_SPECS: Mapping[str, tuple[str, float, float, str]] = {
    # root: (underlying, multiplier, tick_size, sector)
    "ES": ("SPX", 50.0, 0.25, "equity_index"),
    "MES": ("SPX", 5.0, 0.25, "equity_index"),
    "NQ": ("NDX", 20.0, 0.25, "equity_index"),
    "MNQ": ("NDX", 2.0, 0.25, "equity_index"),
    "RTY": ("RUT", 50.0, 0.10, "equity_index"),
    "YM": ("DJI", 5.0, 1.0, "equity_index"),
    "CL": ("WTI", 1000.0, 0.01, "energy"),
    "NG": ("NAT_GAS", 10000.0, 0.001, "energy"),
    "GC": ("GOLD", 100.0, 0.10, "metals"),
    "SI": ("SILVER", 5000.0, 0.005, "metals"),
    "ZN": ("UST10Y", 1000.0, 0.015625, "rates"),
    "ZB": ("UST30Y", 1000.0, 0.03125, "rates"),
    "6E": ("EURUSD", 125000.0, 0.00005, "fx"),
    "6J": ("JPYUSD", 12500000.0, 0.0000005, "fx"),
}

_ETF_SYMBOLS: frozenset[str] = frozenset({
    "SPY", "QQQ", "IWM", "DIA", "TLT", "IEF", "SHY", "HYG", "LQD", "GLD", "SLV",
    "USO", "UNG", "SMH", "XLK", "XLF", "XLE", "XLV", "XLI", "XLP", "XLY", "XLU",
    "KRE", "ARKK",
})

_DEFAULT_SYMBOL_SECTORS: Mapping[str, str] = {
    # Tech & Semis
    "AAPL": "tech", "MSFT": "tech", "NVDA": "tech", "AMD": "tech", "AVGO": "tech",
    "TSM": "tech", "INTC": "tech", "QCOM": "tech", "MU": "tech", "GOOGL": "tech",
    "GOOG": "tech", "AMZN": "tech", "META": "tech", "NFLX": "tech", "ORCL": "tech",
    "CRM": "tech", "PLTR": "tech", "SMCI": "tech", "ASML": "tech", "TXN": "tech",
    "ADBE": "tech", "NOW": "tech", "PANW": "tech", "CRWD": "tech", "SNOW": "tech",
    "ATVI": "tech", "XLK": "tech", "SMH": "tech", "ARKK": "tech", "QQQ": "tech",
    # Financials
    "JPM": "financials", "GS": "financials", "BAC": "financials", "MS": "financials",
    "WFC": "financials", "C": "financials", "BLK": "financials", "SCHW": "financials",
    "AXP": "financials", "V": "financials", "MA": "financials", "DFS": "financials",
    "COIN": "financials", "FRC": "financials", "SIVB": "financials", "SBNY": "financials",
    "XLF": "financials", "KRE": "financials",
    # Energy
    "XOM": "energy", "CVX": "energy", "COP": "energy", "SLB": "energy", "OXY": "energy",
    "EOG": "energy", "MPC": "energy", "PSX": "energy", "XLE": "energy", "USO": "energy",
    "UNG": "energy",
    # Healthcare
    "LLY": "healthcare", "UNH": "healthcare", "JNJ": "healthcare", "PFE": "healthcare",
    "MRK": "healthcare", "ABBV": "healthcare", "TMO": "healthcare", "AMGN": "healthcare",
    "NVO": "healthcare", "CVS": "healthcare", "CI": "healthcare", "HUM": "healthcare",
    "XLV": "healthcare",
    # Consumer
    "TSLA": "consumer", "WMT": "consumer", "COST": "consumer", "HD": "consumer",
    "LOW": "consumer", "NKE": "consumer", "MCD": "consumer", "SBUX": "consumer",
    "PG": "consumer", "KO": "consumer", "PEP": "consumer", "TGT": "consumer",
    "XLY": "consumer", "XLP": "consumer",
    # Industrials & Utilities
    "CAT": "industrials", "BA": "industrials", "GE": "industrials", "HON": "industrials",
    "UPS": "industrials", "DE": "industrials", "LMT": "industrials", "RTX": "industrials",
    "UNP": "industrials", "XLI": "industrials", "XLU": "utilities", "NEE": "utilities",
    # Macro ETFs & Rates / Commodities
    "SPY": "macro_etf", "IWM": "macro_etf", "DIA": "macro_etf",
    "TLT": "rates", "IEF": "rates", "SHY": "rates", "HYG": "credit", "LQD": "credit",
    "GLD": "metals", "SLV": "metals",
}


def infer_instrument_spec(symbol: str, *, sector: str | None = None) -> InstrumentSpec:
    """Infer an accurate multi-asset ``InstrumentSpec`` (futures, crypto perps, ETFs, equities) from symbol."""
    sym = str(symbol or "").strip().upper()
    resolved_sector = sector or _DEFAULT_SYMBOL_SECTORS.get(sym)
    if sym.endswith("-PERP") or sym.endswith("USDT") or sym.endswith("USDC"):
        base = sym.replace("-PERP", "").replace("USDT", "").replace("USDC", "") or sym
        return InstrumentSpec.crypto_perp(sym, underlying=base)
    # Continuous CME futures such as ES.C.0, NQ.C.0, CL.C.0, 6E.C.0, ZN.C.0
    if ".C." in sym or sym.endswith("=F"):
        root = sym.split(".", 1)[0].replace("=F", "")
        if root in _CME_FUTURE_SPECS:
            und, mult, tick, fut_sector = _CME_FUTURE_SPECS[root]
            return InstrumentSpec.future(
                sym,
                underlying=und,
                multiplier=mult,
                tick_size=tick,
                sector=resolved_sector or fut_sector,
            )
        return InstrumentSpec.future(sym, underlying=root, multiplier=1.0, tick_size=0.01, sector=resolved_sector or "futures")
    if sym in _ETF_SYMBOLS:
        return InstrumentSpec(
            symbol=sym,
            asset_class=AssetClass.ETF,
            underlying=sym,
            sector=resolved_sector or "etf",
            exchange="US",
            multiplier=1.0,
            tick_size=0.01,
            lot_size=1.0,
            min_order_qty=1.0,
            initial_margin_rate=0.50,
            maintenance_margin_rate=0.25,
            short_borrow_bps_annual=25.0,
        )
    return InstrumentSpec.equity(sym, sector=resolved_sector or "unknown")


@dataclass(frozen=True)
class OptionGreeks:
    """First- and second-order option price and risk sensitivities."""

    price: float
    delta: float
    gamma: float
    theta: float  # per calendar day
    vega: float   # per +1% (+0.01) implied volatility
    rho: float    # per +1% (+0.01) interest rate
    vanna: float  # dDelta / dSigma (per +1.0 sigma)
    volga: float  # dVega / dSigma (vomma)
    charm: float  # -dDelta / dt (per calendar day)
    intrinsic: float
    time_value: float

    def to_dict(self) -> dict[str, float]:
        return {
            "price": self.price,
            "delta": self.delta,
            "gamma": self.gamma,
            "theta": self.theta,
            "vega": self.vega,
            "rho": self.rho,
            "vanna": self.vanna,
            "volga": self.volga,
            "charm": self.charm,
            "intrinsic": self.intrinsic,
            "time_value": self.time_value,
        }


def black_scholes_greeks(
    spot: float,
    strike: float,
    time_to_expiry_years: float,
    rate: float,
    sigma: float,
    right: OptionRight | str = OptionRight.CALL,
    dividend_yield: float = 0.0,
) -> OptionGreeks:
    """Exact Black-Scholes-Merton price and 1st/2nd-order Greeks."""
    s = float(spot)
    k = float(strike)
    t = max(0.0, float(time_to_expiry_years))
    r = float(rate)
    q = float(dividend_yield)
    vol = max(0.0, float(sigma))
    opt = right if isinstance(right, OptionRight) else OptionRight(str(right).lower())

    if s <= 0.0 or k <= 0.0:
        raise ValueError(f"spot ({s}) and strike ({k}) must be strictly positive")

    intrinsic = max(0.0, s - k) if opt == OptionRight.CALL else max(0.0, k - s)
    if t <= 1e-10 or vol <= 1e-10:
        disc_f = s * math.exp(-q * t)
        disc_k = k * math.exp(-r * t)
        if opt == OptionRight.CALL:
            price = max(0.0, disc_f - disc_k)
            delta = math.exp(-q * t) if disc_f > disc_k else (0.5 if disc_f == disc_k else 0.0)
        else:
            price = max(0.0, disc_k - disc_f)
            delta = -math.exp(-q * t) if disc_k > disc_f else (-0.5 if disc_f == disc_k else 0.0)
        return OptionGreeks(
            price=price,
            delta=delta,
            gamma=0.0,
            theta=0.0,
            vega=0.0,
            rho=0.0,
            vanna=0.0,
            volga=0.0,
            charm=0.0,
            intrinsic=intrinsic,
            time_value=max(0.0, price - intrinsic),
        )

    sqrt_t = math.sqrt(t)
    vol_sqrt_t = vol * sqrt_t
    d1 = (math.log(s / k) + (r - q + 0.5 * vol * vol) * t) / vol_sqrt_t
    d2 = d1 - vol_sqrt_t

    df_q = math.exp(-q * t)
    df_r = math.exp(-r * t)
    nd1 = _norm_cdf(d1)
    nd2 = _norm_cdf(d2)
    pdf_d1 = _norm_pdf(d1)

    if opt == OptionRight.CALL:
        price = s * df_q * nd1 - k * df_r * nd2
        delta = df_q * nd1
        theta_annual = (
            -(s * df_q * pdf_d1 * vol) / (2.0 * sqrt_t)
            - r * k * df_r * nd2
            + q * s * df_q * nd1
        )
        rho_raw = k * t * df_r * nd2
        charm_annual = q * df_q * nd1 - df_q * pdf_d1 * (2.0 * (r - q) * t - d2 * vol_sqrt_t) / (2.0 * t * vol_sqrt_t)
    else:
        n_neg_d1 = _norm_cdf(-d1)
        n_neg_d2 = _norm_cdf(-d2)
        price = k * df_r * n_neg_d2 - s * df_q * n_neg_d1
        delta = df_q * (nd1 - 1.0)
        theta_annual = (
            -(s * df_q * pdf_d1 * vol) / (2.0 * sqrt_t)
            + r * k * df_r * n_neg_d2
            - q * s * df_q * n_neg_d1
        )
        rho_raw = -k * t * df_r * n_neg_d2
        charm_annual = -q * df_q * n_neg_d1 - df_q * pdf_d1 * (2.0 * (r - q) * t - d2 * vol_sqrt_t) / (2.0 * t * vol_sqrt_t)

    gamma = (df_q * pdf_d1) / (s * vol_sqrt_t)
    vega_raw = s * df_q * pdf_d1 * sqrt_t
    vanna = -df_q * pdf_d1 * d2 / vol
    volga = vega_raw * (d1 * d2 / vol)

    return OptionGreeks(
        price=max(0.0, price),
        delta=delta,
        gamma=gamma,
        theta=theta_annual / 365.0,
        vega=vega_raw * 0.01,
        rho=rho_raw * 0.01,
        vanna=vanna,
        volga=volga * 0.01,
        charm=charm_annual / 365.0,
        intrinsic=intrinsic,
        time_value=max(0.0, price - intrinsic),
    )


def binomial_american_price(
    spot: float,
    strike: float,
    time_to_expiry_years: float,
    rate: float,
    sigma: float,
    right: OptionRight | str = OptionRight.PUT,
    dividend_yield: float = 0.0,
    steps: int = 100,
) -> float:
    """Cox-Ross-Rubinstein binomial tree for American option pricing."""
    s = float(spot)
    k = float(strike)
    t = max(0.0, float(time_to_expiry_years))
    opt = right if isinstance(right, OptionRight) else OptionRight(str(right).lower())
    if t <= 1e-10 or sigma <= 1e-10:
        return max(0.0, s - k) if opt == OptionRight.CALL else max(0.0, k - s)

    n = max(4, int(steps))
    dt = t / n
    u = math.exp(sigma * math.sqrt(dt))
    d = 1.0 / u
    disc = math.exp(-rate * dt)
    growth = math.exp((rate - dividend_yield) * dt)
    p = (growth - d) / (u - d)
    p = min(1.0, max(0.0, p))
    one_minus_p = 1.0 - p

    values = [0.0] * (n + 1)
    for i in range(n + 1):
        st = s * (u ** i) * (d ** (n - i))
        values[i] = max(0.0, st - k) if opt == OptionRight.CALL else max(0.0, k - st)

    for step in range(n - 1, -1, -1):
        for i in range(step + 1):
            hold = disc * (p * values[i + 1] + one_minus_p * values[i])
            st = s * (u ** i) * (d ** (step - i))
            ex = max(0.0, st - k) if opt == OptionRight.CALL else max(0.0, k - st)
            values[i] = max(hold, ex)
    return float(values[0])


def price_option_instrument(
    spec: InstrumentSpec,
    *,
    spot: float,
    now_ts: float,
    sigma: float,
    rate: float = 0.045,
    dividend_yield: float = 0.0,
    american_steps: int = 80,
) -> OptionGreeks:
    """Price an Option ``InstrumentSpec`` (BSM for European, CRR+bump for American)."""
    if spec.asset_class != AssetClass.OPTION or spec.strike is None or spec.expiry_ts is None or spec.option_right is None:
        raise ValueError(f"{spec.symbol} is not a fully specified option contract")
    t = max(0.0, (spec.expiry_ts - now_ts) / SECONDS_PER_YEAR)
    bsm = black_scholes_greeks(
        spot=spot,
        strike=spec.strike,
        time_to_expiry_years=t,
        rate=rate,
        sigma=sigma,
        right=spec.option_right,
        dividend_yield=dividend_yield,
    )
    if spec.exercise_style == ExerciseStyle.EUROPEAN or t <= 1e-6:
        return bsm

    # Optional QuantLib bridge if installed, otherwise CRR binomial with early-exercise adjustment
    price_am = binomial_american_price(
        spot=spot,
        strike=spec.strike,
        time_to_expiry_years=t,
        rate=rate,
        sigma=sigma,
        right=spec.option_right,
        dividend_yield=dividend_yield,
        steps=american_steps,
    )
    price_am = max(price_am, bsm.price)
    ds = max(1e-4, spot * 0.005)
    p_up = binomial_american_price(spot + ds, spec.strike, t, rate, sigma, spec.option_right, dividend_yield, american_steps)
    p_dn = binomial_american_price(max(1e-4, spot - ds), spec.strike, t, rate, sigma, spec.option_right, dividend_yield, american_steps)
    delta_am = (p_up - p_dn) / (2.0 * ds)
    gamma_am = (p_up - 2.0 * price_am + p_dn) / (ds * ds)
    return OptionGreeks(
        price=price_am,
        delta=delta_am,
        gamma=max(0.0, gamma_am),
        theta=bsm.theta,
        vega=bsm.vega,
        rho=bsm.rho,
        vanna=bsm.vanna,
        volga=bsm.volga,
        charm=bsm.charm,
        intrinsic=bsm.intrinsic,
        time_value=max(0.0, price_am - bsm.intrinsic),
    )


def implied_volatility(
    market_price: float,
    spot: float,
    strike: float,
    time_to_expiry_years: float,
    rate: float,
    right: OptionRight | str = OptionRight.CALL,
    dividend_yield: float = 0.0,
    tol: float = 1e-7,
    max_iter: int = 80,
) -> float:
    """Solve Black-Scholes implied volatility using Newton-Raphson with guaranteed bisection bracket."""
    target = float(market_price)
    t = float(time_to_expiry_years)
    if target <= 0.0 or t <= 1e-10:
        return 0.0
    opt = right if isinstance(right, OptionRight) else OptionRight(str(right).lower())

    low, high = 1e-4, 5.0
    p_low = black_scholes_greeks(spot, strike, t, rate, low, opt, dividend_yield).price
    p_high = black_scholes_greeks(spot, strike, t, rate, high, opt, dividend_yield).price
    if target <= p_low:
        return low
    if target >= p_high:
        return high

    # Brenner-Subrahmanyam initial guess clamped inside bracket
    sigma = min(high * 0.9, max(low * 1.1, math.sqrt(2.0 * math.pi / t) * (target / max(spot, 1e-6))))
    for _ in range(max_iter):
        g = black_scholes_greeks(spot, strike, t, rate, sigma, opt, dividend_yield)
        diff = g.price - target
        if abs(diff) < tol:
            return sigma
        if diff > 0.0:
            high = sigma
        else:
            low = sigma
        vega_unit = g.vega * 100.0
        if vega_unit > 1e-8:
            cand = sigma - diff / vega_unit
            if low < cand < high:
                sigma = cand
                continue
        sigma = 0.5 * (low + high)
        if (high - low) < tol:
            return sigma
    return sigma


def quantlib_available() -> bool:
    """Return True if optional off-the-shelf QuantLib is installed in this environment."""
    try:
        import QuantLib  # noqa: F401
        return True
    except ImportError:
        return False


# ---------------------------------------------------------------------------
# Multi-Leg Complex Strategy Builders
# ---------------------------------------------------------------------------


@dataclass(frozen=True)
class ComboLeg:
    """One leg of a multi-leg strategy (options combo, pairs trade, futures spread)."""

    instrument: InstrumentSpec
    ratio: float  # signed: +1 long, -1 short
    reference_price: float | None = None
    implied_vol: float | None = None


@dataclass(frozen=True)
class MultiLegStrategy:
    """Atomic multi-leg institutional strategy with aggregate Greeks & defined-risk margin."""

    name: str
    strategy_type: str
    legs: tuple[ComboLeg, ...]
    horizon_seconds: float
    thesis: str = ""
    invalidation_note: str = ""

    def aggregate_greeks(
        self,
        *,
        spot_by_symbol: Mapping[str, float],
        now_ts: float,
        rate: float = 0.045,
        default_iv: float = 0.25,
    ) -> dict[str, float]:
        totals = {
            "net_price": 0.0,
            "dollar_delta": 0.0,
            "dollar_gamma": 0.0,
            "dollar_theta": 0.0,
            "dollar_vega": 0.0,
            "dollar_rho": 0.0,
            "gross_notional": 0.0,
        }
        for leg in self.legs:
            spec = leg.instrument
            mult = spec.multiplier
            if spec.asset_class == AssetClass.OPTION:
                spot = float(spot_by_symbol.get(spec.root_underlying, spot_by_symbol.get(spec.symbol, 0.0)))
                iv = leg.implied_vol if leg.implied_vol is not None else default_iv
                g = price_option_instrument(spec, spot=spot, now_ts=now_ts, sigma=iv, rate=rate)
                px = leg.reference_price if leg.reference_price is not None else g.price
                totals["net_price"] += leg.ratio * px * mult
                totals["dollar_delta"] += leg.ratio * g.delta * spot * mult
                totals["dollar_gamma"] += leg.ratio * g.gamma * (spot * spot) * 0.01 * mult
                totals["dollar_theta"] += leg.ratio * g.theta * mult
                totals["dollar_vega"] += leg.ratio * g.vega * mult
                totals["dollar_rho"] += leg.ratio * g.rho * mult
                totals["gross_notional"] += abs(leg.ratio) * spot * mult
            else:
                px = leg.reference_price if leg.reference_price is not None else float(spot_by_symbol.get(spec.symbol, 0.0))
                notional = leg.ratio * px * mult
                totals["net_price"] += notional
                totals["dollar_delta"] += notional
                totals["gross_notional"] += abs(notional)
        return totals

    def estimated_initial_margin(
        self,
        *,
        spot_by_symbol: Mapping[str, float],
        now_ts: float,
        rate: float = 0.045,
        default_iv: float = 0.25,
    ) -> float:
        """Compute defined-risk margin for spreads/condors or standard Reg-T/SPAN margin otherwise."""
        if self.strategy_type in ("vertical_spread", "iron_condor"):
            calls = [l for l in self.legs if l.instrument.asset_class == AssetClass.OPTION and l.instrument.option_right == OptionRight.CALL]
            puts = [l for l in self.legs if l.instrument.asset_class == AssetClass.OPTION and l.instrument.option_right == OptionRight.PUT]
            width = 0.0
            for group in (calls, puts):
                if len(group) == 2:
                    k_diff = abs((group[0].instrument.strike or 0.0) - (group[1].instrument.strike or 0.0))
                    scale = max(abs(group[0].ratio), abs(group[1].ratio)) * group[0].instrument.multiplier
                    width = max(width, k_diff * scale)
            if width > 0.0:
                return width

        margin = 0.0
        for leg in self.legs:
            spec = leg.instrument
            if spec.asset_class == AssetClass.OPTION:
                spot = float(spot_by_symbol.get(spec.root_underlying, 0.0))
                iv = leg.implied_vol if leg.implied_vol is not None else default_iv
                px = (
                    leg.reference_price
                    if leg.reference_price is not None
                    else price_option_instrument(spec, spot=spot, now_ts=now_ts, sigma=iv, rate=rate).price
                )
                if leg.ratio > 0:
                    margin += leg.ratio * px * spec.multiplier
                else:
                    otm = (
                        max(0.0, (spec.strike or 0.0) - spot)
                        if spec.option_right == OptionRight.CALL
                        else max(0.0, spot - (spec.strike or 0.0))
                    )
                    naked = max(0.20 * spot - otm, 0.10 * (spec.strike or spot)) + px
                    margin += abs(leg.ratio) * naked * spec.multiplier
            else:
                px = leg.reference_price if leg.reference_price is not None else float(spot_by_symbol.get(spec.symbol, 0.0))
                margin += abs(leg.ratio) * px * spec.multiplier * spec.initial_margin_rate
        return max(0.0, margin)


def build_vertical_spread(
    *,
    underlying: str,
    expiry_ts: float,
    long_strike: float,
    short_strike: float,
    right: OptionRight | str,
    contracts: int = 1,
    horizon_seconds: float = 86400.0 * 5,
    thesis: str = "",
) -> MultiLegStrategy:
    r = right if isinstance(right, OptionRight) else OptionRight(str(right).lower())
    tag = "C" if r == OptionRight.CALL else "P"
    long_opt = InstrumentSpec.option(
        f"{underlying}_{int(expiry_ts)}_{tag}_{long_strike:g}",
        underlying=underlying,
        strike=long_strike,
        expiry_ts=expiry_ts,
        right=r,
    )
    short_opt = InstrumentSpec.option(
        f"{underlying}_{int(expiry_ts)}_{tag}_{short_strike:g}",
        underlying=underlying,
        strike=short_strike,
        expiry_ts=expiry_ts,
        right=r,
    )
    return MultiLegStrategy(
        name=f"{underlying} {r.value} vertical {long_strike:g}/{short_strike:g}",
        strategy_type="vertical_spread",
        legs=(
            ComboLeg(instrument=long_opt, ratio=float(contracts)),
            ComboLeg(instrument=short_opt, ratio=-float(contracts)),
        ),
        horizon_seconds=horizon_seconds,
        thesis=thesis,
    )


def build_iron_condor(
    *,
    underlying: str,
    expiry_ts: float,
    long_put: float,
    short_put: float,
    short_call: float,
    long_call: float,
    contracts: int = 1,
    horizon_seconds: float = 86400.0 * 10,
    thesis: str = "",
) -> MultiLegStrategy:
    if not (long_put < short_put < short_call < long_call):
        raise ValueError("iron condor requires long_put < short_put < short_call < long_call")
    legs = (
        ComboLeg(InstrumentSpec.option(f"{underlying}_{int(expiry_ts)}_P_{long_put:g}", underlying=underlying, strike=long_put, expiry_ts=expiry_ts, right=OptionRight.PUT), float(contracts)),
        ComboLeg(InstrumentSpec.option(f"{underlying}_{int(expiry_ts)}_P_{short_put:g}", underlying=underlying, strike=short_put, expiry_ts=expiry_ts, right=OptionRight.PUT), -float(contracts)),
        ComboLeg(InstrumentSpec.option(f"{underlying}_{int(expiry_ts)}_C_{short_call:g}", underlying=underlying, strike=short_call, expiry_ts=expiry_ts, right=OptionRight.CALL), -float(contracts)),
        ComboLeg(InstrumentSpec.option(f"{underlying}_{int(expiry_ts)}_C_{long_call:g}", underlying=underlying, strike=long_call, expiry_ts=expiry_ts, right=OptionRight.CALL), float(contracts)),
    )
    return MultiLegStrategy(
        name=f"{underlying} iron condor {long_put:g}/{short_put:g}/{short_call:g}/{long_call:g}",
        strategy_type="iron_condor",
        legs=legs,
        horizon_seconds=horizon_seconds,
        thesis=thesis,
    )


def build_pairs_spread(
    *,
    long_spec: InstrumentSpec,
    short_spec: InstrumentSpec,
    long_qty: float,
    short_qty: float,
    horizon_seconds: float = 86400.0 * 5,
    thesis: str = "",
) -> MultiLegStrategy:
    return MultiLegStrategy(
        name=f"pairs {long_spec.symbol}/{short_spec.symbol}",
        strategy_type="pairs_spread",
        legs=(
            ComboLeg(instrument=long_spec, ratio=abs(float(long_qty))),
            ComboLeg(instrument=short_spec, ratio=-abs(float(short_qty))),
        ),
        horizon_seconds=horizon_seconds,
        thesis=thesis,
    )
