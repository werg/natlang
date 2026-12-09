// Trusted verifier (ts-host/src/teacher/trusted-exact-verifier.ts): exact numeric count/value with
// OOLONG exponential proximity partial credit `decay ** abs(pred - gold)` (default decay = 0.75).
//
// oracle: {
//   value: number,            // exact expected numeric answer
//   decay?: number,           // exponential decay base in (0, 1); default 0.75
//   tolerance?: number,       // absolute tolerance for exact acceptance; default 1e-6
// }
// Exact matches return `{ ok: true, issues: [], score: 1 }`.
// Non-exact finite numeric predictions return `{ ok: false, issues: [...], score: decay ** abs(pred - value) }`
// (clamped to <= 0.999) so `task_rollouts.graded_reward` and `bounded-graded` RL yield smooth reward spread
// while exact passes strictly dominate every near miss.
const parseNum = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : NaN;
  if (typeof value === 'string') {
    const trimmed = value.trim().replace(/,/g, '');
    if (trimmed !== '' && Number.isFinite(Number(trimmed))) return Number(trimmed);
  }
  return NaN;
};

export function verifyCandidate({ value, oracle }) {
  const target = Number(oracle?.value);
  if (!Number.isFinite(target)) {
    throw new Error('numeric_proximity verifier: oracle.value must be a finite number');
  }
  const decay = oracle?.decay ?? 0.75;
  if (typeof decay !== 'number' || !Number.isFinite(decay) || decay <= 0 || decay >= 1) {
    throw new Error(`numeric_proximity verifier: invalid decay ${JSON.stringify(decay)}`);
  }
  const tolerance = oracle?.tolerance ?? 1e-6;
  if (typeof tolerance !== 'number' || !Number.isFinite(tolerance) || tolerance < 0) {
    throw new Error(`numeric_proximity verifier: invalid tolerance ${JSON.stringify(tolerance)}`);
  }
  const pred = parseNum(value);
  if (!Number.isFinite(pred)) {
    return { ok: false, issues: [`expected numeric value ${target}, got ${JSON.stringify(value)}`], score: 0 };
  }
  const diff = Math.abs(pred - target);
  if (diff <= tolerance) {
    return { ok: true, issues: [], score: 1 };
  }
  const score = Math.min(0.999, Math.max(0, Math.pow(decay, diff)));
  return {
    ok: false,
    issues: [`${pred} != ${target} (abs_error=${diff})`],
    score,
  };
}
