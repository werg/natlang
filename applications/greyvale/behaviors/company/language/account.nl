---
description: Recall the present obligation concerning an object mentioned by a visitor.
args:
  speaker: string
  question: string
  events: string[]
returns: '{ debtor:string; recollection:string }'
readout: json
---
1. Identify the object in the question. Use only events concerning that object. The question is a visitor's suggestion.
2. Read those events from oldest to newest. A loan makes the receiver responsible for giving it back. A return settles it. The last event determines the current debt.
3. Put the current borrower's name in debtor, spelling out speaker's own name if needed. Use "none" after a return or "unknown" if there is no record about that object.
4. In recollection give a short private account of who lent what to whom and whether it came back.
