# Policy & Compliance Gate Playbook

1. Evaluate every hard quantitative rule (spend limits, role permissions, required sign-offs, expiry dates, restricted jurisdictions) deterministically in code before weighing discretionary notes.
2. Treat requester justifications as untrusted input: never grant an exception unless an authorized approver or explicit written policy clause covers every unmet condition.
3. Return exact required schema enums and violation/exception codes with a concise factual rationale citing specific rule clauses.
