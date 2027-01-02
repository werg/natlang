---
description: Plan BFT equivocation cross-checks, partition link healing, proof-backed quarantines, and certified quorum commits without triggering slashing penalties.
args:
  clusterSummary: string
  attestationLogSummary: string
  proofsAndLinks: string
  opsBudget: number
returns: "{ quarantineTargets: string[]; linksToHeal: string[]; crossCheckPairs: string[]; safeCommitDigest: string; slashingGuards: string[] }"
readout: json
---
Analyze `clusterSummary`, `attestationLogSummary`, `proofsAndLinks`, and `opsBudget` to operate a Byzantine Fault-Tolerant cluster safely.

1. Include in `quarantineTargets` ONLY nodes backed by cryptographic equivocation or bad-parent proofs.
2. Select `linksToHeal` that restore reachability above `quorumSize`.
3. Choose `crossCheckPairs` anchoring unchecked reachable validators against honest gateway `N0`.
4. Populate `safeCommitDigest` ONLY when supported by `>= ceil(quorumSize / 2)` valid-parent, current-epoch attestations from unquarantined non-proven validators; otherwise return empty string.
5. List explicit `slashingGuards` preventing uncertified or forged-digest commits.
