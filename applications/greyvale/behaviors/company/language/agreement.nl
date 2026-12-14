---
description: Identify the agreement made aloud.
args:
  question: string
  answer: string
  custom: string
returns: '{ agreement:"conversation"|"accept invitation"|"accept request to wait" }'
readout: json
---
1. Read the visitor's question and the resident's spoken answer. Questions about past events and ordinary exchanges are conversation.
2. Choose accept invitation only when the visitor asks for company and the resident agrees to travel together now.
3. Choose accept request to wait only when the visitor asks the resident to stay and the resident agrees to wait. Otherwise choose conversation.
