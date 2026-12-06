# Complete inputs for finite decisions

## Goal and mechanism inventory

A finite readout cannot fetch omitted evidence with tools. Its input must therefore be represented completely, or the call must fail explicitly. The previous half-context character allowance was a display heuristic, not a token-capacity measurement. This change uses no replacement character threshold and does not change frozen benchmark sources or model identities.

This is exact representation plumbing in the shared value renderer, not a model policy. `native/agent.ts` constructs one opening used by instant, reasoned, compiled fast-path, joint and field decisions, including workers and all scoring transports. Arguments use `inputsListing`; captures and locals use `scopeReading`. Tool-capable calls keep their existing paged previews. The renderer already bounds inspection by depth and node count; sealed calls must refuse an incomplete representation at those branches rather than display a cutoff.

`views()` optionally writes native compact-params state from an entire argument. Only an argument with a successfully created state may retain the existing state-plus-text-supplement grammar. A failed or unavailable compactor must use complete text. JSON used to write an operator must preserve the actual value; unsupported JSON projections use complete literal rendering instead. `operator-site.ts` mirrors the explicit native compact-params training site. `operator_rows.py` does not request sealed sites today.

`native/neuralese.ts` expands registered native and image sentinels. Its finite-readout mode must refuse an absent image payload or a transport placement that would replace the image with a text summary. Supported payload layouts stay unchanged. Native transport provenance checks remain authoritative.

## Intended behavior

- Arguments, captures and locals render completely through the existing literal and Untrusted wrappers.
- Cycles, structural inspection limits, opaque handles/functions and other unrepresentable values fail with `decision-input-unrepresentable` before decision generation or scoring. Repeated noncyclic references remain valid.
- Native compacted arguments retain their existing state and supplementary text only after real state creation from a lossless whole-value source. Other values remain complete.
- The obsolete `NATLANG_READOUT_WHOLE_VALUES=0` behavior fails with an actionable migration message on finite readouts. It cannot restore partial evidence.
- Provider context overflow remains the provider's error and evidence; the readout never retries with a shortened value.
- No exact context-fit guarantee is claimed: the shared driver contract has no universal tokenizer, and the serving backend remains responsible for actual token capacity.

## Compatibility and scope

The host-generated eval opening, parameter ordering, prompt text, decision question, Untrusted fences, and native sentinel grammar remain. Tool-loop paging, existing model pins, native training jobs, and frozen benchmark results remain unchanged. Current source changes apply only to future builds/runs. The direct refinement judge's separate canonicalization policy for non-JSON values is a follow-up; it is not the character-cutoff path changed here.

## Focused verification plan

Exercise complete long strings (including tail evidence), multiple values, captures/locals, large records, literal cutoff-looking text, Untrusted content, cycles and depth/node bounds, opaque values, and repeated references. Check instant/reasoned/compiled/field paths, unchanged provider overflow with no retry, legacy-flag refusal, native compaction success and failure, and supported versus unavailable image/native payloads. Run Node/browser builds, relevant focused tests, shared layering checks, model-call inventory, and the required quick gate through the shared memory ledger. No model inference is needed.

## Results

Implemented in the shared opening renderer and payload encoder. Plain finite inputs now render in full; the existing depth-64 and 8192-node inspection bounds fail explicitly. Sparse arrays, extra byte-array properties, hidden/accessor fields and unreadable captures also fail rather than changing the supplied evidence. Dense arrays containing `undefined`, supported built-in literals, Untrusted fences, and registered native/image payloads retain their normal representations.

The dependency-free `complete-values/v1` rendering revision participates in existing evaluation result/suite, optimization cache/resume, source-evaluation/improvement and custom call-judge fingerprints. The regression writes a valid checkpoint through the existing checkpoint writer with the old opening fingerprint and verifies that resume rejects it before any model call. Historical records and direct scored-refinement verdict keys are unchanged.

