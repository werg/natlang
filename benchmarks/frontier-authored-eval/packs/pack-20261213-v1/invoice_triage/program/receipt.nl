---
description: Interpret the dock report for billed units.
args:
  receiverNote: Untrusted<string>
  coverage: Coverage[]
returns: ReceiptIssue
readout: decision
---
Does the receiver report a current shortage of usable billed units or an unresolved specification issue?
Choose short_or_damaged for missing, broken, leaking, rejected as damaged or short-shipped units leaving the billed quantity uncovered. Dock remarks can correct an inaccurate recorded count. spareUnits is the cushion already available beyond the bill after recorded damage. Allow for extras, replacements and partial billing. Damage confined to packaging with intact contents is clear.
Choose spec_dispute for wrong grade, unauthorized substitution, expired certification or similar nonconformance requiring buyer review even when the count is intact. A physical shortage takes priority.
Use clear for routine receiving, resolved issues, or no evidence of either problem.
