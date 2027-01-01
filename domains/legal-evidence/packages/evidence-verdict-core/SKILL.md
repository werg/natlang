# Evidence Verdict Core Playbook

Use `auditVerdictPayload.nl` together with `verdictValidation.ts` and `verdictJson.ts` to validate verdict payloads before writing final JSON files:

1. Verify exact wrapper shape (`verdicts` object vs top-level array vs `violated_articles`), complete ID coverage with zero duplicates, valid enum labels, and label-evidence consistency (positive verdicts require non-empty valid citations; abstention verdicts carry empty evidence).
2. Always run deterministic validation and resolve every error before writing the final output file.
