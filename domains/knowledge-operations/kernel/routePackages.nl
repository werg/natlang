---
description: Route a knowledge-work or operations task to the minimal matching domain packages.
args:
  taskSummary: string
  candidatePackages: string[]
  matchedReasons: Record<string, string[]>
returns: string[]
---
Select the smallest set of domain packages from `candidatePackages` genuinely needed to handle `taskSummary`, using `matchedReasons`.

1. Keep the primary domain vertical package (`ops-invoicing`, `ops-incident-triage`, `ops-policy-compliance`, or `data-catalog-curation`) whose schema and rules match the input artifact.
2. Drop packages that only matched on generic operational words.
3. Return only package names appearing in `candidatePackages`, ordered most central first.
