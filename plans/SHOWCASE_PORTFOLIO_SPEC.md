# What would you program if you could use ordinary words?

NatLang showcase portfolio · Proposed 13 December 2026

> In this town, owning more than one chair is deeply embarrassing.

A dinner party starts in ten minutes. The baker owns six chairs. **What do you think she'll do?**

That's the opening of the NatLang showcase. Give the visitor a little world, a sentence they can change and a reason to press Play. Let them discover the language when they get curious about how it works.

## The promise

You can sort numbers, filter lists and combine functions. Now try sorting by *how much someone actually built*, selecting *passages that give away the ending*, or deciding *what counts as showing off*. Write the judgment in ordinary language. Give it inputs and a return type. Use it anywhere in a program.

Every showcase should give someone a story they can retell, a thing they can keep and a small piece of real source they can understand. The strongest sign we've succeeded is a visitor reaching for the keyboard because **they already know what they want to try next**.

| Experience | What someone might send a friend | What the programmer sees |
| --- | --- | --- |
| [Little World](#1-little-world) | “I made spare chairs embarrassing. Come see where they ended up.” | Independent decisions interacting through shared state |
| [My Algorithm](#2-my-algorithm) | “Here's my version of the internet. Try it on your reading list.” | Reusable judgments composed into a ranking |
| [Find & Replace for Meaning](#3-find--replace-for-meaning) | “I made a spoiler filter for book reviews.” | Selections that can be combined and transformed |
| [The Archaeology of a Bug](#4-the-archaeology-of-a-bug) | “We've fixed this bug three times. Here's the family tree.” | A semantic query over a history of changes |
| [The Invoice That Adds Up](#5-the-invoice-that-adds-up) | “The totals are right. Would you pay it?” | Where a verified calculation still needs judgment |

The first two lead the launch. The editor and history explorer earn their place as useful tools. The invoice study belongs beside the engineering evidence. Each can ship independently.

## 1. Little World

**Write a custom. Run a town. Fork its history.**

### The first fifteen seconds

| Time | Picture and interaction |
| --- | --- |
| 0–3 s | A cutaway of a tiny street at dusk. Six mismatched chairs around a long table. Guests are on their way. A handwritten invitation says “Dinner at Bea's, 7 pm.” |
| 3–6 s | The visitor presses **Make spare chairs embarrassing**. The town's new custom appears in an editable line above the rooftops. |
| 6–11 s | The clock advances. Follow the first chair that changes hands, or the first guest who sits down if Bea keeps them. Click Bea to see what she chose and which facts she considered. |
| 11–15 s | **Rewind**. Change “owning” to “lending out”. Two versions of dinner play side by side from the same afternoon. |

This is a storyboard for a recorded run. Keep the actual outcome and show elapsed simulation time. A live run can take longer or go differently. A chair that stays put can be a great punchline if Bea thinks hospitality matters more than appearances.

### Build one dinner party

Draw one continuous scene with four homes, a public square and a bakery. Give six residents distinct priorities, a relationship or two and plans for the evening. Bea wants a full table. Her brother wants to impress a neighbor. The carpenter wants his loaned furniture back. Make ownership visible on click. Put a tiny painted mark on each chair so the viewer can follow it across the street.

Start with movement, invitations, sitting, offering a gift, lending, returning, accepting, declining and waiting. A loan changes possession. A gift changes ownership. That distinction gives a single word in the custom real consequences. Keep the first editor focused on social customs the residents can respond to with those actions. Show the available actions when someone asks for a capability the town lacks.

Use three small natural-language functions, each understandable on its own.

| Function | What it receives | What it returns |
| --- | --- | --- |
| Interpret the custom | The custom, a resident's observations and a possible act | Admired, embarrassing, ordinary or unclear, with a relevant observation |
| Choose an act | The resident's goals, relationships, available acts and social judgments | One offered act and a short reason |
| Remember the encounter | A witnessed event and the resident's prior impression | A revised impression tied to the event |

Take a snapshot at each decision point. Residents see only what they could know. Ordinary code enumerates physically possible acts, resolves simultaneous claims in a recorded order and applies valid changes once. A declined gift stays with its owner. A failed decision leaves the resident waiting and appears in the run log. Animate the resulting events independently of model calls.

**The key design constraint is that the simulator contains no special response to the chair custom.** Supply the custom as data. The same machinery must handle “Returning a gift is a grave insult” or “It's rude to arrive empty-handed.” Start with a blank custom as a control.

### Give the visitor the director's chair

- **Follow this object** draws one chair's journey through both histories, including who owned it and who merely borrowed it.
- **Change one word** forks from a saved moment. Preserve the starting state, resident goals and random seed. Replay recorded decisions exactly. Label newly sampled branches, since a seed alone cannot guarantee identical model outputs.
- **View source** opens the actual function behind one choice with its inputs and returned value. Editing the social judgment leaves the rules of ownership intact.
- **Send this dinner** exports a self-contained replay with a starting snapshot, custom and event log. A friend can watch without a model and fork with a configured model.

A good run leaves a question hanging. Did the neighbors end up at a communal table? Did Bea give away five chairs and ask to borrow them back? Would the guests behave differently if only *displaying* spare chairs were embarrassing? These are possibilities for visitors to discover.

### Decide whether it earns the homepage

Show the scene without narration. Ask someone to predict the result, run it and invent a second custom. Record what they tried and where they got stuck. If they watch once and leave, fix the invitation to play. If the histories look identical, inspect the choices and what residents could observe before adding more scenery.

For the engineering check, replay simultaneous gifts, refused loans and interrupted turns. Verify unique ownership, legal locations, consistent possession and exact replay. Try fresh customs written by people outside the build team. Publish dull runs and failed decisions alongside memorable ones. Never score a specific joke as the correct outcome.

## 2. My Algorithm

**Make a feed worth sending to a friend.**

Open on two feeds drawn from the same pile of posts. On the left, the latest news. On the right, a short program called **People quietly building extraordinary things**.

> Prefer a working thing I can see, hear or try.
> Give extra credit for explaining a mistake.
> Let a beautiful failure beat a polished announcement.

Select “explaining a mistake”. A spectacular launch sinks below a post about a homemade telescope that fogged up on its first night. Highlight the sentence that earned the telescope its place. Turn that preference off and watch the pair swap back if it was decisive.

**The product is the recipe.** Give it a name, fork it and run it on a different collection. Ship a small gallery people will want to argue with.

- *The internet before everyone had a personal brand*
- *Things I could build on a rainy Sunday*
- *Strong opinions from people who changed their minds*

### First useful version

Start with a fixed, redistributable collection of posts with source links, dates and enough text to judge them. Include awkward pairs such as a genuinely useful product announcement and an empty personal anecdote. Then accept a local reading-list export with article text. Keep a visitor's reading history and private examples out of shared recipes.

Each preference is a typed function over one post. It returns a grade, a supporting passage or “insufficient evidence”. Check that quoted passages occur in the source. Combine grades with visible weights, a stable tie break and an optional discovery slot. Show the contribution of each preference when two posts swap places. Reuse unchanged judgments when a weight moves. Rejudge affected posts when the meaning changes.

A disagreement opens **What did I miss?** Let the reader turn their answer into a visible rule or save it as a private example. Preview changes on the whole feed and offer undo. Share only the selected instructions and ranking settings as data in a fixed template. A fork cannot run arbitrary imported code.

**Proof of appeal:** Give a second reader the recipe without its original posts. Can they recognize its point of view, make it their own and find something worth opening? For a quality check, ask the original reader to choose between unseen pairs before showing either ranking. Compare against recency and the unedited recipe. Report ties, skipped pairs and disagreements. Taste belongs to that reader.

## 3. Find & Replace for Meaning

**Select the sentences that spoil the ending. Now keep the excitement and lose the spoilers.**

Open a page of fictional book reviews. Drag across a few words to make a familiar text selection. Then type *reveals the ending*. Disjoint passages light up across the page, including a hint in a headline. Toggle **Only in reviews added today**. The selection shrinks. Click **Rewrite selection**.

> “When the lighthouse keeper turns out to be her father, the whole first chapter clicks.”
> → “One late revelation made me go straight back to the first chapter.”

The memorable interaction is seeing a concept behave like a selection. Let people save it and use it with **Find**, **Count**, **Hide** or **Replace**. Include a second preset that finds confident claims supported only by anecdotes.

Build on immutable document versions. A natural-language function selects passage identifiers using surrounding context. Ordinary code intersects, unions and subtracts selections. A separate function proposes replacements for selected spans. Show an editable diff, flag overlaps and reject stale edits. Preserve every untouched byte and make the whole operation undoable.

**First release:** One document, two composable selections, reviewable replacements and an exportable recipe. Test indirect spoilers, quoted speculation and a review that explicitly denies a popular theory. Measure missed spoilers and unnecessary edits against independent reader annotations. Verify exact undo separately. A clean diff alone says nothing about whether the surprise survived.

## 4. The Archaeology of a Bug

**Show me every time we fixed the same bug twice.**

Start with a real, reviewed example from this repository if one can be established. A timeline lights up at two distant points. Open both changes side by side. Different filenames, different vocabulary, the same broken assumption. A third, superficially similar change is crossed out. Click to see why.

Begin with one subsystem and a pinned stretch of public history. Use Git to follow renames, extract changes and connect tests to revisions. Use NatLang to describe the behavior each fix restores and compare candidate pairs. Distinguish a recurrence, a backport, a revert and a merely similar symptom. Require evidence from both revisions and let an uncertain link stay uncertain. Inspect the actual patches before publishing a story.

The visitor can turn the query into a standing check on new commits or export a linked timeline for a design discussion. The source view shows the comparison function beside the two patches it judged.

**First release:** One verified story, a searchable local history and an incremental rerun after one new commit. Test against maintainer-reviewed pairs from separate change families, including lookalikes. Measure how many real recurrences the candidate search missed as well as how many proposed links held up. If the repository yields no convincing example, use another permissioned history and say so.

## 5. The Invoice That Adds Up

**The purchase order says 24 units. The invoice says 24 cases. Both totals balance. Would you pay it?**

Let the visitor decide, then reveal the packing slip and the supplier's unit conventions. Show exactly which facts settle the case and which still need a human. Follow it with the reverse trap, where one case really does fulfill an order for 24 units.

Keep this as a reproducible study in a simulated ledger. Natural-language functions extract terms, propose line matches and point to evidence. Ordinary code checks arithmetic, documented conversions, receipts, duplicates and approval limits. Conflicting or missing support goes to review. Commit each accepted posting once. Keep the correct outcome hidden from the program until scoring.

Compare a simple rules baseline, the authored program and a revised program on the same fresh cases. Include plausible wrong matches that pass arithmetic checks. Report correct unattended postings, incorrect postings, unnecessary reviews, missed duplicates, time and cost per completed case. Show observed counts and uncertainty even when zero errors appear. Separate measured compute from assumptions about reviewer effort.

## What to build first

1. **Make the dinner work in a rough drawing.** Write the [decomposition](../AGENTS.md) in DECOMPOSITION.md before implementation. Build one table, Bea, one neighbor, two chairs, one gift and one loan. Run the same afternoon with no custom, a custom about owning chairs and one about borrowing them. Inspect the decisions. Save and replay the result. This is the first build milestone.
2. **Make it worth replaying.** Expand to the street, add the fork control and test it with visitors who haven't seen the brief. If social choices remain hard to see, lead with My Algorithm while improving the town. Avoid scripting a punchline.
3. **Give people something to keep.** Ship the feed with three recipes, import, comparison and private corrections. Test a recipe handoff between two people using different collections.
4. **Open the hood.** Publish a small runnable example for each lead experience. Follow with the editor and Git explorer, each built around one interaction people can use on their own material.
5. **Publish the evidence.** Release the invoice study and the results for each shipped experience as they become available. Keep each claim next to the version and inputs that support it.

Hold two ideas in reserve. **Fork My Taste** earns a separate app if people start combining recipes to make joint choices, such as furnishing a shared apartment. **The Game You Teach** earns one if visitors keep settling disputed customs by inventing precedents. Both can start as experiments inside the lead experiences.

## How to tell whether this is working

### Watch people use it

For each lead experience, invite five first-time visitors for an initial usability pass. Give them the opening screen without a tutorial. Record what they think they can change, their first self-directed action, whether they try something of their own and what they choose to keep or send. Ask them to describe it to a friend in one sentence. Get consent before retaining any personal material.

Use these sessions to find design problems. Five visits cannot establish demand. After release, look for people returning with their own inputs, forks that get used on new material and replays that lead to another experiment. Keep these separate from page views.

### Let programmers inspect the trick

Every experience has **Play**, **View source** and **Replay**. Start in Play. Source opens the smallest relevant piece of the running program with real inputs and outputs. Replay distinguishes recorded results from fresh inference. No architecture diagram is required to enjoy the first minute.

Follow the [language examples](../README.md#every-prompt-is-a-function) and [program guide](../docs/RUNNING_PROGRAMS.md). Use ordinary supported models. Keep optional research engines out of the installation path. Treat imported content as untrusted data. Make it clear when a hosted model would receive private inputs. Scripted responses are useful for interface tests and must be labeled in demonstrations.

### Make improvement visible and falsifiable

Start with the feed. Keep three changes distinct.

- **A person edits a preference.** Show which rankings changed and let them undo it. This demonstrates control.
- **The program improves from examples.** Use the [adaptation workflow](../docs/ADAPTATION.md) to propose and validate revised instructions. Compare with the original on unseen material. Retain the previous version for rollback.
- **A developer or coding agent improves the program.** For example, split “has built something” from “explains a mistake” when one judgment obscures the other. Show the actual source change and replay the failures that motivated it. Confirm on separate cases.

Keep related inputs together when separating development, optimization and final confirmation. Freeze the scoring method, model roles, sampling settings and resource allowance for comparisons. Record source revision and local changes, model and tokenizer identities, configuration and artifact hashes. Publish denominators, failures, uncertainty, latency and cost where relevant. Report improvements only when measured.

The launch page ends with an invitation drawn from the first scene.

**What would be embarrassing in your town?**
