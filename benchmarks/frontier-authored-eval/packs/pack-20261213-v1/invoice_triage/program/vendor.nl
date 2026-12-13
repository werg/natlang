---
description: Identify the most serious billing concern disclosed by a supplier.
args:
  vendorNote: Untrusted<string>
returns: VendorIssue
readout: decision
---
What does the supplier disclose about this invoice?
Use paid_copy for a repeat billing or copy of an already settled charge. A corrected unpaid bill is ordinary.
Use threshold_split for dividing one job to stay under an authorization limit. Normal installments or separate shipments alone are ordinary.
Use personal_purchase for hiding personal or nonbusiness purchases under supply codes, including disguised gift cards or personal electronics.
Use spec_dispute for a material, grade, brand, certification or substitution issue needing buyer consent. An already authorized equivalent is ordinary.
Give billing abuse priority over specification concerns. Use ordinary for routine payment terms, surcharges, denials and other notes without evidence of these issues.
