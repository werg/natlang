# Development setup

Use any checkout location and user account. Run the commands below from the repository root; discover it with
`git rev-parse --show-toplevel`. Model profiles, training-data roots, remote hosts and resource policies belong in
local configuration, described in [Local configuration](docs/LOCAL_CONFIGURATION.md).

On a host shared with training or model serving, follow [Shared training hosts](#shared-training-hosts) before
setup, building or running tests. Do not replace an installed dependency tree while another process is using it.

From the repository root, prepare everything with:

```bash
scripts/setup_dev.sh
```

Use `scripts/setup_dev.sh --node-only` to install just the CLI and Node runtime;
this skips model setup, browser, bundled-application and Python builds. Both forms are safe to repeat. Node 22.13 or newer is required;
full setup also needs `uv` and Python 3.12. Full repository checks use an official Node 24 build with TypeScript
stripping; verify the selected executable with `command -v node` and `node --version`. `scripts/check-main.sh`
uses an installed development Node under `~/.local/share/natlang-dev/` when present, then the current `PATH`.

Standalone process guards require a host interpreter with `os.pidfd_open`. Python 3.11 and newer include the reader
for `machine.toml`; a Python 3.10 host needs `tomli` when that profile exists. Use the same configured interpreter
and machine-profile path for the ledger and its guard processes.

Setup installs the pinned TypeScript dependencies and builds the Node output,
including the CLI and dashboard, and stages the `@natlang/node` package. Full setup
also builds browser outputs and repository applications and creates `.venv` with the Python training-data
and fine-tuning tools and their test dependencies. It also installs `natlang` in `~/.local/bin` as a
symlink to this checkout's source wrapper. If that directory is missing from
`PATH`, setup prints the exact export to add to your shell profile.

This is the repository setup command. Full setup also checks an existing
`llama-server` version. If there is no compatible server, it asks before
downloading natlang's pinned, verified build into the machine's runtime directory
(`~/.local/share/natlang/runtimes`; the model goes to `~/.cache/natlang`, shared with an installed natlang;
`natlang doctor` prints both). The setup
does not modify a system installation. For unattended setup, `--yes` grants
permission for that managed download:

```bash
scripts/setup_dev.sh --yes
```

Node-only setup installs the CLI and dashboard without downloading a model.
Choose a profile in Models, run `natlang setup` explicitly, or let the first
local run prepare it. The CLI command is installed before optional model or
Python setup so those steps do not prevent opening the dashboard.

The install is safe to repeat and will not replace a `natlang` command owned by
another checkout or package installation. Use a different directory when you
want commands for multiple checkouts, or omit command installation:

```bash
scripts/setup_dev.sh --command-dir "$HOME/.local/dev-bin"
scripts/setup_dev.sh --no-command
```

To restore only the command without reinstalling dependencies, run
`scripts/setup_dev.sh --command-only`. `NATLANG_DEV_BIN_DIR` is the environment
equivalent of `--command-dir`. To disconnect this checkout, remove its symlink
from the selected command directory, for example with
`unlink "$HOME/.local/bin/natlang"` for the default. No shell alias is required.

## Run from source

The shortest first run and dashboard commands are:

```sh
natlang run examples/hello
natlang dashboard --root examples --open
```

For a new program, run `natlang init my-program`, enter that directory, then
`natlang dev`. Edit `route.nl`, `main.ts` or the sample input `messages.json`; source and input changes rerun
the program, while generated build files do not. `natlang test` runs the saved
input/expected-output examples in `examples.json`. These tests contact the
selected model; `natlang check` does not.

The installed `natlang` command points at `scripts/natlang`. That checkout
wrapper rebuilds the Node output whenever its TypeScript inputs are newer than
the compiled CLI, so source edits need no manual build step. It keeps packages,
application state, caches, and traces under this checkout's `.natlang/`
directory. Relative paths resolve from the working directory.

Applications are TypeScript projects. Run one by its directory or manifest; the
project is compiled with `natlang build` into `.natlang/build`, and its entry
function receives a target context with the configured model and runtime:

```bash
natlang run applications/evidence
natlang run applications/notebook -- --notebook notebook.json
natlang run applications/terminal
cat logs.jsonl | natlang run applications/logs
natlang run path/to/main.ts                 # a TypeScript entry exporting main(context)
```

Arguments after `--` belong to the application. Use `/help` inside every
interactive application: evidence provides `/sources` and `/load PATH`, the
notebook `/cells` and `/load FILE`, the log console `/demo` and `/load FILE`,
and the semantic terminal `/recipes`.

Check or build a project without running it, discover applications, and
inspect how a source resolves:

```bash
natlang check examples/triage
natlang build applications/evidence --out /tmp/evidence
natlang apps applications
natlang inspect applications/evidence --json
```

Call one named natural-language function, or ask an instruction over the
current directory and its nearest `natlang.d/`:

```bash
natlang call path/to/function.nl "first argument" '{"as":"json"}' --trace traces/
natlang call path/to/function.nl --inputs inputs.json --trace traces/
natlang ask summarize the functions in natlang.d and when to call them
```

## Model lifecycle

No endpoint, model, or system llama.cpp installation is needed for the default
local workflow. Setup discovers `NATLANG_LLAMA_SERVER`, a managed runtime, and
`llama-server` on `PATH`, in that order. Every candidate must report a version
inside natlang's tested range. Missing or incompatible ambient installations
are left untouched; with consent, natlang installs its verified build beside
them.

An application or function run begins these steps immediately, in parallel with
building and loading its source:

1. selects the statically generated project default;
2. uses a verified checkout copy when present, otherwise downloads the verified
   GGUF once into the natlang cache;
3. starts the selected `llama-server` on a private free loopback port;
4. waits for its health endpoint; and
5. terminates that owned process when the command closes or receives SIGINT or
   SIGTERM.

Administrative and package commands do not start or download a model.
`natlang setup` repeats runtime discovery and installation, `natlang runtime
status --json` explains every candidate, and `natlang runtime install`
explicitly installs the managed build. Point at a custom compatible binary with
`NATLANG_LLAMA_SERVER`. `natlang doctor --json` reports whether the complete
local runtime is ready.

Useful local overrides are:

```bash
export NATLANG_MODEL_PATH=/path/to/model.gguf
export NATLANG_TEMPLATE=/path/to/chat-template.jinja
export NATLANG_LLAMA_SERVER=/path/to/llama-server
export NATLANG_RUNTIME_HOME=/path/to/natlang-runtimes
```

To use an already managed local or remote OpenAI compatible service instead,
configure both its endpoint and model. Natlang treats this process as externally
owned and never stops it:

```bash
export NATLANG_SERVER=http://127.0.0.1:8081
export NATLANG_MODEL=MODEL_ID
export NATLANG_API_KEY=KEY_IF_NEEDED
```

Persistent profiles live in the platform's natlang configuration directory (`~/.config/natlang/config.json` on
Linux by default). `NATLANG_CONFIG_HOME` overrides that directory; `natlang doctor --json` reports the resolved
configuration. Machine-specific values stay in that local file:

