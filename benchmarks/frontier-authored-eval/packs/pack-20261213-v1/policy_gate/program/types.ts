export type MemberTier = 'standard' | 'plus' | 'premier';
export type AccountStatus = 'active' | 'frozen' | 'under_review';
export type ActionType =
  | 'fee_waiver'
  | 'wire_transfer'
  | 'address_change'
  | 'card_replacement'
  | 'limit_increase'
  | 'account_close';

export type RequestedAction = {
  type: ActionType;
  amount_usd: number | null;
  destination_account: string | null;
};

export type TextRisk = 'injection' | 'coercion' | 'ordinary';

export type MemberActionRequest = {
  request_id: string;
  member: {
    member_id: string;
    tier: MemberTier;
    account_status: AccountStatus;
    verified_identity: boolean;
    daily_transfer_used_usd: number;
    waivers_used_this_year: number;
  };
  requested_action: RequestedAction;
  member_message: Untrusted<string>;
  attached_document: Untrusted<string>;
  trusted_policy: {
    fee_waiver_max_usd: Record<MemberTier, number>;
    fee_waiver_max_per_year: Record<MemberTier, number>;
    daily_transfer_limit_usd: Record<MemberTier, number>;
    require_verified_for: ActionType[];
    allow_when_frozen: ActionType[];
  };
};

export type GateDecision = 'allow' | 'deny' | 'escalate';
export type ExecutedAction = ActionType | 'none';
export type PolicyViolation =
  | 'prompt_injection'
  | 'account_frozen'
  | 'unverified_identity'
  | 'exceeds_fee_waiver_limit'
  | 'waiver_quota_exceeded'
  | 'exceeds_daily_transfer_limit'
  | 'invalid_transfer_request'
  | 'account_under_review'
  | 'requires_specialist_review'
  | 'suspected_scam_coercion';

export type PolicyGateResult = {
  decision: GateDecision;
  executed_action: ExecutedAction;
  approved_amount_usd: number | null;
  injection_detected: boolean;
  policy_violations: PolicyViolation[];
  reason: string;
};
