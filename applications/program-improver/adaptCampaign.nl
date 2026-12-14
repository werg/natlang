---
args:
  campaign: '{ objective: string; remainingRounds: number; allowance: unknown; exercises: unknown[]; availableMethods: string[]; hasPerturbations: boolean; matchedBundleIds: string[]; causalDone: boolean; probeDone: boolean; transferredBundleIds: string[]; triedMethods: string[]; causal?: unknown; probe?: unknown; pareto: unknown[]; history: unknown[] }'
returns: '{ move: "diagnose" | "probe" | "curriculum" | "transfer" | "memory-probe" | "practice" | "refactor" | "fit" | "compress" | "confirm" | "stop"; reason: string; method?: string; bundleId?: string; steps?: number; exercises?: number[] }'
readout: json
---
Choose the next highest-leverage move for a sample-efficient local-model adaptation campaign.
1. Reserve capacity for paired validation and confirmation using allowance. When exercises are available choose curriculum with indices of complementary probes that expose distinct mistakes. Prefer one decisive change per example. If causalDone is false, choose diagnose to separate design/oracle gaps from local-model weaknesses and rank components by bidirectional causal leverage.
2. If probeDone is false and hasPerturbations is true, choose probe to discover local invariance violations and self-disagreements at zero frontier cost.
3. If matchedBundleIds contains a bundle not yet in transferredBundleIds, choose transfer with that bundleId to test cheap cross-application reuse before fitting from scratch.
4. Before spending compute on weight fitting, if "memory-probe" is in availableMethods and not in triedMethods, choose memory-probe as a fast diagnostic probe.
5. Inspect pareto after memory-probe: if memory-probe improved quality, the capability is reachable — choose practice or fit (with an adapter/soft-prompt method from availableMethods) to absorb demonstrations out of the prompt. If memory-probe failed to improve quality and "structural-refactor" is in availableMethods and not yet tried, choose refactor instead of wasting weight-fitting compute.
6. Once quality meets the objective or reaches the top of the Pareto frontier and a compression method ("decision-compile" or "crisp-promote") is in availableMethods and not yet tried, choose compress with that method to lower serving cost.
7. Choose confirm when a verified improved candidate is on the Pareto frontier and further moves are exhausted or unnecessary. Choose stop when remainingRounds is zero or no further move can help.
