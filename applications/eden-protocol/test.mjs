// Comprehensive test suite for Eden Protocol: Living Biosphere & Civilization Sandbox.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  COLS,
  ROWS,
  BIOMES,
  TRIBE_IDS,
  FIELD_LAYERS,
  TERRAFORM_KINDS,
  LAW_KINDS,
  WORLD_CYCLES,
  GENOME_TRAITS,
  GENOME_BUDGET,
  TRAIT_MIN,
  TRAIT_MAX,
  ASCENSION_SCENARIOS,
  evaluateAscensionScenario,
  createPlanet,
  stepBiosphere,
  applyMiracle,
  applyTerraform,
  enactTribalLaw,
  hasTribeLaw,
  applyWorldCycleTransition,
  computeClimateForecast,
  computeEcosystemHealth,
  refreshFieldLayers,
  getTile,
  dist,
  executeTribeActions,
  triggerVolcanoEruption,
  sampleFieldGradient,
  findEcologicalNiche,
  mutateTribeGenome,
  genomeSum,
  coinTribeWord,
  exchangeLoanword,
  countSharedLoanwords,
  evaluateSyncreticPacts,
  evaluateExpeditionSplinters,
  stepExpeditionSplinters,
  buildTribeObservation,
} from './planet.mjs'
import {
  SEED_CODEBASES,
  verifyTribeCode,
  createEdenSession,
  composeTribeRoutine,
  installTribeHelpers,
} from './tribes.mjs'
import { run } from '../routines/sandbox.mjs'
import { createEdenServer } from './server.mjs'

// Ensure unit tests default to offline deterministic mode unless explicitly testing live Tinker separately
const prevEdenModel = process.env.EDEN_MODEL
process.env.EDEN_MODEL = 'off'

test('planet generation creates 28x18 archipelago with all 7 biomes, 4 tribes, monoliths, herds, and storms', () => {
  const planet = createPlanet({ seed: 2026 })
  assert.equal(planet.width, COLS)
  assert.equal(planet.height, ROWS)
  assert.equal(planet.tiles.length, COLS * ROWS)

  const seenBiomes = new Set(planet.tiles.map((t) => t.biome))
  for (const b of BIOMES) {
    assert.ok(seenBiomes.has(b), `Expected biome "${b}" to exist on generated archipelago`)
  }
  assert.equal(Object.keys(planet.tribes).length, 4)
  assert.equal(planet.settlements.length, 4)
  assert.equal(planet.explorers.length, 4)
  assert.ok(planet.monoliths.length >= 5, 'Expected at least 5 Ancient Monoliths')
  assert.ok(planet.herds.length >= 10, 'Expected wildlife herds')
  assert.ok(planet.storms.length >= 3, 'Expected moving storm cells')
})

test('biosphere tick advances epochs, seasons, storm positions, herds, and volcanic eruptions', () => {
  const planet = createPlanet({ seed: 2026 })
  const startStormX = planet.storms[0].x
  for (let i = 0; i < 7; i++) stepBiosphere(planet)
  assert.equal(planet.epoch, 8)
  assert.equal(planet.season, 'Golden Sun')
  assert.notEqual(planet.storms[0].x, startStormX)

  const volcano = planet.tiles.find((t) => t.biome === 'volcano')
  assert.ok(volcano, 'Expected a volcano tile')
  triggerVolcanoEruption(planet, volcano)
  assert.ok(planet.activeCrisis && planet.activeCrisis.includes('Volcanic eruption'))
  assert.ok(planet.effects.some((e) => e.type === 'eruption'))
})

test('god-player miracles sculpt land, summon rain & bloom, strike lightning, and drop monoliths', () => {
  const planet = createPlanet({ seed: 2026 })

  // 1. Sculpt deep ocean into higher elevation
  const deep = planet.tiles.find((t) => t.biome === 'deep_ocean' && t.x > 4 && t.x < 24 && t.y > 4 && t.y < 14)
  const beforeElev = deep.elevation
  const rSculpt = applyMiracle(planet, { type: 'sculpt', x: deep.x, y: deep.y })
  assert.equal(rSculpt.ok, true)
  assert.ok(getTile(planet, deep.x, deep.y).elevation > beforeElev)

  // 2. Rain & Bloom boosts moisture and flora
  const meadow = planet.tiles.find((t) => t.biome === 'meadow')
  meadow.flora = 20
  const rRain = applyMiracle(planet, { type: 'rain', x: meadow.x, y: meadow.y })
  assert.equal(rRain.ok, true)
  assert.ok(getTile(planet, meadow.x, meadow.y).flora > 20)
  assert.ok(getTile(planet, meadow.x, meadow.y).blossomTimer > 0)

  // 3. Lightning awakens volcano when cast near volcano
  const volcano = planet.tiles.find((t) => t.biome === 'volcano')
  const rBolt = applyMiracle(planet, { type: 'lightning', x: volcano.x, y: volcano.y })
  assert.equal(rBolt.ok, true)
  assert.ok(rBolt.summary.includes('volcano'))

  // 4. Drop Ancient Monolith even over ocean raises an islet and places monolith
  const oceanSpot = planet.tiles.find((t) => t.biome === 'deep_ocean' && !t.monolithId && t.x > 2 && t.y > 2)
  const prevMonoCount = planet.monoliths.length
  const rMono = applyMiracle(planet, { type: 'monolith', x: oceanSpot.x, y: oceanSpot.y })
  assert.equal(rMono.ok, true)
  assert.equal(planet.monoliths.length, prevMonoCount + 1)
  assert.ok(getTile(planet, oceanSpot.x, oceanSpot.y).monolithId)
})

test('all 4 tribe seed TypeScript doctrines pass typecheck and 5-scenario behavioral rehearsals', async () => {
  for (const id of TRIBE_IDS) {
    const report = await verifyTribeCode(id, SEED_CODEBASES[id])
    assert.equal(report.ok, true, `Seed doctrine for ${id} failed: ${report.problems.join('; ')}`)
    assert.equal(report.results.length, 5)
    assert.ok(report.results.every((r) => r.ok))
  }
})

test('verifyTribeCode rejects type errors and starvation-unsafe routines', async () => {
  const badType = await verifyTribeCode('solari', 'ctx.nonExistentMethod(123);')
  assert.equal(badType.ok, false)
  assert.ok(badType.problems.length >= 1)

  const starvingCode = `
    // Ignores food completely even when starving!
    const scout = ctx.explorers[0];
    if (scout) ctx.explore(scout.id, 1, 1);
    return ctx.orders();
  `
  const badBeh = await verifyTribeCode('solari', starvingCode)
  assert.equal(badBeh.ok, false)
  assert.ok(badBeh.problems.some((p) => p.includes('forage') || p.includes('farm')))
})

