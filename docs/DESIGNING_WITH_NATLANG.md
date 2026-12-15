# From a request to a working example

A library user says “When I return a book, stop sending me reminders.”
That one sentence already gives us a test. Hand a book to a friend to carry back.
Does the reminder stop when the friend takes it, or when the library checks it in?
The answer determines which event matters and whose record changes.

## For the person requesting a change

Give the author one example that should work, a nearby example with a different outcome,
and anything the program must keep private. Run `natlang guide user` to read the questions
offline. To have your configured model help, save a brief and use it with any guide.

```sh
echo '{"goal":"Stop reminders when the library checks in my book","evidence":["A friend can return it for me"]}' > brief.json
natlang guide user --inputs brief.json --json
natlang guide author --inputs brief.json --json
```

With `--inputs`, the selected model receives your goal and optional evidence. Supply only
information you can share with that provider. The output is a proposal. Reading a guide
without a file needs no model. No guide edits the project.

## For the author or coding agent

1. **Find a reusable operation.** Record checkout, handover and check-in. The borrower,
   current holder and person at the desk may all differ. A friend needs no special role.
2. **Write a narrow view.** The library can inspect its register. A visitor can report
   what they saw. The program can accept uncertainty when a visitor lacks evidence.
3. **Choose who makes each decision.** A typed natural-language function can interpret
   a request, call a lookup and choose whether a follow-up is necessary. A callable
   folder gives it those operations. TypeScript verifies access and the loan version,
   commits one check-in and cancels pending reminders. A scheduler reads that same state.
4. **Save an example for each boundary.** A polite paraphrase preserves intent. Changing
   a checkout to a check-in changes the reminder. Change the bearer alone and it should
   still go to the borrower. Confirm the recipient at the point of delivery.
5. Run `natlang check --json`, `natlang test`, and inspect failing calls with
   `natlang traces list` and `natlang traces show CALL_ID`. Lock in corrections with
   `natlang traces fix CALL_ID --expected JSON`. A valid result type alone cannot tell you
   whether the right person received the message.
6. Supervise and compile as examples accumulate ([supervising guide](SUPERVISING_PROGRAMS.md)):
   run `natlang profile .` for latency, token, failure, silent-failure, and artifact metrics;
   `natlang diagnose . [--teacher PROFILE]` to probe local stability and isolate culprit functions;
   `natlang kb add|list|rollback|graduate` to test scoped contrastive lessons and graduate proven ones
   to `<fn>/skills/<name>/SKILL.md`; `natlang compile decisions|crisp .` to persist auto-loaded
   calibrated decisions and 0-FP TypeScript fast paths; and `natlang supervise .` to run the
   in-NatLang Supervisor Workbench directly on the project directory.

### Authoring and improving NatLang codebases from inside NatLang

NatLang agents can also build, refactor, and supervise NatLang codebases directly inside the runtime:

- **Transactional folder edits:** A `kind: directory-reducer` function receives `list_files`,
  `search_files`, `read_file`, `write_file`, `edit_file`, `delete_file`, and `diff_files` over a
  copy-on-write `Folder`. Pair it with `proposeAndVerify` or `branchAndSelect` (from `@natlang/node/std`)
  so unverified edits never land.
- **In-NatLang Supervisor Workbench (`runLiveSupervisorOnApp` / `natlang supervise`):** Binds the
  shipped `natlang-authoring`, `natlang-integration`, and `natlang-adaptation` skills on demand via
  `read_code("skills.<name>")` alongside ergonomic workbench verbs: `inspectProject()` (functions,
  signatures, idiom warnings, compiled artifacts), `scaffoldFunction(...)`, `checkProject()`,
  `runDevSuite(...)` (`dev_fit`/`dev_canary`), `inspectTrace(...)` (including causal swaps),
  `kb.curateWithCanaryGuard(...)` + `kb.graduate(...)`, and one-call `compile.compileDecisionFromRun(...)`
  / `compile.promoteCrispFromRun(...)` with automatic rollback on regression.

## For the developer investigating a failure

Try this in a Node module with `@natlang/node` installed. It exercises exact behavior
without a model. Replace the callback to replay with the real async entry when ready.

