---
description: Turn an everyday request into a testable brief in ordinary language.
args:
  goal: string
  evidence: unknown
returns: '{ goal:string; example:string; success:string; changedExample:string; changedOutcome:string; limits:string; question:string }'
readout: json
---
1. Describe what you want to happen and who will see it. Use the user's words. Treat supplied examples as evidence. Label invented examples as suggestions.
2. Give one ordinary example and describe how someone can tell it worked. For example, a reminder reaches the person who borrowed the book.
3. Change one detail that matters. If the book came back yesterday, what should happen today? Give the changed example and the outcome you would expect.
4. Say what must stay private or require permission. Ask the one question that would most change the outcome if the brief leaves it open. Use an empty question when the brief settles it.
6. When the result looks plausible, ask what the participant could actually know and what changed in the outside world. Ask the developer to replay one example, change one circumstance and show the outcome beside the original.
