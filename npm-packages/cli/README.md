# `@natlang/cli`

The NatLang command line: scaffold, type-check, compile, test, trace, and run NatLang TypeScript applications, call `.nl` functions directly, and manage model backends and `.nlpkg` packages.

Ordinary hosted or local chat models work out of the box for regular calls, `readout: decision`, `Is<T, P>` refinements, and `escalate()`. For scored `decide()` probabilities, use `natlang setup` (which prepares the managed local model with built-in scoring) or pair a hosted executor with an optional separate decision scorer (see [model setup](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#a-separate-decision-model)).

```sh
npm install --global @natlang/cli
natlang init my-program                 # runnable starter, sample input, and saved tests
cd my-program
natlang check                           # type-check source without calling a model
natlang setup                           # optional: prepare the managed local model and scorer
natlang run
natlang dev                             # edit route.nl, main.ts, or messages.json to rerun
natlang test                            # run saved cases in examples.json
natlang dashboard --open                # create, edit, run, and inspect traces
natlang doctor
natlang models anthropic                # list a provider's model IDs
natlang auth login anthropic            # sign in when the provider offers OAuth
natlang run path/to/application --profile executor
natlang run path/to/application         # a directory with natlang.json, or a TS entry module
natlang check path/to/project
natlang call path/to/function.nl --inputs inputs.json
natlang ask summarize the functions in natlang.d
natlang apps
natlang package install application.nlpkg && natlang run application-name
```

`natlang run` compiles the project with `natlang build` and invokes the entry module's exported `main(context)` with the configured model and runtime. `natlang setup` validates an explicit or `PATH` `llama-server` and, when needed, prompts before installing NatLang's pinned, hash-checked runtime in the user data directory (`natlang setup --yes` approves unattended). The CLI starts an owned model server only for commands that need one and stops it on exit.

`run`, `call`, `ask`, `setup`, and `doctor` share profile resolution and accept `--profile`, `--provider`, and `--model`. A profile can select the managed local model, any OpenAI-compatible endpoint, or a Pi provider (OpenAI, Anthropic, Google, etc.). `natlang models` lists providers and model IDs; `natlang auth login|status|logout` manages supported OAuth credentials; the dashboard's Models page connects providers and saves profiles. See [model configuration](https://github.com/werg/natlang/blob/main/NATIVE_PACKAGES.md#authority-and-the-model-runtime) and [getting started](https://github.com/werg/natlang/blob/main/docs/GETTING_STARTED.md) for profile fields, precedence, and runtime controls.

## Adaptation

Evaluation suites, instruction adaptation APIs, and artifact deployment are documented in the [adaptation guide](https://github.com/werg/natlang/blob/main/docs/ADAPTATION.md).
