---
description: Plan a minimal TypeScript or Node.js ESM/CJS fix respecting tsconfig strictness, module resolution, and runtime contracts.
args:
  taskSpec: string
  compilerOrTestOutput: string
  tsconfigSummary: string
  relevantSource: string
returns: { rootCause: string; moduleResolutionNotes: string[]; editSteps: string[]; verificationCommands: string[] }
---
Analyze `taskSpec`, `compilerOrTestOutput`, `tsconfigSummary`, and `relevantSource`:

1. **Isolate `rootCause`:** Separate TypeScript compile/type errors (narrowing, strict null checks, missing `.js` extension under `NodeNext`/`Node16` ESM, wrong export shape) from runtime logic errors.
2. **Check `moduleResolutionNotes`:** Verify `"type": "module"` vs CommonJS, explicit `.js` import extensions in TS ESM, `tsconfig.json` `rootDir`/`outDir`, and whether tests run compiled `dist/` or native TypeScript (`node --test`, `vitest`, `tsx`).
3. **Draft minimal `editSteps`:** Prefer exact type narrowing and clean interfaces over `any` casts or `@ts-ignore`. Keep exported types and signatures compatible with existing callers.
4. **Specify `verificationCommands`:** Include both typecheck/build (`tsc --noEmit` or `npm run build`) and the targeted test suite.
