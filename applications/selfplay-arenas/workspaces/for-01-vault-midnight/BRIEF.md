# Vault at Midnight (for-01-vault-midnight)

- **Engine Family**: Forensic Syndicate (`forensic-syndicate` · Forensic Deduction & Alibi Constraint Satisfaction)
- **Your Faction**: **Verdict Bureau** (`verdict_bureau`) — *Disciplined forensic investigators verifying every physical badge anchor before accusing.*
- **Rivals**: Cipher Auditors (cryptanalyst_lead: Financial cryptanalysts following encrypted ledger trails to expose culprit-accomplice pairs.); Velvet Fixers (counter_fixer_pro: Streetwise counter-intelligence detectives who plant plausible red herrings while solving fast.)
- **Objective**: Eliminate impossible suspects using shortest-path travel times, unmask the culprit, accomplice, and method, and file an airtight indictment.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: investigator, cryptanalyst, counter_fixer

## World Lore
Bearer bonds vanished from a six-room private clearinghouse at tick 4. Five executives claim airtight alibis, yet one travel jump breaks physical transit times.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-01-vault-midnight --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-01-vault-midnight --inspect-obs
```
