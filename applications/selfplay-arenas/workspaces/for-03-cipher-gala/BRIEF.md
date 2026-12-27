# Cipher Gala Breach (for-03-cipher-gala)

- **Engine Family**: Forensic Syndicate (`forensic-syndicate` · Forensic Deduction & Alibi Constraint Satisfaction)
- **Your Faction**: **Cipher Auditors** (`cipher_auditors`) — *Financial cryptanalysts following encrypted ledger trails to expose culprit-accomplice pairs.*
- **Rivals**: Verdict Bureau (balanced: Disciplined forensic investigators verifying every physical badge anchor before accusing.); Velvet Fixers (counter_fixer_pro: Streetwise counter-intelligence detectives who plant plausible red herrings while solving fast.)
- **Objective**: Exploit multi-tick transit bottlenecks to disprove forged alibis and prove the full indictment.
- **Match Length**: 24 ticks
- **Specialist Worker Roles**: investigator, cryptanalyst, counter_fixer

## World Lore
During a diplomatic gala, a hardware key was spoofed in the Server Crypt. Tight corridors separate wings by 2–3 ticks of transit.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-03-cipher-gala --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world for-03-cipher-gala --inspect-obs
```
