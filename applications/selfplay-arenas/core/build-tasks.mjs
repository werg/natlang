#!/usr/bin/env node
// Materializes starter faction workspaces and `natlang evolve` task suites (`all_120_worlds.json`,
// `train.json`, `sanity.json`, `holdout.json`) for all 120+ competitive multi-agent complex world games!
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { allWorlds, ENGINE_FAMILIES } from './registry.mjs'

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
      'Edit `doctrine.ts` (TypeScript executed per tick in the sandbox) and `worker_directives.json` (concise standing instructions directing weaker tactical worker models via `await ctx.delegate(role, question, options, evidence)`) so your faction outperforms its rivals and beats `weak_baseline` across seeded matches.',
      '',
      'Verify anytime by running:',
      '```sh',
      `node ${VERIFY_SCRIPT} --world ${world.id} --workspace .`,
      '```',
    ].join('\n')

    if (write) {
      mkdirSync(wsDir, { recursive: true })
      writeFileSync(join(wsDir, 'BRIEF.md'), brief + '\n')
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
      prompt: `You are the Commander Architect for ${targetFaction.name} in "${world.title}" (${engine.FAMILY_META.title}). Read BRIEF.md, doctrine.ts, and worker_directives.json. Run the match verifier to diagnose why the current weak baseline loses, then upgrade doctrine.ts and author sharp, concise worker_directives.json rubrics (<360 chars per role) so weaker worker specialists collaborate effectively to win the game objective: ${world.objective}. Re-run the verifier until ok=true.`,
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

  const bySplit = {
    train: tasks.filter((t) => t.split === 'train'),
    sanity: tasks.filter((t) => t.split === 'sanity'),
    holdout: tasks.filter((t) => t.split === 'holdout'),
  }

  if (write) {
    writeFileSync(join(TASKS_ROOT, 'all_worlds.json'), JSON.stringify(tasks, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'train.json'), JSON.stringify(bySplit.train, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'sanity.json'), JSON.stringify(bySplit.sanity, null, 2) + '\n')
    writeFileSync(join(TASKS_ROOT, 'holdout.json'), JSON.stringify(bySplit.holdout, null, 2) + '\n')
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
        },
        null,
        2,
      ) + '\n',
    )
  }

  return { tasks, bySplit }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { tasks, bySplit } = buildAllArenaTasks({ write: true })
  console.log(
    JSON.stringify(
      {
        ok: true,
        totalWorlds: tasks.length,
        train: bySplit.train.length,
        sanity: bySplit.sanity.length,
        holdout: bySplit.holdout.length,
      },
      null,
      2,
    ),
  )
}
