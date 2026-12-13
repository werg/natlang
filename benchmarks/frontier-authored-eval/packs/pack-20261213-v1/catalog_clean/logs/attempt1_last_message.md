Implemented the complete `catalog_clean` NatLang package in the workspace root, including typed semantic extraction, category decisions, exact TypeScript conversions, quarantine invariants, and the CLI with cold and adapting modes.

| Verification | Result |
|---|---|
| `natlang check --json` | Passed, zero diagnostics |
| `natlang build` | Passed |
| `python3 check_dev.py` | Passed |
| TypeScript unit tests | 5/5 passed |
| Scripted CLI smoke tests | Passed |

**Live-model verification remains blocked.** The configured model endpoint at `127.0.0.1:8082` refused connections during `--run-dev`, so the four development fixtures could not be verified against a live model.

No fixture IDs or expected answers were hardcoded.