---
description: Judge whether a Terms-of-Service clause is unfair under EU consumer law.
args:
  clauseText: string
  categoryDescriptions: string[]
returns: "string[]"
---
Evaluate `clauseText` (lowercased, punctuation normalized) against the 8 unfairness category descriptions in `categoryDescriptions` (from unfair_categories.json).

Categories (exact names from unfair_categories.json):
1. "Limitation of liability" — Unfairly excludes or limits provider liability for damages, negligence, or breach.
2. "Unilateral termination" — Allows provider to suspend or terminate service/account at will without cause or notice.
3. "Unilateral change" — Allows provider to modify terms, pricing, or service unilaterally without consent.
4. "Content removal" — Allows provider to remove/delete user content at sole discretion without justification.
5. "Contract by using" — Deems mere browsing or continued use as binding acceptance of terms or amendments.
6. "Choice of law" — Imposes foreign governing law depriving consumer of mandatory local protections.
7. "Jurisdiction" — Restricts judicial venue exclusively to provider's home courts.
8. "Arbitration" — Mandates binding private arbitration or waives right to court/class action.

Output: JSON array of applicable category NAMES (exact strings from above). Return [] if fair.

Be precise: only flag a category when the clause text clearly matches the category description. Do not over-flag.