test('tribe actions execute inventions, boat crafting, monument construction, and explorer encounters', () => {
  const planet = createPlanet({ seed: 2026 })
  const t = planet.tribes.tideborn
  t.lore = 90
  t.food = 60
  t.timber = 60
  t.stone = 50
  const cap = planet.settlements.find((s) => s.tribeId === 'tideborn')

  executeTribeActions(planet, 'tideborn', [{ type: 'invent', tech: 'Canoes' }])
  assert.ok(t.inventions.includes('Canoes'))

  executeTribeActions(planet, 'tideborn', [{ type: 'craftBoat', settlementId: cap.id }])
  assert.ok(planet.explorers.some((e) => e.tribeId === 'tideborn' && e.kind === 'canoe'))

  t.inventions.push('Agriculture', 'Masonry', 'Writing')
  executeTribeActions(planet, 'tideborn', [{ type: 'buildMonument', settlementId: cap.id }])
  assert.equal(cap.hasMonument, true)
  assert.equal(t.monumentsBuilt, 1)
  assert.equal(t.age, 'Ascendant Era')
})

test('session runs multi-epoch evolution, whisper codebase rewrite with diff + myth, manual edit, and rollback', async () => {
  const session = createEdenSession({ seed: 2026 })
  try {
    // Advance 4 epochs
    for (let i = 0; i < 4; i++) {
      const step = await session.stepEpoch()
      assert.equal(step.ok, true)
    }
    const mid = session.getPublicState()
    assert.equal(mid.epoch, 5)
    assert.ok(TRIBE_IDS.some((id) => mid.tribes[id].lastDecision !== null), 'Expected scored instinct decisions')

    // Whisper inspiration into Tideborn
    const prevTideVer = session.getTribeDetail('tideborn').version
    const wRes = await session.whisperInspiration({
      tribeId: 'tideborn',
      inspiration: 'Build outrigger canoes and sail across oceans to trade with all neighbors!',
    })
    assert.equal(wRes.ok, true, `Whisper failed: ${JSON.stringify(wRes.evolution?.problems)}`)
    assert.equal(wRes.evolution.revision.version, prevTideVer + 1)
    assert.ok(wRes.evolution.revision.diff.some((d) => d.kind === 'add'))
    assert.ok(wRes.myth && wRes.myth.title.length > 0)

    // Rollback to v1
    const rb = session.rollbackTribeCode('tideborn', 1)
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)
    assert.equal(session.getTribeDetail('tideborn').version, 1)

    // First-contact diplomacy trigger when two tribes meet
    const planet = session.getPlanet()
    const solariScout = planet.explorers.find((e) => e.tribeId === 'solari')
    const tideCap = planet.settlements.find((s) => s.tribeId === 'tideborn')
    solariScout.x = tideCap.x
    solariScout.y = tideCap.y
    await session.stepEpoch()
    const afterContact = session.getPublicState()
    assert.notEqual(afterContact.tribes.solari.relations.tideborn.status, 'unknown')
    assert.notEqual(afterContact.tribes.tideborn.relations.solari.status, 'unknown')
  } finally {
    await session.close()
  }
})

test('HTTP server serves all 11 API routes and static frontend assets cleanly', async () => {
  const { server, session } = createEdenServer({ seed: 2026, autoStart: false })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    const get = (p) => fetch(base + p)
    const post = (p, body = {}) =>
      fetch(base + p, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })

    // 1. /api/health
    const h = await (await get('/api/health')).json()
    assert.equal(h.ok, true)
    assert.equal(h.app, 'eden-protocol')

    // 2. /api/state
    const st = await (await get('/api/state')).json()
    assert.equal(st.epoch, 1)
    assert.equal(st.tiles.length, COLS * ROWS)

    // 3. /api/pause & /api/speed
    const p1 = await (await post('/api/pause', { paused: true })).json()
    assert.equal(p1.paused, true)
    const sp = await (await post('/api/speed', { speed: 2 })).json()
    assert.equal(sp.speed, 2)

    // 4. /api/step
    const stepRes = await (await post('/api/step')).json()
    assert.equal(stepRes.ok, true)
    assert.equal(stepRes.epoch, 2)

    // 5. /api/miracle
    const mir = await (await post('/api/miracle', { type: 'rain', x: 7, y: 5 })).json()
    assert.equal(mir.ok, true)

    // 6. /api/whisper
    const beforeWhisper = await (await get('/api/tribe/solari')).json()
    const wh = await (
      await post('/api/whisper', {
        tribeId: 'solari',
        inspiration: 'Focus on Agriculture, Masonry, and Solar Monuments.',
      })
    ).json()
    assert.equal(wh.ok, true)
    assert.equal(wh.evolution.revision.version, beforeWhisper.version + 1)

    // 7. GET /api/tribe/:id
    const td = await (await get('/api/tribe/solari')).json()
    assert.equal(td.ok, true)
    assert.equal(td.version, beforeWhisper.version + 1)

    // 8. POST /api/tribe/:id/code (valid edit)
    const editedCode = td.code + '\n// Gardener blessing verified'
    const ce = await (await post('/api/tribe/solari/code', { code: editedCode, note: 'Blessing' })).json()
    assert.equal(ce.ok, true)
    assert.equal(ce.revision.version, td.version + 1)

    // 9. POST /api/tribe/:id/rollback
    const rb = await (await post('/api/tribe/solari/rollback', { version: 1 })).json()
    assert.equal(rb.ok, true)
    assert.equal(rb.revision.version, 1)

    // 10. POST /api/new
    const nw = await (await post('/api/new', { seed: 4242 })).json()
    assert.equal(nw.ok, true)
    assert.equal(nw.seed, 4242)
    assert.equal(nw.state.epoch, 1)

    // 10b. GET /api/coding-stream & POST /api/tribe/:id/evolve
    const cs = await (await get('/api/coding-stream')).json()
    assert.equal(cs.ok, true)
    assert.ok(cs.loops && cs.loops.solari && cs.loops.tideborn && cs.loops.mosskin && cs.loops.ashwalkers)
    assert.ok(Array.isArray(cs.stream))

    const ev = await (
      await post('/api/tribe/mosskin/evolve', {
        reason: 'climate_shift',
        inspiration: 'Adapt Mosskin to Monsoon Winds with high diplomacy and forest niches.',
        force: true,
      })
    ).json()
    assert.equal(ev.ok, true)
    assert.ok(ev.coding.loops.mosskin.acceptedSyntheses >= 1)
    assert.ok(ev.coding.stream.some((e) => e.tribeId === 'mosskin' && e.stage === 'swapped'))

    // 11. Static frontend assets
    const html = await (await get('/')).text()
    assert.ok(html.includes('Eden Protocol'))
    assert.ok(html.includes('heatmap-select'))
    assert.ok(html.includes('coding-ticker'))
    assert.ok(html.includes('biosphere-sparkline'))
    assert.ok(html.includes('world-cycle-banner'))
    assert.ok(html.includes('tribe-laws'))
    assert.ok(html.includes('ecosystem-panel'))
    const cssRes = await get('/style.css')
    assert.equal(cssRes.status, 200)
    const jsRes = await get('/planet.js')
    assert.equal(jsRes.status, 200)
    const appRes = await get('/app.js')
    assert.equal(appRes.status, 200)
  } finally {
    await session.close()
    await new Promise((resolve) => server.close(resolve))
  }
})

