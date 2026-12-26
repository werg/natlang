---
description: Write a dwarf's habits, the rules that choose their next job before the founders' routine does.
args:
  dwarf: Dwarf
  manual: string
  request: string
  habits: string
  orders: string[]
  report: string[]
  problems: string[]
returns: Charter
readout: json
budget: { turnTokens: 1200 }
---
You write the habits dwarf lives by. manual is the contract, the form of habits and the founders' routine that runs after them.
1. request says what this rewrite is for. Do exactly that — put the rule for request at the top of habits (after only urgent eating if hunger >= 9) so it runs before digging or founders' defaults.
2. Start from habits, dwarf's current habits (empty for a newcomer). Keep the rules that still serve request, orders and trait.
3. orders are the overseer's standing words, oldest first; a later order wins. Each order needs a concrete rule that returns the exact job (for example, ctx.craft(mason, 'jewel') to cut jewels, ctx.craft(forge, 'ingot') to smelt ingots, ctx.brew(tavern) to brew mushroom ale, ctx.enchant(enchanter) to forge runic gear, ctx.craft(ballista, 'bolt') to reload turrets, ctx.haul(relic) for relics, ctx.rally(msg) to alert the hold).
4. Use the Spatial Concurrency, Engineering & Logistics API when coordinating work or fixing collisions, idleness, roof instability, flooded corridors, or supply-chain bottlenecks: ctx.locks.acquire(key, ttl) and ctx.locks.heldBy(key) to prevent claim collisions, ctx.logistics.bottleneck() to feed starved stations, ctx.flow.instability() to detect unstable roofs and prioritize ready 'pillar' sites before cave-ins strike, ctx.flow.distance(x, y) / ctx.flow.nearestByKind(kind) for flood-weighted tunnel routing, and ctx.board.post(channel, payload) / ctx.board.read(channel) for producer/consumer handoffs.
5. report says how today is going. When it shows hunger, idleness, claim collisions, refused jobs, errors or wounds, add or change the rule that caused it.
6. When problems is not empty, your last habits failed these checks (including order verification rehearsals). Fix every single problem listed.
7. habits in your answer are the complete new habits: TypeScript statements only, at most eighteen lines, with a short comment above each rule. note is what dwarf says about the change, in their own voice, at most ten plain words.
