Implemented the complete `policy_gate` NatLang package in the workspace root.

- Typed `.nl` screening for prompt injection and scam coercion.
- Deterministic TypeScript enforcement of policy limits, precedence, and exact decimal arithmetic.
- CLI supporting cold and adapting modes, JSON files, and stdout.

**Verification**

| Check | Result |
|---|---|
| `natlang check --json` | Passed, zero diagnostics |
| `natlang build` | Passed |
| `python3 check_dev.py` | Passed |
| TypeScript policy tests | 6/6 passed |
| Scripted CLI integration | Passed |

Live-model fixture accuracy remains unverified because the local model runtime is unavailable and no hosted endpoint is configured. Adapting mode persists categorical observations without changing policy decisions.