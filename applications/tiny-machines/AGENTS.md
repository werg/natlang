# Republic of Tiny Machines

Follow the repository AGENTS.md. The design is in DECOMPOSITION.md; the original game specification, with its §0
review, is plans/REPUBLIC_OF_TINY_MACHINES_SPEC.md (the terrarium redirection supersedes its controller-and-lesson
design). Keep every judgment in the natlang pages under mind/ or in the machines' own programs, and the world exact
in bench.mjs. Nobody gives the machines rules: the game explains its mechanics (mind/mechanics.md) and each machine
changes only by rewriting its own program, which must pass checkProgram() before it runs. Run `node --test
test.mjs` and `natlang check --json` here, through the memory ledger on a shared machine.
