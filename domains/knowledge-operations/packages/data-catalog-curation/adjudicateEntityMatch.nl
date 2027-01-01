---
description: Adjudicate whether two product or catalog records refer to the exact same underlying entity when normalized strings are borderline (different model suffixes, editions, bundles, or formatting).
args:
  leftRecordJson: string
  rightRecordJson: string
  heuristicSignals: string
returns: { isMatch: boolean; confidence: "high" | "medium" | "low"; keyEvidence: string; distinguishingDifferences: string[] }
---
Decide whether `leftRecordJson` and `rightRecordJson` denote the same catalog entity, using `heuristicSignals` as advisory input only:

1. **Compare core identity fields:** Brand/manufacturer, exact product line, model/SKU/ISBN/version number, edition (Home vs Pro, Upgrade vs Full, Single vs Multi-pack), platform/OS, and physical capacity/size.
2. **Separate cosmetic formatting from real product differences:**
   - Cosmetic (still a match): punctuation, casing, abbreviations (`Inc.`, `Corp.`), reordered descriptors, minor promotional suffixes.
   - Substantive (NOT a match): different version numbers, different pack counts or storage sizes, accessory vs main device, upgrade vs full license, incompatible platform/OS, or different model numbers.
3. Return `isMatch`, `confidence`, concise `keyEvidence`, and any `distinguishingDifferences`.
