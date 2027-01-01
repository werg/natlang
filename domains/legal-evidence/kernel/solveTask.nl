---
description: NatLang-native legal-evidence domain kernel that plans span-grounded auditing, checks exceptions/contradictions via mounted .nl procedures, verifies citations, and writes strict verdicts.
args:
  taskPrompt: string
  domainId: string
  mountedPackages: string[]
  workspaceFiles: string[]
returns: string | { summary: string; editedFiles?: string[]; capabilitiesUsed?: string[] }
---
Solve `taskPrompt` in the legal-evidence sandbox by composing the mounted `.nl` kernel and package procedures directly:

1. **Inventory documents & plan auditing with `auditEvidence`:** Inspect the corpus files and call `auditEvidence(taskPrompt, documentInventory, claimsOrHypotheses)` to establish the retrieval strategy, contradiction/exception checks, abstention criteria, and citation validation rules.
2. **Evaluate clauses and cross-document evidence with package `.nl` procedures:** Compose `adjudicateNdaClause`, `judgeTosClause`, and `synthesizeCrossDocEvidence` with `await askBatch(prompts, { concurrency: 4, instruction })` and `await compressOutput(...)` so every claim, exception, carve-out, and survival clause is examined without truncation.
3. **Verify every citation deterministically:** Run crisp citation verification mechanics to ensure every cited span/document ID exists, is lexically grounded, and respects abstention (empty citations when evidence is absent or insufficient).
4. **Write and validate the final deliverable:** Confirm exact JSON/schema compliance and return a concise summary.
