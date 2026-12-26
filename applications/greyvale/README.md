# Greyvale · The River Compact

A single-player, live NatLang campaign in a fictional alpine valley in 1372. You command Greykeep.
Mira Vale is your lieutenant. Marshal Vey of Redhaven wants the same bridge. Everyone in the
valley lives by their own TypeScript + NatLang program and thinks for themselves via the
**Tinker API**: the fast Tinker tier (`:18710`, with real `/v1/natlang/score` logprob decision
scoring) for villagers and soldiers, and the architect Tinker tier (`:18711`) for Mira, Marshal
Vey, Serein, the Animus and charter authoring.

![The commander and Mira at Greykeep](adventure.jpg)

## The price of a loaf

Crown Bridge decides who can afford to eat. Every hour ends with a contest at its bell. Six bells
win the right to set the bread toll; otherwise whoever leads after sixteen hours wins, and a tie
leaves the river under truce. Soldiers stand at the bell for their household. Villagers stand for
whichever household has earned it: who gave them bread, who kept a loan and who broke one. They
only change their minds when they witness something new.

## First steps

Open [Greyvale](http://127.0.0.1:4173). The quest panel walks you through the first five steps.

- **Walk** by tapping the ground, using WASD, the arrows or the touch pad. Drag to turn the camera and scroll to zoom.
- **Mind Lens Showcase** (1-click banner & welcome CTA) immediately turns on **Mind Lens**, illuminates 3D aerial trust, rivalry, gossip, code-lineage, and tribunal arcs across the alpine valley, sparks a live Valley Incident, focuses the camera on Mira Vale, and streams her verified epistemic TypeScript rewrite live on Tinker.
- **V** toggles **Mind Lens**, illuminating diegetic floating ribbons above every visible character with their goal, allegiance leaning, code-lineage badges, conflict indicators, and Tinker decision confidence %. Click any resident anywhere—in the valley, **Live Code (`K`)**, **Rumor Web (`C`)**, or **Code-Lineage Tree**—to smoothly focus the 3D camera toward them and inspect their syntax-highlighted TypeScript, `ctx.epistemic.*` / `ctx.contracts.*` state, scored probability bars, Bayesian witness credibility, yard rehearsals, and live Tinker Architect diffs.
- **E** takes the first offered action or stops a walk. **Tab** opens the journal, **M** the field map.
- **Soundscape (`♪`)** toggles procedural alpine wind, proximity river murmur, Crown Bridge bell tolls, lantern-kindle chimes, and council seal rustle.
- **Speak** to the room or to one person. Others nearby can overhear.
- **The Animus** in your lantern is a scribe bound in glass. Tell it privately what to do and it
  moves your body for you: *Walk to the first light, kindle it, then whisper to Mira that the
  valley is awakening.* Moving or pressing Escape interrupts it.
- **Mira** answers in council when she is beside you at Greykeep. She gives advice, carries your
  orders, recruits and trains people, and founds workshops. Nothing she drafts happens until you
  seal it.
- **Suggestions** above the input are the Animus's own ideas for what to try next. Click one to
  fill it in and click again to send.

Time runs continuously while the clock runs. A day has four hours (dawn, noon, dusk and night) of
22 seconds each; when an hour ends the bell at Crown Bridge is contested and everyone on duty eats.
Nobody waits for anyone: each person runs their own program and keeps going while they think.
People who are thinking show a small cloud. Fresh words float above the
speaker. Press **Why?** beside a person to see what they weighed and how sure they were.

## Leave the road

![A book at the Listening Arch](listening-arch.jpg)

Open **M** and choose a violet diamond. The three wayside libraries each start with
one book. The Listening Arch teaches a reader to distinguish firsthand accounts from
hearsay. Hearth of Gold teaches them to answer a gift of bread. A reader of the Ink
Well's volume can decide when to write an account of a place they enter.

Try telling the Animus *Walk to the Listening Arch and take the book if there is one.*
It can look again when you arrive. Open your journal to read what you found, lend the
volume to a traveller or leave it under another arch. The next reader decides whether
to learn the lesson.

Tap open country on the field map to preview a walk, then follow the lantern trail.
Use **Mark here** outdoors to name your location. Your map is private. Anything
you leave on the ground is available to other people within two metres. You might
return to an empty clearing.

## A promise at the Elms

![Serein at the Elms](elms.jpg)

Ask Pella the baker what she paid last winter. At Amber Mill compare Orsa's story with Tam's.
The lantern stones at Greykeep, the Elms and Amber Mill remember fragments of the winter toll;
kindle all three and the lantern can fold the road home. Speak to Serein about what you would do
when both banks are hungry.

The Silver Leaf is a book. Its bearer adds twelve to their household at the bell. Anyone can carry
it. You can ask Serein in person, or write a letter and send someone else. The bearer can decline,
Serein can refuse, and you can win without ever speaking to her.

## Letters, books and loans

Press **M**, select a place, write a request and hand the letter to someone nearby. If they agree,
they walk there and bring back a dated report. A later visitor can bring newer news.

Books teach. A field guide adds knowledge; a living script teaches a routine and a rule for its
decisions. Ask the Animus to bind one: *Bind a living script called Wayfarer. Walk a circuit
between Greykeep and the Elms and decide from the weather whether to repeat it.* Give it to a
reader; they decide whether to learn it. There is one physical copy of every book.

Offer a book on a four-hour loan to someone beside you. Witnesses remember whether it came home
on time, and villagers remember it at the bell. At the parade yard, the School of the Lantern lets
a reader try a lesson on an imagined scene before taking it.

![The field map and a request for news](field-map.jpg)

## Council at Greykeep

![A conversation with Mira](counsel.jpg)

Stand beside Mira at Greykeep and choose **Counsel with Mira**. Try this.

> Recruit Elin under Captain Alden. Write her own loop. Carry reports from the bridge, share spare
> bread with hungry friends and ask for a second opinion only when she hears a doubtful rumor.

Read the charter, rehearse it at the parade yard, and seal it to pay for training until the hour ends.
Orders reach only people who can hear them; if someone has left, send a messenger.

## Epistemic observatory, viral Living Scripts & Oath-Tribunals

Greyvale pairs an atmospheric 3D alpine valley (dynamic Dawn/Noon/Dusk/Night sky dome, shimmering river, swaying pines, fireflies, autumn leaves, cyan Animus glow, and Crown Bridge shockwave rings) with a live multi-agent epistemic simulation:

- **Continuous Live Code-Writing (`K`)**: Residents watch private memories, contradictory rumors, and overdue compacts, synthesize epistemic TypeScript via Tinker, verify it through compile + isolated yard rehearsal, and hot-swap their live sandboxed actors—displayed with syntax-highlighted diffs.
- **Viral Living Scripts & Code Lineage**: Verified routines can be bound into physical Living Books (`ctx.epistemic.publishEdition`) and spread across neighbors gated by Bayesian witness credibility, forming multi-generation lineage trees visualized as cyan 3D arcs.
- **Rumor Web, Marshal Vey & Crown Bridge Oath-Tribunals (`C`)**: Emergent Valley Incidents and Marshal Vey’s credibility-laundering disinformation campaigns mutate down the valley roads. When a major contradiction or broken compact reaches two witnesses—or when convened directly—a public Crown Bridge Oath-Tribunal cross-examines evidence, updates witness credibility posteriors, and swings villager bell allegiance.

## Running it

Run `npm ci`, then `npm start` in this directory (default port `4173`). Both tiers default to the
**Tinker API** (`tinkerFastTier` on `127.0.0.1:18710` with real logprob decision scoring and
`tinkerArchitectTier` on `127.0.0.1:18711`, falling back cleanly to the direct Tinker OpenAI API
via `TINKER_API_KEY` or `~/tinker`).

- Offline / deterministic mode: set `GREYVALE_MODEL=off` (or `NATLANG_GAME_MODEL=off`).
- Legacy backend opt-in: set `GREYVALE_BACKEND=local` for local GGUF or `GREYVALE_BACKEND=codex` for Codex CLI.
- Live observability & simulation APIs: `GET /api/health`, `GET /api/field`, `GET /api/telemetry`, `GET /api/rumors`, `GET /api/coding-stream`, `GET /api/mind/:id`, `POST /api/mind/:id/evolve`, `POST /api/mind/:id/publish-book`, `POST /api/coding-stream/trigger`, `POST /api/incident/trigger`, `POST /api/vey/counter`, and `POST /api/tribunal/convene`.

See [DEVELOPING.md](DEVELOPING.md) for setup, the program design and the developer workshop. Mira's
portrait was generated for Greyvale. Three.js, fonts and icons are served locally from `node_modules`
with zero external CDN dependencies.
