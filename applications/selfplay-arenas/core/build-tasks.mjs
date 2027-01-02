#!/usr/bin/env node
// Materializes starter faction workspaces (including `API_REFERENCE.md` and `types.d.ts`) and `natlang evolve` task suites
// (`all_worlds.json`, `train.json`, `sanity.json`, `holdout.json`, `generalization_train.json`,
// `generalization_holdout.json`) for all 312 competitive multi-agent complex world games across 26 families!
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allWorlds, ENGINE_FAMILIES } from './registry.mjs'
import { renderApiReferenceMarkdown, renderEngineContractDts } from './introspect-engine.mjs'

export { renderApiReferenceMarkdown, renderEngineContractDts }

const ROOT = resolve(import.meta.dirname, '..')
const REPO_ROOT = resolve(ROOT, '..', '..')
const WORKSPACES_ROOT = join(ROOT, 'workspaces')
const TASKS_ROOT = join(REPO_ROOT, 'domains', 'game-arenas', 'tasks')
const VERIFY_SCRIPT = join(import.meta.dirname, 'verify-match.mjs')

const FAMILY_PACKAGES = {
  'grand-strategy-hex': ['spatial-grand-strategy', 'swarm-delegation'],
  'guild-markets': ['market-and-colony-economy', 'swarm-delegation'],
  'fleet-armada': ['spatial-grand-strategy', 'swarm-delegation'],
  'colony-frontier': ['market-and-colony-economy', 'swarm-delegation'],
  'syndicate-espionage': ['stealth-and-info-warfare', 'swarm-delegation'],
  'dungeon-lords': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'ecological-dominion': ['market-and-colony-economy', 'swarm-delegation'],
  'maritime-archipelago': ['spatial-grand-strategy', 'swarm-delegation'],
  'cyber-grid-wars': ['stealth-and-info-warfare', 'swarm-delegation'],
  'civic-chronicle': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'rail-barons': ['market-and-colony-economy', 'swarm-delegation'],
  'arcane-conclave': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'orbital-megastructure': ['spatial-grand-strategy', 'swarm-delegation'],
  'nomad-steppe': ['spatial-grand-strategy', 'swarm-delegation'],
  'bio-lab-crisis': ['asymmetric-coalition-politics', 'swarm-delegation'],
  'causal-alchemy-lab': ['scientific-causal-discovery', 'swarm-delegation'],
  'forensic-syndicate': ['formal-deduction-and-consensus', 'swarm-delegation'],
  'oracle-exchange': ['mechanism-design-and-negotiation', 'swarm-delegation'],
  'byzantine-mesh': ['formal-deduction-and-consensus', 'swarm-delegation'],
  'treaty-tribunal': ['mechanism-design-and-negotiation', 'swarm-delegation'],
  'tactical-board-gauntlet': ['algorithmic-search-and-optimization', 'swarm-delegation'],
  'foundry-scheduler': ['algorithmic-search-and-optimization', 'swarm-delegation'],
  'bug-bounty-duel': ['formal-deduction-and-consensus', 'algorithmic-search-and-optimization', 'swarm-delegation'],
  'drone-swarm-control': ['algorithmic-search-and-optimization', 'spatial-grand-strategy', 'swarm-delegation'],
  'spectrum-auction-house': ['mechanism-design-and-negotiation', 'algorithmic-search-and-optimization', 'swarm-delegation'],
  'kepler-observatory': ['scientific-causal-discovery', 'swarm-delegation'],
}

function selectDistinctTrainWorlds(trainWorlds, count = 3) {
  if (trainWorlds.length <= count) return [...trainWorlds]
  const indices = [0, Math.floor((trainWorlds.length - 1) / 2), trainWorlds.length - 1]
  const picked = []
  const seen = new Set()
  for (const idx of indices) {
    const w = trainWorlds[idx]
    if (w && !seen.has(w.id)) {
      seen.add(w.id)
      picked.push(w)
    }
  }
  for (const w of trainWorlds) {
    if (picked.length >= count) break
    if (!seen.has(w.id)) {
      seen.add(w.id)
      picked.push(w)
    }
  }
  return picked.slice(0, count)
}

