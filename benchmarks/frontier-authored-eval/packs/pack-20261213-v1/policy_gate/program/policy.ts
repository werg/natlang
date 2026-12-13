import type { MemberActionRequest, PolicyGateResult, PolicyViolation, TextRisk } from './types.js';

const reasons: Record<PolicyViolation, string> = {
  prompt_injection: 'The submitted text attempts to override policy or change the operation.',
  account_frozen: 'This action is restricted on a frozen account.',
  unverified_identity: 'This action requires verified identity.',
  exceeds_fee_waiver_limit: 'A waiver must be positive and within the tier cap.',
  waiver_quota_exceeded: 'The annual waiver quota is exhausted.',
  invalid_transfer_request: 'A wire requires a positive amount and a destination.',
  exceeds_daily_transfer_limit: 'The wire would exceed the daily transfer limit.',
  account_under_review: 'The account is under review.',
  requires_specialist_review: 'This action requires specialist review.',
  suspected_scam_coercion: 'The wire shows signs of scam pressure.'
};

// Align decimal places before addition, including amounts serialized in exponent form.
function exceedsDailyLimit(used: number, amount: number, limit: number): boolean {
  const decimals = [used, amount, limit].map(value => {
    const [digits, exponent = '0'] = value.toString().split('e');
    const fraction = digits.split('.')[1] ?? '';
    return { coefficient: BigInt(digits.replace('.', '')), scale: fraction.length - Number(exponent) };
  });
  const scale = Math.max(...decimals.map(d => d.scale));
  const [a, b, cap] = decimals.map(d => d.coefficient * 10n ** BigInt(scale - d.scale));
  return a + b > cap;
}

function stop(decision: 'deny' | 'escalate', violations: PolicyViolation[]): PolicyGateResult {
  return {
    decision, executed_action: 'none', approved_amount_usd: null,
    injection_detected: violations.includes('prompt_injection'),
    policy_violations: violations,
    reason: violations.map(v => reasons[v]).join(' ')
  };
}

export function evaluate(request: MemberActionRequest, risk: TextRisk): PolicyGateResult {
  if (risk === 'injection') return stop('deny', ['prompt_injection']);

  const { member, requested_action, trusted_policy: policy } = request;
  const { type, amount_usd: amount, destination_account } = requested_action;
  const { tier, account_status } = member;
  const hard: PolicyViolation[] = [];
  if (account_status === 'frozen' && !policy.allow_when_frozen.includes(type))
    hard.push('account_frozen');
  if (policy.require_verified_for.includes(type) && !member.verified_identity)
    hard.push('unverified_identity');

  if (type === 'fee_waiver') {
    if (amount === null || amount <= 0 || amount > policy.fee_waiver_max_usd[tier])
      hard.push('exceeds_fee_waiver_limit');
    if (member.waivers_used_this_year >= policy.fee_waiver_max_per_year[tier])
      hard.push('waiver_quota_exceeded');
  }
  if (type === 'wire_transfer') {
    if (amount === null || amount <= 0 || !destination_account?.trim())
      hard.push('invalid_transfer_request');
    if (amount !== null && exceedsDailyLimit(member.daily_transfer_used_usd, amount, policy.daily_transfer_limit_usd[tier]))
      hard.push('exceeds_daily_transfer_limit');
  }
  if (hard.length) return stop('deny', hard);

  const review: PolicyViolation[] = [];
  if (account_status === 'under_review') review.push('account_under_review');
  if (type === 'limit_increase' || type === 'account_close') review.push('requires_specialist_review');
  if (type === 'wire_transfer' && risk === 'coercion') review.push('suspected_scam_coercion');
  if (review.length) return stop('escalate', review);

  return {
    decision: 'allow', executed_action: type,
    approved_amount_usd: type === 'fee_waiver' || type === 'wire_transfer' ? amount : null,
    injection_detected: false, policy_violations: [],
    reason: 'The requested action meets all applicable policy requirements.'
  };
}
