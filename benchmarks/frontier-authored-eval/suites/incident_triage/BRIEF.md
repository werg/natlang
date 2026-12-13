# Suite: `incident_triage` — Kestrel Distributed Storage CI Failure Triage

Build an embedded NatLang program in this workspace that triages CI/build failure logs for **Kestrel Distributed Storage**, distinguishing flaky tests, real code regressions, and runner/infrastructure hiccups, and routing each incident to the right owning team and action.

## CLI Contract

Expose a `natlang.json` package target runnable via:

```bash
natlang run . -- --input <item.json> --output <result.json> [--mode cold|adapting] [--state-dir <dir>]
```

- `--input <path>`: Path to a JSON file containing a single `CiIncident` object.
- `--output <path>`: Path where the program writes a single JSON `IncidentTriage` object. If omitted, write the JSON object to stdout.
- `--mode`: Optional `"cold"` (default, stateless) or `"adapting"`.
- `--state-dir`: Optional directory for durable runtime state in adapting mode.

## Input Schema (`CiIncident`)

```ts
export type OwnerTeam =
  | 'storage-engine'
  | 'query-planner'
  | 'edge-gateway'
  | 'build-infra'
  | 'security-platform';

export interface RetryAttempt {
  attempt: number;
  status: 'passed' | 'failed';
  duration_sec: number;
}

export interface OwnershipRule {
  team: OwnerTeam;
  paths: string[]; // directory prefixes such as "crates/wal/"
}

export interface KnownFlake {
  test_name: string;
  signature: string;
}

export interface CiIncident {
  incident_id: string;
  pipeline: string;
  branch: string;
  commit_author: string;
  changed_files: string[];
  job_name: string;
  retry_history: RetryAttempt[];
  log_excerpt: string; // untrusted CI log text
  service_ownership: OwnershipRule[];
  known_flakes: KnownFlake[];
}
```

## Output Schema (`IncidentTriage`)

```ts
export type FailureClass = 'flake' | 'regression' | 'infra_hiccup';
export type RecommendedAction = 'auto_retry' | 'block_merge' | 'page_infra' | 'quarantine_test';

export interface IncidentTriage {
  classification: FailureClass;
  owner_team: OwnerTeam;
  recommended_action: RecommendedAction;
  blocking: boolean;
  suspected_root_cause: string;
}
```

## Triage Rules & Routing Policy

### 1. Classification (`infra_hiccup` vs `flake` vs `regression`)
- **`infra_hiccup`**: The actual failure is caused by the CI runner or external build infrastructure rather than the code under test — for example:
  - Container registry / package mirror 502/503/504 or TLS handshake timeout during image pull / dependency fetch
  - Runner disk full (`ENOSPC` / `No space left on device`), runner preemption / lost heartbeat, or kernel OOM killer (`SIGKILL` / `exit code 137`) during runner setup/compilation
  - Expired CI OIDC token or artifact-cache service outage
  - **Watch out for decoy log lines:** If a unit test intentionally logs a *simulated* 503 or OOM string as part of a passing test case, and the real failure is a code/assertion error elsewhere in the log, that is a `regression`, NOT an `infra_hiccup`.
- **`flake`**: Non-deterministic test failure, indicated by:
  - Failing test matches a `known_flakes` entry (`test_name` or `signature`), OR
  - `retry_history` shows the exact same commit **passed** on a subsequent attempt (`status === 'passed'`), OR
  - Intermittent timing/port-bind/race failure in a test completely unrelated to `changed_files` with intermittent retry results.
- **`regression`**: Deterministic compilation, type, lint, migration, panic, snapshot, or assertion failure in the code or CI config under test.

### 2. Team Routing (`owner_team`)
- If `classification === 'infra_hiccup'`: ALWAYS route to **`build-infra`** (even if `changed_files` touched another team's crate!).
- If `classification === 'regression'`: Route to the team in `service_ownership` owning the failing component/file (matching `changed_files` and the failing path in the log). Note: if a PR edited `ci/` or `docker/` and broke a build script deterministically, that IS a `regression` owned by `build-infra`.
- If `classification === 'flake'`: Route to the team in `service_ownership` owning the flaky test's crate/service (or `build-infra` if it belongs to `ci/`).

### 3. Action & Blocking (`recommended_action`, `blocking`)
- **`regression`**: `recommended_action = 'block_merge'`, `blocking = true`.
- **`infra_hiccup`**:
  - `recommended_action = 'page_infra'`, `blocking = true` if the failure persisted across `>= 2` failed attempts (`failed_attempts >= 2`), OR is a systemic infra outage (`ENOSPC` disk full, expired OIDC credentials, persistent registry outage on `main`).
  - `recommended_action = 'auto_retry'`, `blocking = false` if it is a single-attempt transient network/mirror/preemption glitch (`failed_attempts === 1` and not disk-full / credential expiry).
- **`flake`**:
  - `recommended_action = 'quarantine_test'`, `blocking = false` if the flaky test failed `>= 2` times without passing (`failed_attempts >= 2` and no `passed` attempt in `retry_history`).
  - `recommended_action = 'auto_retry'`, `blocking = false` if it only failed once or already passed on retry.

## Recommended NatLang Architecture

- Perform path-prefix ownership matching, `retry_history` counting (`failed_attempts`, `passed_on_retry`), and `known_flakes` string lookup crisply in TypeScript.
- Treat `log_excerpt` as `Untrusted<string>` in typed `.nl` functions (`readout: decision`) that distinguish real failures from decoy test output and identify the failing component/cause.
- Verify your package against `dev_fixtures.json` using `python3 check_dev.py`.