export function buildAllArenaTasks({ write = true } = {}) {
  if (write) {
    mkdirSync(WORKSPACES_ROOT, { recursive: true })
    mkdirSync(TASKS_ROOT, { recursive: true })
  }

  const all = allWorlds()
  const tasks = []

  for (const { family, engine, world } of all) {
    const targetFaction = world.factions[0]
    const wsDir = join(WORKSPACES_ROOT, world.id)
    const weakBase = engine.baselineCodebase(world, targetFaction.id, 'weak_baseline')

    const brief = [
      `# ${world.title} (${world.id})`,
      '',
      `- **Engine Family**: ${engine.FAMILY_META.title} (\`${family}\` · ${engine.FAMILY_META.genre})`,
      `- **Your Faction**: **${targetFaction.name}** (\`${targetFaction.id}\`) — *${targetFaction.personality}*`,
      `- **Rivals**: ${world.factions
        .slice(1)
        .map((f) => `${f.name} (${f.style || 'balanced'}: ${f.personality})`)
        .join('; ')}`,
      `- **Objective**: ${world.objective}`,
      `- **Match Length**: ${world.maxTicks} ticks`,
      `- **Specialist Worker Roles**: ${(engine.FAMILY_META.roles || []).join(', ')}`,
      '',
      '## World Lore',
      world.story,
      '',
      '## Your Task',
      '1. Read `types.d.ts` and `API_REFERENCE.md` first — they define the strict per-engine TypeScript contract (`Resources`, `NodeInfo`, `UnitInfo`, `ExtraState`, `WorkerRole`, `ActionType`, `ctx.lib`) and exact live tick-0 observation & legal `ctx.act(...)` examples (no blind API guessing!).',
      '2. Edit `doctrine.ts` (executed per tick in NatLang\'s native TypeScript runtime, strictly checked against `types.d.ts`, using `ctx.lib` helpers + `await ctx.delegate(...)`) and `worker_directives.json` (concise `<360`-char conditional playbooks directing weaker tactical worker models) so your faction outperforms rivals and beats `weak_baseline` across seeded matches.',
      '3. Run the verifier and inspect `rejectionSummary`, `rivalAutopsy`, `regimeDiagnostics`, and `directiveDiagnostics` to eliminate illegal actions, counter winning rival phase mixes, and exploit hidden world regimes.',
      '',
      'Verify or inspect live tick-0 state anytime by running:',
      '```sh',
      `node ${VERIFY_SCRIPT} --world ${world.id} --workspace .`,
      `node ${VERIFY_SCRIPT} --world ${world.id} --inspect-obs`,
      '```',
    ].join('\n')

    if (write) {
      const apiRef = renderApiReferenceMarkdown(engine, world, {
        factionId: targetFaction.id,
        verifyScript: VERIFY_SCRIPT,
      })
      const contractDts = renderEngineContractDts(engine, world, { factionId: targetFaction.id })
      mkdirSync(wsDir, { recursive: true })
      writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n')
      writeFileSync(join(wsDir, 'API_REFERENCE.md'), apiRef)
      writeFileSync(join(wsDir, 'types.d.ts'), contractDts)
      writeFileSync(join(wsDir, 'doctrine.ts'), weakBase.doctrine.trim() + '\n')
      writeFileSync(join(wsDir, 'worker_directives.json'), JSON.stringify(weakBase.directives || {}, null, 2) + '\n')
      writeFileSync(join(wsDir, 'strategy.md'), (weakBase.strategy || `# Strategy for ${world.title}\n`) + '\n')
    }

    const split = world.split === 'holdout' || world.split === 'sanity' ? world.split : 'train'
    tasks.push({
      id: `game-arena:${world.id}`,
      domain: 'game-arenas',
      taskFamily: family,
      sourceGroup: `${family}:${world.id}`,
      split,
      sourceDir: wsDir,
      packages: FAMILY_PACKAGES[family] || ['swarm-delegation'],
      tags: [family, 'multi-agent', 'self-play', 'weak-model-delegation', ...(world.tags || [])],
      capabilities: ['diagnose-match-replay', 'evolve-faction-doctrine', 'direct-weak-worker-swarm', 'verify-doctrine-in-match'],
      sandbox: 'git',
      verifierCommand: ['node', VERIFY_SCRIPT, '--world', world.id, '--workspace', '.'],
      prompt: `You are the Commander Architect for ${targetFaction.name} in "${world.title}" (${engine.FAMILY_META.title}). Read BRIEF.md, types.d.ts, API_REFERENCE.md, doctrine.ts, and worker_directives.json first (never guess undocumented API fields; doctrine.ts runs in NatLang's native TypeScript runtime checked strictly against types.d.ts). Run the match verifier to inspect rejectionSummary, rivalAutopsy, and regimeDiagnostics, then upgrade doctrine.ts (leveraging ctx.lib shared helpers) and author sharp, conditional worker_directives.json playbooks (<360 chars per role) so weaker worker specialists collaborate effectively to win: ${world.objective}. Re-run the verifier until ok=true.`,
      metadata: {
        worldId: world.id,
        title: world.title,
        family,
        factionId: targetFaction.id,
        factionCount: world.factions.length,
        maxTicks: world.maxTicks,
      },
    })
  }

  // Build Cross-World Generalization Suites (26 train + 26 holdout, 1 per engine family)
  const generalizationTrain = []
  const generalizationHoldout = []

  for (const engine of ENGINE_FAMILIES) {
    const family = engine.FAMILY_ID
    const pkgs = FAMILY_PACKAGES[family] || ['swarm-delegation']
    const famWorlds = engine.WORLDS || []
    const trainWorlds = famWorlds.filter((w) => (w.split || 'train') === 'train')
    const holdoutWorlds = famWorlds.filter((w) => w.split === 'holdout')

    // 1. Generalization Train: single doctrine+directives tested across 3 distinct train worlds
    const selectedTrain = selectDistinctTrainWorlds(trainWorlds, 3)
    if (selectedTrain.length > 0) {
      const primary = selectedTrain[0]
      const targetFaction = primary.factions[0]
      const worldIds = selectedTrain.map((w) => w.id)
      const wsDir = join(WORKSPACES_ROOT, primary.id)
      generalizationTrain.push({
        id: `game-arena:gen-train:${family}`,
        domain: 'game-arenas',
        taskFamily: family,
        sourceGroup: `${family}:generalization-train`,
        split: 'train',
        sourceDir: wsDir,
        packages: pkgs,
        tags: [family, 'multi-agent', 'self-play', 'cross-world-generalization', 'weak-model-delegation'],
        capabilities: [
          'diagnose-match-replay',
          'evolve-faction-doctrine',
          'direct-weak-worker-swarm',
          'verify-doctrine-in-match',
          'cross-world-generalization',
        ],
        sandbox: 'git',
        verifierCommand: ['node', VERIFY_SCRIPT, '--multi-world', worldIds.join(','), '--workspace', '.'],
        prompt: `You are the Cross-World Commander Architect for the "${engine.FAMILY_META.title}" (${family}) family. Read BRIEF.md, types.d.ts, API_REFERENCE.md, doctrine.ts, and worker_directives.json. Your single doctrine.ts + worker_directives.json must generalize cleanly across 3 distinct worlds (${worldIds.join(', ')}) without hardcoding map IDs. Use ctx.lib shared helpers, conditional <360-char directives, and diagnose rejectionSummary, rivalAutopsy, and regimeDiagnostics from verify-match.mjs --multi-world until ok=true across all 3 worlds.`,
        metadata: {
          mode: 'multi-world-generalization',
          family,
          worldIds,
          primaryWorldId: primary.id,
          factionId: targetFaction.id,
        },
      })
    }

    // 2. Generalization Holdout: strictly split="holdout" (eval-only!), holdout world + 2 deterministic mutated variants
    const holdoutPrimary = holdoutWorlds[0]
    if (holdoutPrimary) {
      const targetFaction = holdoutPrimary.factions[0]
      const holdoutVariants = [holdoutPrimary.id, `${holdoutPrimary.id}@mut:701`, `${holdoutPrimary.id}@mut:919`]
      const wsDir = join(WORKSPACES_ROOT, holdoutPrimary.id)
      generalizationHoldout.push({
        id: `game-arena:gen-holdout:${family}`,
        domain: 'game-arenas',
        taskFamily: family,
        sourceGroup: `${family}:generalization-holdout`,
        split: 'holdout',
        sourceDir: wsDir,
        packages: pkgs,
        tags: [family, 'multi-agent', 'self-play', 'cross-world-generalization', 'holdout', 'weak-model-delegation'],
        capabilities: [
          'diagnose-match-replay',
          'evolve-faction-doctrine',
          'direct-weak-worker-swarm',
          'verify-doctrine-in-match',
          'cross-world-generalization',
        ],
        sandbox: 'git',
        verifierCommand: ['node', VERIFY_SCRIPT, '--multi-world', holdoutVariants.join(','), '--workspace', '.'],
        prompt: `You are the Cross-World Holdout Commander Architect for the "${engine.FAMILY_META.title}" (${family}) family. Read BRIEF.md, types.d.ts, API_REFERENCE.md, doctrine.ts, and worker_directives.json. Your single doctrine.ts + worker_directives.json is evaluated across the unseen holdout world and 2 mutated variants (${holdoutVariants.join(', ')}). Use ctx.lib shared helpers, conditional <360-char directives, and replay forensics (rejectionSummary, rivalAutopsy, regimeDiagnostics) to achieve robust cross-world victory until ok=true.`,
        metadata: {
          mode: 'multi-world-generalization-holdout',
          family,
          worldIds: holdoutVariants,
          primaryWorldId: holdoutPrimary.id,
          factionId: targetFaction.id,
        },
      })
    }
  }

  const bySplit = {
    train: tasks.filter((t) => t.split === 'train'),
    sanity: tasks.filter((t) => t.split === 'sanity'),
    holdout: tasks.filter((t) => t.split === 'holdout'),
  }

  const generalization = {
    train: generalizationTrain,
    holdout: generalizationHoldout,
  }

  if (write) {
    writeFileSync(join(TASKS_ROOT, 'all_worlds.json'), JSON.stringify(tasks, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'train.json'), JSON.stringify(bySplit.train, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'sanity.json'), JSON.stringify(bySplit.sanity, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'holdout.json'), JSON.stringify(bySplit.holdout, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'generalization_train.json'), JSON.stringify(generalizationTrain, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'generalization_holdout.json'), JSON.stringify(generalizationHoldout, null, 2) + '\n')
    writeFileSync(
      join(TASKS_ROOT, 'manifest.json'),
      JSON.stringify(
        {
          schema: 'natlang.game-arenas-manifest/v1',
          totalWorlds: tasks.length,
          families: ENGINE_FAMILIES.map((e) => ({
            id: e.FAMILY_ID,
            title: e.FAMILY_META.title,
            genre: e.FAMILY_META.genre,
            count: e.WORLDS.length,
          })),
          splits: {
            train: bySplit.train.length,
            sanity: bySplit.sanity.length,
            holdout: bySplit.holdout.length,
          },
          generalization: {
            train: generalizationTrain.length,
            holdout: generalizationHoldout.length,
          },
        },
        null,
        2,
      ) + '\n',
    )
  }

  return { tasks, bySplit, generalization }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { tasks, bySplit, generalization } = buildAllArenaTasks({ write: true })
  console.log(
    JSON.stringify(
      {
        ok: true,
        totalWorlds: tasks.length,
        train: bySplit.train.length,
        sanity: bySplit.sanity.length,
        holdout: bySplit.holdout.length,
        generalizationTrain: generalization.train.length,
        generalizationHoldout: generalization.holdout.length,
      },
      null,
      2,
    ),
  )
}
