# Generic GGUF configuration and warm-state identity

## Design and shared mechanism inventory

This change makes the selected model configuration authoritative before startup, default merging and compatibility identity. The policy is the user's explicit model/profile selection. The implementation is exact parsing, validation, process arguments and cache binding, so crisp TypeScript is appropriate; no model decides a capacity or an identity.

Consumers checked before editing:

- `model/config.ts`: pure profile resolution, configuration/environment selection, stock request defaults and executor identity.
- `model/local-server.ts`: direct and pre-resolved SDK sessions, tuned-serving environment, generation defaults, decision framing and managed server construction.
- `llama/models.ts`, `llama/slots.ts`, `llama/server.ts`, `llama/shared.ts`: prerequisites, custom file selection, slot capacity, process template arguments, shared process identity and persistent warm slots.
- `configured-runtime.ts`: initial executor selection, named decision profiles and escalation profiles. Initial actor selectors must not rewrite a named role. Explicit `NATLANG_MODEL_PATH` also prevents tuned-program auto-binding from replacing a chosen custom GGUF with an available native checkpoint.
- `cli/commands.ts`, `dashboard/server.ts`: doctor, setup, runtime/model installation and status; these must inspect the same effective files and executable as execution.
- `browser/local-model.ts`, `browser/warm-openings.ts`: resolved template arguments and persistent page cache identity. Python native/SGLang do not restore these host-managed slot files. Their existing in-process cache protocols are unchanged.
- Public barrels, setup/native export, tuned GGUF binding, manual llama attachments and browser load APIs keep their existing paths. Model, runtime and browser artifact pins remain unchanged.

The relevant ENGINE_PARITY rows are template defaults and warm openings across restarts. Managed scoring already renders with server-level template arguments; the bug is choosing stock defaults instead of the resolved custom profile. The page's existing scoring-template fork limitation remains explicitly documented there; this work changes host cache identity, not engine serialization or a fork release. Engineering findings require preserving the exact tokenizer/template and serving configuration used for evidence.

## Bounded public API decisions

1. `resolveModelChoice(profile)` remains deterministic. Its optional second environment argument applies explicit model file, template, executable, context and decision-reply settings before stock defaults. `loadModelConfiguration` returns that effective profile and choice; `createManagedModelSession` resolves against its supplied environment.
2. A pre-resolved choice cannot acquire conflicting late local settings in `createResolvedModelSession` or `profileEnvironment`. Resolve again with the intended environment instead of guessing which merged defaults were explicit.
3. A custom GGUF needs `local.contextTokens` or `NATLANG_MODEL_CONTEXT_TOKENS` before slot planning/startup. Both accept the same positive safe integer. A stock model retains its catalog capacity. A pure resolve-only caller can describe a custom file before choosing its capacity.
4. The server receives the resolved profile's template keyword arguments. Its command, shared process identity and warm-state tag use the same effective template content/arguments. Raw local arguments cannot override the dedicated template-kwargs control.
5. Persistent Node warm states bind to rendering identity as well as model/runtime/layout. An attachment with `warm: true` must declare `renderingIdentity`; an attachment whose rendering is unknown uses `warm: false`. No template probing or cache-key guessing is used. Page warm tags also include the actual resolved template keyword arguments.
6. Named decision/escalation roles clear the initial actor's model-file/template/context/decision-reply selectors. Machine installation paths and the explicitly configured common server executable remain available.

## Verification

Use existing fake process/model fixtures: custom environment versus stock defaults/identity; conflicting late overrides; explicit small capacities and missing capacity errors; CLI doctor/setup and named role isolation; identical server/scoring/generation template arguments; Node and browser warm cache separation and compatible restoration; attachment recovery. Run Node compilation, browser types, focused affected tests and the required quick gate under the memory ledger. No model downloads, GPU inference or training changes are needed.

## Verification result

- `natlang-generic-gguf-gate-20261205`: Node and browser builds, browser types and the directory layering guard passed (152 core modules; 37 cyclic edges, baseline unchanged). The focused suite ran 69 cases: 67 passed and two fixtures needed correction. The installation-consent fixture advertised an obsolete runtime build below the existing minimum; it now derives its fake version from the unchanged runtime release. The tuned-GGUF fixture supplied a server override after resolution; it now tests the explicit refusal and resolves the intended environment before testing capability. No production fallback or compatibility gate was relaxed.
- `natlang-generic-gguf-gate-b-20261205`: final Node build and browser types passed; four focused cases passed, covering those two corrected fixtures plus real CLI doctor/setup configuration and retention of an explicit custom file even when a native base is available for automatic tuned-program binding. The binding test includes the unselected-default control and never loads either model.
- The final required `scripts/check-main.sh --quick` passed: source-review manifest current; 18 Python ratchet/spec checks passed, one intentional registry-coverage deselection; TypeScript check passed. The repository's updated machine-path and duplicate-helper scanners included untracked nonignored Python files. The all-files machine-path scan also passed with the existing baseline.

All 71 distinct focused Node cases passed across these runs, with no cancelled or skipped Node cases. Each run used a 4 GiB low-priority memory-ledger unit and peaked at about 1 GiB. Model/runtime pins, existing training and live model processes were unchanged. Verification uses fake models/processes and HTTP/engine fixtures; it does not claim measured quality or performance of a real custom GGUF.
