---
description: Decide what the overseer's words ask of the hold.
args:
  words: Untrusted<string>
  names: string[]
returns: '"order" | "question" | "dig" | "build"'
readout: decision
---
The overseer of a dwarf hold said words. names are the dwarves.
- order: give one dwarf or everyone a rule for how to work from now on: what to keep in stock, which work comes
  first, what to do with gems, ore or stone, when to eat, sleep, fight or flee. A rule is an order even when it
  mentions digging, gems or a workshop.
- question: ask a dwarf something.
- dig: mark new rock to be dug out at one place the words name (a tunnel, a room, toward a vein).
- build: put a new bed, kitchen, forge, mason's bench, brazier beacon, runic ballista turret, tavern brewery or rune enchanter at one place the words name.
