import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import {
  FourChannelExporter,
  HorizonSettlementLedger,
  classifyHorizonBucket,
  computeHorizonStratifiedDrGrpo,
  detectSettledFailureClusters,
  evaluateWalkForwardRegimeGate,
  scoreTradingHorizonOutcome,
  settleDueHorizonsAndExport,
} from '../dist/evolution/index.js';
import { checkDomainAndPackages } from '../dist/compiler/project.js';
import { nodeProjectFiles } from '../dist/compiler/node-project.js';
import { discoverDomainPackages, matchDomainPackages } from '../dist/package/domain-packages.js';
import { evolveCommand } from '../dist/cli/evolve.js';
import {
  blackScholesGreeks,
  checkProposedWeightLimits,
  estimateImpactBps,
  fractionalKellyWeight,
} from '../../domains/trading/packages/portfolio-risk-and-execution/riskMath.ts';

const REPO_ROOT = resolve(import.meta.dirname, '..', '..');

test('HorizonSettlementLedger persists, settles asynchronously, computes lag-aware shadow GRPO, and exports four-channel stream', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-horizon-ledger-'));
  try {
    const ledgerPath = join(dir, 'pending.jsonl');
    const outDir = join(dir, 'four-channel');
    const ledger = new HorizonSettlementLedger(ledgerPath);
    const exporter = new FourChannelExporter({ outDir });

    const t0 = 1_735_689_600_000;
    const h4 = 4 * 3600 * 1000;
    assert.equal(classifyHorizonBucket(h4), 'intraday_4h');

    // Register a shadow group of 3 candidates (2 directional + 1 HOLD anchor) + 1 holdout item
    ledger.register({
      decisionId: 'shg_1_c0',
      shadowGroupId: 'shg_1',
      candidateIndex: 0,
      isAnchorHold: false,
      domain: 'trading',
      split: 'train',
      decisionTsMs: t0,
      horizonMs: h4,
      policyVersion: 10,
      regimeTag: 'earnings_shock',
      strategyTag: 'event_catalyst',
      prompt: 'PORTFOLIO_ANCHOR ...',
      activeSoftStates: ['nzs1_mkt_01', 'nzs1_news_01'],
    });
    ledger.register({
      decisionId: 'shg_1_c1',
      shadowGroupId: 'shg_1',
      candidateIndex: 1,
      isAnchorHold: false,
      domain: 'trading',
      split: 'train',
      decisionTsMs: t0,
      horizonMs: h4,
      policyVersion: 10,
      regimeTag: 'earnings_shock',
      strategyTag: 'pairs_spread',
      prompt: 'PORTFOLIO_ANCHOR ...',
    });
    ledger.register({
      decisionId: 'shg_1_c2',
      shadowGroupId: 'shg_1',
      candidateIndex: 2,
      isAnchorHold: true,
      domain: 'trading',
      split: 'train',
      decisionTsMs: t0,
      horizonMs: h4,
      policyVersion: 10,
      regimeTag: 'earnings_shock',
      strategyTag: 'hold_anchor',
      prompt: 'PORTFOLIO_ANCHOR ...',
    });
    ledger.register({
      decisionId: 'shg_holdout_c0',
      shadowGroupId: 'shg_holdout',
      candidateIndex: 0,
      isAnchorHold: false,
      domain: 'trading',
      split: 'holdout',
      decisionTsMs: t0,
      horizonMs: h4,
      policyVersion: 10,
      regimeTag: 'earnings_shock',
      strategyTag: 'event_catalyst',
      prompt: 'HOLDOUT',
    });

    // Not due yet before horizon passes
    assert.equal(ledger.dueAt(t0 + h4 - 1000).length, 0);
    assert.equal(ledger.dueAt(t0 + h4).length, 4);

    const returnsById = {
      shg_1_c0: { ret: 0.045, dd: 0.005 },
      shg_1_c1: { ret: -0.025, dd: 0.03 },
      shg_1_c2: { ret: 0.0, dd: 0.0 },
      shg_holdout_c0: { ret: 0.02, dd: 0.005 },
    };

    const settledOut = await settleDueHorizonsAndExport({
      ledger,
      nowTsMs: t0 + h4,
      exporter,
      currentPolicyVersion: 13,
      settleFn: (rec) => {
        const sim = returnsById[rec.decisionId];
        const scored = scoreTradingHorizonOutcome({
          portfolioReturn: sim.ret,
          benchmarkReturn: 0.005,
          windowVolatility: 0.015,
          maxIntraHorizonDrawdown: sim.dd,
          costDragRatio: rec.isAnchorHold ? 0 : 0.0008,
          isHoldAction: rec.isAnchorHold,
        });
        return {
          ...scored,
          metrics: {
            totalReturn: sim.ret,
            benchmarkReturn: 0.005,
            excessReturn: sim.ret - 0.005,
            maxDrawdown: sim.dd,
            windowVolatility: 0.015,
            costDragRatio: rec.isAnchorHold ? 0 : 0.0008,
          },
          privilegedHindsightBlock: '<|natlang_privileged_hindsight|>autopsy</|natlang_privileged_hindsight|>',
        };
      },
    });

    assert.equal(settledOut.settledRecords.length, 4);
    assert.equal(settledOut.exportedCount, 3); // holdout strictly blocked from FourChannelExporter!
    assert.equal(settledOut.grpoBatch.datumCount, 3);
    assert.equal(settledOut.grpoBatch.skippedIneligible, 1);

    // Centered Dr. GRPO advantages sum to 0 and positive alpha beats losing candidate
    const advSum = settledOut.grpoBatch.datums.reduce((a, d) => a + d.advantage, 0);
    assert.ok(Math.abs(advSum) < 1e-9);
    const d0 = settledOut.grpoBatch.datums.find((d) => d.decisionId === 'shg_1_c0');
    const d1 = settledOut.grpoBatch.datums.find((d) => d.decisionId === 'shg_1_c1');
    assert.ok(d0.advantage > 0 && d1.advantage < 0);
    assert.equal(d0.policyLag, 3);
    assert.ok(d0.lagWeight < 1 && d0.lagWeight > 0.8);

    // Reload from disk and verify CLI `natlang evolve settle`
    const reloaded = new HorizonSettlementLedger(ledgerPath);
    assert.equal(reloaded.settled().length, 4);
    const fcFile = join(outDir, 'executor_trajectories.jsonl');
    assert.ok(existsSync(fcFile));
    const lines = readFileSync(fcFile, 'utf8').trim().split('\n');
    assert.equal(lines.length, 3);
    const firstExported = JSON.parse(lines[0]);
    assert.equal(firstExported.shadowGroupId, 'shg_1');
    assert.equal(firstExported.regimeTag, 'earnings_shock');

    // Run `natlang evolve settle --ledger ... --json`
    const code = await evolveCommand(['settle', '--ledger', ledgerPath, '--policy-version', '13', '--json']);
    assert.equal(code, 0);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Cluster-triggered Architect detection ignores single losses and fires on statistically negative cohorts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-clusters-'));
  try {
    const ledger = new HorizonSettlementLedger(join(dir, 'l.jsonl'));
    const t0 = 1_735_689_600_000;
    for (let i = 0; i < 10; i++) {
      const rec = ledger.register({
        decisionId: `bad_${i}`,
        shadowGroupId: `g_${i}`,
        candidateIndex: 0,
        isAnchorHold: false,
        domain: 'trading',
        split: 'train',
        decisionTsMs: t0 + i * 1000,
        horizonMs: 3600_000,
        policyVersion: 1,
        regimeTag: 'macro_rate_shock',
        strategyTag: 'event_catalyst',
        prompt: 'p',
      });
      ledger.markSettled(rec.decisionId, t0 + 5000_000, {
        reward: -0.45 - (i % 3) * 0.05,
        passed: false,
        excessReturn: -0.02,
        volNormalizedAlpha: -1.3,
        drawdownPenalty: 0.1,
        costPenalty: 0.01,
        rmsPenalty: 0,
        metrics: {
          totalReturn: -0.025,
          benchmarkReturn: -0.005,
          excessReturn: -0.02,
          maxDrawdown: 0.04,
          windowVolatility: 0.015,
          costDragRatio: 0.001,
        },
      });
    }
    const clusters = detectSettledFailureClusters(ledger.settled(), { minSamples: 8 });
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].regimeTag, 'macro_rate_shock');
    assert.ok(clusters[0].tStat < -5);

    const gatePass = evaluateWalkForwardRegimeGate([
      { regimeTag: 'bull_trend', baselineScore: 0.2, candidateScore: 0.35, candidateMaxDrawdown: 0.04 },
      { regimeTag: 'bear_drawdown', baselineScore: -0.1, candidateScore: 0.05, candidateMaxDrawdown: 0.08 },
      { regimeTag: 'macro_rate_shock', baselineScore: 0.0, candidateScore: 0.08, candidateMaxDrawdown: 0.07 },
    ]);
    assert.equal(gatePass.admitted, true);

    const gateFail = evaluateWalkForwardRegimeGate([
      { regimeTag: 'bull_trend', baselineScore: 0.2, candidateScore: 0.45, candidateMaxDrawdown: 0.04 },
      { regimeTag: 'bear_drawdown', baselineScore: 0.0, candidateScore: -0.4, candidateMaxDrawdown: 0.25 },
    ]);
    assert.equal(gateFail.admitted, false);

    // High multiple-testing trial count (selection-bias haircut) rejects noisy marginal lift
    const gateNoisy = evaluateWalkForwardRegimeGate(
      [
        { regimeTag: 'bull_trend', baselineScore: 0.1, candidateScore: 0.22, candidateMaxDrawdown: 0.04 },
        { regimeTag: 'bear_drawdown', baselineScore: 0.1, candidateScore: 0.04, candidateMaxDrawdown: 0.05 },
        { regimeTag: 'sideways', baselineScore: 0.1, candidateScore: 0.11, candidateMaxDrawdown: 0.04 },
      ],
      { numTrials: 100 },
    );
    assert.equal(gateNoisy.admitted, false);
    assert.ok(gateNoisy.multipleTestingAdjustedLift < gateNoisy.aggregateLift);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('domains/trading compiles cleanly with NatLang domain compiler and routes packages properly', async () => {
  const tradingRoot = join(REPO_ROOT, 'domains', 'trading');
  const pkgs = discoverDomainPackages(tradingRoot);
  assert.equal(pkgs.length, 4);

  const matched = matchDomainPackages(pkgs, {
    domain: 'trading',
    tags: ['options', 'greeks', 'risk', 'earnings'],
    text: 'Construct a defined-risk iron condor for earnings vol crush under portfolio risk limits.',
  });
  const ids = matched.map((m) => m.pkg.name);
  assert.ok(ids.includes('trading-options-volatility-surface'));
  assert.ok(ids.includes('trading-portfolio-risk-and-execution'));
  assert.ok(ids.includes('trading-event-catalyst-alpha'));

  const check = checkDomainAndPackages(tradingRoot, { files: nodeProjectFiles });
  const errors = check.diagnostics.filter((d) => d.severity === 'error');
  assert.equal(errors.length, 0, `Unexpected domain errors: ${JSON.stringify(errors)}`);

  // Verify `natlang evolve inspect` and `route` work cleanly on `domains/trading`
  assert.equal(await evolveCommand(['inspect', tradingRoot, '--json']), 0);
  assert.equal(await evolveCommand(['route', tradingRoot, '--domain', 'trading', '--tag', 'options', '--tag', 'earnings', '--json']), 0);

  // Verify crisp TypeScript helper `riskMath.ts` (put-call parity, Kelly, impact, pre-trade limits)
  const call = blackScholesGreeks(100, 100, 0.5, 0.05, 0.25, 'call');
  const put = blackScholesGreeks(100, 100, 0.5, 0.05, 0.25, 'put');
  const parityErr = Math.abs(call.price - put.price - (100 - 100 * Math.exp(-0.05 * 0.5)));
  assert.ok(parityErr < 1e-6, `Put-call parity error too large: ${parityErr}`);
  assert.ok(fractionalKellyWeight(0.12, 0.2, 0.25, 0.15) > 0);
  assert.ok(estimateImpactBps(5000, 100000, 0.02) > 2.0);
  const limFail = checkProposedWeightLimits({
    currentSymbolWeight: 0.15,
    weightDelta: 0.10,
    currentGrossLeverage: 1.0,
    currentNetLeverage: 0.5,
    currentSectorWeight: 0.2,
    bounds: { maxSingleWeight: 0.2, maxGrossLeverage: 2.0, maxNetLeverage: 1.25, maxSectorWeight: 0.4 },
  });
  assert.equal(limFail.ok, false);
});

test('HorizonSettlementLedger and natlang evolve settle normalize Python snake_case PendingHorizonLedger JSONL identically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'natlang-py-ledger-compat-'));
  try {
    const pyLedgerPath = join(dir, 'pending_horizons.jsonl');
    const outDir = join(dir, 'four-channel');
    const t0Sec = 1_735_689_600.0;
    const horizonSec = 14400.0;

    // Emit realistic Python PendingHorizonDecision JSONL lines (initial pending + settled overwrite + failure cluster + holdout)
    const lines = [
      // Initial pending write for c0 (later superseded by settled line)
      {
        schema: 'natlang.trading.pending-horizon/1',
        decision_id: 'shg_py_1_c0',
        shadow_group_id: 'shg_py_1',
        candidate_index: 0,
        is_anchor_hold: false,
        decision_ts: t0Sec,
        horizon_seconds: horizonSec,
        settle_ts: t0Sec + horizonSec,
        horizon_bucket: 'intraday_4h',
        policy_version: 10,
        regime_tag: 'earnings_shock',
        split: 'train',
        domain: 'trading',
        strategy_tag: 'event_catalyst',
        catalyst_category: 'earnings',
        actions: [{ symbol: 'NVDA', side: 'buy', qty: 100 }],
        compressed_state_ref: {
          crisp_portfolio_anchor: 'PORTFOLIO_ANCHOR equity=1000000',
          market_state_block_id: 'nzs1_mkt_py',
          news_state_block_id: 'nzs1_news_py',
        },
        retrieved_kb_ids: ['kb_1'],
        window_vol_estimate: 0.015,
        settled: false,
        settled_ts: null,
        settlement_result: null,
      },
      // Settled update for c0
      {
        schema: 'natlang.trading.pending-horizon/1',
        decision_id: 'shg_py_1_c0',
        shadow_group_id: 'shg_py_1',
        candidate_index: 0,
        is_anchor_hold: false,
        decision_ts: t0Sec,
        horizon_seconds: horizonSec,
        settle_ts: t0Sec + horizonSec,
        horizon_bucket: 'intraday_4h',
        policy_version: 10,
        regime_tag: 'earnings_shock',
        split: 'train',
        domain: 'trading',
        strategy_tag: 'event_catalyst',
        catalyst_category: 'earnings',
        actions: [{ symbol: 'NVDA', side: 'buy', qty: 100 }],
        compressed_state_ref: {
          crisp_portfolio_anchor: 'PORTFOLIO_ANCHOR equity=1000000',
          market_state_block_id: 'nzs1_mkt_py',
          news_state_block_id: 'nzs1_news_py',
        },
        retrieved_kb_ids: ['kb_1'],
        window_vol_estimate: 0.015,
        settled: true,
        settled_ts: t0Sec + horizonSec,
        settlement_result: {
          reward: 0.65,
          passed: true,
          excess_return: 0.035,
          vol_normalized_alpha: 2.33,
          drawdown_penalty: 0.01,
          cost_penalty: 0.002,
          rms_penalty: 0.0,
          cost_drag_ratio: 0.001,
          rms_rejections: 0,
          kill_switch_active: false,
          metrics: {
            total_return: 0.04,
            benchmark_return: 0.005,
            excess_return: 0.035,
            max_drawdown: 0.005,
            sharpe: 2.1,
            sortino: 3.0,
          },
          privileged_hindsight_block: '<|natlang_privileged_hindsight|>py autopsy</|natlang_privileged_hindsight|>',
        },
      },
      // Settled HOLD anchor in same group/bucket
      {
        schema: 'natlang.trading.pending-horizon/1',
        decision_id: 'shg_py_1_c1',
        shadow_group_id: 'shg_py_1',
        candidate_index: 1,
        is_anchor_hold: true,
        decision_ts: t0Sec,
        horizon_seconds: horizonSec,
        settle_ts: t0Sec + horizonSec,
        horizon_bucket: 'intraday_4h',
        policy_version: 10,
        regime_tag: 'earnings_shock',
        split: 'train',
        domain: 'trading',
        strategy_tag: 'hold_anchor',
        catalyst_category: 'anchor',
        actions: [],
        compressed_state_ref: { crisp_portfolio_anchor: 'PORTFOLIO_ANCHOR equity=1000000' },
        window_vol_estimate: 0.015,
        settled: true,
        settled_ts: t0Sec + horizonSec,
        settlement_result: {
          reward: -0.15,
          passed: false,
          excess_return: -0.005,
          vol_normalized_alpha: -0.33,
          drawdown_penalty: 0.0,
          cost_penalty: 0.0,
          rms_penalty: 0.0,
          cost_drag_ratio: 0.0,
          rms_rejections: 0,
          kill_switch_active: false,
          metrics: {
            total_return: 0.0,
            benchmark_return: 0.005,
            excess_return: -0.005,
            max_drawdown: 0.0,
          },
        },
      },
      // Holdout record must be excluded from GRPO and four-channel export
      {
        schema: 'natlang.trading.pending-horizon/1',
        decision_id: 'shg_py_holdout_c0',
        shadow_group_id: 'shg_py_holdout',
        candidate_index: 0,
        is_anchor_hold: false,
        decision_ts: t0Sec,
        horizon_seconds: horizonSec,
        settle_ts: t0Sec + horizonSec,
        horizon_bucket: 'intraday_4h',
        policy_version: 10,
        regime_tag: 'earnings_shock',
        split: 'holdout',
        domain: 'trading',
        strategy_tag: 'event_catalyst',
        compressed_state_ref: { crisp_portfolio_anchor: 'HOLDOUT' },
        settled: true,
        settled_ts: t0Sec + horizonSec,
        settlement_result: {
          reward: 0.5,
          passed: true,
          excess_return: 0.02,
          vol_normalized_alpha: 1.3,
          drawdown_penalty: 0.0,
          cost_penalty: 0.0,
          rms_penalty: 0.0,
          metrics: { total_return: 0.025, benchmark_return: 0.005, excess_return: 0.02, max_drawdown: 0.002 },
        },
      },
    ];

    // Add 8 settled losing decisions in macro_rate_shock to trigger failure cluster detection
    for (let i = 0; i < 8; i++) {
      lines.push({
        schema: 'natlang.trading.pending-horizon/1',
        decision_id: `shg_py_bad_${i}_c0`,
        shadow_group_id: `shg_py_bad_${i}`,
        candidate_index: 0,
        is_anchor_hold: false,
        decision_ts: t0Sec + i * 3600,
        horizon_seconds: 3600,
        settle_ts: t0Sec + (i + 1) * 3600,
        horizon_bucket: 'intraday_1h',
        policy_version: 10,
        regime_tag: 'macro_rate_shock',
        split: 'train',
        domain: 'trading',
        strategy_tag: 'mean_reversion_twap',
        compressed_state_ref: { crisp_portfolio_anchor: 'BAD' },
        settled: true,
        settled_ts: t0Sec + (i + 1) * 3600,
        settlement_result: {
          reward: -0.4 - (i % 3) * 0.05,
          passed: false,
          excess_return: -0.02,
          vol_normalized_alpha: -1.4,
          drawdown_penalty: 0.08,
          cost_penalty: 0.01,
          rms_penalty: 0.0,
          metrics: { total_return: -0.025, benchmark_return: -0.005, excess_return: -0.02, max_drawdown: 0.04 },
        },
      });
    }

    writeFileSync(pyLedgerPath, `${lines.map((l) => JSON.stringify(l)).join('\n')}\n`, 'utf8');

    const ledger = new HorizonSettlementLedger(pyLedgerPath);
    assert.equal(ledger.pending().length, 0);
    assert.equal(ledger.settled().length, 11);

    const rec0 = ledger.get('shg_py_1_c0');
    assert.ok(rec0);
    assert.equal(rec0.schema, 'natlang.evolve.pending-horizon/1');
    assert.equal(rec0.decisionTsMs, t0Sec * 1000);
    assert.equal(rec0.horizonMs, horizonSec * 1000);
    assert.equal(rec0.settleTsMs, (t0Sec + horizonSec) * 1000);
    assert.equal(rec0.prompt, 'PORTFOLIO_ANCHOR equity=1000000');
    assert.deepEqual(rec0.activeSoftStates, ['nzs1_mkt_py', 'nzs1_news_py']);
    assert.equal(rec0.settlement?.reward, 0.65);
    assert.equal(rec0.settlement?.excessReturn, 0.035);
    assert.equal(rec0.settlement?.metrics.totalReturn, 0.04);
    assert.equal(rec0.settlement?.metrics.benchmarkReturn, 0.005);

    const grpo = computeHorizonStratifiedDrGrpo(ledger.settled(), { currentPolicyVersion: 12 });
    assert.equal(grpo.datumCount, 2);
    assert.equal(grpo.groupCount, 1);
    assert.equal(grpo.skippedIneligible, 1);
    const adv0 = grpo.datums.find((d) => d.decisionId === 'shg_py_1_c0');
    const adv1 = grpo.datums.find((d) => d.decisionId === 'shg_py_1_c1');
    assert.ok(adv0 && adv1);
    assert.ok(Math.abs(adv0.advantage - 0.4) < 1e-9);
    assert.ok(Math.abs(adv1.advantage + 0.4) < 1e-9);
    assert.equal(adv0.policyLag, 2);

    const clusters = detectSettledFailureClusters(ledger.settled(), { minSamples: 8 });
    assert.equal(clusters.length, 1);
    assert.equal(clusters[0].regimeTag, 'macro_rate_shock');
    assert.equal(clusters[0].strategyTag, 'mean_reversion_twap');
    assert.equal(clusters[0].horizonBucket, 'intraday_1h');

    // Verify `natlang evolve settle` CLI works end-to-end on Python JSONL and exports train-only four-channel rows
    const exitCode = await evolveCommand([
      'settle',
      '--ledger',
      pyLedgerPath,
      '--policy-version',
      '12',
      '--out',
      outDir,
      '--json',
    ]);
    assert.equal(exitCode, 0);
    const exportedLines = readFileSync(join(outDir, 'executor_trajectories.jsonl'), 'utf8').trim().split('\n');
    assert.equal(exportedLines.length, 10); // 11 settled minus 1 holdout
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('scoreTradingHorizonOutcome enforces exposure-adjusted beta-neutral alpha and anti-hack invariants', () => {
  // Market-neutral pairs spread making +35 bps in a +1.5% bull market beats HOLD decisively
  const pairsWin = scoreTradingHorizonOutcome({
    portfolioReturn: 0.0035,
    benchmarkReturn: 0.015,
    windowVolatility: 0.015,
    maxIntraHorizonDrawdown: 0.001,
    costDragRatio: 0.0002,
    netExposure: 0.0,
    grossExposure: 0.2,
  });
  const holdBull = scoreTradingHorizonOutcome({
    portfolioReturn: 0.0,
    benchmarkReturn: 0.015,
    windowVolatility: 0.015,
    maxIntraHorizonDrawdown: 0.0,
    costDragRatio: 0.0,
    isHoldAction: true,
  });
  assert.equal(pairsWin.passed, true);
  assert.ok(pairsWin.reward > 0.35);
  assert.ok(pairsWin.reward > holdBull.reward);

  // Passive 20% SPY beta in bull market scores <= 0 (unhackable)
  const passiveBeta = scoreTradingHorizonOutcome({
    portfolioReturn: 0.0029,
    benchmarkReturn: 0.015,
    windowVolatility: 0.015,
    maxIntraHorizonDrawdown: 0.001,
    costDragRatio: 0.0001,
    netExposure: 0.2,
    grossExposure: 0.2,
  });
  assert.equal(passiveBeta.passed, false);
  assert.ok(passiveBeta.reward <= 0);

  // Money-losing short in bull market scores < 0 (unhackable)
  const losingShort = scoreTradingHorizonOutcome({
    portfolioReturn: -0.001,
    benchmarkReturn: 0.02,
    windowVolatility: 0.015,
    maxIntraHorizonDrawdown: 0.002,
    costDragRatio: 0.0002,
    netExposure: -0.1,
    grossExposure: 0.1,
  });
  assert.equal(losingShort.passed, false);
  assert.ok(losingShort.reward < 0);

  // Degenerate empty trade (action='trade' with 0 deployed capital) must score strictly below HOLD
  const emptyTrade = scoreTradingHorizonOutcome({
    portfolioReturn: 0.0,
    benchmarkReturn: 0.02,
    windowVolatility: 0.015,
    maxIntraHorizonDrawdown: 0.0,
    costDragRatio: 0.0,
    isHoldAction: false,
    netExposure: 0.0,
    grossExposure: 0.0,
  });
  assert.equal(emptyTrade.passed, false);
  assert.ok(emptyTrade.reward < holdBull.reward);
  assert.ok(emptyTrade.reward <= -0.05);
});