test('cellular-automata field gradients (all 5 layers) and spatial niche queries', () => {
  const planet = createPlanet({ seed: 2026 })
  const cap = planet.settlements[0]

  for (const layer of FIELD_LAYERS) {
    const grad = sampleFieldGradient(planet, cap.x, cap.y, layer)
    assert.equal(typeof grad.value, 'number')
    assert.equal(typeof grad.dx, 'number')
    assert.equal(typeof grad.dy, 'number')
    assert.ok(grad.peak && typeof grad.peak.x === 'number' && typeof grad.peak.y === 'number')
    assert.ok(grad.peak.value >= grad.value - 1e-6, `Expected peak.value >= local value for ${layer}`)
    assert.ok(grad.peak.x >= 0 && grad.peak.x < COLS && grad.peak.y >= 0 && grad.peak.y < ROWS)
  }

  // Threat peak should be near volcano or storm
  const threatGrad = sampleFieldGradient(planet, 0, 0, 'threat')
  assert.ok(threatGrad.peak.value > 0.2, 'Expected non-trivial ecological threat peak on archipelago')

  // Spatial niche query filters coastal habitable low-threat meadows/forests
  const coastalNiches = findEcologicalNiche(planet, {
    biomes: ['meadow', 'forest'],
    coastal: true,
    habitable: true,
    unoccupied: true,
    maxThreat: 0.65,
    prefer: 'fertility',
    limit: 6,
  })
  assert.ok(coastalNiches.length > 0, 'Expected coastal habitable niches on archipelago')
  for (const n of coastalNiches) {
    assert.equal(n.coastal, true)
    assert.equal(n.habitable, true)
    assert.ok(n.biome === 'meadow' || n.biome === 'forest')
    assert.ok(n.threat <= 0.65)
  }
  for (let i = 1; i < coastalNiches.length; i++) {
    assert.ok(coastalNiches[i - 1].score >= coastalNiches[i].score)
  }
})

test('genetic morphogenesis enforces metabolic budget <= 2.50, trait bounds, and phenotypic effects', () => {
  const planet = createPlanet({ seed: 2026 })
  const solari = planet.tribes.solari
  assert.ok(genomeSum(solari.genome) <= GENOME_BUDGET + 1e-6)

  // Repeatedly push seafaring upward — budget must never exceed 2.50 and bounds must hold
  const beforeSea = solari.genome.seafaring
  for (let i = 0; i < 6; i++) {
    const res = mutateTribeGenome(solari, 'seafaring', 0.15, i + 2)
    assert.equal(res.ok, true)
    assert.ok(res.sum <= GENOME_BUDGET + 1e-6, `Metabolic budget exceeded: ${res.sum}`)
    for (const k of GENOME_TRAITS) {
      assert.ok(solari.genome[k] >= TRAIT_MIN - 1e-6 && solari.genome[k] <= TRAIT_MAX + 1e-6)
    }
  }
  assert.ok(solari.genome.seafaring > beforeSea, 'Expected seafaring trait to increase')
  assert.ok(solari.genomeGeneration > 1)

  // Phenotypic effect: high forageEfficiency yields more food than low forageEfficiency
  const pLow = createPlanet({ seed: 2026 })
  const pHigh = createPlanet({ seed: 2026 })
  pLow.tribes.solari.genome.forageEfficiency = 0.15
  pHigh.tribes.solari.genome.forageEfficiency = 0.95
  const capLow = pLow.settlements.find((s) => s.tribeId === 'solari')
  const capHigh = pHigh.settlements.find((s) => s.tribeId === 'solari')
  const foodBeforeLow = pLow.tribes.solari.food
  const foodBeforeHigh = pHigh.tribes.solari.food
  executeTribeActions(pLow, 'solari', [{ type: 'forage', settlementId: capLow.id }])
  executeTribeActions(pHigh, 'solari', [{ type: 'forage', settlementId: capHigh.id }])
  assert.ok(
    pHigh.tribes.solari.food - foodBeforeHigh > pLow.tribes.solari.food - foodBeforeLow,
    'Higher forageEfficiency genome should yield strictly more food',
  )
})

test('symbolic dialect coining and cross-tribe loanword exchange on trade and contact', () => {
  const planet = createPlanet({ seed: 2026 })
  const solari = planet.tribes.solari
  const tideborn = planet.tribes.tideborn
  const loreBefore = solari.lore

  const coined = coinTribeWord(planet, 'solari', 'volcano', '▲')
  assert.equal(coined.ok, true)
  assert.equal(coined.entry.concept, 'volcano')
  assert.equal(coined.entry.glyph, '▲')
  assert.ok(solari.lore > loreBefore)
  assert.ok(planet.effects.some((e) => e.type === 'lexicon' && e.concept === 'volcano'))

  // Deduplication prevents spamming the same concept
  const dup = coinTribeWord(planet, 'solari', 'volcano', '▲')
  assert.equal(dup.ok, false)
  assert.equal(dup.duplicate, true)

  // Loanword exchange via tradeWith
  solari.relations.tideborn.status = 'trade'
  tideborn.relations.solari.status = 'trade'
  solari.timber = 30
  tideborn.food = 30
  const tideLexBefore = tideborn.lexicon.length
  executeTribeActions(planet, 'solari', [{ type: 'tradeWith', otherTribeId: 'tideborn', offer: 'timber', request: 'food' }])
  assert.ok(tideborn.lexicon.length > tideLexBefore, 'Expected Tideborn to adopt a loanword from Solari during trade')
  assert.ok(
    tideborn.lexicon.some((w) => w.loanword && w.borrowedFrom === 'solari'),
    'Expected borrowed loanword metadata on recipient tribe',
  )
  assert.ok(planet.effects.some((e) => e.type === 'loanword'))

  // Direct exchange helper also transfers unique concepts
  const loan = exchangeLoanword(planet, 'mosskin', 'ashwalkers')
  assert.ok(loan && loan.loanword === true && loan.borrowedFrom === 'mosskin')
})

test('Native V8 sandbox exposes ctx.field, ctx.genetics, and ctx.language end-to-end', async () => {
  const script = `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    const g = ctx.field.sampleGradient(cap.x, cap.y, 'fertility');
    const niches = ctx.field.findNiche({ habitable: true, maxThreat: 0.7, prefer: 'fertility', limit: 3 });
    ctx.genetics.mutate('seafaring', 0.1);
    const sum = Object.values(ctx.genetics.genome).reduce((a, b) => a + b, 0);
    if (sum > ctx.genetics.budget + 0.002) throw new Error('Budget exceeded inside guest: ' + sum);
    ctx.language.coinWord('monsoon_star', '✦');
    ctx.forage(cap.id);
    if (ctx.explorers[0] && niches.length) ctx.explore(ctx.explorers[0].id, g.peak.x, g.peak.y);
    return ctx.orders();
  `
  const rep = await verifyTribeCode('tideborn', script)
  assert.equal(rep.ok, true, `Custom API script failed verification: ${rep.problems.join('; ')}`)

  const planet = createPlanet({ seed: 2026 })
  const obs = buildTribeObservation(planet, 'tideborn')
  const out = await run(composeTribeRoutine(script), structuredClone(obs), {
    install: installTribeHelpers,
    steps: 650,
    memoryMB: 14,
  })
  assert.equal(out.kind, 'done')
  assert.ok(out.value.some((a) => a.type === 'mutateGenome' && a.trait === 'seafaring'))
  assert.ok(out.value.some((a) => a.type === 'coinWord' && a.concept === 'monsoon_star' && a.glyph === '✦'))
  assert.ok(out.value.some((a) => a.type === 'forage'))
})