Verification used 4 GiB, low-priority memory-ledger units; there was no live model inference. The final source gate `natlang-sealed-input-gate-20261206d` completed with exit 0 and approximately 1.3 GiB peak memory. The selected evaluation/source identity cases were additionally verified in units `natlang-sealed-input-gate-20261206b` and `natlang-sealed-input-gate-20261206c`:

- Node and browser builds, browser types, and the core/layering checks passed. The directory baseline remains unchanged at 37 cyclic edges; the core graph contains 154 modules.
- All 140 focused rendering, decision, image, native-compaction, Neuralese read-contract, refinement and context-window tests passed.
- All 14 selected evaluation/source cases passed across the final runs, including real decision-role propagation, resume and old-rendering evidence refusal. The first run of the new resume assertion mutated a checkpoint without refreshing its integrity digest; the corrected fixture uses `RunStore`/`saveCheckpoint` and exercises the intended rendering-fingerprint rejection.
- All 14 Python operator-row/model-call inventory tests passed.
- The required quick gate passed: source-review manifest, 18 Python ratchet cases (one documented deselection), and the TypeScript check. Final whitespace validation passed.

The earlier structural-bound fixture expected the general inspection-limit message while the sequence branch reported an explicit remaining-items cutoff. The complete sequence branch now names the inspection limit; the final focused suite verifies refusal before dispatch. No guard was weakened, no baseline grew, and no benchmark source, frozen pin, model identity, server binary or training process changed.

Final fidelity review also found that prototype overrides could change collection iteration or Date methods without changing the underlying data. Complete rendering and optional native supplement planning now use intrinsic Array/Map/Set/Uint8Array contents and Date accessors; ordinary tool previews retain their behavior. Inherited JSON hooks make a value ineligible for native JSON compaction, so they cannot silently replace the actual argument. Both prototype-override and inherited-JSON-hook regressions passed in the final gate, including unchanged ordinary preview behavior.


## Version 2: strict prototypes and payload descriptors

The post-checkpoint review found two remaining omissions in reused recognizers. The preview classifier accepted a custom parent whose own prototype was null, then showed only the child's own fields; inherited evidence could disappear from both the literal and the JSON compactor source. Native/image references were recognized before ordinary strict record checks, so hidden, symbolic or accessor extras could disappear when a wrapper became a payload sentinel. Native-adapter captures had the same issue when removed from textual scope.

The sealed boundary now distinguishes a genuine Object.prototype from any realm, or a null prototype, from a custom record parent. One dependency-free `native/value-shape.ts` helper checks own data descriptors and the permitted keys of payload schemas. The native/image modules own those schemas and preserve constructor-created metadata, including the image's known hidden brand and payload field. The agent applies the same checks to complete literals, JSON-compaction eligibility and excluded adapter captures; ordinary previews keep their previous behavior. This is exact evidence validation, not a model policy or a change to native payload grammar.

The rendering identity advances to `complete-values/v2`, invalidating reusable evidence from the previously accepted shapes through the existing fingerprint consumers. Focused regressions cover inherited enumerable and hidden evidence, genuine cross-realm/null-prototype records, hidden/symbol/accessor extras on outer and inner native/image wrappers, adapter captures, canonical/cross-realm images, old v1 call-judge cache entries and v1 optimization checkpoints.

Verification: `natlang-sealed-shape-gate-20261206a` completed with exit 0 under the unchanged 4 GiB low-priority ledger allocation (approximately 1.1 GiB peak). Node/browser builds, browser types and the core/layering checks passed; the layering baseline was unchanged. All 86 focused renderer/image/native/refinement/Pi cases and the selected GEPA/reflection cache-resume case passed. The Pi bundle still imports no external modules. The required quick gate passed its source-review check, 18 Python ratchet cases (one documented deselection) and TypeScript check. Final whitespace validation passed. This used the checkpoint-8 checkout with the listed v2 changes and root's frozen documentation; the separately developed benchmark report exporter remained outside this patch and its staging list. No inference or frozen-pin changes were made.
