# natlang TypeScript runtime and compiler

This package builds `@natlang/node`, `@natlang/browser`, and the `natlang` CLI.
It contains the compiler (inline `nl` planning, callable-folder checks,
lowering), the runtime (tasks, the invocation kernel, callables, `iterateOn`),
the interpreter (the model's eval session), and the application utilities
(`EventLoop`, terminal shell, DOM renderer, playground projects). See
[native packages](../NATIVE_PACKAGES.md) and [development setup](../DEV_SETUP.md).
Instruction adaptation APIs, compatibility rules, and recorded validation are
described in [ADAPTATION.md](../docs/ADAPTATION.md).

## Build and test

```sh
cd ts-host
npm ci
npm run build              # Node build, then the browser bundle
npm test                   # build, applications, type checks, tests, conformance
npm run test:browser       # real Chromium smoke (needs a Playwright browser)
npm run test:dashboard-embed   # the dashboard pages mounted into a bare host page (Chromium)
```

Node 22.13 or newer is required. `docs/research/TS_NATIVE_IMPLEMENTATION_STATUS.md` maps
the source modules.

The dashboard (`dashboard/`) is framework-free ES modules: one `pages/<name>.js` per page, each
`mount(el, host) => dispose`, plus `app.js`, the standalone shell `natlang dashboard` serves. A host page can mount the
same pages with its own `DashboardApi` and `RunHost`; see [RUNNING_PROGRAMS.md](../docs/RUNNING_PROGRAMS.md#embedding-the-dashboard-pages).

## Use

Use ordinary local or hosted models for repeatable workflows. Configure an existing
decision model for finite judgments: either the selected driver's supported scorer
or a separate `decisionModel`. Missing or unsupported scoring raises
`decision-model-required`. This example pairs an ordinary executor with an
independently running CPU decision service:

```ts
import { createNatlangRuntime, loadNatlang, openAICompatibleModelTurn } from '@natlang/node';
import { systemOneDecisionScorer } from '@natlang/node/model';
import { handle } from './app.js';                       // compiled with `natlang build`

const cpuScorer = systemOneDecisionScorer({
  endpoint: 'http://127.0.0.1:8082', model: 'cpu-decisions',
});
const runtime = createNatlangRuntime({
  model: openAICompatibleModelTurn({ endpoint, model }),
  decisionModel: { decide: cpuScorer, id: 'cpu-decisions-v1', contextTokens: 8192 },
  services: { wiki },
});
const report = await runtime.run(() => handle(ticket));   // natlang calls inside find this task

const review = loadNatlang('review/review.nl');           // a named function, without a build
await runtime.run(() => review(observations, criterion));
```

The CPU service must expose `/v1/systemone` for an actual decision checkpoint; this
example does not install or start it. Its model alias and context limit must match
the configuration. See [model setup](../NATIVE_PACKAGES.md#a-separate-decision-model).

- `natlang build` / `buildProject` compile a project: they check types and callable folders, plan `nl` calls, generate `foo.d.nl.ts`, and emit JavaScript bound to a runtime. `compileVirtualProject` does the same in memory (browser pages, workers, tests).
- `createNatlangRuntime({ systemPrompt: "App instructions…" })` appends application instructions to the shared runtime prompt. A callback is also supported. Additions retain the ordinary tools and call-specific language guidance.
- `runtime.run(fn, options)` creates a task; `runtime.bind(fn)` carries it into callbacks from uncompiled code.
- A failed call rejects with `NatlangCallError`; traces are delivered to the `trace` sink.
- `defineNatlang(source)` creates a natural-language function from `.nl` text at run time.
- A runtime runs on a `Platform` (`createNatlangRuntime({ platform })`): `@natlang/node` and `@natlang/browser` pass `nodePlatform()` / `browserPlatform()` when you pass none, and nothing is registered process-wide, so runtimes on different platforms coexist in one process. The kernel reads no environment; the Node platform reads `NATLANG_CALL_STORE`, `NATLANG_SPECIALIZATION` and `NATLANG_RETURN_ERROR_TEXT`.
- A host that runs natlang elsewhere supplies a `Realm` (run a function body with named parameters in its global scope) and uses the platform-neutral core: `npm run build:core` writes `dist/core/natlang-core.js` for workerd with `nodejs_compat` (`workerdPlatform({ realm })`; npm packages stay external), and `npm run stage:vibestudio -- --out DIR` stages the core, the llama package, the evaluation APIs and the dashboard modules (`--only core|llama|eval|dashboard`) with a `natlang-pin.json` for vendoring (`--check DIR` verifies a vendored copy against a fresh build of its commit).

### Function-local skills and topic knowledge

Keep reusable procedural knowledge in `SKILL.md` files beside the function that uses them. For `triage.nl`, the
runtime loads `triage/skills/refund-triage/SKILL.md` implicitly. It lists the skill description in the call opening,
then the model can read its instructions with `read_code("skills.refund-triage")`; supporting files such as
`references/checklist.md` are available as `read_code("skills.refund-triage/references/checklist.md")`. Declared
`natlang.scope` values are injected only after they pass type and collision checks.

```text
triage.nl
triage/
  skills/
    refund-triage/
      SKILL.md
      references/checklist.md
```

Each call gets the skill files captured by its bound context. Editing a file on disk does not change a function that
was already loaded. Reload it, or make an immutable context revision and explicitly rebind:

```ts
import { Context, SkillPool, directorySkillSource, loadNatlang, loadSkills, nodeSourceFiles, skillContextFiles } from '@natlang/node';

const triage = loadNatlang('./triage.nl');
const loaded = await loadSkills(directorySkillSource('./knowledge'));
if (loaded.diagnostics.some(item => item.severity === 'error')) throw new Error('invalid skill catalog');
const pool = new SkillPool();
pool.publish(loaded.set);
const selectedTopicSnapshot = pool.snapshot().select(['refund-triage']);
const local = await Context.fromFolder('./triage', nodeSourceFiles('.'));
const revised = local.with(await skillContextFiles(selectedTopicSnapshot));
const triageWithRevision = triage.in(revised);
```

`loadSkills(directorySkillSource(...))` and `SkillPool` provide a versioned catalog when several functions select
from shared topics. Call `pool.snapshot().select(names)` to choose a fixed set, then materialize it with
`skillContextFiles` and bind it through `Context.with`/`fn.in`. Publishing a revised skill creates a new pool revision;
existing calls and contexts keep their old bytes. Skill edits should state reusable procedures and checks, not copy
answers from held-out cases. A new skill revision becomes active only when the host validates and binds it.

## Trust

Eval runs trusted code in the application's process; it is not a sandbox.
Services and live values are passed by reference, and their effects are not
rolled back. Keep operation identities and observations in the application
when retrying external effects.

Browser specifics: [`BROWSER_CLIENT.md`](BROWSER_CLIENT.md) and
[`FRONTEND_APPLICATIONS.md`](FRONTEND_APPLICATIONS.md). Terminal applications:
[`TERMINAL_APPLICATIONS.md`](TERMINAL_APPLICATIONS.md).

### Native program improvement

`improveProgram` runs an editable natlang directory-reducer program over complete
source. Its root composes baseline measurement, one experiment and incumbent
selection. `folder.iterateOn` checkpoints immutable source and portable state
together; a decreasing work measure and an independent semantic progress judge
provide finite iteration without instruction-entry gas.

Packaged cases in `examples/program-improvement` exercise implementation, repair
and simplification with independently supplied expected results:

```sh
natlang improve examples/program-improvement/repair.json --out repair-run --model MODEL --server http://127.0.0.1:8081
natlang improve inspect repair-run
natlang improve export repair-run --out selected-source.json
```

`resume` and `step` retain recorded source/model/allocation identities. `adopt
RUN --into PROJECT` installs a completed independently checked result against its
recorded base; `recover RECORD` and `rollback RECORD` support interrupted
installation and restoration. The selected result contains all runnable source
files, validation evidence and a disposition; returning source does not install
it in the original folder.

Editing helpers cannot evaluate their proposals. The caller owns evaluation,
acceptance and selection; accepting a population parent's child does not make
it the incumbent. Locked test confirmation is available only at the top and
cannot be repeated with a revised candidate. Unknown transformation obligations
remain unverified, and a requested change requires changed source.

## Experimental native-state research

Neuralese model training and native-state guidance remain research work. The APIs
below require compatible experimental checkpoints and backends; their presence
does not establish model accuracy, calibration, or readiness. Ordinary skill
files use text descriptions and instructions. See [checkpoint tooling and
evidence](../docs/NATIVE_MODELS.md) and the [research specification](../spec/ext/neuralese.md).

### Program guidance

Pass the memetic export's `natlang.memetic-program-guidance/1` object as `nativeProgramGuidance` in runtime or task
options together with the matching program descriptor. Its `program_id` must equal the descriptor's ID; only that
program's calls receive the state. `nativeProgramGuidance(binding)` also validates and projects it for direct
`NativeToolAgent` use. When the exact
stored state is available, the runtime binds its ID into the actual system prompt. When the current student's checkpoint
differs, it refreshes the server identity, writes the original guidance through that student's native producer port and verifies checkpoint, tokenizer,
embedding and architecture identity. A missing writer or identity mismatch fails the call without a text, projection or
adapter fallback.

### Soft skill discovery metadata

For research integrations, skill `description` and optional `summary` accept a
canonical `Neuralese<string>` reference (also dialect-qualified). Names, file
paths, revisions and helper interfaces stay crisp. For example, skill frontmatter
or `.nz` skill metadata can contain:

```json
{
  "name": "evidence-review",
  "description": {
    "$neuralese": { "type": "Neuralese<string>", "id": "nzs1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" }
  }
}
```

The ID above illustrates the reference shape; use the ID of a real native state.
The state must be available in the runtime's native artifact store and persisted with
the skill asset. The discovery opening carries it as Neuralese content, rather
than converting it to a text gloss. A text-only backend fails explicitly.
`.nz` skills still require a host metadata loader; complete `.nz` skill context
binding/body loading is a separate pending integration. Markdown skills with
soft discovery references already use the normal context binding path.