test('createLiveCodingLoop continuously rewrites, verifies, and hot-swaps tribe code on ecological shifts', async () => {
  const session = createEdenSession({ seed: 2026 })
  try {
    const planet = session.getPlanet()
    const beforeAshVer = session.getTribeDetail('ashwalkers').version

    // Trigger a volcanic eruption near Ashwalkers -> fires eruption_survived live coding loop
    const volcano = planet.tiles.find((t) => t.biome === 'volcano')
    assert.ok(volcano)
    volcano.volcanoHeat = 99
    await session.stepEpoch()
    await session.waitForCoding()

    const cs = session.getCodingStream()
    assert.equal(cs.ok, true)
    assert.ok(cs.loops.ashwalkers.acceptedSyntheses >= 1 || session.getTribeDetail('ashwalkers').version > beforeAshVer)
    assert.ok(cs.stream.length >= 1, 'Expected live coding stream entries after ecological shift')
    assert.ok(cs.stream.some((e) => e.stage === 'swapped'))

    // Explicitly trigger climate_shift live coding on Solari
    const res = await session.triggerLiveCoding(
      'solari',
      'climate_shift',
      { trigger: 'climate_shift', inspiration: 'Ember Drought arrived; shift to moisture niches and coldTolerance.' },
      { force: true, awaitResult: true },
    )
    assert.equal(res.ok, true)
    assert.equal(session.getCodingStream().loops.solari.stage, 'swapped')
    assert.ok(session.getTribeDetail('solari').code.includes('ctx.field.sampleGradient'))
  } finally {
    await session.close()
  }
})

test('ctx.terraform (terrace, grove, canal, shrine) raises fertility/moisture and runs end-to-end in Native V8', async () => {
  const planet = createPlanet({ seed: 2026 })
  const solari = planet.tribes.solari
  solari.food = 60
  solari.timber = 60
  solari.stone = 60
  solari.lore = 60

  const landTiles = planet.tiles.filter((t) => t.habitable && !t.monolithId && !t.settlementId)
  assert.ok(landTiles.length >= 4)

  for (let i = 0; i < TERRAFORM_KINDS.length; i++) {
    const kind = TERRAFORM_KINDS[i]
    const tile = landTiles[i * 3]
    tile.moisture = 0.35
    tile.flora = 30
    refreshFieldLayers(planet)
    const beforeMoist = tile.moisture
    const beforeFert = tile.fertility
    const res = applyTerraform(planet, 'solari', tile.x, tile.y, kind)
    assert.equal(res.ok, true, `Expected ${kind} terraform to succeed: ${res.error}`)
    assert.equal(tile.terraform, kind)
    assert.equal(tile.terraformBy, 'solari')
    assert.ok(tile.moisture > beforeMoist, `Expected ${kind} to raise tile moisture`)
    assert.ok(tile.fertility > beforeFert, `Expected ${kind} to raise fertility (${tile.fertility} > ${beforeFert})`)
  }
  assert.equal(solari.terraformsBuilt, 4)

  // Native V8 sandbox script calling ctx.terraform passes verification and emits terraform action
  const tfScript = `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    ctx.forage(cap.id);
    const tile = ctx.tileAt(cap.x, cap.y);
    if (tile && !tile.terraform) {
      ctx.terraform(cap.x, cap.y, 'terrace');
    }
    return ctx.orders();
  `
  const rep = await verifyTribeCode('solari', tfScript)
  assert.equal(rep.ok, true, `ctx.terraform script failed verification: ${rep.problems.join('; ')}`)
  const obs = buildTribeObservation(planet, 'solari')
  const out = await run(composeTribeRoutine(tfScript), structuredClone(obs), {
    install: installTribeHelpers,
    steps: 650,
    memoryMB: 14,
  })
  assert.equal(out.kind, 'done')
  assert.ok(out.value.some((a) => a.type === 'terraform' && a.kind === 'terrace'))
})

test('closed-loop anthropogenic over-logging triggers regional aridification and grove/canal terraforming restores it', () => {
  const planet = createPlanet({ seed: 2026 })
  const mossCap = planet.settlements.find((s) => s.tribeId === 'mosskin')
  const capTile = getTile(planet, mossCap.x, mossCap.y)
  capTile.biome = 'forest'
  capTile.moisture = 0.72
  capTile.flora = 42
  capTile.terraform = null

  // Find an adjacent land tile to observe regional aridification spread
  const adj = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ]
    .map(([dx, dy]) => getTile(planet, mossCap.x + dx, mossCap.y + dy))
    .find((t) => t && t.passable && !t.terraform)
  assert.ok(adj, 'Expected adjacent passable land tile near Mosskin capital')
  adj.moisture = 0.65

  // Repeatedly over-log via forage without conservation
  for (let i = 0; i < 4; i++) {
    executeTribeActions(planet, 'mosskin', [{ type: 'forage', settlementId: mossCap.id }])
  }
  assert.ok(capTile.deforestation > 0.3, `Expected deforestation stress > 0.3, got ${capTile.deforestation}`)
  assert.ok(capTile.moisture < 0.72, 'Expected over-logging to reduce local moisture')

  const adjBeforeTick = adj.moisture
  // Prevent storms from raining directly on this spot during this controlled tick
  planet.storms = []
  stepBiosphere(planet)
  assert.ok(adj.moisture < adjBeforeTick, `Expected regional aridification to drop neighbor moisture (${adj.moisture} < ${adjBeforeTick})`)

  // Replant a Sacred Grove & dig an Irrigation Canal -> clears deforestation and restores moisture!
  planet.tribes.mosskin.food = 40
  planet.tribes.mosskin.timber = 40
  planet.tribes.mosskin.stone = 40
  const moistAfterArid = capTile.moisture
  const adjAfterArid = adj.moisture
  const tfRes = applyTerraform(planet, 'mosskin', capTile.x, capTile.y, 'grove')
  assert.equal(tfRes.ok, true)
  assert.equal(capTile.deforestation, 0)
  assert.ok(capTile.moisture > moistAfterArid, 'Expected Sacred Grove to restore local moisture')
  assert.ok(adj.moisture > adjAfterArid, 'Expected Sacred Grove to restore adjacent moisture')
})

