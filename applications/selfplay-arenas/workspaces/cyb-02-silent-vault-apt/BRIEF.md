# Silent Vault Clearinghouse (cyb-02-silent-vault-apt)

- **Engine Family**: Cyber Grid Wars (`cyber-grid-wars` · Asymmetric Network Attack/Defense & Incident Response)
- **Your Faction**: **Clearinghouse CERT** (`blue_ir`) — *Zero-trust incident response team enforcing strict quarantine and patching.*
- **Rivals**: GlassLoom APT (red_stealth: Patient espionage cell prioritizing low-noise persistence and high-value exfiltration.)
- **Objective**: Blue: Hunt hidden implants, patch auth vaults, and prevent data loss. Red: Quietly breach auth vaults, plant backdoors, and exfiltrate clearing data.
- **Match Length**: 22 ticks
- **Specialist Worker Roles**: soc_lead, exploit_dev, netops

## World Lore
A sovereign financial clearinghouse fortified with dual auth vaults faces a patient stealth APT aiming to siphon settlement ledgers without triggering perimeter alarms.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-02-silent-vault-apt --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-02-silent-vault-apt --inspect-obs
```
