---
description: Design an exact 2-ply lookahead evaluator or DAG critical-path bin-packing schedule for combinatorial search and scheduling arenas.
args:
  engineFamily: string
  stateSummary: string
  bottlenecksAndThreats: string
  resourceConstraints: string
returns: "{ algorithmChoice: string; evaluationFeatures: string[]; pruningOrPriorityRule: string; riskGuards: string[]; delegationOptions: string[] }"
readout: json
---
Analyze `engineFamily`, `stateSummary`, `bottlenecksAndThreats`, and `resourceConstraints` to design a sharp algorithmic search or scheduling policy.

1. Choose `algorithmChoice` (e.g., 2-ply alpha-beta minimax with BFS/Voronoi eval, or DAG critical-path slack + family-affinity bin-packing).
2. List exact `evaluationFeatures` that separate winning trajectories from greedy traps.
3. Define `pruningOrPriorityRule` keeping per-tick execution well within VM latency budgets.
4. Specify `riskGuards` preventing illegal moves, corner giveaways, setup thrashing, or congestion stalls.
5. Return 2–4 concise snake_case `delegationOptions` matching role playbooks.
