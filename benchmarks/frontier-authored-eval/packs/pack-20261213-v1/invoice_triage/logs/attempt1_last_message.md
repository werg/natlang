Implemented the complete `invoice_triage` NatLang package in the workspace root, including four typed `.nl` decision functions, exact decimal arithmetic, duplicate detection, policy precedence, examples, and the CLI.

**Verification**

| Check | Result |
|---|---|
| `python3 check_dev.py` | Passed |
| `natlang check --json` | Passed, zero diagnostics |
| `natlang build` | Passed |
| Offline policy tests | 8/8 passed |

**Remaining limitation:** The configured NatLang model endpoint refused connections. The arithmetic-only development fixture passed, while the other three fixtures and semantic examples remain unverified.

Both CLI modes are supported and currently operate statelessly. No fixture answers were hardcoded.