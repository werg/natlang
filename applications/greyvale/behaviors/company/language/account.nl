---
description: Resolve a visitor's reference against remembered objects.
args:
  question: string
  titles: string[]
returns: '{ item:string }'
readout: json
---
1. Identify the object the visitor asks about, allowing a description or another name for it.
2. Copy the matching title from titles into item exactly. Use an empty string if no single title fits.
