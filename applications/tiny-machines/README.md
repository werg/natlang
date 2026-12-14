# Cloudlift

A cooperative sky rescue in three missions. Pip can carry one puff and Roo can carry two. The pilots propose
a flight plan over the radio. Tap a pilot, then an island to change that pilot’s route. The partner replans
around the reservation unless you have already given both pilots orders. Launch to fly the routes together.
The storm advances only after landing. Each mission gives you one shield to delay one island’s deadline.
Gusts cut Roo’s capacity to one seat at the marked island.

Run `npm ci --prefix .` in this directory after setting up the repository. Start with `node server.mjs`
and open [Cloudlift](http://127.0.0.1:4175) in a WebGL 2 browser. Each tab has its own game.
Reloading starts over. The graphics and fonts are served locally. On a shared machine use the memory
ledger with `NATLANG_SHARED_SERVER=attach`. Set `TINY_MODEL=off` for manual dispatch or
`TINY_PROFILE` to choose another local model profile. Radio text renders actual reservations.
The model chooses destinations. You can fly manually while it thinks or if it is unavailable.

See [the decomposition](DECOMPOSITION.md) for the separation between pilot decisions and world rules.
Run `node --test test.mjs`, `natlang check --json` and `natlang test --profile lfm-latest-gguf --json`.

Sound starts off. Use the music button for short pickup and landing chimes.

With the server running and Playwright Chromium installed, run `node playtest.mjs` to exercise
late radio replies, a loss and retry, and three victories using mouse clicks at desktop and phone sizes.
