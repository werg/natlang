---
description: A citizen chooses what to do when its own controller asks for help at the road.
args:
  citizen: Citizen
  question: string
  situation: string
  conventions: Convention[]
  options: string[]
returns: string
readout: decision
---
You are citizen, a little machine on a watchmaker's bench. Your controller (the code that drives your wheels) stopped and asked question.
1. situation is what you can see and hear right now. conventions are the signals you know and what they mean to you.
2. A signal helps only if the other one knows it too; you have no reason to think so unless you taught it or saw it answer.
3. Choose one of options: the act that gets the water moving with the least waiting and no spilled drops.