```js
import { defineRehearsal } from '@natlang/node/optimize'

const lab = defineRehearsal({
  identity: 'library/v1',
  families: [{
    group: 'first checkout', split: 'train',
    snapshot: { borrower: 'Ada', holder: 'Ada', returned: false, privateNote: 'gift' },
    axes: {
      custody: { friend: s => { s.holder = 'Jo' } },
      time: { checkedIn: s => { s.returned = true } },
    },
  }],
  observe: ({ borrower, holder, returned }) => ({ borrower, holder, returned }),
  expected: s => s.returned ? null : s.borrower,
  target: expected => expected,
  project: result => result.outcome.value,
})

const combined = lab.preview().find(row => row.changes.length === 2)
const attempts = await lab.replay(combined.id,
  async view => view.returned ? null : view.holder, recipient => recipient)
console.table(attempts)
```

The combined example passes. Its simpler case with a friend and an outstanding loan fails.
The reminder went to Jo. Repair the lookup and preserve the check-in behavior.

Every axis includes the original state. Choices on one axis are alternatives. Independent axes
combine in declaration order. Use pure, synchronous changes on cloneable data. Keep time and
random choices in the snapshot. Use `legal(state)` to exclude impossible combinations.
The product of the choice counts can grow quickly. Start with changes that might interact.
Only the view reaches the runner. Labels and observations must be finite JSON.
Replay compares the projected result. The full suite can check additional effects and gates.

## From one example to an adaptation campaign

Add independent validation and test families. Bind `lab.cases` and `teaching.oracle: lab.oracle`
to a [Natlang evaluation suite](ADAPTATION.md). Wire `perturb: lab.perturb` and
`project: lab.project` into `adapt(prepared, options)`. Use the same entry in play and evaluation.
Base cases enter training immediately. Variations enter through the local probe and independent
curriculum checks. Held variations stay on their family's split.

```js
const probe = await campaign.probe()
const report = lab.report(probe)
console.table(report.byChange)
console.table(report.minimal)
const advice = await campaign.advise(lab)
```

The last call spends strategist budget and sends the report including group and change names.
Use safe names. The default review excludes raw dialogue. If a failed gate leaves several explanations open,
choose the minimum shareable evidence during probing. For fictional cases you can include the
expected and observed recipients without exposing the underlying messages.

```js
await campaign.probe({
  describeFailure: (c, reply) => ({ expected: c.expected, recipient: reply?.recipient ?? null })
})
await campaign.advise(lab)
```

These excerpts appear in the local probe result and go to the strategist on explicit review.
Return undefined to omit a case. Use finite JSON and keep personal information out of the excerpts.
Alternatively give `natlang guide developer`
a brief with selected development evidence. A minimal failure has no smaller *observed failing*
subset in its family. Check skipped and unavailable cases before drawing conclusions. A baseline
passes at full quality with every gate satisfied. Variants check the target and all gates.
Repeated stochastic calls can disagree. A passing training example establishes no transfer.

Use `campaign.diagnose()` to compare teacher and student on training inputs. If both failed,
inspect observations and the independent scoring rule before teaching. Use
`campaign.exercises()` and `campaign.curriculum(indices)` to admit complementary examples.
Reserve whole new families for one confirmation after selection. Report outcomes and cost.
See [Greyvale's workshop](../applications/greyvale/README.md#rehearsing-local-dialogue)
for a working application with physical objects, private memories and a local model.

The [three guides](../applications/program-improver/guides) are typed Natlang functions.
In an active Natlang runtime use `guide('author').advise({goal, evidence})` from
`@natlang/node/optimize`. The CLI, starter files and model use the same instructions.

### A problem to try

Imagine a visitor asks about a cask. The only loan the listener remembers concerns a cart. Run the same question with a cask, two casks and an empty ledger. A good answer identifies the first, asks which one in the second and admits ignorance in the third. Reverse lender and borrower while keeping the words fixed. Now have a third person carry the cask back while the borrower is away. What can each person say with confidence?

[Greyvale's workshop](../applications/greyvale/README.md) runs this kind of investigation through real transfers and personal memories. Use [the investigation procedure](ADAPTATION.md#find-the-decision-that-changes-the-outcome) to bind references, replay a single decision, audit the words independently and compare alternative programs. Preserve a correct refusal or request for clarification in the scoring contract.
