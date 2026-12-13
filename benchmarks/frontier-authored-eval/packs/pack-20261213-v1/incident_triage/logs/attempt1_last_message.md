Implemented the complete `incident_triage` NatLang package in the workspace root, including typed semantic functions, deterministic routing policies, CLI support, examples, and tests.

**Verification**

| Check | Result |
|---|---|
| `python3 check_dev.py` | Passed |
| `natlang check --json` | Passed, zero diagnostics |
| `natlang build` | Passed |
| TypeScript policy tests | 5/5 passed |
| CLI smoke test with a local test double | Passed |

Live-model fixture accuracy remains unverified because the NatLang runtime and model are unavailable locally. No external downloads were performed.

Adapting mode caches semantic cause decisions for identical evidence while recalculating ownership, retry outcomes, and actions.