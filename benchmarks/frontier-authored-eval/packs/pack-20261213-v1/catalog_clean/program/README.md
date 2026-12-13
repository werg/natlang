# Alder & Loom catalog cleaner

Run with the NatLang CLI and a configured model supporting JSON generation
and decision scoring. The launcher supplies the Node runtime.

```sh
natlang run . -- --input item.json --output result.json
natlang run . -- --input item.json --mode adapting --state-dir .catalog
```

Omit `--output` to print the record. Cold mode skips the application cache.
Adapting mode stores SKU, title, raw measurements and category for each
distinct vendor and serialized payload in the supplied directory or the
target state directory. Use a private, trusted directory. Clear the cache
after changing extraction instructions or models. Rates and allowed categories
are checked anew on every invocation.

The two functions independently read untrusted vendor JSON. TypeScript rounds
positive decimal ties up and checks consistency against the rounded pack price.
Quarantine clears the catalog fields and reports all applicable violations.
A model or I/O failure ends the command with an error.

```sh
python3 check_dev.py
node --test normalize.test.mjs
natlang test --json
python3 check_dev.py --run-dev
natlang traces list
```

The unit tests use Node 24 type stripping. The last two test commands require a
running model. Traces may contain vendor data.
