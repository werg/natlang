# What a role means in Greyvale

A courier is someone who accepted an errand and still holds the item. Change their
title and nothing about the journey changes. Change their program and the next step
can change. Hand the item to someone else and the earlier bearer loses access.

## What changed in the review

| Previous shortcut | Current rule | Where to change the behavior |
| --- | --- | --- |
| Accepting an errand replaced the daily loop | A receipt method carries the whole errand in awaits. A pending question leaves other work running. A listener's action takes precedence over the routine's. | [Receipt method](behaviors/bearer/receive.ts) and [judgement](behaviors/bearer/read.nl) |
| The courier title granted rain protection | A waxed coat protects its current holder. Starting equipment and training are explicit scenario choices. | [Starting population](world.mjs) and [weather](life.mjs) |
| Books and letters had separate rules for passing them | Each physical copy has one holder and a version. Any person can move an item within reach. The same check applies to a human and an agent. | [Possessions](possessions.mjs) |
| Entering a room claimed its book | Rooms hold objects. A visitor sees their titles, can take one or leave another. Only the holder can inspect the contents. | [Room interactions](life.mjs) |
| Only the Animus could write a book | People can bind guides, daily routines and individual event methods. A reader can keep a learned skill after giving away its source. | [Books](books.mjs) |
| Hearing a command created a letter | Speech updates local hearing and order memory. Writing a note creates a transferable copy. | [World](world.mjs) |
| Mira bypassed ordinary choices | An invitation is audible. Her own reply determines whether she follows. She can receive, carry, learn and act through the shared scheduler. Model selection follows the character's configuration. | [People](actors.mjs) and [conversation](behaviors/company/reply.nl) |

The game starts with *The Borrowed Road* in your pack. It contains the same receipt method
that residents know at the beginning. A different edition could teach someone to bring an
unfamiliar volume to a trusted friend first. A reader can still decline that edition.

## Travel and testimony

People share a walking controller for roads, following and approaches. Entering a
district does not put a traveler at the door. A report can travel in a letter, and
a returning witness can share newer observations in person. Each actor has a private
SQLite history and can choose which observations to consult in a program.

The design draws on [implementation intentions](https://bpb-us-e1.wpmucdn.com/wp.nyu.edu/dist/c/6235/files/2019/02/gollwitzer-1999-implementation-intentions.pdf)
for cue-triggered commitments and [goal resumption](https://www.sciencedirect.com/science/article/abs/pii/S0364021301000581)
for picking up an interrupted errand. [Source monitoring](https://pubmed.ncbi.nlm.nih.gov/8346328/)
inspired the distinction between seeing and hearing about an event.
[Feedback control](https://homes.cs.washington.edu/~todorov/papers/TodorovNatNeurosci02.pdf)
inspired the tolerance for small changes in following distance. These are game mechanics.

## Who wakes up

Sixteen residents have homes, trades and personal accounts. The game creates their full
actor state on first contact. The player brings people within 36 metres into play.
An active traveler can meet a resident within 10 metres. A voice can reach farther
according to terrain and loudness. Pending decisions, current travel and due events
keep working. A dormant resident keeps possessions, beliefs and learned methods.
There is no background simulation of missed conversations, meals or weather for sleepers.

The [households](households.mjs) specify the fiction. The [receipt method](behaviors/bearer/receive.ts)
and [conversation](behaviors/company/reply.nl) handle the Silver Leaf by its properties.
Serein has no private travel or transfer mechanism. A reader can learn from the book,
but copying its words confers no political weight.

## Remaining boundaries

1. **Knowledge has no automatic truth ranking.** A character can compare evidence or
   ask a model to interpret it. A trusted source can still pass on an incorrect claim.
2. **Bulk stores and pay use separate accounting.** Food, grain and gold have numeric balances.
   The pack represents distinct copies. A future generalization would let a market, store or
   person own quantities and use one transfer operation with capacity checks.
3. **The adventure and council are authored.** The player controls one body, Mira opens the
   council at Greykeep, and the lights and bell contest have scenario-specific rules.
   The lantern, council desk and bell are good candidates for object programs if another
   scenario needs different rules.