test('wildlife herds flee hunting/raiding pressure, boom in sanctuaries, and domesticate under Agriculture + high forageEfficiency', () => {
  const planet = createPlanet({ seed: 2026 })
  const solari = planet.tribes.solari
  const solCap = planet.settlements.find((s) => s.tribeId === 'solari')

  // 1. Hunting/raiding pressure drives wild herbivore herds to flee away from settlements
  const fleeHerd = planet.herds.find((h) => h.role === 'herbivore' && h.species !== 'Sea Turtle')
  assert.ok(fleeHerd)
  fleeHerd.x = solCap.x
  fleeHerd.y = solCap.y
  fleeHerd.huntingPressure = 0.7
  fleeHerd.domesticatedBy = null
  const startDist = dist(fleeHerd.x, fleeHerd.y, solCap.x, solCap.y)
  stepBiosphere(planet)
  stepBiosphere(planet)
  assert.ok(
    dist(fleeHerd.x, fleeHerd.y, solCap.x, solCap.y) > startDist,
    'Expected pressured herd to migrate away from settlement',
  )

  // 2. Preserved Sacred Grove sanctuary lowers hunting pressure and booms herd size
  const pSanc = createPlanet({ seed: 2026 })
  const sancTile = pSanc.tiles.find(
    (t) => t.habitable && !t.monolithId && pSanc.settlements.every((s) => dist(s.x, s.y, t.x, t.y) >= 4.5),
  )
  assert.ok(sancTile)
  pSanc.tribes.mosskin.food = 40
  pSanc.tribes.mosskin.timber = 40
  applyTerraform(pSanc, 'mosskin', sancTile.x, sancTile.y, 'grove')
  const boomHerd = pSanc.herds.find((h) => h.role === 'herbivore' && h.species !== 'Sea Turtle')
  boomHerd.x = sancTile.x
  boomHerd.y = sancTile.y
  boomHerd.size = 6
  boomHerd.energy = 82
  boomHerd.huntingPressure = 0.3
  boomHerd.domesticatedBy = null
  stepBiosphere(pSanc)
  assert.ok(boomHerd.size >= 7, `Expected sanctuary herd to boom in size, got ${boomHerd.size}`)
  assert.ok(boomHerd.huntingPressure < 0.3, 'Expected sanctuary to reduce hunting pressure')

  // 3. Domestication when tribe has Agriculture + forageEfficiency >= 0.65
  const pDom = createPlanet({ seed: 2026 })
  const domTribe = pDom.tribes.solari
  domTribe.inventions.push('Fire', 'Agriculture')
  domTribe.genome.forageEfficiency = 0.75
  const domCap = pDom.settlements.find((s) => s.tribeId === 'solari')
  const tameHerd = pDom.herds.find((h) => h.role === 'herbivore' && h.species !== 'Sea Turtle')
  tameHerd.x = domCap.x
  tameHerd.y = domCap.y
  tameHerd.huntingPressure = 0
  tameHerd.domesticatedBy = null
  stepBiosphere(pDom)
  assert.equal(tameHerd.domesticatedBy, 'solari', 'Expected herbivore herd to become domesticated by Solari')
  assert.ok(pDom.chronicle.some((c) => c.kind === 'domestication'))
})

test('Syncretic Pact forms at >=3 shared loanwords + high trust, unlocks Shared Wonder, and cross-pollinates verified code snippets', async () => {
  const session = createEdenSession({ seed: 2026 })
  try {
    const planet = session.getPlanet()
    const solari = planet.tribes.solari
    const tideborn = planet.tribes.tideborn

    // Establish high trust & >= 3 shared loanwords between Solari and Tideborn
    solari.relations.tideborn.status = 'trade'
    solari.relations.tideborn.trust = 55
    tideborn.relations.solari.status = 'trade'
    tideborn.relations.solari.trust = 55

    coinTribeWord(planet, 'solari', 'solstice_arc', '☉')
    coinTribeWord(planet, 'solari', 'golden_terrace', '▤')
    coinTribeWord(planet, 'tideborn', 'deep_current', '≈')
    exchangeLoanword(planet, 'solari', 'tideborn')
    exchangeLoanword(planet, 'solari', 'tideborn')
    exchangeLoanword(planet, 'tideborn', 'solari')
    exchangeLoanword(planet, 'tideborn', 'solari')

    const shared = countSharedLoanwords(solari, tideborn)
    assert.ok(shared >= 3, `Expected >=3 shared loanwords, got ${shared}`)

    const beforeSolVer = session.getTribeDetail('solari').version
    const beforeTideVer = session.getTribeDetail('tideborn').version

    await session.stepEpoch()
    await session.waitForCoding()

    assert.ok(planet.syncreticPacts.length >= 1, 'Expected a Syncretic Pact to form')
    const pact = planet.syncreticPacts.find((p) => p.tribes.includes('solari') && p.tribes.includes('tideborn'))
    assert.ok(pact, 'Expected Solari-Tideborn Syncretic Pact')
    assert.ok(pact.wonderName.length > 0)
    assert.ok(pact.sharedSnippets.length >= 2, 'Expected verified helper snippets cross-pollinated between both tribes')
    assert.ok(session.getTribeDetail('solari').version > beforeSolVer)
    assert.ok(session.getTribeDetail('tideborn').version > beforeTideVer)
    assert.ok(session.getTribeDetail('solari').code.includes('syncreticTidebornCanal'))
    assert.ok(session.getTribeDetail('tideborn').code.includes('syncreticSolariTerrace'))

    // Completing the Shared Wonder ushers both tribes into a Syncretic Golden Age
    pact.wonderProgress = 96
    evaluateSyncreticPacts(planet)
    assert.equal(pact.wonderComplete, true)
    assert.equal(solari.age, 'Syncretic Golden Age')
    assert.equal(tideborn.age, 'Syncretic Golden Age')
  } finally {
    await session.close()
  }
})

test('autonomous Expedition Splinter colonizes a distant ecological niche and Epoch Biosphere History tracks all 4 sparkline metrics', async () => {
  const session = createEdenSession({ seed: 2026 })
  try {
    const planet = session.getPlanet()
    const tideborn = planet.tribes.tideborn
    tideborn.population = 56
    tideborn.timber = 40
    const startSets = planet.settlements.filter((s) => s.tribeId === 'tideborn').length

    const launched = evaluateExpeditionSplinters(planet)
    assert.ok(launched.some((e) => e.tribeId === 'tideborn' && e.isSplinter), 'Expected Tideborn Expedition Splinter to launch')

    // Advance splinter across ocean currents until it founds a distant colony
    let landed = []
    for (let i = 0; i < 20 && landed.length === 0; i++) {
      landed = stepExpeditionSplinters(planet)
    }
    assert.ok(landed.length >= 1, 'Expected Expedition Splinter to colonize its distant niche')
    assert.equal(planet.settlements.filter((s) => s.tribeId === 'tideborn').length, startSets + 1)

    // Advance epochs and confirm history sparkline series is populated in public state
    await session.stepEpoch()
    await session.stepEpoch()
    const pub = session.getPublicState()
    assert.ok(Array.isArray(pub.history) && pub.history.length >= 3)
    const latest = pub.history[pub.history.length - 1]
    assert.equal(typeof latest.globalBiomass, 'number')
    assert.equal(typeof latest.climateTemp, 'number')
    assert.equal(typeof latest.lexiconDiversity, 'number')
    assert.equal(typeof latest.totalCodeRevisions, 'number')
    assert.ok(latest.totalCodeRevisions >= 4)
  } finally {
    await session.close()
  }
})

