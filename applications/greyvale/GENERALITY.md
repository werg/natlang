# What a role means in Greyvale

A courier is someone who accepted an errand and still holds the item. Change their
title and nothing about the journey changes. Change their program and the next step
can change. Hand the item to someone else and the earlier bearer loses access.

## What changed in the review

| Previous shortcut | Current rule | Where to change the behavior |
| --- | --- | --- |
| Accepting an errand replaced the daily loop | A receipt event can schedule its own next step. A pending question leaves other work running. Physical actions still compete for the same watch. | [Receipt method](behaviors/bearer/receive.ts) and [judgement](behaviors/bearer/read.nl) |
| The courier title granted rain protection | A waxed coat protects its current holder. Starting equipment and training are explicit scenario choices. | [Starting population](world.mjs) and [weather](life.mjs) |
| Books and letters had separate rules for passing them | Each physical copy has one holder and a version. Any person can move an item within reach. The same check applies to a human and an agent. | [Possessions](possessions.mjs) |
| Entering a room claimed its book | Rooms hold objects. A visitor sees their titles, can take one or leave another. Only the holder can inspect the contents. | [Room interactions](life.mjs) |
| Only the Animus could write a book | People can bind guides, daily routines and individual event methods. A reader can keep a learned skill after giving away its source. | [Books](books.mjs) |
| Hearing a command created a letter | Speech updates local hearing and order memory. Writing a note creates a transferable copy. | [World](world.mjs) |
| Mira bypassed ordinary choices | An invitation is audible. Her own reply determines whether she follows. She can receive, carry, learn and act through the shared scheduler. Model selection follows the character's configuration. | [People](actors.mjs) and [conversation](behaviors/company/reply.nl) |

The game starts with *The Borrowed Road* in your pack. It contains the same receipt method
that residents know at the beginning. A different edition could teach someone to bring an
unfamiliar volume to a trusted friend first. A reader can still decline that edition.

## Remaining boundaries

1. **Travel is the largest remaining split.** Following and circuits use continuous movement.
   Travel between settlements can still spend a watch to cross a road. Many workshop actions
   use the settlement as their range. A shared path and doorway check would make road travel,
   shelter and arrival obey the same geography. A good test would put someone at the far
   edge of Greykeep and require them to reach the granary door before loading food.
2. **Bulk stores and pay use separate accounting.** Food, grain and gold have numeric balances.
   The pack represents distinct copies. A future generalization would let a market, store or
   person own quantities and use one transfer operation with capacity checks.
3. **Knowledge can travel without a physical dispatch.** People still exchange whole report
   records through the existing dispatch action. Copying selected observations into a letter
   would give reports a date, an author and the same opportunity for loss as other items.
4. **The adventure and council are authored.** The player controls one body, Mira opens the
   council at Greykeep, and the lights and bell contest have scenario-specific rules.
   The lantern, council desk and bell are good candidates for object programs if another
   scenario needs different rules.
