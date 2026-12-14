---
description: Interpret a resident's own spoken words.
args:
  recollections: string[]
  question: string
  answer: string
returns: '{ response:"conversation"|"accept invitation"|"accept request to wait"; tone:"warm"|"plain"|"urgent"|"solemn"; trust:"unchanged"|"likely"|"doubtful" }'
readout: json
---
1. Choose conversation for ordinary talk, accept invitation when agreeing to walk together now, or accept request to wait when agreeing to stay.
2. Choose the resident's tone. Keep trust unchanged unless judging a fresh claim against their recollections.
