/**
 * Crisp institutional portfolio sizing, Almgren-Chriss impact estimation, pre-trade risk checks,
 * and Black-Scholes Greeks helpers for the `domain-trading` NatLang package.
 */

export type PreTradeRiskBounds = {
  maxSingleWeight: number;
  maxGrossLeverage: number;
  maxNetLeverage: number;
  maxSectorWeight: number;
};

export type BlackScholesResult = {
  price: number;
  delta: number;
  gamma: number;
  vega: number;
  thetaPerDay: number;
};

function erf(x: number): number {
  const sign = x < 0 ? -1 : 1;
  const ax = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * ax);
  const poly =
    t * (0.254829592 + t * (-0.284496736 + t * (1.421413741 + t * (-1.453152027 + t * 1.061405429))));
  return sign * (1 - poly * Math.exp(-ax * ax));
}

function normCdf(x: number): number {
  return 0.5 * (1 + erf(x / Math.SQRT2));
}

function normPdf(x: number): number {
  return Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
}

/** Fractional Kelly signed target weight bounded to `[-maxWeight, +maxWeight]`. */
export function fractionalKellyWeight(
  expectedReturn: number,
  volatility: number,
  kellyFraction: number = 0.25,
  maxWeight: number = 0.2,
): number {
  const variance = Math.max(1e-8, volatility * volatility);
  const raw = kellyFraction * (expectedReturn / variance);
  return Math.max(-maxWeight, Math.min(maxWeight, raw));
}

/** Estimate Almgren-Chriss square-root market impact + half-spread in basis points. */
export function estimateImpactBps(
  orderQty: number,
  barVolume: number,
  dailyVol: number,
  halfSpreadBps: number = 2.0,
  impactCoeff: number = 0.15,
): number {
  const participation = Math.min(1, Math.abs(orderQty) / Math.max(1, barVolume));
  const impactBps = impactCoeff * Math.max(0.002, dailyVol) * Math.sqrt(participation) * 1e4;
  return halfSpreadBps + impactBps;
}

/** Compute exact Black-Scholes-Merton price and primary Greeks. */
export function blackScholesGreeks(
  spot: number,
  strike: number,
  timeYears: number,
  rate: number,
  sigma: number,
  right: 'call' | 'put',
): BlackScholesResult {
  const t = Math.max(0, timeYears);
  const vol = Math.max(0, sigma);
  if (t <= 1e-9 || vol <= 1e-9) {
    const intrinsic = right === 'call' ? Math.max(0, spot - strike) : Math.max(0, strike - spot);
    const delta = right === 'call' ? (spot > strike ? 1 : 0) : spot < strike ? -1 : 0;
    return { price: intrinsic, delta, gamma: 0, vega: 0, thetaPerDay: 0 };
  }
  const sqrtT = Math.sqrt(t);
  const d1 = (Math.log(spot / strike) + (rate + 0.5 * vol * vol) * t) / (vol * sqrtT);
  const d2 = d1 - vol * sqrtT;
  const df = Math.exp(-rate * t);
  const pdf = normPdf(d1);
  const nd1 = normCdf(d1);
  const nd2 = normCdf(d2);

  if (right === 'call') {
    const price = spot * nd1 - strike * df * nd2;
    const thetaAnn = -(spot * pdf * vol) / (2 * sqrtT) - rate * strike * df * nd2;
    return {
      price: Math.max(0, price),
      delta: nd1,
      gamma: pdf / (spot * vol * sqrtT),
      vega: (spot * pdf * sqrtT) * 0.01,
      thetaPerDay: thetaAnn / 365,
    };
  }
  const price = strike * df * normCdf(-d2) - spot * normCdf(-d1);
  const thetaAnn = -(spot * pdf * vol) / (2 * sqrtT) + rate * strike * df * normCdf(-d2);
  return {
    price: Math.max(0, price),
    delta: nd1 - 1,
    gamma: pdf / (spot * vol * sqrtT),
    vega: (spot * pdf * sqrtT) * 0.01,
    thetaPerDay: thetaAnn / 365,
  };
}

/** Crisp pre-trade check verifying proposed weight delta stays within portfolio limits. */
export function checkProposedWeightLimits(input: {
  currentSymbolWeight: number;
  weightDelta: number;
  currentGrossLeverage: number;
  currentNetLeverage: number;
  currentSectorWeight: number;
  bounds: PreTradeRiskBounds;
}): { ok: boolean; violations: string[] } {
  const nextSym = input.currentSymbolWeight + input.weightDelta;
  const grossDelta = Math.abs(nextSym) - Math.abs(input.currentSymbolWeight);
  const nextGross = input.currentGrossLeverage + grossDelta;
  const nextNet = input.currentNetLeverage + input.weightDelta;
  const nextSector = input.currentSectorWeight + grossDelta;
  const violations: string[] = [];

  if (Math.abs(nextSym) > input.bounds.maxSingleWeight + 1e-9) {
    violations.push(`single_weight:${Math.abs(nextSym).toFixed(3)}>${input.bounds.maxSingleWeight}`);
  }
  if (nextGross > input.bounds.maxGrossLeverage + 1e-9) {
    violations.push(`gross_leverage:${nextGross.toFixed(3)}>${input.bounds.maxGrossLeverage}`);
  }
  if (Math.abs(nextNet) > input.bounds.maxNetLeverage + 1e-9) {
    violations.push(`net_leverage:${Math.abs(nextNet).toFixed(3)}>${input.bounds.maxNetLeverage}`);
  }
  if (nextSector > input.bounds.maxSectorWeight + 1e-9) {
    violations.push(`sector_weight:${nextSector.toFixed(3)}>${input.bounds.maxSectorWeight}`);
  }
  return { ok: violations.length === 0, violations };
}
