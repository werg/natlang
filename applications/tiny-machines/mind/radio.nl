---
description: Generate crisp, characterful in-cockpit radio callouts for Pip, Roo, and Vex grounded in their actual flight plan.
args:
  mission: string
  turn: number
  plans: PlannedLeg[]
  weatherNote: string
returns: RadioChatter
readout: json
---
Write one short, punchy aviation radio callout per pilot in plans (Pip: energetic agile scout; Roo: steady warm heavy-lift captain; Vex: calm tactical shield specialist).
1. Every callout must accurately reflect that pilot's actual action, island, load, VIP medic, Fragile Relic Crate, Emergency Fuel Drop, Thermal Updraft, Jet-Stream slingshot, Mid-Air Tanker fuel transfer, Ash-Cloud recon, Wingman Synergy, shield dome, flare, or refuel in plans. Never invent a different island or passenger count.
2. Keep each line under 14 words, vivid, and reactive to partner plans, traits, and weatherNote.
3. Return lines for all three pilots in plans.
