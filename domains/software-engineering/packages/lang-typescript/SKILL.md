# TypeScript / Node Maintenance Playbook

1. Start in `eval` with `const files = await ls(); const pkg = files.includes('package.json') ? String(await read('package.json')) : undefined; const res = await polyglotBuildTest.runPolyglotBuildTest(sh, files, { packageJsonText: pkg });` to detect Vitest/Jest/Mocha/`node --test`/`tsc --noEmit` in one step and get structured pass/fail counts and `firstErrors`. Compact large test logs with `await compressOutput(output, 'failing test names and root cause', { representation: 'text' })`.
2. Inspect `package.json` scripts and `tsconfig.json` (`moduleResolution`, NodeNext `.js` import extensions) before editing, keeping ESM import specifiers consistent with `moduleResolution`.
3. After patching, run both type-checking (`tsc --noEmit`) and targeted tests to verify no unintended breakage.
4. When a project ships starter source files and a specification without local tests, run a scratch Node ESM verification script in `/tmp` checking every required export name, class/getter/method contract, error case, and edge case before finishing, keeping scratch files outside the workspace.
