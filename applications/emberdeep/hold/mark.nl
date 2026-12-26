---
description: Read where the overseer wants digging or building, relative to a named landmark.
args:
  words: Untrusted<string>
  landmarks: string[]
returns: Place
readout: json
budget: { turnTokens: 400 }
---
The overseer of a dwarf hold said words about digging or building somewhere. North is up, toward the crack; the surface is south.
1. Choose landmark from landmarks: the one the words name or the nearest fit. Use "the great hall" when none is named.
2. Read direction and distance in tiles from that landmark. Use "here" and 0 for the landmark itself, and a distance of about 6 for "near" or "next to".
3. Read the size: a room is about 5 by 4 and a great room about 8 by 6. A tunnel or a single station (bed, brazier, ballista, forge, kitchen, mason, tavern, enchanter, pillar) is 1 by 1.
4. structure is what to build (bed, kitchen, forge, mason, brazier, ballista, tavern, enchanter, pillar), or "none" when the words ask for digging.
