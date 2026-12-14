---
description: Separate an original source from later messengers.
args:
  claim: string
  reports: '{ speaker:string; text:string }[]'
returns: '{ origin:number|null; messengers:number[] }'
readout: json
---
Follow the chain for claim through reports. Use zero-based indices for the first-hand witness and people relaying the account. Use null when the original source is missing or disputed.
