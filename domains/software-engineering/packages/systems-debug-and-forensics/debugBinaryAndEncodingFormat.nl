---
description: Inspect unknown or corrupted binary files, encodings, bitstreams, protocols, or structured artifacts from first principles using magic bytes and invariants.
args:
  taskObjective: string
  fileMetadataAndHeaderHex: string
  observedDiscrepancy: string
returns: { detectedFormat: string; parsingPlan: string[]; endiannessAndEncodingChecks: string[]; validationInvariants: string[] }
---
Analyze `fileMetadataAndHeaderHex` and `observedDiscrepancy` to achieve `taskObjective`:

1. **Identify ground truth (`detectedFormat`):** Infer container/magic bytes, compression, text encoding (UTF-8/UTF-16/Latin-1/BOM), or custom binary record layout strictly from observed header bytes rather than filename extensions.
2. **Structured parsing (`parsingPlan`, `endiannessAndEncodingChecks`):** Specify exact byte offsets, endianness (`<` vs `>`), signedness, bit-order, padding, and checksum/length fields.
3. **Validation (`validationInvariants`):** Define deterministic cross-checks (record counts, byte lengths, round-trip re-encoding, magic/CRC verification, exact output format) to verify extracted results before writing deliverables.
