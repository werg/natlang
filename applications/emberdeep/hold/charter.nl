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
1. request says what this rewrite is for. Do exactly that.
2. Start from habits, dwarf's current habits (empty for a newcomer). Keep the rules that still serve request, orders and trait.
3. orders are the overseer's standing words, oldest first; a later order wins. Each order needs a rule that carries it out.
4. report says how today is going. When it shows hunger, idleness, refused jobs, errors or wounds, add or change the rule that caused it.
5. When problems is not empty, your last habits failed these checks. Fix each one.
6. habits in your answer are the complete new habits: TypeScript statements only, at most twelve lines, with a short comment above each rule. note is what dwarf says about the change, in their own voice, at most ten plain words.
