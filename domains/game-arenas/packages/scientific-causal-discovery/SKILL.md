# Scientific & Causal Discovery Playbook (`causal-alchemy-lab`, `kepler-observatory`, `comp-*` discovery worlds)

Use this playbook whenever victory depends on uncovering hidden Structural Causal Models (SCMs), nonlinear catalytic interactions, hidden confounders, or continuous nonlinear dynamical laws under measurement noise.

## 1. Never Confuse Correlation with Causation
- Observational correlations alone cannot distinguish `A -> B` from an unobserved confounder `U -> (A, B)`.
- In `causal-alchemy-lab`, take a small observational baseline (`observe_system`), then sweep paired `do(X = +2)` and `do(X = -2)` probes across all upstream reagents to estimate unbiased Average Treatment Effects `ATE(u -> v) = (E[v | do(u=+2)] - E[v | do(u=-2)]) / 4`.
- Subtract mediated paths `ATE(u -> m) * ATE(m -> v)` before patenting direct edges, and flag pairs with high `|corr(u, v)|` and near-zero `|ATE(u -> v)|` as hidden confounders (`isolate_confounder` + `submit_law_claim`).

## 2. Empirical Interaction & Catalyst Discovery (No Hardcoded Pairs)
- Catalyst parent pairs are randomized per `(world, seed)`. Never assume fixed reagent indices.
- Complete single-variable probes first so linear `ATE`s are accurate, then run pairwise `do(a=+1.6, b=+1.6)` probes and screen the nonlinear residual `jointVal - expectedLinear` against a noise-aware threshold (`>= max(1.25, 8.5 * noiseStdHint)`).

## 3. Active Experiment Design & Sensor Calibration (`kepler-observatory`)
- Calibrate noisy instruments early (`calibrate_sensor`) before spending probe budget—halving `sigma` squares parameter regression precision.
- Design D-optimal probes spanning diverse regions of phase space (low, high-x, high-y, balanced) so saturating nonlinearities (`michaelis_threshold`), quadratic terms (`bistable_logistic`), bilinear interactions (`lotka_predator_prey`), and harmonic damping (`coupled_oscillator`) become cleanly separable.
- Fit all candidate law families via weighted least-squares on `(x_t, y_t) -> (x_{t+1}, y_{t+1})`, pick the lowest 2D MSE model, publish exact parameters + invariant, and forward-integrate your fitted model to solve every OOD challenge.

## 4. Falsify Flawed Rival Models & Audits
- Compare rival published patents (`publicPatents`) and laws (`publishedLaws`) against your verified interventional/dynamical model.
- Use `audit_patent` on rival claims contradicting your verified ATE, and `falsify_law` at high-amplitude adversarial test points where the rival's law diverges cleanly from true trajectories.

## 5. Exact Objective Focus & Conditional `<360`-Char Playbooks
- These engines opt out of generic regime warping (`supportsGenericRegimes: false`): optimize pure scientific accuracy, falsification, and synthesis/OOD precision.
- Keep `worker_directives.json` crisp (`<360` chars): e.g. `"When calibs < 2 prioritize calibrate_first; when transCount < 12 prioritize active_probe; otherwise prioritize publish_and_forecast."`
