---
description: Route a legal analysis, contract/ToS/case-law adjudication, or multi-document evidence verification task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` needed for `taskSummary`, using `matchedReasons`:

1. Select `legal-contract-nda` whenever the task involves contracts, NDAs, commercial clause audits (CUAD), Terms-of-Service unfairness audits, case-law holdings, ECHR/statutory rights adjudication, or `audit.json`/`verdict.json`.
2. Select `research-evidence-synthesis` whenever the task involves multi-document scientific, biomedical, or factual claim verification, cross-document contradiction resolution, or `verdicts.json` over `claims.json`/`corpus_subset.json`.
3. Include `evidence-verdict-core` whenever verdict payload schema normalization or cross-format verdict validation is needed alongside either primary package.
4. Return only package names appearing in `candidatePackages`, ordered most central first.
