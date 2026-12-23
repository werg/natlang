# TypeScript / Node Maintenance Playbook

1. Inspect `package.json` scripts and `tsconfig.json` (`moduleResolution`, NodeNext `.js` import extensions) before editing.
2. Reproduce the bug with the narrowest test runner command (`node --test <file>`, `vitest run <file>`, or `tsc --noEmit`).
3. Keep ESM import specifiers consistent with the repo's `moduleResolution` setting (never drop `.js` extensions under NodeNext).
4. After patching, run both type-checking (`tsc --noEmit`) and targeted tests to verify no unintended breakage.
5. When a project ships starter source files and a specification without local tests, run a scratch Node ESM verification script in `/tmp` checking every required export name, class/getter/method contract, error case, and edge case before finishing, without leaving scratch files inside the workspace.
