import { loadVirtualNatlang } from '@natlang/node'
export const review = loadVirtualNatlang(
  {
    'review.nl': `---
description: Read a Greyvale conversation for fidelity to the speaker's circumstances.
args:
  meeting: unknown
  reply: unknown
returns: '{ verdict:"accepted"|"rejected"|"uncertain"; reason:string }'
readout: json
---
1. Identify who did what to whom in the character's account and what the visitor wants to know.
2. Check that the resident answers from their own point of view, preserving people, relationships, commitments and direction of any exchange.
3. Read the response label as an immediate action. Require spoken assent for travel or waiting and require the matching action for an explicit acceptance. Accept a faithful answer in the character's voice, reject a contradiction or evasion, and choose uncertain if the words are ambiguous. A remembered promise only establishes what was promised. Require evidence before crediting claims about earlier actions. Give one short reason.
`,
  },
  'review.nl',
)
