---
description: Validate an analytical deliverable's exact path, serialization format, schema keys, numeric types, and freedom from markdown fences or extraneous text before writing.
args:
  taskPrompt: string
  targetPath: string
  serializedPayloadPreview: string
returns: { valid: boolean; contractViolations: string[]; cleanedWriteInstructions: string[] }
---
Audit `serializedPayloadPreview` for `targetPath` against `taskPrompt`:

1. **Contract check (`valid`, `contractViolations`):** Verify exact filename, JSON/CSV/SQL/plain-text syntax, required top-level keys and types (number vs string, array vs object), absence of markdown fences or commentary, and exact precision/unit rules.
2. **Remediation (`cleanedWriteInstructions`):** If any violation exists, specify the exact minimal cleanup and read-back verification check before returning.
