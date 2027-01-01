# TypeScript & JavaScript (Node.js) Engineering Playbook

Compose the mounted `.nl` procedures (`checkTypeScript.nl`, `planTypeScriptFix.nl`, `designJsTsModuleContract.nl`, `debugNodeRuntimeAndAsync.nl`) with `polyglotBuildTest`.

## First-Principles JS/TS Engineering

1. **Inspect `package.json`, `tsconfig.json`, and Test Files First:**
   - Determine module system immediately: `"type": "module"` (ESM `export`/`import` with explicit `.js` extensions under `NodeNext`) vs CommonJS (`module.exports`/`require`).
   - Check the exact test script (`npm test`, `npx jest`, `npx vitest run`, `node --test`) and whether tests contain `xtest`/`xit`/`test.skip` (inspect test flags, never edit tests unless asked).
   - Match exact named vs default exports (`export class Foo` vs `export default class Foo` vs `export const foo`).

2. **Classic JS/TS Traps (`designJsTsModuleContract.nl`):**
   - **Immutability & defensive copies:** Returning internal arrays or object maps directly allows callers to mutate private state (`grade-school` / registry invariants!). Return fresh cloned objects/arrays (`structuredClone` or `[...arr]`) when tests check that mutating the returned roster does not corrupt internal state!
   - **Sorting numbers:** `Array.prototype.sort()` sorts **lexicographically as strings** by default (`[10, 2].sort()` -> `[10, 2]`)! Always pass a numeric comparator `(a, b) => a - b`.
   - **Object key coercion & prototype pollution:** Plain `{}` converts numeric keys to strings and inherits `toString`/`constructor`/`__proto__`! Use `Map` / `Set` or `Object.create(null)` for arbitrary string/key dictionaries (e.g., word counts, registries).
   - **Equality & Numbers:** Always use strict `===`/`!==`; beware `-0` vs `+0`, `NaN !== NaN` (`Number.isNaN`), IEEE-754 precision beyond `Number.MAX_SAFE_INTEGER` (use `BigInt` when exact >53-bit integers are needed), and `parseInt(s, 10)` explicit radix.
   - **Strict TypeScript:** Avoid `any` casts that hide bugs; narrow discriminated unions exhaustively and verify `tsc --noEmit` alongside runtime tests.

3. **Async & Node.js Runtime Hygiene (`debugNodeRuntimeAndAsync.nl`):**
   - Always `await` promises and attach rejection handlers (avoid `UnhandledPromiseRejection`); clear `setTimeout`/`setInterval` timers and close HTTP servers/sockets so test runners exit cleanly without hanging.
   - Run the project's real build + test command (`npm test` / `tsc --noEmit`) after your final edit.
