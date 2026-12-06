# Complete evidence for direct refinements

Status: implemented and CPU-verified on 2026-12-06; separate from the published benchmark series.

## Mechanism inventory and design

A refinement is a typed natural-language predicate. Its exact input snapshot, cache key, model identity and error boundaries are crisp mechanisms; they must never substitute an incomplete value for the value being judged.

The shared TypeScript `native/refinement.ts` checker serves explicit `refine`, refined arguments/returns/service results, and relational `ensures` predicates. `decisionJudge` is also directly callable. Managed llama, browser wllama, Python native, SGLang and external scoring providers receive the same client-created request; no serving protocol or model pin changes. `runtime/runtime.ts` wraps the judge and selects model roles. `runtime/kernel.ts` previously also memoized ensures results using the lossy canonical value. Verdicts persist through `VerdictCache`/call-store adapters. Evaluation suite/case identities, optimization settings/batch keys and source-improvement identities can bypass execution entirely and need a rendering revision too.

`canonicalValue` also serves runtime contracts diagnostics, assumptions, pluggable equality, call-tier shadow comparisons and improvement evidence/contracts/deduplication. Those unrelated consumers remain unchanged. The new strict path reuses the native own-property/prototype guards; the pure JSON helper alone is insufficient because it reads properties and does not reject all omitted metadata.

## Supported value policy

Model-judged refinements accept complete plain data by value (ordinary and null-prototype records normalize to fields, without preserving arbitrary JavaScript alias/prototype identity): null, booleans, strings, finite numbers (including an explicit -0 spelling), dense ordinary arrays, and genuine plain/null-prototype records. Strings and record/context names are quoted. Keys are sorted before rendering and binding. Undefined, nonfinite numbers, functions, symbols, sparse/extended arrays, accessor/hidden/symbolic fields, custom prototypes, cycles and image/native payload handles are rejected with an actionable error before any verdict-cache or scorer access. Structural depth/node limits fail explicitly; strings are not shortened to a display budget.

The checker takes one immutable snapshot of the value, named context and Untrusted fences before awaiting cache/scoring. Custom judges receive that snapshot. Structured verdict keys bind the exact visible evidence, normalized predicate, judge system and declared model ID/revision/configuration. Original input changes during an asynchronous check cause an explicit error; `refine` still returns the original object when its data remains unchanged. This does not make returned JavaScript objects immutable.

Crisp-only predicates keep their existing ability to inspect native values and need no scorer. Shadow/model-judged paths use the strict policy. Unsupported crisp-only values are identified as unavailable in trace previews instead of assigning them a misleading complete-value hash. The redundant ensures memo is removed. Obligation deduplication includes the actual value/context and uses structured encoding, so distinct values or delimiter-bearing strings cannot suppress a check. Typed checks recollect the original root's refined positions before returning, compare their structured path inventory and complete judged bindings, and reject replaced leaves/ancestors or added/removed refined slots. This does not serialize unrelated native siblings.

A dedicated refinement-input revision invalidates verdict keys and evaluation/optimization/source reuse without deleting historical records. The sealed finite-input revision and all frozen execution pins/results remain unchanged.

## Verification

Focused regressions cover string versus primitive/object evidence; undefined/null and -0; non-JSON, sparse, accessor, cyclic, deep and native values; cross-realm/plain records; full Untrusted target/context; altered caller rendering; delimiter collisions; same-path distinct obligations; ensures memo bypass; model revision/system identity; concurrent input changes; crisp-only native values; and old durable evidence missing the revision. Run the existing refinement/ensures/usage suites, browser types, layering/core and the relevant cache-resume regressions, followed by the required quick gate through the unchanged memory reserve. No inference is needed.

### Completed verification

The final low-priority 4 GiB ledger unit `natlang-refinement-input-gate-20261206b` exited 0 with the configured reserve unchanged. Node compilation and package staging passed; 119 focused tests passed, including strict values, typed-parent/slot changes, cache/scorer boundaries, existing refinement/ensures/usage behavior and the self-contained Pi bundle. Four additional tests passed for optimization checkpoint migration/resume, source-evaluation role/cache identity and checkpoint fingerprints. Browser type checking passed. The core graph passed at 156 modules; directory layering remained at its unchanged 37-edge baseline.

The required quick gate passed its source-review manifest, all 18 Python ratchets (one existing registry-coverage deselection) and TypeScript/source checks. Peak memory was approximately 1.0 GiB. The earlier first run compiled and passed 112 tests, with two fixture failures corrected before the final run: an anonymous model incorrectly expected persistent reuse, and a native-reference fixture used an invalid artifact prefix. Independent read-only review closed the complete-input, anonymous-identity and typed-slot inventory boundaries before the final gate. No inference, training process, benchmark result, model identity or frozen execution pin changed.
