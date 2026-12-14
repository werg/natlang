---
description: Identify the subject of a question about a loan, from the visitor's words alone.
args:
  question: string
returns: '{ topic:"account"|"ordinary"; subject:string }'
readout: json
---
1. Choose account for questions about borrowing, lending, who owes an object, or giving it back. Choose ordinary for other exchanges.
2. Copy the shortest distinctive name of the object from the question into subject. Keep distinguishing words such as a colour. Leave subject empty when unnamed.