test('Myth-to-Law Governance: ctx.law.enact compiles myths into enforceable laws inspectable by other tribes', async () => {
  const planet = createPlanet({ seed: 2026 })
  for (const id of TRIBE_IDS) {
    planet.tribes[id].lore = 40
    planet.tribes[id].food = 40
    planet.tribes[id].timber = 40
    planet.tribes[id].stone = 25
  }

  // 1. forest_taboo prevents over-logging deforestation and boosts harmony
  const mossCap = planet.settlements.find((s) => s.tribeId === 'mosskin')
  const mossTile = getTile(planet, mossCap.x, mossCap.y)
  mossTile.biome = 'forest'
  mossTile.flora = 45
  mossTile.terraform = null
  const rTaboo = enactTribalLaw(planet, 'mosskin', 'forest_taboo', 'Protect every ancient canopy tree.')
  assert.equal(rTaboo.ok, true)
  assert.equal(hasTribeLaw(planet.tribes.mosskin, 'forest_taboo'), true)
  assert.ok(rTaboo.law.mythSource.length > 0)
  assert.ok(planet.chronicle.some((c) => c.kind === 'law' && c.tribeId === 'mosskin'))

  const harmonyBefore = planet.tribes.mosskin.harmony
  for (let i = 0; i < 4; i++) {
    executeTribeActions(planet, 'mosskin', [{ type: 'forage', settlementId: mossCap.id }])
  }
  assert.equal(mossTile.deforestation, 0, 'forest_taboo must prevent over-logging deforestation')
  assert.ok(planet.tribes.mosskin.harmony >= harmonyBefore, 'forest_taboo must sustain/boost harmony')

  // 2. open_harbor doubles canoe/maritime trade yields & exchanges up to 2 loanwords
  const pNoHarbor = createPlanet({ seed: 2026 })
  const pHarbor = createPlanet({ seed: 2026 })
  for (const p of [pNoHarbor, pHarbor]) {
    p.tribes.tideborn.relations.solari.status = 'trade'
    p.tribes.solari.relations.tideborn.status = 'trade'
    p.tribes.tideborn.timber = 40
    p.tribes.solari.food = 40
    p.tribes.tideborn.lore = 40
    coinTribeWord(p, 'tideborn', 'star_compass', '✶')
    coinTribeWord(p, 'tideborn', 'coral_reef', '≈')
  }
  enactTribalLaw(pHarbor, 'tideborn', 'open_harbor', 'Double harbor exchange for all canoes.')
  const foodBeforePlain = pNoHarbor.tribes.tideborn.food
  const foodBeforeHarbor = pHarbor.tribes.tideborn.food
  const solLexBeforeHarbor = pHarbor.tribes.solari.lexicon.length
  executeTribeActions(pNoHarbor, 'tideborn', [{ type: 'tradeWith', otherTribeId: 'solari', offer: 'timber', request: 'food' }])
  executeTribeActions(pHarbor, 'tideborn', [{ type: 'tradeWith', otherTribeId: 'solari', offer: 'timber', request: 'food' }])
  const plainGain = pNoHarbor.tribes.tideborn.food - foodBeforePlain
  const harborGain = pHarbor.tribes.tideborn.food - foodBeforeHarbor
  assert.equal(harborGain, plainGain * 2, `Expected open_harbor to double trade yield (${harborGain} vs 2*${plainGain})`)
  assert.ok(
    pHarbor.tribes.solari.lexicon.length - solLexBeforeHarbor >= 2,
    'Expected open_harbor to exchange 2 loanwords in a single trade',
  )

  // 3. monolith_tithe accelerates Lore from stone & passive ticks
  const pNoTithe = createPlanet({ seed: 2026 })
  const pTithe = createPlanet({ seed: 2026 })
  pNoTithe.tribes.solari.stone = 30
  pTithe.tribes.solari.stone = 30
  pTithe.tribes.solari.lore = 20
  enactTribalLaw(pTithe, 'solari', 'monolith_tithe', 'Tithe basalt and sandstone into lore.')
  const loreBeforeNo = pNoTithe.tribes.solari.lore
  const loreBeforeYes = pTithe.tribes.solari.lore
  stepBiosphere(pNoTithe)
  stepBiosphere(pTithe)
  assert.ok(
    pTithe.tribes.solari.lore - loreBeforeYes > pNoTithe.tribes.solari.lore - loreBeforeNo,
    'Expected monolith_tithe to accelerate Lore gain',
  )

  // 4. herd_sanctuary shields fauna from hunting pressure & speeds domestication without Agriculture
  const pHerd = createPlanet({ seed: 2026 })
  pHerd.tribes.ashwalkers.lore = 20
  pHerd.tribes.ashwalkers.inventions = ['Fire'] // No Agriculture yet!
  pHerd.tribes.ashwalkers.genome.forageEfficiency = 0.50 // Below normal 0.65 threshold
  enactTribalLaw(pHerd, 'ashwalkers', 'herd_sanctuary', 'Shield wild stags around Cinderhold.')
  const ashCap = pHerd.settlements.find((s) => s.tribeId === 'ashwalkers')
  const herd = pHerd.herds.find((h) => h.role === 'herbivore' && h.species !== 'Sea Turtle')
  herd.x = ashCap.x
  herd.y = ashCap.y
  herd.huntingPressure = 0
  herd.domesticatedBy = null
  executeTribeActions(pHerd, 'ashwalkers', [{ type: 'forage', settlementId: ashCap.id }])
  assert.equal(herd.huntingPressure, 0, 'herd_sanctuary must prevent hunting pressure during forage')
  stepBiosphere(pHerd)
  assert.equal(herd.domesticatedBy, 'ashwalkers', 'herd_sanctuary must accelerate wildlife domestication')

  // 5. Native V8 sandbox exposes ctx.law.enact() and cross-tribe ctx.law.active(otherTribeId)
  const lawScript = `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    const mossLaws = ctx.law.active('mosskin');
    if (!mossLaws.some((l) => l.kind === 'forest_taboo')) {
      throw new Error('Expected Solari to inspect Mosskin forest_taboo law!');
    }
    ctx.law.enact('monolith_tithe', 'Carve solar monolith tithes in stone.');
    if (!ctx.law.active().some((l) => l.kind === 'monolith_tithe')) {
      throw new Error('Expected local ctx.law.active() to reflect newly enacted law!');
    }
    ctx.forage(cap.id);
    return ctx.orders();
  `
  const rep = await verifyTribeCode('solari', `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    const _otherLaws = ctx.law.active('mosskin');
    if (ctx.tribe.lore >= 6 && !ctx.law.active().some((l) => l.kind === 'monolith_tithe')) {
      ctx.law.enact('monolith_tithe', 'Carve solar monolith tithes in stone.');
    }
    ctx.forage(cap.id);
    return ctx.orders();
  `)
  assert.equal(rep.ok, true, `ctx.law script failed verification: ${rep.problems.join('; ')}`)
  const obs = buildTribeObservation(planet, 'solari')
  const out = await run(composeTribeRoutine(lawScript), structuredClone(obs), {
    install: installTribeHelpers,
    steps: 650,
    memoryMB: 14,
  })
  assert.equal(out.kind, 'done', `Native V8 ctx.law execution failed: ${JSON.stringify(out)}`)
  assert.ok(out.value.some((a) => a.type === 'enactLaw' && a.lawKind === 'monolith_tithe'))
})

