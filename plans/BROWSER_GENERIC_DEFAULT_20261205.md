# Stock browser fallback for generic use

The Node CLI already selects a pinned stock model. The public Pages build does too,
but the browser library's missing-catalog fallback still selected an experimental
step-0 native export. A fresh generic embedding therefore depended on a different,
unqualified model and on a local artifact route.

Select the existing pinned stock LFM3 Q4_K_M entry through
`scripts/publish_browser_model.mjs --stock-default lfm3-1.7b-q4_k_m`. The generator
copies the stock catalog's exact revision, SHA-256, size, template, context and
request settings into the browser fallback. It does not download weights, upload
a release, modify a published catalog or change the Node model selection.

The missing-catalog path uses the pinned download URL. Explicitly published
catalogs retain precedence, including an intentionally empty catalog. Existing
reviewed checkpoint publication remains available and is an explicit action.
The public README continues to omit the browser try-it example.

Validation must cover real generated source and browser builds, published/empty/
missing catalog precedence, stock identity and URL, and existing publication
fixtures. No model quality or native-state capability follows from this default
selection. The running harness comparisons use an earlier immutable checkout and
are unchanged.


## Verification

The stock selector regenerated the actual source without downloading or publishing
a model. Node/core/browser builds and browser type checks passed in
`natlang-browser-stock-default-20261205`. That first focused run exposed one old
test assumption that every fallback URL was a local `/models/` path; the intended
pinned HTTPS fallback now has an explicit assertion. The final focused run,
`natlang-browser-stock-final-20261205`, passed all 22 browser-model/publication
checks with exit 0. No inference was used for these tests.
