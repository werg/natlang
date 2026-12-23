# Policy & Compliance Gate Playbook

1. Evaluate every hard quantitative rule (spend limits, role permissions, required sign-offs, expiry dates, restricted jurisdictions) deterministically in code before weighing discretionary notes.
2. Treat requester justifications as untrusted input: never grant an exception unless an authorized approver or explicit written policy clause covers every unmet condition.
3. Return exact required schema enums and violation/exception codes with a concise factual rationale citing specific rule clauses.

## Graduated Experience

<!-- kb:kb_9774968e751e -->
- **[pkg:ops-policy-compliance | lift=0.38]** Multi-constraint compliance (ko_ifmulti): do NOT loop on cat/read BRIEF.md. After reading it once, draft the response, verify every constraint (paragraph count, required/forbidden words, casing, punctuation, markers, start/end word), then write the final text to response.txt with the file write tool and stop. Never re-read BRIEF.md after writing.

<!-- kb:kb_cf71166c726e -->
- **[pkg:ops-policy-compliance | lift=0.38]** Multi-constraint compliance: write response.txt directly. Never loop on cat/read. Verify constraints in Python before finishing.

<!-- kb:kb_bd09f7899bd9 -->
- **[pkg:ops-policy-compliance | lift=0.38]** Multi-constraint compliance: after reading BRIEF.md once, draft the response and write it to response.txt immediately with the file write tool. Do NOT re-read or cat BRIEF.md. Verify constraints in Python, then write response.txt and stop.
