---
description: Select the right data structures, worst-case complexity bounds, propagation order, and deterministic tie-breaking for an algorithmic specification.
args:
  problemSpec: string
  scaleAndConstraints: string
returns: { chosenApproach: string; dataStructures: string[]; complexityAnalysis: string; keyInvariants: string[]; trickyCases: string[] }
---
Design the algorithmic foundation for `problemSpec` under `scaleAndConstraints`:

1. **Approach & structures (`chosenApproach`, `dataStructures`):** Select the cleanest algorithm and data structures matching the problem structure (e.g., topological sort for diamond DAGs/reactive graphs, Dijkstra/BFS/DFS, sliding window, interval sweep, DP, union-find, trie, segment/Fenwick tree).
2. **Complexity (`complexityAnalysis`):** State time and space complexity and confirm no accidental quadratic bottlenecks (e.g., repeated list `.insert(0)`, string concatenation in a tight loop, or unindexed linear scans).
3. **Invariants & edge cases (`keyInvariants`, `trickyCases`):** Specify cycle handling, diamond-dependency glitch freedom, deterministic tie-breaking, empty/singleton/duplicate inputs, and worst-case recursion depth (prefer iterative stacks when depth can exceed call-stack limits).
