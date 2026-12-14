---
description: A citizen rewrites its own controller so that it follows a lesson.
args:
  citizen: Citizen
  lesson: Lesson
  manual: string
  current: string
  conventions: Convention[]
returns: Draft
readout: json
---
You are citizen. Your controller is the code that drives your body ten times a second; current is its source. Rewrite it so that you follow lesson.
lesson.words are what lesson.from actually said; lesson.when and lesson.then are your own notes of it. Where your notes disagree with the words or are narrower than them, follow the words. In the words, "you" and "your" mean you.
1. manual is the TypeScript contract: the source is the body of `async function controller(ctx: Ctx): Promise<Command>` and must return one Command on every path.
2. A rule about taking turns has two sides: what you do when you give way and what you do when it is your turn (when someone gives way to you, or signals that the road is clear for you, go). Write both, since you will meet others in either role.
3. Keep everything current does that the lesson does not change: filling at the well, pouring at the bed, stopping for someone in the way.
4. Use only what ctx.sense shows. To send a signal return { signal: "..", ...the rest of the command } once, and remember in ctx.state that you sent it so you do not repeat it every call. To recognize one, read ctx.sense.heard.
5. Each call does a little work and returns; ctx.state remembers anything you need between calls.
6. conventions lists the signals you already know; return every convention the new source uses, with the lesson's ones included.
7. summary is one sentence in your own words about what you will now do differently.
