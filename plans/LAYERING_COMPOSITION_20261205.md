# Separate host composition from shared runtime mechanisms

Date: 2026-12-05. Scope: TypeScript source organization and import paths. No model, prompt, scoring, training,
server-release or public package API change.

## Why this change is needed

`check:layering` deliberately ratchets directory-level cycles (ARCHITECTURE_IMPROVEMENT.md, A1). Its directory grouping
and baseline are not relaxed. An earlier correction replaced string scanning with TypeScript syntax analysis, so
source text embedded as data no longer creates imports; type-only, lazy and CommonJS dependencies remain counted.

The remaining cycles came from physically mixing host composition with lower layers. Root files contained both public
composition and shared model contracts/compiler helpers. `runtime/node.ts` assembled a Node platform beside the
platform-neutral runtime, and `calls/offline.ts` reached that assembly merely to read source files. Likewise,
`neuralese/node-files.ts` supplied Node convenience wrappers beside shared combinators. The standard library must use
the runtime and retain the exact instance installed by every platform entry; removing its eager registration would
break callable-folder helpers and internal collector hosts.

This is exact import and filesystem plumbing. It introduces no semantic policy or alternative implementation.

## Shared mechanism inventory and physical moves

Final destinations below `ts-host/src`:

| Previous source | Final source | Direct source consumers before move |
| --- | --- | ---: |
| contracts.ts | protocol/model.ts | 51 |
| native/operational-error.ts | protocol/operational-error.ts | 4 |
| decision-frame.ts | native/decision-frame.ts | 6 |
| scope-compiler.ts | compiler/scope.ts | 1 |
| model-catalog.ts | llama/model-catalog.ts | 9 |
| llama-fork-source.ts | llama/fork-source.ts | 3 |
| llama-runtime-release.ts | llama/runtime-release.ts | 1 |
| runtime/node.ts | platform/node.ts | 25 |
| runtime/node-files.ts | platform/node-files.ts | 14 initially; 11 after extracting source access |
| platform-defaults.ts | platform/defaults.ts | 2 |
| environment.ts | platform/node-environment.ts | 5 |
| workspace-modules.ts | platform/workspace-modules.ts | 3 |
| machine-store.ts | platform/machine-store.ts | 8 |
| package-specifier.ts | package/specifier.ts | 2 |
| runtime/node-guidance-writer.ts | node-guidance-writer.ts | 2 |
| neuralese/node-files.ts | neuralese-files.ts | 1 |

The existing `nodeSourceFiles` implementation moves without changes into `runtime/node-source-files.ts`. It depends
only on Node filesystem/path services and the source interface. Offline call replay, target-argument loading and
fusion preparation import this adapter directly. The public Node files and platform entries re-export the same API.

The model protocol and operational-error representation have no dependency outside their own `protocol` directory.
The platform assembly depends on app, calls, gepa, native, neuralese, package, runtime and std, and has no dependency
on the root public facade. These are physical boundaries, not checker grouping exceptions. The managed model catalog
belongs with the llama model manager. The generated release imports its type directly from `llama/runtime.ts`, which
owns the interface. The scope compiler stays with the common compiler. Backend protocols and all native
Python/SGLang/llama/wllama implementations are unchanged.

## Preserved boundaries

- `src/index.ts`, `src/browser/index.ts`, package export specifiers and the standard-library public exports stay in
  place. Every platform still imports the same `platform/defaults.ts` and registers the same standard-library instance.
- Standard-library implementation, registration and generated trace source are unchanged in this physical move.
- Catalog and fork-source file bytes are identical. The full runtime-release constant is identical; only its type
  import changes. Model defaults, artifact sizes, hashes, tags, commits and engine pins are unchanged.
- Guidance-writer lookup moves its module-relative URLs up one level; both the checkout and installed-package target
  directories are identical to the previous lookup.
- Historical plans and immutable training manifests retain their original paths and receipts.
- The directory-SCC algorithm is unchanged. Baseline removal is permitted only after the actual check proves the
  remaining cyclic edges are a subset.

## Generator, packaging and guard consumers

`update_llama_runtime.mjs` emits the new release path and local type import. NPM staging and the public playground
build read the moved catalog. Static adapter fingerprints read the moved scope compiler and environment, and continue
to archive the shared operational-error bytes through the new protocol directory. Internal curriculum, workflow and
frontend scripts import the relocated Node entry. The core guard names the relocated Node-only modules and extracted
filesystem adapter. Current setup/reference links and direct test imports follow the same paths.

A normal Node rebuild does not necessarily remove old TypeScript outputs. After a successful build, prune only the
explicit retired emitted stems before staging an installable package; do not remove unrelated artifacts or immutable
runtime snapshots. The list also includes intermediate paths produced by the first unsuccessful layering pass.

## Verification evidence

Gate A (`natlang-layering-context-gate-20261205a`) passed the Node build, exact retired-output cleanup, package staging
and browser type check. The core graph passed; the directory check then failed on two real edges: improvement to the
root Node composition and llama to the native directory's protocol. No runtime tests or quick gate ran after that
failure. The final protocol/platform separation above closes those physical dependencies.

A read-only AST inventory (`natlang-layering-relocation-inventory-20261205`) predicted 37 cyclic edges, all within the
existing 69-edge baseline, with no outgoing directory edge from protocol and no platform edge to the root facade.
That inventory is design evidence, not a substitute for the actual layering check.

The coordinated final gate covers the Node build, browser type check, existing core and directory-layer checks,
platform-only standard-library loading, public barrel/shared-instance behavior, filesystem-loaded callables,
Node environment and guidance-writer loading, provider context budgets and the mandatory quick push gate.

Final verification (all units used the memory ledger at 4 GiB, low priority, without changing its reserve):

- Gate B passed the Node build, exact cleanup of 18 remaining stale emitted files, package restaging, browser types,
  core graph (151 modules) and directory layering (37 cyclic edges, all within the previous baseline).
- Its focused Node suite passed 76 of 78 cases. The failures were fixture expectations: the llama closure still listed
  files as external after moving them into llama, and the platform-only standard-library test supplied an ordinary JS
  callback to an API that now requires a scored NatLang judgment. The former now expects the actual leaf closure; the
  latter now supplies an explicit instant finite callable and fixture scorer. No production runtime was relaxed.
- Gate C passed the llama closure case and caught a missing readout declaration in the converted standard-library
  fixture. Gate D passed that corrected fixture and the previously unrun exact shared-library identity case.
  Thus all 78 focused Node cases plus the shared-library case were verified, with no remaining failures or cancellations.
- Gate D then rechecked core/layering, shrank the baseline from 69 to 37 edges (32 removals, zero additions), and passed
  `scripts/check-main.sh --quick`: source-review manifest, 16 Python ratchets with the gate's intended one deselection,
  and TypeScript checks. Its final exit was 0. No production source changed after the successful Node build.

This gate checks browser types and the core dependency policy; it does not claim a rebuilt browser artifact or a live
model evaluation. Model catalog/release values and protocol behavior remain unchanged by the architecture move.
