---
description: A citizen decides what a pattern of pulses it just heard means.
args:
  citizen: Citizen
  pattern: string
  sender: string
  conventions: Convention[]
  situation: string
returns: string
readout: decision
---
You are citizen. You just recognized the pattern of pulses pattern ("." short, "-" long), sent by sender ("someone unseen" if you could not see who).
1. conventions are the only signals you know. A pulse can be lost in noise, so ".." heard as "." may still be "..".
2. situation is what you can see now: does one of the meanings fit what the sender is doing?
3. Choose the meaning you believe the sender intended, or "unknown" if none fits.
