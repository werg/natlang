# OOLONG-Pairs

Use a NatLang profile with structured results and decision readouts. Check connectivity with `natlang doctor --json`. To select an external server, set `NATLANG_SERVER` and `NATLANG_MODEL`.

```sh
natlang run . -- --context context.txt --question question.txt --output pairs.txt --cache labels.json
```

Omit `--cache` for a cold run. Use one writer per cache file. Hits and misses count distinct instance texts. Repeated records still count separately for every user. The CLI reports logical NatLang calls, including one query parse on every live run. A decision or a repaired result may involve several requests to the backend. Use `natlang traces list` to inspect calls.

The query parser returns count rules for one or two roles and universal date constraints. TypeScript validates the rules before classification. The index stores counts and the earliest and latest day for each user and label. Pair enumeration visits compatible users in ascending ID order and writes output in chunks.

## Verification

Run `python3 dev_fixtures/check_dev.py` for structural checks. With a reachable model, run `natlang test --json` for the function examples and `python3 dev_fixtures/check_dev.py --run-dev` for pair accuracy.

For offline fixture checks only, pass `--mock-labels labels-map.json` with a JSON object mapping exact instance text to canonical labels. This selects a limited grammar for fixture phrasing and isolates mock cache entries from model results.