```json
{
  "defaultProfile": "remote",
  "profiles": {
    "remote": {
      "endpoint": "https://example.invalid",
      "model": "MODEL_ID",
      "apiKeyEnv": "NATLANG_API_KEY"
    }
  }
}
```

For native provider APIs and supported subscriptions, use a Pi provider profile:

```json
{
  "defaultProfile": "hosted",
  "profiles": {
    "hosted": { "provider": "anthropic", "model": "MODEL_ID" }
  }
}
```

Run `natlang models anthropic` for current model IDs. API-key providers read
their documented environment variables, or a profile's `apiKeyEnv`. For a
supported subscription, run `natlang auth login PROVIDER`; credentials are kept
in natlang's config directory and refreshed by Pi. `natlang auth status` lists
configured providers, and `natlang auth logout PROVIDER` removes a credential.
`run`, `call`, `ask`, `setup`, and `doctor` resolve the same profile and accept
`--profile`, `--provider`, and `--model` overrides. `--provider` alone runs the
provider's newest Luna or Haiku model (`claude-haiku-5-5` on Anthropic,
`gpt-6-luna` on OpenAI, Copilot and OpenRouter; `natlang models PROVIDER` marks it).

`natlang dashboard` → Models → Providers does the same from the browser: subscription
sign-in (Claude Pro/Max, ChatGPT, GitHub Copilot, xAI, …, with the provider's sign-in
page or device code) or the provider's API-key prompts, connection status including
environment keys, and one click to save a profile on the recommended model as default.

