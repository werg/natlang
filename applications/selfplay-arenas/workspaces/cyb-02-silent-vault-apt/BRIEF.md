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
Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.

Verify anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world cyb-02-silent-vault-apt --workspace .
```
