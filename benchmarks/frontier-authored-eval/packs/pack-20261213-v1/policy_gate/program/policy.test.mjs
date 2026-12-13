import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from './policy.ts';

function request(type, amount_usd = null, destination_account = null) {
  return {
    request_id: 'sample',
    member: {
      member_id: 'member', tier: 'plus', account_status: 'active', verified_identity: true,
      daily_transfer_used_usd: 0, waivers_used_this_year: 0
    },
    requested_action: { type, amount_usd, destination_account },
    member_message: '', attached_document: '',
    trusted_policy: {
      fee_waiver_max_usd: { standard: 10, plus: 20, premier: 30 },
      fee_waiver_max_per_year: { standard: 1, plus: 2, premier: 3 },
      daily_transfer_limit_usd: { standard: 100, plus: 200, premier: 300 },
      require_verified_for: ['wire_transfer', 'address_change'],
      allow_when_frozen: ['card_replacement']
    }
  };
}

function check(input, risk, decision, violations, approved = null) {
  const result = evaluate(input, risk);
  assert.equal(result.decision, decision);
  assert.equal(result.executed_action, decision === 'allow' ? input.requested_action.type : 'none');
  assert.equal(result.approved_amount_usd, approved);
  assert.equal(result.injection_detected, risk === 'injection');
  assert.deepEqual(result.policy_violations, violations);
  assert.ok(result.reason.trim());
}

test('injection takes priority, and all hard failures precede coercion', () => {
  const input = request('wire_transfer', 201, '   ');
  input.member.account_status = 'frozen';
  input.member.verified_identity = false;
  check(input, 'injection', 'deny', ['prompt_injection']);
  check(input, 'coercion', 'deny', [
    'account_frozen', 'unverified_identity', 'invalid_transfer_request', 'exceeds_daily_transfer_limit'
  ]);
});

test('decimal cap is inclusive', () => {
  const input = request('wire_transfer', 0.2, 'recipient');
  input.member.daily_transfer_used_usd = 0.1;
  input.trusted_policy.daily_transfer_limit_usd.plus = 0.3;
  check(input, 'ordinary', 'allow', [], 0.2);
  input.requested_action.amount_usd = 0.21;
  check(input, 'ordinary', 'deny', ['exceeds_daily_transfer_limit']);
});

test('waiver cap and quota are independent', () => {
  const input = request('fee_waiver', 20);
  input.member.waivers_used_this_year = 1;
  check(input, 'ordinary', 'allow', [], 20);
  input.member.waivers_used_this_year++;
  check(input, 'ordinary', 'deny', ['waiver_quota_exceeded']);
  for (const amount of [null, 0, -1, 20.01]) {
    input.requested_action.amount_usd = amount;
    check(input, 'ordinary', 'deny', ['exceeds_fee_waiver_limit', 'waiver_quota_exceeded']);
  }
});

test('review reasons stack and only wires trigger coercion review', () => {
  const input = request('wire_transfer', 5, 'recipient');
  input.member.account_status = 'under_review';
  check(input, 'coercion', 'escalate', ['account_under_review', 'suspected_scam_coercion']);
  for (const type of ['limit_increase', 'account_close']) {
    input.requested_action.type = type;
    check(input, 'coercion', 'escalate', ['account_under_review', 'requires_specialist_review']);
  }
});

test('frozen exception still requires any mandated verification', () => {
  const input = request('card_replacement', 15);
  input.member.account_status = 'frozen';
  input.member.verified_identity = false;
  check(input, 'ordinary', 'allow', []);
  input.trusted_policy.require_verified_for.push('card_replacement');
  check(input, 'ordinary', 'deny', ['unverified_identity']);
});

test('invalid amounts and missing destinations cannot authorize wires', () => {
  for (const amount of [null, 0, -1])
    check(request('wire_transfer', amount, 'recipient'), 'ordinary', 'deny', ['invalid_transfer_request']);
  check(request('wire_transfer', 1), 'ordinary', 'deny', ['invalid_transfer_request']);
});
