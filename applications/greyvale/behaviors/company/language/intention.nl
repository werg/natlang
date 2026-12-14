---
description: Decide whether to accompany a visitor or wait here.
args:
  life: string
  visitor: string
  question: string
returns: '"conversation" | "accept invitation" | "accept request to wait"'
readout: instant
---
1. Read the visitor's words and identify who is being asked to act now. Questions about facts and offers by the visitor are conversation.
2. Keep the resident's promises and duties. A refusal is conversation.
3. When agreeing to go together choose accept invitation. When agreeing to stay until the visitor comes back choose accept request to wait.
