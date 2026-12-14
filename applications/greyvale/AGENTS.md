# Greyvale

Follow the repository AGENTS.md. Use natlang check --json here for the typed templates.
Run node --test test.mjs for the mechanics and NatLang driver contract. For live play use
node server.mjs with the authenticated Codex harness. Keep every semantic decision in NatLang.
Preserve private observations and all-or-nothing actions: each action a program takes is applied whole or refused with a reason. See DECOMPOSITION.md.

For each new capability, run `natlang guide author` and identify a reusable operation and the
private evidence available at the time. Reuse the production transition on a fictional snapshot.
Add one family to voice-lessons.mjs for a recurring speech decision. Keep all siblings in one split.
Start with `node adapt-voice.mjs --preview`. Use `--probe` for local discovery, `--replay ID` to
see the full reply for a minimal failure and `--review` for a budgeted developer guide review.
Check the actual effect separately in test.mjs. Keep final cases sealed during development.

Use the [workshop](README.md#the-developer-workshop) for speech changes. Start with `node workshop.mjs world`
and `node workshop.mjs inventory`. Pair the direct and proposed editions. Inspect a failure and
a nearby passing control, replay the decision, and check the words independently. Keep player
books and school readings in the campaign. Do not copy them into the developer notebook.
Record source group counts, failed calls, model identity, local and frontier usage, and what
the checks leave unmeasured. Only an explicit confirmation campaign may open the final split.
