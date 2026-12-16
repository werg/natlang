---
description: Recover artifact creation blocked by execution-language syntax errors.
args:
  requirements: string
  diagnostic: string
  actionTrace: string
returns: { nextSteps: string[]; completionChecks: string[] }
---
Build a short executable recovery plan from requirements, diagnostic, and actionTrace.

1. Identify the first failed layer: TypeScript parsing, API argument validation, shell execution, or artifact validation. If parsing failed and no actions succeeded, treat all required artifacts as uncreated until inspected.
2. List exact required paths and checks from requirements. Do not infer completion from an attempted command or from verifier warning noise.
3. For parse failures, start with one minimal valid TypeScript call using a documented available API. Keep shell text in a quoted string argument, not bare eval code. Use const/let and braces. Avoid nesting a long shell script inside multiple quoting layers: write its content with the file API separately from execution.
4. Plan one successful operation at a time: inspect environment, create parent directory, write each artifact, syntax-check scripts, set permissions, run representative inputs, and inspect outputs. Substitute concrete task paths; do not emit commands containing undefined placeholder variables.
5. After any error, change the syntax, argument, or capability assumption implicated by that error before retrying. Do not repeat an unchanged rejected action.
6. Return nextSteps and per-artifact completionChecks. These are a plan, not evidence that execution occurred. Require successful tool results before claiming completion.
