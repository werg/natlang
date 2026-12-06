# Refinement and trust types: Is<T, P> and Untrusted<T>

Extension version **0.5-draft**, extending the [core specification](../SPEC.md) (0.5-draft). An extension is optional: a program or host that does not use it is unaffected.

**Scope.** Natural-language refinement types (`Is<T, P>`, `refine`, `assume`, the `refinements` settings and the judge) and the `Untrusted<T>` data-versus-instruction marking, including the `untrusted-instruction` compile check.

## Is<T, P> refinement types

`Is<T, "predicate">` is `T` plus a natural-language predicate that its values satisfy:
`type Reply = Is<string, "a reply to the customer that is polite and does not blame them">`. `T` is any natlang
type; `P` is one nonempty string literal that describes the wanted values positively (a conjunction is one
sentence). `Is<Is<T, "a">, "b">` means both. Whitespace in `P` is normalized. An empty or non-literal `P` is
`refinement-predicate-invalid`, reported when the type is read.

Structure is unchanged: a value is checked against `T` as before, and a refined value is a `T` everywhere. The
predicate is an obligation checked where a value enters a refined slot:

- the return of an `nl` call or a `.nl` function, after the structural check (a failure goes back to the executing
  model as a tool error on `return_result` or its reply, and the model repairs it within the repair budget:
  `maxFailureRepairs`, else `refinements.repairs`, default 3; past it the call fails with the refinement's code);
- an argument into a refined parameter, checked at the caller (a failure throws and the callee does not start);
- a service result whose type is declared in `refinements.services`;
- `refine(value, predicate, { context })`, which checks and returns an `Is<T, P>` (`context` names the values a
  relational predicate refers to; the judge sees them beside the value, untrusted text fenced, and the verdict is
  cached with them; a `.nl` function states such properties of its result as `ensures:`
  [postconditions](../SPEC.md#postconditions)), and `assume(value, predicate)`, which
  returns one without checking and records the assumption in the trace.

Records, arrays and dictionaries check each refined position; the checks of one value are issued together.

Fit: `Is<B, P>` fits `T` when `B` fits `T`; `T` fits `Is<B, P>` when `T` fits `B`, with the check as the
obligation of that site; `Is<B, P>` fits `Is<B', P'>` without a check when `B` fits `B'` and the predicates
are equal after whitespace normalization (for nested types, every predicate of the target is present).

**The check.** The judge is one `readout: decision` scoring pass on the call's model (or `refinements.judge`):
the value is shown as data, the predicate as the question, and P(true) is read from the scores of `true` and
`false`. A versioned structured verdict key binds the complete value, named context, visible Untrusted fences,
normalized predicate, judge system and declared model identity/revision/configuration. Equal evidence may be reused;
changed inputs, provenance, judge instructions or model revision require a fresh verdict. The value passes at P(true) at or above `threshold` (default 0.5). Inside an optional
uncertainty `band` the `policy` applies: `accept`, `reject` (fail with `refinement-undecided`), or `escalate`
to the model named by `escalate`. A generic executor uses its configured `decisionModel` for scored judgments.
If the selected judge cannot score, the call fails with `decision-model-required`; configure a scoring model or a
crisp checker. Generated booleans never replace decision probabilities. A result eval returns or finishes, and a refined local, are
judged before they are kept, so a failure is repaired like any rejected eval. `refine<Is<T, "p">>(value)` and
`assume<R>(value)` read the predicate from the type.

**Complete judge inputs.** A model-judged refinement accepts plain data by value: null, booleans, strings, finite
numbers (including an explicit `-0`), dense ordinary arrays, and plain records with ordinary or null prototypes.
Genuine plain records from another JavaScript realm are supported. Records normalize to their sorted data fields;
this preserves the data, not arbitrary object, alias or prototype identity. Strings and context names are quoted,
so the string `"null"` differs from null and a name containing newlines cannot create another context boundary.
There is no display-length truncation. Structural depth and node limits fail explicitly.

Undefined, nonfinite numbers, functions, symbols, sparse or extended arrays, accessor/hidden/symbolic fields,
custom prototypes, cycles, and image/native payload handles cannot be judged as complete plain data. They raise
`refinement-input-unrepresentable` before verdict-cache access or model work. Pass all needed evidence as a plain-data
view, or use an exact crisp predicate for native values. Crisp-only checks retain their native-value behavior;
`nl` and `shadow` checks follow this input policy. The ordinary `canonicalValue` utility and unrelated equality
policies are unchanged. Absent optional typed slots keep the existing obligation-collection rules; this policy
applies to values that are actually submitted for judgment, including explicit `refine(undefined, ...)`.

Before an asynchronous cache or judge operation, the runtime snapshots the value, context and visible provenance.
Custom judges receive deeply frozen snapshots. Both direct `decisionJudge` and `callJudge` entry points use the
same boundary; caller-supplied context previews cannot replace the actual context data. Keep the original value,
context and provenance unchanged until the check finishes. A changed binding detected after an await raises
`refinement-input-changed`; retry with stable data. Typed boundaries also re-read the original root's refined
positions before returning, rejecting replaced leaves/ancestors or a changed inventory of refined slots without
serializing unrelated native fields. `refine` returns the original value when its data is unchanged,
and does not make the returned object immutable. New verdicts and evaluation/optimization/source reuse identities
include `plain-data-refinement/v1`; historical records remain readable but cannot bypass this policy.

**Errors.** `refinement-unsatisfied`: the predicate was judged false. `refinement-undecided`: the probability fell
inside the band under the `reject` policy, or no judge was available. `refinement-predicate-invalid`: `P` is empty
or not a string literal. Each message is one sentence that names the predicate and the fix. A call that ends on a
refinement rejects with `RefinementCallError` (a `NatlangCallError` with `code`); a rejected argument, service
result or `refine` throws `RefinementError`.

**Settings** (`natlang.json`, `refinements`): `threshold`, `band: { low, high }`, `policy`, `mode`, `judge`,
`escalate`, `repairs`, `predicates` (the same fields per normalized predicate) and `services`
(`"service.method": "Is<string, \"…\">"`). `mode` is `crisp` (default: a crisp checker that returns a boolean
decides, `undefined` defers to the judge), `nl` (judge only), or `shadow` (the judge decides; every crisp/judge
disagreement is traced as `refinement_shadow`). Crisp checkers come from the runtime option
`refinements.crisp` the `refinements` table exported by `native/types.ts`, or a `refinements.ts` module of the program that exports `refinements` (loaded by the launcher), keyed by the normalized predicate. With a call store, verdicts are kept in its `refinement_verdicts` table.

**Trace.** Every check is a `refinement_check` event: path, predicate, value, outcome, probability, judge and where
the verdict came from (`crisp`, `judge`, `cache`, `escalation`). `refinement_assumed` records an `assume`.

## Untrusted<T>

`Untrusted<T>` is `T` that came from outside the program: a file, an HTTP body, user text, a tool or service result.
It is structurally `T`; what it adds is how a model sees it and where it may go.

- **Entry.** A service method whose result type is declared in `refinements.services` as `Untrusted<...>` (or a type
  containing it, such as `{ evidence: { message: Untrusted<string> }[] }`), a parameter or captured variable typed
  `Untrusted<...>`, and `untrusted(value, source)` (exported by the runtime module; it returns the value typed
  `Untrusted<T>`). Only the strings at `Untrusted` positions are marked, so a record keeps its trusted fields as
  ordinary literals.
- **Rendering.** The one value renderer (arguments, scope, eval results, staged results) shows a marked string as a
  fenced data block with an info line naming the source, never as a bare literal and never inside instruction text:
  a line "```untrusted data from index.search", the text verbatim, and a closing fence. The fence is three backticks,
  or one more than the longest run of backticks in the text, so no text can close it. A long text is cut at the
  usual budget with the usual cut-off note in a tool-capable preview. Sealed finite inputs remain complete under
  the [finite-readout rules](../SPEC.md). Direct refinement judgments keep the complete JSON-quoted
  string inside the source-labelled fence, for both target and named-context values; that exact visible text is
  part of the verdict binding. Ordinary tool previews otherwise render as before.
- **Provenance.** The label is the origin: `service.method` for a declared service result, the label given to
  `untrusted(value, source)`, else `argument <name> of <function>` or `variable <name>`. The first source that marked a
  text is kept. Like refinement evidence it is kept by content (a string has no hidden tag): a registry per task, with a
  host-level registry behind it for text marked before any task runs, bounded in entries and characters. A string the
  program derives from an untrusted one (a slice, a concatenation) is a new string and is not tracked at run time; a
  trusted string equal to a marked one is shown as data too. Mark the exact fields that are outside text, not whole
  records.
- **Fit.** `Untrusted<B>` fits `T` when `B` fits `T`; `T` fits `Untrusted<B>` when `T` fits `B` (a plain value only
  loses trust). In TypeScript `Untrusted<T>` is `T & brand`, so it is a `T` everywhere, and a plain `T` is not an
  `Untrusted<T>` until `untrusted(value, source)` returns one. `Untrusted<Is<T, P>>` and `Is<Untrusted<T>, P>`
  carry both.
- **Instruction positions.** The text of a natlang function is the author's. In a `.nl` file the body is fixed text
  that refers to arguments by name; a value is never spliced into it, so a `.nl` body cannot receive untrusted text as
  instructions and the model reads each argument from the rendered scope. The one splice is the template literal of an
  inline `nl` call, where `${expression}` is evaluated at call time and becomes part of the instructions. There the
  compiler reports `untrusted-instruction` when the interpolated expression is `Untrusted<T>`, or is text built from
  an untrusted expression (`${message.slice(0, 20)}`, `${"[" + message + "]"}`); a number or boolean computed from one
  (`${message.length}`) is not text and passes. Names an instruction mentions (captured by mention or `nl.with`) and
  arguments of the call are not splices: they are rendered as data. The message is one sentence with the fix: pass the
  value as an argument instead, as in ``nl`Summarize the message.`(message)``. Interpolation inside eval code (a
  one-shot ``nl(`... ${x}`)``) is not typed by the project compiler and is not checked.
