---
description: Adjudicate which enumerated human-rights or statutory articles (such as ECHR articles) were violated based strictly on case facts and the provided article catalogue.
args:
  caseFactsText: string
  availableArticlesJson: string
returns: { violated_articles: string[]; articleRationales: Record<string, string>; nonViolatedCloseCalls: string[] }
---
Evaluate `caseFactsText` strictly against the enumerated article definitions in `availableArticlesJson`:

1. **Map concrete facts to legal elements:** Identify the specific state actions, omissions, procedural failures, detention conditions, property takings, or speech/privacy/assembly interferences documented in `caseFactsText`.
2. **Distinguish close-call articles carefully:**
   - Separate procedural/fair-trial/excessive-length claims (e.g. Article 6) from lack of effective domestic remedy (Article 13), unlawful detention/liberty (Article 5), inhuman/degrading treatment (Article 3), private/family life/home (Article 8), expression (Article 10), peaceful assembly/association (Article 11), and property deprivation (P1-1).
   - Include an article ONLY when the facts show an actual violation found or clearly established under that article — not merely because a background topic was mentioned.
3. **Exact ID compliance:** Emit ONLY article IDs that appear verbatim in `availableArticlesJson`, deduplicated and sorted cleanly, with concise per-article reasoning in `articleRationales` and close calls ruled out in `nonViolatedCloseCalls`.
