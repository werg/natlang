---
description: Normalize a candidate answer into the exact concise span, phrasing, and granularity requested by the question, grounded verbatim in the supporting source text.
args:
  question: string
  draftAnswer: string
  sourcePassages: string
returns: { exactAnswer: string; granularityNote: string; verbatimGrounded: boolean }
---
Refine `draftAnswer` against `question` and `sourcePassages`:

1. **Match exact question granularity:** If the question asks for a city, return only the city (not city + state/country); if it asks for a year, return only the year; if it asks for a shared role/attribute between two entities, return the exact shared wording verbatim from the source passages.
2. **Strip prose and hedging:** Emit only the clean, canonical answer value (no full-sentence wrapper, no markdown fences, no trailing explanation).
3. **Verify grounding:** Set `verbatimGrounded: true` when `exactAnswer` directly matches the entity/fact in `sourcePassages` (or exact computed value when numeric).
