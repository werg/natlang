# Trading Agent Training System — NatLang-Native Decomposition

This document specifies the architecture of NatLang's production-grade trading agent and continual RL training system (`domains/trading/`, `natlang_neuralese.trading`, and `ts-host/src/evolution/horizon-ledger.ts`).

It follows the repository rule: **policy is natural language; mechanism, accounting, hard risk limits, and point-in-time enforcement are crisp code.**

---

## 1. System Boundary & Off-the-Shelf Production Integrations

No single open-source trading repository provides institutional multi-asset execution, point-in-time historical news replay, Neuralese firehose compression, and asynchronous multi-horizon RL. This system provides a clean, zero-fragile-dependency core with drop-in production adapters for battle-tested institutional open-source components:

| Layer | Off-the-Shelf Systems Adapted / Bridged | Role in This System | Adapter / Module |
| --- | --- | --- | --- |
| **Event-Driven Replay & Execution Parity** | **NautilusTrader** (Rust/Python), **QuantConnect LEAN** (C#/Python) | Deterministic bar/tick/quote + custom news event replay with backtest-to-live parity | `natlang_neuralese.trading.venue_adapters` (`NautilusTraderBridge`), `natlang_neuralese.trading.catalog` (`PointInTimeCatalog`), `natlang_neuralese.trading.execution` (`PaperExecutionEngine`) |
| **Live Paper & Multi-Asset Brokerage** | **Alpaca** (`alpaca-py` / REST+WS), **Interactive Brokers** (`ib_async`), **CCXT** (100+ crypto venues), **Databento** (`databento`) | Live equities, ETFs, options, futures, FX, and crypto spot/perpetual paper & live routing | `natlang_neuralese.trading.feeds` (`AlpacaPaperClient`), `natlang_neuralese.trading.venue_adapters` (`AlpacaVenueAdapter`, `IBKRVenueAdapter`, `CCXTVenueAdapter`, `DatabentoVenueAdapter`) |
| **Historical & Real-Time News / Filings Firehose** | **FNSPID** (15M+ aligned news/price rows), **SEC EDGAR** (8-K, 10-Q, 10-K, Form 4), **GDELT** (15-min global events/tone), **FRED / Finnhub / Tiingo / Polygon (Massive) / RSS** | Point-in-time news, filings, macro tone, and corporate catalyst feeds | `natlang_neuralese.trading.feeds` (`load_fnspid_news_csv`, `SECEdgarLiveFeed`, `parse_gdelt_events_csv`), `natlang_neuralese.trading.live_feeds` (`FinnhubNewsClient`, `FREDMacroClient`, `MultiRSSFeedAggregator`, `LiveFeedOrchestrator`), `natlang_neuralese.trading.historical_acquire` |
| **Quantitative Pricing & Derivatives** | **QuantLib** (optional bridge), built-in BSM + CRR American binomial + 1st/2nd-order Greeks + IV solver | Options chain pricing, implied volatility, portfolio Greeks ($\Delta, \Gamma, \Theta, \mathcal{V}, \rho$, Vanna, Volga, Charm), multi-leg combos, futures/perp margin & funding | `natlang_neuralese.trading.instruments` |
| **Portfolio Construction & Risk** | **Riskfolio-Lib** & **Microsoft Qlib** patterns (optional bridges), built-in HRP / Black-Litterman / Ledoit-Wolf / Kelly / CVaR | Covariance shrinkage, Hierarchical Risk Parity, Black-Litterman view blending, factor beta/alpha attribution, VaR/CVaR | `natlang_neuralese.trading.analytics` |
| **Neuralese Compression & Memory** | NatLang `view` (`natlang_neuralese.view`) + Shared Graded Lattice Memory v4.6 (`lattice_memory.py`, `position_memory.py`, `fwem_memory.py`) | Constant-token rolling market ticker + hierarchical news digest + deep lattice recall with staleness decay & point-in-time scopes | `natlang_neuralese.trading.compression` |
| **Continual Multi-Horizon RL & Evolution** | NatLang `evolve` (`ts-host/src/evolution`), Dr. GRPO / IcePop (`rl/grpo.py`), Disaggregated RL (`train/disaggregated_rl.py`), JOLT+ Privileged Hindsight (`rl/jolt.py`) | Asynchronous pending-horizon settlement, parallel shadow-portfolio GRPO groups, lag-aware importance clipping, hindsight self-teaching, walk-forward multi-regime admission | `natlang_neuralese.trading.horizon_ledger`, `ts-host/src/evolution/horizon-ledger.ts`, `rl/tinker_rubrics.py` |

---

## 2. NatLang-Native Component Decomposition

Every unit of the trading system is explicitly classified below:

| Component | Form | Location | Rationale |
| --- | --- | --- | --- |
| **Market Regime Classification** | `.nl` function | `domains/trading/kernel/classifyMarketRegime.nl` | Interpreting cross-asset breadth, vol surface, macro news, and liquidity regime is semantic policy, not a fixed threshold formula. |
| **News & Catalyst Firehose Triage** | `.nl` function | `domains/trading/kernel/triageNewsFirehose.nl` | Distinguishing material surprises from priced-in noise, identifying supply-chain/sector spillovers, and flagging rumor risk requires language reasoning over compressed views + lattice memory. |
| **Multi-Horizon Trade Plan Construction** | `.nl` function | `domains/trading/kernel/constructTradePlan.nl` | Choosing direction, asset/instrument structure (equity, spread, options combo, pairs, futures, or `HOLD`), horizon, catalyst thesis, and invalidation level is strategic policy. |
| **Settled Cohort Retrospective Diagnosis** | `.nl` function | `domains/trading/kernel/diagnoseSettledCohort.nl` | Separating irreducible market noise from systematic edge decay across settled trade clusters is semantic diagnosis for the living-domain Architect. |
| **Causal Best-Trades Hindsight OPSD Analyst** | `.nl` function | `domains/trading/kernel/analyzeBestTradesHindsight.nl` | Deciding whether an ex-post best trade of the day had credible pre-entry causal sources vs an unforeseeable post-entry shock, and synthesizing leak-free forward reasoning for JOLT+ OPSD, is semantic policy. |
| **Strategy Package Router** | `.nl` function | `domains/trading/kernel/routeTradingPackages.nl` | Dynamic routing across event-driven, options/volatility, stat-arb, and risk/execution specialist playbooks. |
| **Event-Driven Catalyst Alpha** | `.nl` package | `domains/trading/packages/event-catalyst-alpha/` | Specialized playbooks for earnings revisions, 8-K filings, M&A spreads, regulatory/FDA catalysts, and macro prints. |
| **Options & Volatility Surface** | `.nl` package | `domains/trading/packages/options-volatility-surface/` | Specialized playbooks for IV skew/term-structure trades, delta-hedged gamma, defined-risk spreads, and tail hedging. |
| **Cross-Asset Stat-Arb & Pairs** | `.nl` package | `domains/trading/packages/cross-asset-stat-arb/` | Specialized playbooks for cointegrated pairs, sector-neutral factor baskets, and cross-asset dispersion. |
| **Portfolio Risk & Execution Policy** | `.nl` + crisp helper | `domains/trading/packages/portfolio-risk-and-execution/` | Natural-language execution/hedging guidance paired with exact TypeScript math (`riskMath.ts`) for Greeks, Kelly/vol-target sizing, slippage estimation, and pre-trade limit checks. |
| **OMS / EMS / RMS & Paper/Shadow Broker** | Crisp service | `natlang_neuralese/trading/execution.py` | Exact accounting, order matching, Almgren-Chriss impact, borrow/funding accrual, margin calls, and hard pre-trade risk limits must be exact and isolated outside the agent workspace. |
| **Instruments, Greeks & Margin Engine** | Crisp library | `natlang_neuralese/trading/instruments.py` | Exact closed-form/binomial derivatives math, implied vol root-finding, and multi-leg combo margin rules. |
| **Factor Attribution, HRP & Black-Litterman** | Crisp library | `natlang_neuralese/trading/analytics.py` | Exact numerical linear algebra for shrinkage covariance, HRP bisection, Black-Litterman posteriors, VaR/CVaR, and OLS alpha/beta attribution. |
| **Point-in-Time Replay Clock & Anonymizer** | Crisp service | `natlang_neuralese/trading/feeds.py` | Guarantees zero look-ahead bias (hard timestamp barrier) and deterministic per-episode ticker/date/price anonymization to defeat LLM pre-training contamination. |
| **Neuralese Ticker/News Compressor & SFT Builder** | Crisp plumbing + Neuralese `view` / Lattice | `natlang_neuralese/trading/compression.py` | Exact token-budget framing, chunk-and-combine view planning, lattice scope isolation (`pit:<ts>`), and prompted readout SFT + counterfactual swap generation. |
| **Asynchronous Horizon Ledger & Shadow GRPO** | Crisp durability (Python + TypeScript) | `natlang_neuralese/trading/horizon_ledger.py`, `ts-host/src/evolution/horizon-ledger.ts` | Atomic durability for pending multi-horizon trades, parallel shadow-portfolio settlement, lag-aware off-policy weighting, JOLT+ privileged hindsight assembly, and walk-forward multi-regime admission gating. |

---

## 3. Core Invariants

1. **Strict Point-in-Time Isolation:** Neither tool calls, market snapshots, news queries, Experience KB entries, nor Shared Graded Lattice lookups may ever access data stamped after the active decision timestamp $t$.
2. **Anti-Contamination Replay:** Historical episodes remap symbols, entity names, dates, and price scales deterministically while preserving exact returns, ratios, volatility, and intraday session timing.
3. **Hard Crisp Risk Guardrails Outside the Model:** Position caps, gross/net leverage caps, sector/Greek limits, fat-finger collars, and drawdown kill-switches are enforced unconditionally in the RMS before any order enters the matching engine or broker API.
4. **Zero-Beta-Noise Live GRPO via Shadow Portfolios:** Every live decision tick evaluates $G \ge 2$ parallel candidate trade plans plus a mandatory `HOLD/BENCHMARK` anchor in identical shadow portfolios against the exact same realized future market path.
5. **Exposure-Adjusted Alpha & Horizon-Stratified Lag-Aware RL:** Rewards are grouped strictly within matching horizons, measure beta-neutral idiosyncratic alpha + net return normalized by deployed risk volatility (so market-neutral pairs and risk-sized active positions beat `HOLD` when profitable while passive beta remains unhackable), and clip/decay importance weights by policy lag when slow horizons settle after newer weight updates.
6. **Crisp Quantitative Feature Fusion Inside the NatLang Kernel:** Every decision tick computes crisp cross-sectional relative strength (`RS5`/`RS20`/`MOM_Z`), cointegrated pairs spread z-scores & half-lives (`TOP_PAIRS_SIGNALS`), volatility-targeted unit weights (`VT_W`), bar dollar-liquidity (`$VOL`), and live-vs-stale session flags, delivering them directly to both `triageNewsFirehose.nl` and `constructTradePlan.nl` alongside routed specialist playbooks.
7. **Continuous Readout Fidelity Anchor:** Ongoing RL training mixes live prompted-readout SFT self-supervision (10–20%) so noisy market rewards never erode the Neuralese compressor's factual or numerical precision.
8. **Cluster-Triggered, Walk-Forward Gated Evolution:** The living-domain Architect intervenes on statistically meaningful settled failure clusters (never single noisy trades) and every domain edit must clear multi-regime walk-forward replay before promotion.
9. **Bi-Temporal Grounding & Authority-Aware Supersession:** Every running-input item and Lattice KB entry carries monotonic sequence numbers, relative-age buckets, valid-time expiry, source authority tier, and supersession lineage; stale superseded entries are tombstoned in the Lattice KB, shallow/deep Lattice depths use multi-timescale staleness decay, and SFT readout trains explicitly on 8 temporal/supersession task families (including paired timestamp-swap counterfactuals).