The Pi path handles provider protocol and authentication; natlang's local and
OpenAI-compatible endpoint paths remain available for raw request controls.
Pi profiles also accept `piOptions` for provider request settings, `modelOptions`
for model catalog overrides, and `runtime` for natlang's turn budget, temperature,
context budget, and seed policy. See [native package model configuration](NATIVE_PACKAGES.md#authority-and-the-model-runtime)
for an example and precedence rules. `natlang models PROVIDER --json` shows
catalog capabilities and defaults; add `--refresh` for dynamic providers.
Managed local profiles can set raw `request` fields and a `local` object for
context size, GPU layers, parallel slots, cache RAM and extra llama-server args.

The default is deliberately pinned, including its byte length and SHA-256
digest. `scripts/publish_browser_model.mjs` updates the browser catalog and
regenerates `ts-host/src/model-default.ts` in the same successful publication
flow. The checkout wrapper then rebuilds that static choice automatically on
its next invocation. An npm release snapshots the generated choice and its chat
template; installed users receive a newer default by updating natlang. Pass
`--download-url` during publication when that snapshot must be downloadable
outside the source checkout. Runtime startup never consults a mutable `latest`
URL.

The llama.cpp runtime follows the same static publication rule. Maintainers run
`npm run runtime:update -- --version X.Y.Z` for a reviewed stable release. The
publisher follows that release's official build pointer, requires GitHub SHA-256
digests for every supported platform archive, and regenerates
`ts-host/src/llama/runtime-release.ts`. Installed CLIs never consult a mutable
latest release.

## Installed applications and packages

Paths are the normal development and local authoring interface. Distribution
packages are optional artifacts. `natlang apps` discovers source manifests;
`natlang packages` reports archives installed into the content-addressed package
store. Installed users can run a package by its name or exact target:

```bash
natlang package pack applications/evidence --out evidence.nlpkg
natlang package install evidence.nlpkg
natlang packages
natlang run @natlang/evidence-console
natlang run @natlang/evidence-console@0.3.0#console
```

See [Native packages and executables](NATIVE_PACKAGES.md) for archive and
distribution details.

## Builds and tests

The wrapper performs a fast Node build after TypeScript edits. Use `npm ci` for a fresh, unshared checkout;
coordinate dependency changes in an existing shared checkout. Build the browser
bundle explicitly after browser, worker, bundler, or WASM changes, and the
repository applications after changing them:

```bash
npm ci
npm run build
npm run build:applications
npm run build:node                       # Node output + staged @natlang/node package
```

The `build:node` target stages `npm-packages/node/dist` automatically. The
package's `prepack` hook verifies that staged output instead of staging a
second copy.

Run the targeted tests for a change first. The full suites are:

```bash
npm --prefix ts-host test                   # runtime, applications, conformance
npm --prefix ts-host run test:browser       # Chromium smoke; set NATLANG_CHROMIUM if needed
.venv/bin/python -m pytest -q               # training tools
```

Checkout package objects, application state, caches, and traces live under
`.natlang/` and are ignored by Git.

## Shared training hosts

Discover the current checkout, compatible interpreters and running workloads. Configure deployment roots in the
local machine profile before running research tooling. Use the existing memory ledger for every build, test,
probe or source-wrapper command that can start a build. CPU checks use low priority and an explicit budget;
training keeps its existing priority and recovery state.

For example, after putting the appropriate Node on `PATH`, this submits the quick push gate with a 3 GiB budget:

```bash
export NATLANG_REPO="$(git rev-parse --show-toplevel)"
python3 scripts/memory_ledger.py run \
  --unit "natlang-check-$(date +%Y%m%d-%H%M%S)" \
  --budget-gb 3 --priority low --workdir "$NATLANG_REPO" \
  --env "PATH=$PATH" --env "NATLANG_REPO=$NATLANG_REPO" \
  -- scripts/check-main.sh --quick
```

The command returns after submission. Use the printed unit name to inspect its status and journal; a submitted or
interrupted run is not a pass. If admission refuses the job, wait or reduce its workload. Keep the default reserve:
shared unified-memory hardware requires headroom even for CPU work. The local machine profile can preserve that
policy during a GPU-driver outage, as documented in [Local configuration](docs/LOCAL_CONFIGURATION.md#memory-policy).
Set `NATLANG_PYTHON` explicitly through `--env` if the intended environment is not discovered by the gate.

`scripts/check-main.sh --quick` is required before a push. Full repository checks are scheduled separately and do
not replace the quick gate. Stop or change unrelated training only as part of an authorized operations task.

## External curriculum data and system tools

External curriculum datasets are optional and are not fetched by setup. Use
the acquisition script to download and verify a source. The default cache is
`vendor/datasets`; set `NATLANG_DATASETS` to use a shared or external cache.
Each source keeps its pinned revision and checksum in the generated manifest.
Some world adapters also need a source-specific Python environment; ALFWorld
and ScienceWorld setup is described in [Inline curriculum](docs/research/INLINE_CURRICULUM.md).

```bash
export NATLANG_DATASETS=/data/natlang/datasets  # optional; omit for vendor/datasets
cd ts-host
node scripts/inline-curriculum/acquire.mjs --source commaqa
```

The CommaQA cases in `rejection-contracts.test.mjs` run when acquired data is
present in the configured cache; otherwise Node reports the missing data
prerequisite on those individual cases. FOLIO and TextWorld source/certificate
tests also require their pinned datasets; mirror an existing verified cache or
acquire those sources before running them. The media application invokes the
system `ffmpeg` executable for media conversion; install FFmpeg separately if
you use those operations.