test('Tectonic & Monsoon World Cycles raise volcanic islets, freeze Ice Drift land bridges, and trigger live coding adaptations', async () => {
  const session = createEdenSession({ seed: 2026 })
  try {
    const planet = session.getPlanet()
    assert.equal(planet.worldCycle.id, 'temperate_equilibrium')
    assert.equal(WORLD_CYCLES.length, 4)

    // 1. Transition to Monsoon Age
    const monsoonRes = applyWorldCycleTransition(planet, 'monsoon_age')
    assert.equal(monsoonRes.cycle.id, 'monsoon_age')
    const fMonsoon = computeClimateForecast(planet)
    assert.equal(fMonsoon.currentCycle, 'monsoon_age')
    assert.equal(fMonsoon.nextCycle, 'volcanic_surge')

    // 2. Transition to Volcanic Tectonic Surge -> raises new volcanic islets out of the ocean!
    const landBefore = planet.tiles.filter((t) => t.biome !== 'deep_ocean' && t.biome !== 'shallows').length
    const surgeRes = applyWorldCycleTransition(planet, 'volcanic_surge')
    assert.equal(surgeRes.cycle.id, 'volcanic_surge')
    assert.ok(surgeRes.raisedIslets.length >= 1, 'Expected Volcanic Tectonic Surge to raise at least 1 new volcanic islet')
    const landAfter = planet.tiles.filter((t) => t.biome !== 'deep_ocean' && t.biome !== 'shallows').length
    assert.ok(landAfter > landBefore, `Expected raised volcanic islet to increase land count (${landAfter} > ${landBefore})`)
    assert.ok(planet.tiles.some((t) => t.tectonicIslet && t.plumeTimer > 0), 'Expected active tectonic islet plumes')

    // 3. Transition to Ice Drift -> freezes coastal shallows into passable Ice Drift land bridges!
    const iceRes = applyWorldCycleTransition(planet, 'ice_drift')
    assert.equal(iceRes.cycle.id, 'ice_drift')
    assert.ok(iceRes.iceBridgesCount > 0, 'Expected Ice Drift to freeze shallows into land bridges')
    const sampleBridge = planet.tiles.find((t) => t.iceBridge)
    assert.ok(sampleBridge, 'Expected at least one tile with iceBridge=true')
    assert.equal(sampleBridge.passable, true, 'Ice Drift bridge tiles must be passable overland')

    // Verify ctx.field.climateForecast() inside Native V8 sees the active Ice Drift bridges
    const cfScript = `
      const cap = ctx.settlements[0];
      if (!cap) return [];
      const fc = ctx.field.climateForecast();
      if (fc.currentCycle !== 'ice_drift' || fc.iceBridgesActive <= 0) {
        throw new Error('Unexpected climateForecast inside guest: ' + JSON.stringify(fc));
      }
      ctx.forage(cap.id);
      return ctx.orders();
    `
    const obs = buildTribeObservation(planet, 'solari')
    const out = await run(composeTribeRoutine(cfScript), structuredClone(obs), {
      install: installTribeHelpers,
      steps: 650,
      memoryMB: 14,
    })
    assert.equal(out.kind, 'done', `climateForecast Native V8 run failed: ${JSON.stringify(out)}`)

    // Step epoch so queued world_cycle trigger fires autonomous createLiveCodingLoop adaptation!
    const beforeVer = session.getTribeDetail('solari').version
    await session.stepEpoch()
    await session.waitForCoding()
    const cs = session.getCodingStream()
    assert.ok(
      cs.stream.some((e) => e.reason === 'world_cycle' && e.stage === 'swapped') ||
        session.getTribeDetail('solari').version > beforeVer,
      'Expected world_cycle shift to trigger autonomous live-coding adaptation',
    )

    // 4. Transition back to Temperate Harmony -> thaws Ice Drift bridges cleanly!
    applyWorldCycleTransition(planet, 'temperate_equilibrium')
    assert.equal(planet.tiles.filter((t) => t.iceBridge).length, 0, 'Ice bridges must thaw when leaving Ice Drift')
  } finally {
    await session.close()
  }
})

test('Symbiosis & Food-Web Telemetry (ctx.field.ecosystemHealth) quantifies biodiversity, deforestation debt, stock, and C/H2O balance', async () => {
  const planet = createPlanet({ seed: 2026 })
  const baseHealth = computeEcosystemHealth(planet, 'mosskin')
  assert.ok(baseHealth.biodiversityIndex > 0 && baseHealth.biodiversityIndex <= 1)
  assert.equal(baseHealth.deforestationDebt, 0)
  assert.ok(baseHealth.carbonMoistureBalance >= -1 && baseHealth.carbonMoistureBalance <= 1)
  assert.ok(Array.isArray(baseHealth.symbiosisEdges) && baseHealth.symbiosisEdges.length >= 4)

  // Degrading owned forest tiles raises deforestationDebt and lowers carbonMoistureBalance
  for (const t of planet.tiles) {
    if (t.owner === 'mosskin' && !['deep_ocean', 'shallows'].includes(t.biome)) {
      t.deforestation = 0.75
      t.flora = 12
    }
  }
  const stressedHealth = computeEcosystemHealth(planet, 'mosskin')
  assert.ok(stressedHealth.deforestationDebt > 0.3, `Expected elevated deforestationDebt, got ${stressedHealth.deforestationDebt}`)
  assert.ok(
    stressedHealth.carbonMoistureBalance < baseHealth.carbonMoistureBalance,
    'Expected deforestation to reduce carbonMoistureBalance',
  )

  // Domesticating a herd increases domesticatedStock and domesticatedHerds
  const herd = planet.herds.find((h) => h.role === 'herbivore')
  herd.domesticatedBy = 'mosskin'
  herd.size = 9
  const withStock = computeEcosystemHealth(planet, 'mosskin')
  assert.equal(withStock.domesticatedHerds, 1)
  assert.equal(withStock.domesticatedStock, 9)

  // Native V8 sandbox exposes ctx.field.ecosystemHealth() cleanly
  const ecoScript = `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    const eco = ctx.field.ecosystemHealth();
    if (typeof eco.biodiversityIndex !== 'number' || eco.domesticatedStock !== 9 || eco.deforestationDebt <= 0.3) {
      throw new Error('Unexpected ecosystemHealth inside guest: ' + JSON.stringify(eco));
    }
    if (eco.deforestationDebt > 0.2 && !ctx.law.active().some((l) => l.kind === 'forest_taboo')) {
      ctx.law.enact('forest_taboo', 'Heal canopy deforestation debt.');
    }
    ctx.forage(cap.id);
    return ctx.orders();
  `
  const rep = await verifyTribeCode('mosskin', `
    const cap = ctx.settlements[0];
    if (!cap) return [];
    const eco = ctx.field.ecosystemHealth();
    if (eco.deforestationDebt > 0.15 && !ctx.law.active().some((l) => l.kind === 'forest_taboo')) {
      ctx.law.enact('forest_taboo', 'Heal canopy deforestation debt.');
    }
    ctx.forage(cap.id);
    return ctx.orders();
  `)
  assert.equal(rep.ok, true, `ecosystemHealth script failed verification: ${rep.problems.join('; ')}`)

  const obs = buildTribeObservation(planet, 'mosskin')
  const out = await run(composeTribeRoutine(ecoScript), structuredClone(obs), {
    install: installTribeHelpers,
    steps: 650,
    memoryMB: 14,
  })
  assert.equal(out.kind, 'done', `ecosystemHealth Native V8 run failed: ${JSON.stringify(out)}`)
  assert.ok(out.value.some((a) => a.type === 'enactLaw' && a.lawKind === 'forest_taboo'))

  if (prevEdenModel === undefined) delete process.env.EDEN_MODEL
  else process.env.EDEN_MODEL = prevEdenModel
})

