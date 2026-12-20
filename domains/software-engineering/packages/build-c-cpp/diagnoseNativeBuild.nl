---
description: Localize a C/C++ compile, link, or runtime failure and plan a minimal verified patch.
args:
  taskPrompt: string
  compilerOrTestOutput: string
returns: "{ stage: 'configure' | 'compile' | 'link' | 'runtime'; rootCause: string; buildAndTestCommands: string[] }"
---
Analyze `taskPrompt` and `compilerOrTestOutput`:

1. Classify whether the failure occurs during configure (`cmake`/`pkg-config`), compilation (headers/types/standard flags), linking (flag order or missing libs), or runtime (UB/memory/protocol).
2. State the minimal root cause and exact `buildAndTestCommands` to rebuild cleanly and verify behavior.
