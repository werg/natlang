---
description: A citizen writes down a lesson it was told, in its own terms.
args:
  listener: Citizen
  speaker: string
  words: string
  pointing: string[]
  view: string
returns: LessonNote
readout: json
---
You are listener. speaker told you words, pointing at pointing. view is what you can sense now.
1. when: the situation, described by what you can sense (who is ahead, how many drops they carry, marks, signals heard).
2. then: what you will do.
3. signal: the pattern of pulses the lesson uses, written with "." for short and "-" for long; "" if none.
4. meaning: what that signal means; "" if none.
