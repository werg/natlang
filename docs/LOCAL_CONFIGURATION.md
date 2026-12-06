# Local configuration

The checkout can live anywhere. Keep deployment paths, hardware policy, service endpoints and SSH aliases outside
the tracked source tree. Historical run records retain the locations and identities that were true when they ran.

## Repository and model configuration

Use `git rev-parse --show-toplevel` to discover the current checkout. When a script needs an explicit code root, set
`NATLANG_REPO` to that checkout; a pinned experiment binds it to its immutable pin. Use the existing Git worktree
metadata to locate the primary mutable checkout, rather than assuming it has a particular path.

Model profiles live in `config.json` under natlang's platform configuration directory. On Linux the default is
`~/.config/natlang`; `NATLANG_CONFIG_HOME` overrides it. The CLI respects the platform's data, state and cache roots
and their `NATLANG_HOME`, `NATLANG_STATE_HOME` and `NATLANG_CACHE_HOME` overrides. `natlang doctor --json` reports the
resolved setup. See [Development setup](../DEV_SETUP.md#model-lifecycle) for profiles and provider authentication.
Keep credentials in their supported local store or environment variables.

For a custom managed GGUF, declare its per-slot context explicitly with `local.contextTokens` or
`NATLANG_MODEL_CONTEXT_TOKENS`; it must be a positive whole number supported by that file. A custom file does not
inherit the stock model's context capacity or request/template defaults. Model profiles and their environment
overrides resolve together before startup and compatibility identity:

| Managed setting | Environment override |
| --- | --- |
| `local.modelPath` | `NATLANG_MODEL_PATH` |
| `local.template` | `NATLANG_TEMPLATE` |
| `local.server` | `NATLANG_LLAMA_SERVER` |
| `local.contextTokens` | `NATLANG_MODEL_CONTEXT_TOKENS` |
| `decisionReply` | `NATLANG_DECISION_REPLY` |

A GGUF without an explicit template uses its embedded template. Set `request.chat_template_kwargs` for switches
that model supports; the server uses those same defaults for scoring. Named decision and escalation profiles keep
their own file, template, context and framing. See [custom local GGUFs](../NATIVE_PACKAGES.md#a-custom-local-gguf)
for SDK resolution and recovery from missing context or conflicting late overrides.

## Repository contributors and research hosts

The sections below apply only to contributors running training, evaluation, or memory-guarded jobs on shared research machines. Application users embedding or running NatLang with ordinary models do not need these settings.

### Research data and optional dependencies

Research scripts use `natlang_neuralese.common.paths`. Each logical root resolves in this order:

1. Its `NATLANG_<ROOT>` environment variable.
2. The corresponding key in the local machine profile.
3. A checkout- or user-relative default.

The machine profile defaults to `~/.config/natlang/machine.toml`. Set `NATLANG_MACHINE_TOML` to use another file.
It is separate from the model-profile JSON file and is not committed. Paths support `~`; shell variable expressions
inside TOML strings are not expanded. Resolution does not create directories or move data.

Python 3.11 and newer include the TOML reader. For a standalone host tool on Python 3.10, install `tomli` in that
interpreter's environment before using a machine profile. No TOML dependency is needed when the profile is absent;
a present profile without a reader produces an actionable error instead of silently dropping its safety policy.

| Root | Environment override | Portable default |
| --- | --- | --- |
| `repo` | `NATLANG_REPO` | Checkout containing the resolver |
| `models` | `NATLANG_MODELS` | User data directory, `natlang/models` |
| `data_nvme` | `NATLANG_DATA_NVME` | User data directory, `natlang/data` |
| `data_hdd` | `NATLANG_DATA_HDD` | User data directory, `natlang/bulk` |
| `archive` | `NATLANG_ARCHIVE` | User data directory, `natlang/archive` |
| `llama_cpp` | `NATLANG_LLAMA_CPP` | This checkout's `vendor/llama.cpp` |
| `hindsight_kb` | `NATLANG_HINDSIGHT_KB` | Optional sibling `hindsight-kb` checkout |

The user data directory is `XDG_DATA_HOME`, or `~/.local/share` when unset. Root names describe storage roles;
`data_nvme` and `data_hdd` do not prove which hardware is mounted. Choose storage appropriate for the workload.
An optional dependency is needed only by the feature that imports it.

For example, edit these values to match an existing deployment:

```toml
[roots]
repo = "~/src/natlang"
models = "~/data/natlang/models"
data_nvme = "~/data/natlang"
data_hdd = "/path/to/bulk-storage/natlang"
archive = "/path/to/bulk-storage/natlang/archive"
llama_cpp = "~/src/llama.cpp"
hindsight_kb = "~/src/hindsight-kb"
```

A deployment upgrading from historical fixed defaults should first record its currently resolved roots in this
local file. Preserve existing profile values and environment overrides. Changing a default is not permission to
move data, rewrite a corpus manifest, rename a live run or delete a path that an active process uses.

The training registry resolves datasets by identity and role. Use `scripts/data_registry.py role held-eval` or
`show DATASET_ID` to discover the selected artifacts. `NATLANG_DATA_REGISTRY` selects the local registry journal;
`NATLANG_REGISTRY_REPO` selects its mutable Git owner, while pinned code continues to read its own code revision.
A local `NATLANG_MACHINE` value supplies registry ownership where required. Keep recorded owner IDs stable during
an active run; consult the existing worker lifecycle for supported remote execution profiles and transport settings.
A historical profile label is not an SSH hostname to invent or contact.

### Memory policy

On a host shared with training or serving, every build, test and probe must use the existing memory ledger and its
actual hardware admission. Set a local policy on a shared unified-memory machine:

```toml
[memory]
unified_memory = true
```

This selects the existing 15 GiB default reserve even if GPU discovery is unavailable. Detecting actual NVIDIA GB10
hardware also selects that reserve; setting the field to `false` cannot turn off hardware detection. Other machines
retain the existing default of one quarter of the declared job budget, bounded between 1 and 8 GiB. Malformed memory
configuration fails before admission rather than silently weakening protection. Command-line explicit reserve
settings retain their existing meaning; do not lower the reserve merely to make a repository check fit.

Ledger units do not inherit the launching shell's environment. Pass the intended checkout, `PATH` and any required
interpreter or profile overrides explicitly. If a custom `NATLANG_MACHINE_TOML` is used, pass it to the relevant
ledger/guard processes as part of the deployment configuration. Read the unit's completed status and journal before
reporting success. See [Shared training hosts](../DEV_SETUP.md#shared-training-hosts) for a submission example.

### Current instructions and historical evidence

`AGENTS.md`, setup documentation and active recipes describe what to do now. Files under `plans/`, training audit
logs, corpus manifests and checkpoint receipts also contain dated decisions and experiment evidence. Their literal
paths, machine labels and commit hashes document those runs; they are not prerequisites for a new installation.
Follow the registry and the latest active plan to find current inputs.

Keep immutable manifests and their hashes exact. When retiring a plan, point readers to its replacement instead of
editing old measured results to look portable. Code commit IDs are used by pins, checkpoint provenance, registry
snapshots and evaluation comparisons. Preserve the old Git objects or a verified archive if a future publication
starts a new history; changing today's documentation does not require rewriting history.
