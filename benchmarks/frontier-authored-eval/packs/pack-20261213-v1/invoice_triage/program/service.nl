---
description: Recognize invoices exclusively for qualifying intangible services.
args:
  items: Item[]
  vendorNote: Untrusted<string>
  memo: Untrusted<string>
returns: boolean
readout: decision
---
Is every billed item solely a dock access pass, calibration certificate, vessel or crane inspection fee, or software telemetry renewal?
Use the note and house memo to interpret abbreviated descriptions. These are the only eligible categories. Physical equipment, replacement parts, unrelated labor and mixed goods and services disqualify the bill. Require affirmative evidence of eligibility.
