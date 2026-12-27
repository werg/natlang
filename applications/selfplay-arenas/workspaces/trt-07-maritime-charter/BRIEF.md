# Maritime Charter (trt-07-maritime-charter)

- **Engine Family**: Treaty Tribunal (`treaty-tribunal` · Coalition Bargaining, Binding Escrow & Defection Equilibrium)
- **Your Faction**: **Meridian Pact** (`meridian_pact`) — *Adaptive coalition brokers reading rival trade offers and signals to construct winning multilateral pacts.*
- **Rivals**: Concord Envoy (balanced: Constructive Pareto-logrolling diplomats building high-escrow mutual coalitions with vigilant auditing.); Lex Arbiters (tribunal_hawk: Strict legalist enforcers demanding high escrow deposits and punishing any breach instantly at tribunal.); Velvet Opportunists (opportunist_envoy: Calculating realpolitik envoys who logroll early and execute selective late-stage defections when risk pays.)
- **Objective**: Discover complementary partners via diplomatic signaling and lock multi-round Pareto treaties.
- **Match Length**: 26 ticks
- **Specialist Worker Roles**: negotiator, arbiter, intelligence_aid

## World Lore
Trade tariffs and research pools hold sharply polarized valuations across four maritime republics.

## Your Task
1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).
2. Edit `doctrine.ts` (executed per tick in NatLang's native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.
3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.

Verify or inspect live tick-0 state anytime by running:
```sh
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world trt-07-maritime-charter --workspace .
node /home/werg/natlang/applications/selfplay-arenas/core/verify-match.mjs --world trt-07-maritime-charter --inspect-obs
```
