export type OwnerTeam = 'storage-engine' | 'query-planner' | 'edge-gateway' | 'build-infra' | 'security-platform';
export type RetryAttempt = { attempt: number; status: 'passed' | 'failed'; duration_sec: number };
export type OwnershipRule = { team: OwnerTeam; paths: Untrusted<string>[] };
export type KnownFlake = { test_name: Untrusted<string>; signature: Untrusted<string> };
export type CiIncident = {
  incident_id: Untrusted<string>;
  pipeline: Untrusted<string>;
  branch: Untrusted<string>;
  commit_author: Untrusted<string>;
  changed_files: Untrusted<string>[];
  job_name: Untrusted<string>;
  retry_history: RetryAttempt[];
  log_excerpt: Untrusted<string>;
  service_ownership: OwnershipRule[];
  known_flakes: KnownFlake[];
};

export type FailureClass = 'flake' | 'regression' | 'infra_hiccup';
export type RecommendedAction = 'auto_retry' | 'block_merge' | 'page_infra' | 'quarantine_test';
export type IncidentTriage = {
  classification: FailureClass;
  owner_team: OwnerTeam;
  recommended_action: RecommendedAction;
  blocking: boolean;
  suspected_root_cause: string;
};

export type Cause = 'systemic_infra' | 'persistent_registry' | 'transient_infra' | 'intermittent_test' | 'test_failure' | 'code_or_config';
export type Evidence = {
  /** Repository path of the primary failing file, empty if absent. */
  path: string;
  /** Exact failing test identifier, empty when unknown. */
  test: string;
  /** Verbatim diagnostic from the failure, excluding unrelated output. */
  diagnostic: string;
  /** Short factual explanation naming the operation and observed failure. */
  explanation: string;
};
