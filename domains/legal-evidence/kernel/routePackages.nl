---
description: Route a contract review or multi-document evidence synthesis task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` genuinely needed for `taskSummary`, using `matchedReasons`.

1. Select `legal-contract-nda` whenever the task audits a single agreement/NDA (`nda.txt`, `spans.json`, `hypotheses.json`) for entailment, contradiction, or not-mentioned verdicts with span citations.
2. Select `research-evidence-synthesis` whenever the task verifies claims across multiple source documents (`corpus_subset.json`, `documents/`, `claims.json`) and cites document IDs and sentence indices.
3. Include both only when a task explicitly combines legal clause auditing with cross-document literature or evidentiary synthesis.
4. Return only package names appearing in `candidatePackages`, ordered most central first.
