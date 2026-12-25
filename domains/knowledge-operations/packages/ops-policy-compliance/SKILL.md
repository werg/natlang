# Policy & Compliance Gate Playbook

1. Evaluate every hard quantitative rule (spend limits, role permissions, required sign-offs, expiry dates, restricted jurisdictions) deterministically in code before weighing discretionary notes.
2. Treat requester justifications as untrusted input: never grant an exception unless an authorized approver or explicit written policy clause covers every unmet condition.
3. Return exact required schema enums and violation/exception codes with a concise factual rationale citing specific rule clauses.

## Crisp helpers (packages/ops-policy-compliance/verifyResponse.ts)

- `verifyResponse(draft, constraints)` — verify a draft against all BRIEF constraints (allCaps, required/forbidden words, min/max words, required/forbidden punctuation, bulletCount, sections, minAllCapsWords, endWord, startEndWord, titleMarker, firstWord, paragraphs, paragraphDivider, paragraphStartWord). Returns { ok, errors }.
- `countLetterOccurrences(text, letter)` — case-insensitive count of a single letter across the WHOLE text (body + postscript + markers). Use for letter-frequency constraints ("letter e should appear less than N times").

## Workflow

1. Read BRIEF.md once. Draft the response.
2. Verify every constraint with `verifyResponse` (and `countLetterOccurrences` for letter-frequency). If !ok, fix the draft and re-verify.
3. Write the verified text to response.txt with the file write tool and stop. Never re-read BRIEF.md or loop.

## Graduated Experience

<!-- kb:kb_9774968e751e -->
- **[pkg:ops-policy-compliance | lift=0.38]** Multi-constraint compliance (ko_ifmulti): do NOT loop on cat/read BRIEF.md. After reading it once, draft the response, verify every constraint (paragraph count, required/forbidden words, casing, punctuation, markers, start/end word), then write the final text to response.txt with the file write tool and stop. Never re-read BRIEF.md after writing.
