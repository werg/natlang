# Four-Power Congress (trt-02-four-power-congress)

- **Engine Family**: Treaty Tribunal (`treaty-tribunal` · Coalition Bargaining, Binding Escrow & Defection Equilibrium)
- **Your Faction**: **Concord Envoy** (`concord_envoy`) — *Constructive Pareto-logrolling diplomats building high-escrow mutual coalitions with vigilant auditing.*
- **Rivals**: Lex Arbiters (tribunal_hawk: Strict legalist enforcers demanding high escrow deposits and punishing any breach instantly at tribunal.); Velvet Opportunists (opportunist_envoy: Calculating realpolitik envoys who logroll early and execute selective late-stage defections when risk pays.); Meridian Pact (balanced: Adaptive coalition brokers reading rival trade offers and signals to construct winning multilateral pacts.)
- **Objective**: Maintain two clean high-surplus treaties while policing defectors.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: negotiator, arbiter, intelligence_aid

## World Lore
Four powers with rotating issue peaks assemble for a high-escrow multilateral congress. Multiple simultaneous treaties unlock massive logrolling synergies.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world trt-02-four-power-congress --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world trt-02-four-power-congress --inspect-obs
```
