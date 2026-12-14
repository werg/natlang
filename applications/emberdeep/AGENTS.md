# Emberdeep

Follow the repository AGENTS.md. Read DECOMPOSITION.md before changing what the models see or do.
Keep every semantic decision in hold/*.nl; world.mjs only validates, commits and advances.
Run `natlang check --json` here for the functions and `node --test test.mjs` for the mechanics (through the
memory ledger on a shared machine). Shared machinery (sandbox, type check, rehearsal, scheduler) lives in
../routines; improve it there so every game gets the change.
