# Algorithmic Search & Optimization Playbook (`tactical-board-gauntlet`, `foundry-scheduler`, `bug-bounty-duel`, `drone-swarm-control`)

Use this playbook whenever victory hinges on exact algorithmic computation—lookahead game-tree search, DAG critical-path scheduling, bin-packing, guided search, or continuous feedback control.

## 1. Use `ctx.lib` Algorithmic Building Blocks
`domains/game-arenas/lib/shared.ts` pre-loads deterministic helpers directly on `ctx.lib`:
- `ctx.lib.minimaxSelect(moves, applyMove, evalState, oppMoves)` — 2-ply alpha-beta minimax search.
- `ctx.lib.shortestPath(graph, start, goal?)` — exact BFS / Dijkstra shortest path.
- `ctx.lib.solveKnapsack(items, capacity)` — exact 0-1 integer DP knapsack solver.
- `ctx.lib.solveIntercept2D(pos, targetPos, targetVel, maxSpeed)` — exact quadratic 2D lead-intercept solver.
- `ctx.lib.bayesianUpdate(prior, likelihoods)` — normalized Bayesian posterior update.

## 2. Adversarial Combinatorial Search (`tactical-board-gauntlet`)
- Never rely on 1-ply greedy moves: a move that grabs immediate material or center control often hands the rival an immediate Hex bridge, Breakthrough promotion, or Reversi corner!
- Run 2-ply minimax (`max_move min_reply eval(nextBoard)`) over the top pre-ranked candidates, using domain-exact evaluators: 0-1 BFS connection distance (`hex_bridge`), promotion threats & defended ranks (`breakthrough_columns`), corners + mobility - X-squares (`territory_flip`), and Voronoi reachable cells (`blocking_amazons`).

## 3. DAG Critical-Path Scheduling & Bin-Packing (`foundry-scheduler`)
- Compute exact critical-path remaining work `cp[j] = remaining[j] + max(cp[child])` and slack `deadline - tick - cp[j]` for every job. Schedule minimum-slack critical bottlenecks first!
- Pack jobs onto machines whose `lastFamily` matches `job.family` to zero out setup changeover penalties while keeping total slot footprint `<= capacity`.
- Bid priority slots (`bid_slot`) on fast contested bays, expedite zero-slack running jobs (`expedite_critical`), and claim shared contracts only when capacity headroom is clean.

## 4. Continuous Kinematics & Kalman Lead Control (`drone-swarm-control`)
- Maintain an alpha-beta / Kalman state filter `(estX, estY, estVx, estVy)` in `ctx.state` per moving beacon; trigger `ping_lidar` when `radarSigma` is elevated.
- Spread drones across distinct beacons, compute continuous lead-intercept points (`ctx.lib.solveIntercept2D`), and solve exact wind- and drag-compensated thrust `ax = desiredVx / drag - vx - windX` so drones arrive smoothly inside the capture speed & radius envelope without burning fuel dry.
