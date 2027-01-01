# TypeScript & Node.js Playbook

Compose `checkTypeScript.nl` and `planTypeScriptFix.nl` with `polyglotBuildTest`:

1. **Check module & build mode first:** Inspect `package.json` (`type`, `scripts`, `exports`) and `tsconfig.json` (`module`, `moduleResolution`, `strict`, `outDir`) before editing imports or running tests.
2. **Respect ESM & strict typing:** Under `NodeNext`/`Node16` ESM, use explicit `.js` specifiers for relative imports. Fix real type mismatches via proper narrowing rather than `as any` or `@ts-ignore`.
3. **Rebuild before testing compiled outputs:** If tests import from `dist/`, run the build script before executing the test runner. For standalone ESM files without a test harness, verify via `polyglotBuildTest.runNodeEsmContractCheck`.
