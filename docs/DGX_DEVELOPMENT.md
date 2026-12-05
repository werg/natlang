# DGX development checkout and pipeline data

A DGX development checkout can live at any path. Use the deployment's configured
SSH destination, storage roots and model profiles; see [local configuration](LOCAL_CONFIGURATION.md).
Source is updated through Git independently of data replication. Preserve existing
development edits and follow the shared-checkout rules in [AGENTS.md](../AGENTS.md).

## Current setup

Connect through the SSH destination configured for your deployment, then discover
the checkout from any directory inside it:

```bash
natlang_checkout="$(git rev-parse --show-toplevel)"
cd "$natlang_checkout"
```

Follow [development setup](../DEV_SETUP.md) for a compatible official Node build,
lockfile dependencies and the checkout's Python environment. Select the interpreter
with `NATLANG_PYTHON` where needed. Keep development tools separate from sealed
research runtimes; archived x64 binaries cannot run on an ARM DGX host.

Model endpoints and credentials belong in local model profiles. Reuse an existing
externally owned service when configured; a development command must not launch
another GPU server merely because an old example named a particular profile.
For ordinary programs, configure both the executor and real decision scorer as
shown in [model setup](../NATIVE_PACKAGES.md#a-separate-decision-model).

On a DGX shared with training or serving, **every build, test and probe, including
CPU-only checks and model diagnostics, runs through `scripts/memory_ledger.py`**.
Use a fresh unit name, a measured memory budget and the appropriate priority; keep
the configured reserve. Pass the checkout, `PATH`, interpreter and any custom
machine-profile path explicitly because ledger units do not inherit the launching
shell's environment. Wait for completion and read the unit's logs before reporting
success. [Shared training hosts](../DEV_SETUP.md#shared-training-hosts) gives the
submission example. Unified-memory GB10 hosts retain the 15 GiB default reserve;
see [memory policy](LOCAL_CONFIGURATION.md#memory-policy).

Before operating training data or research services, read
[research operations](RESEARCH_OPERATIONS.md) and the active deployment's launch
record, registry and service inventory. Resolve model/data roots through
`natlang_neuralese.common.paths`; do not infer them from this document's historical
paths. The Python distribution supplies dependency metadata for checkout scripts;
empty package discovery keeps datasets, `runs` and plans out of Python packaging.

## Container paths

Mount the discovered checkout into the container and make every resolved data-link
target available at the same absolute path inside it. For example, after setting
`natlang_data_root` to the actual mirror root from local configuration, prepare these
Bash arguments and pass `"${natlang_mount_args[@]}"` to the deployment's container command:

```bash
natlang_mount_args=(
  --mount "type=bind,src=$natlang_checkout,dst=/work"
  --mount "type=bind,src=$natlang_data_root,dst=$natlang_data_root,readonly"
)
```

Mount a dedicated output directory separately with write access, preserve source
read-only mounts, and rebuild architecture-dependent environments on ARM. Submit
the container through the memory ledger with `--container NAME`, and use the same
`NAME` for the container's `--name`. A relative converter link inside the checkout
remains valid when that checkout is mounted at `/work`.

## Historical replication record: 2026-10-03

The rest of this document records that deployment, including its original sync
service names, storage layout, artifact hashes and receipt paths. These are
provenance references, not current prerequisites or a statement that those services
are still enabled. Verify the active deployment before reusing a recipe.

### Uncommitted development work

The initial Git fast-forward carries the committed runtime, adapters, builders,
training tools, launchers, and documentation. The recorded uncommitted adapter fixes,
prototypes, and the pending handoff controller are also preserved, with exact
file hashes and a patch, at
`.development-source-snapshots/working-source-20261003/`. They are review snapshots,
not changes automatically applied over DGX development edits or approved
production runtime changes. Their source manifest records the base commit.

The sparse llama.cpp conversion source is also available through
`vendor/llama.cpp`, pinned to the fork commit
`85a2e7167fcf578e7823f639971ff51b79549a96` (branch `neuralese-lfm3`, which
adds LFM3; see `training/neuralese/llama-cpp-fork.json`). Its source lives in
`.development-source-snapshots/llama.cpp-85a2e716/`, with a replication receipt;
Git metadata was omitted. This supplies HF/GGUF and LoRA conversion tools without
copying the coordinator's x64 inference binaries. The record noted that local
Bonsai serving was stopped.

The fork is published privately at https://github.com/werg/llama.cpp-neuralese.
Its default branch `neuralese` carries all fork work merged with current upstream
(record: `published` in the pin file). `NATLANG_FORK.md` there describes
the additions and the CPU/CUDA builds for other machines.

### Replicated pipeline

Large untracked branches within `data/`, `runs/` and source-dataset directories
are linked into `/mnt/external/natlang-development-data`. Git-tracked parent
directories and files remain real checkout paths, so Git can inspect and update
them normally. `scripts/link_development_data.py` refreshes these links after
each copy and preserves pre-existing development files.

The mirror includes source corpora, unconverted source material, case IR,
static adapters' inputs/outputs, generated trajectories, failures and partials,
source-review decisions, replacement history, recipe inputs, admission/split
audits, rendered training data, and sealed runtime evidence. A copied candidate
or rejected trajectory remains a candidate or rejection; existence in the
checkout does not grant training admission.

Full run runtime dependencies/toolchains were retained for provenance. Archived
x64 binaries are not ARM execution entrypoints. This deployment used a separately
sealed ARM generation runtime under `~/natlang-remote`; development used the ARM
checkout dependencies.

Base-model downloads in the coordinator's `models/` and unrelated Python
environments were omitted. Model revisions were pinned in the pipeline plans;
model-dependent tools used the deployment's external model store.
Credentials, coordination locks and temporary files are excluded. Public source
`yarn.lock` dependency files and the Git-tracked deno-std dotenv test fixture
are explicit reviewed filter exceptions; they are reproducibility inputs. Historical source and
review records needed for replacement lineage are retained.

### Synchronization and ownership

This deployment installed the definitions from `scripts/systemd/` into the
coordinator's `~/.config/systemd/user/`. Its reviewed sync plan was recorded under
the run directory. Recreating a service requires checking the current local
configuration and preserving existing service authority.

The **coordinator** ran the user service
`natlang-dgx-development-data-sync.service`. Its plan and status are in
`runs/dgx-development-sync-20261003/`. After each complete copy it waits five
minutes, then repeats. A failed transfer is logged and retried. The first full
copy can take considerably longer; inspect the status before assuming the
entire pipeline is present. A priority copy supplies the current recipe input
closure and corpus outputs first; the broad transfer waits for its hash audit,
so two transfers do not write the same data at once. The enabled
`natlang-dgx-development-priority-sync.service` completes or retries the initial
copy after a restart, then verifies the exact 81 logical recipe input hashes.
`recipe-replication-input-manifest-v3.json` records the path mapping: the recipe
pinned an older generated admission-policy module at a mutable build path, so
its exact historical bytes are preserved from a sealed runtime in an explicit
closure directory. The current dev build and original recipe manifest remain
unchanged. That proof
does not mark the larger mirror complete; its completion is recorded separately
in `sync-status.json`.

The status and log receipts were
`runs/dgx-development-sync-20261003/sync-status.json` and `push.log` in the same
directory. Current status must come from the deployment's actual service inventory.

The coordinator owned the mirrored corpus and imported campaign paths. DGX development
generation wrote to **`runs/dgx-development-generated/<unique-run>/`**.
That namespace was pulled back to the same coordinator-relative path before each
push and was excluded from pushes. Keep experiments under unique names; do not write
new development results into a mirrored production campaign directory.

Production DGX campaigns under `~/natlang-remote` used the exact-assignment
importer. The resulting local exports and raw evidence were then replicated
into this checkout. This preserves model/runtime/source
provenance and keeps failed jobs distinct from complete results.

The data service does not synchronize source code, delete files, or change
training/generation service authority. Destination revisions replaced by a
coordinator mirror update are preserved outside the checkout under
`/mnt/external/natlang-development-data/.sync-history/`. Files are staged and
renamed rather than updated in place. Before a retry, exclusively owned files
in the two private rsync staging directories are made owner-writable to avoid
read-only partial-file resume failures. Source and published file modes remain
unchanged; rsync restores the source modes on completed destinations. Pull-side replaced revisions are also
retained locally. The service checks the external mount/device, real tracked
parent directories, reviewed root allowlists and free-space reserve each pass.

Changes to canonical source datasets should be prepared in a development run
and reviewed before replacing a published source. Current ready manifests,
source exclusions and protected heldout splits still apply on both machines.