test('Ascension Scenarios (Age of Wonders, First Contact Harmony, Volcanic Winter), Start-Paused Presence, Shared Knowledge Ledger, SSE & Genesis Showcase', async () => {
  const prevEdenModel = process.env.EDEN_MODEL
  process.env.EDEN_MODEL = 'off'

  try {
    // 1. All 3 Ascension Scenarios evaluate and achieve cleanly
    assert.equal(ASCENSION_SCENARIOS.length, 3)

    // Scenario A: Age of Wonders (3 monuments)
    const pWonders = createPlanet({ seed: 2026, scenarioId: 'age_of_wonders' })
    assert.equal(evaluateAscensionScenario(pWonders).achieved, false)
    pWonders.tribes.solari.monumentsBuilt = 1
    pWonders.tribes.tideborn.monumentsBuilt = 1
    pWonders.tribes.mosskin.monumentsBuilt = 1
    const resWonders = evaluateAscensionScenario(pWonders)
    assert.equal(resWonders.achieved, true, 'Age of Wonders should achieve at 3 monuments')
    assert.equal(resWonders.summary.totalMonuments, 3)

    // Scenario B: First Contact Harmony (4 tribes in active treaties + 6 shared loanwords)
    const pHarmony = createPlanet({ seed: 2026, scenarioId: 'first_contact_harmony' })
    assert.equal(evaluateAscensionScenario(pHarmony).achieved, false)
    for (const a of TRIBE_IDS) {
      for (const b of TRIBE_IDS) {
        if (a !== b) pHarmony.tribes[a].relations[b] = { status: 'allied', trust: 80, metEpoch: 2, treaties: ['Sea Pact'] }
      }
      pHarmony.tribes[a].lexicon.push({ word: `loan-${a}-1`, concept: 'star', glyph: '✦', borrowedFrom: 'solari' })
      pHarmony.tribes[a].lexicon.push({ word: `loan-${a}-2`, concept: 'tide', glyph: '≈', borrowedFrom: 'tideborn' })
    }
    const resHarmony = evaluateAscensionScenario(pHarmony)
    assert.equal(resHarmony.achieved, true, 'First Contact Harmony should achieve when all 4 tribes allied with high shared language')

    // Scenario C: Volcanic Winter Survival (epoch >= 40 & >= 3 thriving tribes pop >= 15)
    const pVolc = createPlanet({ seed: 2026, scenarioId: 'volcanic_winter' })
    pVolc.epoch = 40
    pVolc.tribes.solari.population = 20
    pVolc.tribes.tideborn.population = 18
    pVolc.tribes.mosskin.population = 16
    const resVolc = evaluateAscensionScenario(pVolc)
    assert.equal(resVolc.achieved, true, 'Volcanic Winter Survival should achieve at epoch 40 with 3 thriving tribes')

    // 2. HTTP Server: start-paused until first client connects, 15s idle auto-pause, SSE, Knowledge Ledger, Showcase & Scenario APIs
    const { server, session, checkIdlePause, setSeenAtForTest } = createEdenServer({
      seed: 2026,
      autoStart: true,
      idlePauseMs: 400,
    })
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address()
    const base = `http://127.0.0.1:${port}`

    try {
      // Starts paused even with autoStart: true until a player client connects (/api/health does NOT unpause)
      assert.equal(session.getPublicState().paused, true)
      const h = await (await fetch(`${base}/api/health`)).json()
      assert.equal(h.paused, true)

      // First /api/state connects -> auto-resumes & exposes ascension, scenarios & shared knowledge ledger
      const st1 = await (await fetch(`${base}/api/state`)).json()
      assert.equal(st1.paused, false)
      assert.ok(st1.seenAt > 0)
      assert.ok(st1.knowledge && Array.isArray(st1.knowledge.entries))
      assert.ok(st1.ascension && Array.isArray(st1.scenarios) && st1.scenarios.length === 3)

      // Idle beyond idlePauseMs -> auto-pauses cleanly
      setSeenAtForTest(Date.now() - 1500)
      assert.equal(checkIdlePause(), true)
      assert.equal(session.getPublicState().paused, true)

      // Switch scenario via POST /api/scenario
      const scSwitch = await fetch(`${base}/api/scenario`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ scenarioId: 'first_contact_harmony' }),
      }).then((r) => r.json())
      assert.equal(scSwitch.ok, true)
      assert.equal(scSwitch.scenarioId, 'first_contact_harmony')

      // 1-click Live Genesis Showcase drops Monolith, summons Monsoon, whispers Tideborn & populates Playbook
      const monoBefore = session.getPlanet().monoliths.length
      const showcase = await fetch(`${base}/api/showcase`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).then((r) => r.json())
      assert.equal(showcase.ok, true)
      assert.ok(showcase.state.monoliths.length >= monoBefore + 1, 'Genesis Showcase should drop a new Monolith')
      assert.ok(showcase.state.knowledge.count >= 2, 'Genesis Showcase should populate shared Knowledge Ledger')

      // Dismiss Ascension ("Keep Sandboxing")
      const dis = await fetch(`${base}/api/ascension/dismiss`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: '{}',
      }).then((r) => r.json())
      assert.equal(dis.ok, true)
      assert.equal(dis.state.ascension.dismissed, true)

      // SSE /api/coding-stream?sse=1 streams snapshot with knowledge
      const ac = new AbortController()
      const sseRes = await fetch(`${base}/api/coding-stream?sse=1`, { signal: ac.signal })
      assert.equal(sseRes.status, 200)
      assert.ok((sseRes.headers.get('content-type') || '').includes('text/event-stream'))
      const reader = sseRes.body.getReader()
      const chunk = await reader.read()
      const text = new TextDecoder().decode(chunk.value)
      ac.abort()
      assert.ok(text.includes('event: snapshot') && text.includes('"knowledge"'))

      // Static frontend assets contain TS syntax highlighting, Ascension modal, Genesis Showcase, & Skyfire shake/flash
      const [html, appJs, planetJs] = await Promise.all([
        fetch(`${base}/`).then((r) => r.text()),
        fetch(`${base}/app.js`).then((r) => r.text()),
        fetch(`${base}/planet.js`).then((r) => r.text()),
      ])
      assert.ok(html.includes('scenario-select') && html.includes('ascension-modal') && html.includes('btn-showcase') && html.includes('code-highlight'))
      assert.ok(appJs.includes('highlightTs') && appJs.includes('renderKnowledgePlaybook') && appJs.includes('EventSource'))
      assert.ok(planetJs.includes('lightningFlash') && planetJs.includes('shakeTime') && planetJs.includes('unlockOnGesture'))
    } finally {
      await session.close()
      await new Promise((resolve) => server.close(resolve))
    }
  } finally {
    if (prevEdenModel === undefined) delete process.env.EDEN_MODEL
    else process.env.EDEN_MODEL = prevEdenModel
  }
})
