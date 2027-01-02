// Comprehensive automated test suite for Noir Ledger: The Clockwork Syndicate.
// Covers hotel graph, clues, contradiction detection, Native V8 suspect & Ada execution,
// verifyBehavior rehearsals, codebase diff/rollback, dynamic scheme adaptation, accusation grading,
// and full HTTP API endpoints.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  ROOMS,
  ROOM_IDS,
  ROOM_GRAPH,
  SECRET_PASSAGES,
  SCHEDULED_EVENTS,
  SIGHTLINES,
  SUSPECT_IDS,
  MAX_BUGS,
  createHotel,
  shortestPath,
  nextStep,
  roomDistance,
  moveDetective,
  inspectCurrentRoom,
  discoverSecretPassage,
  applyScheduledEvents,
  runForensicAction,
  plantListeningBug,
  removeListeningBug,
  launchCounterSting,
  captureReplayFrame,
  validateAndNormalizeCaseSpec,
  recordAlibi,
  detectContradictions,
  applySuspectAction,
  applyAdaAction,
  gradeAccusation,
  buildAdaCspSnapshot,
  buildAdaCryptoSnapshot,
  buildAdaObservation,
  buildSuspectObservation,
  checkAlibiTemporal,
  rankSuspectsCsp,
  crackCipherProgrammatic,
  buildCspObservatory,
  computeExposureRisk,
  computeFabricateAlibiWindow,
  recordAdaSighting,
  getPublicState,
  getRevealState,
  getSuspect,
} from './hotel.mjs'
import {
  createMind,
  commissionCustomCase,
  installAdaHelpers,
  installSuspectHelpers,
  verifyAdaCode,
  verifySuspectScheme,
  stepHotelBeat,
  interrogateSuspect,
  confrontSuspect,
  orderAda,
  updateAdaCodeDirect,
  adaptSuspectScheme,
  ensureLiveCodingLoops,
  checkAndTriggerAutoCoding,
  getPublicLiveCodingState,
} from './agents.mjs'
import { run } from '../routines/sandbox.mjs'
import { createNoirServer } from './server.mjs'

process.env.NOIR_MODEL = 'off'

test('1. Hotel topology: 8 connected rooms, symmetric graph, valid sightlines and shortest paths', () => {
  assert.equal(ROOMS.length, 8)
  assert.equal(ROOM_IDS.length, 8)
  for (const room of ROOM_IDS) {
    assert.ok(Array.isArray(ROOM_GRAPH[room]) && ROOM_GRAPH[room].length >= 2, `${room} should have >=2 neighbors`)
    for (const n of ROOM_GRAPH[room]) {
      assert.ok(ROOM_GRAPH[n].includes(room), `Graph edge ${room} <-> ${n} must be bidirectional`)
    }
    assert.ok(Array.isArray(SIGHTLINES[room]), `${room} must define sightlines`)
    for (const target of ROOM_IDS) {
      const path = shortestPath(room, target)
      assert.equal(path[0], room)
      assert.equal(path[path.length - 1], target)
      assert.equal(roomDistance(room, target), path.length - 1)
    }
  }
  assert.equal(nextStep('Penthouse Suite', 'Wine Cellar') !== 'Penthouse Suite', true)
})

test('2. Three replayable case seeds & custom randomized seed', () => {
  const cases = [0, 1, 2].map((caseId) => createHotel({ caseId }))
  assert.equal(new Set(cases.map((c) => c.artifactName)).size, 3)
  assert.equal(new Set(cases.map((c) => c.truth.hidingRoom)).size, 3)
  for (const h of cases) {
    assert.equal(h.suspects.length, 5)
    assert.ok(SUSPECT_IDS.includes(h.truth.mastermind))
    assert.ok(SUSPECT_IDS.includes(h.truth.accomplice))
    assert.notEqual(h.truth.mastermind, h.truth.accomplice)
    assert.ok(h.clues.length >= 3)
    // Public state must redact secretRole while active
    const pub = getPublicState(h)
    assert.equal(pub.suspects[0].secretRole, undefined)
  }
  const seeded = createHotel({ caseId: 0, seed: 4242 })
  assert.notEqual(seeded.truth.mastermind, seeded.truth.accomplice)
  assert.ok(ROOM_IDS.includes(seeded.truth.hidingRoom))
})

test('3. Physical evidence inspection & mechanical contradiction detection', () => {
  const hotel = createHotel({ caseId: 0 }) // Krell mastermind (Clockwork Vault), Tomas accomplice (Wine Cellar)
  moveDetective(hotel, 'Clockwork Vault')
  const inspected = inspectCurrentRoom(hotel)
  assert.ok(inspected.found.length >= 1)
  assert.equal(inspected.found[0].suspectId, 'krell')

  // Krell lies claiming he was in Conservatory during beats 0..2
  const alibi = recordAlibi(hotel, 'krell', {
    claimedRoom: 'Conservatory',
    beatStart: 0,
    beatEnd: 2,
    summary: 'Claimed to be admiring orchids in Conservatory.',
  })
  assert.ok(alibi)
  const beforeNerve = getSuspect(hotel, 'krell').nervousness
  const contras = detectContradictions(hotel, 'krell')
  assert.equal(contras.length, 1)
  assert.equal(contras[0].claimedRoom, 'Conservatory')
  assert.equal(contras[0].provenRoom, 'Clockwork Vault')
  assert.equal(alibi.contradicted, true)
  assert.ok(getSuspect(hotel, 'krell').nervousness > beforeNerve)
})

test('4. Dynamic artifact relocation & clue burning leave verifiable physical traces', () => {
  const hotel = createHotel({ caseId: 0 })
  const krell = getSuspect(hotel, 'krell')
  krell.room = 'Wine Cellar'
  applySuspectAction(hotel, krell, { kind: 'retrieveItem', item: hotel.artifactName })
  assert.equal(hotel.truth.carrierId, 'krell')
  assert.ok(krell.inventory.includes(hotel.artifactName))

  krell.room = 'Kitchen'
  applySuspectAction(hotel, krell, { kind: 'hideItem', item: hotel.artifactName, room: 'Kitchen' })
  assert.equal(hotel.truth.carrierId, null)
  assert.equal(hotel.truth.hidingRoom, 'Kitchen')
  assert.ok(hotel.clues.some((c) => c.room === 'Kitchen' && c.kind === 'stash_mark' && c.suspectId === 'krell'))

  // Burn a clue in Kitchen while Detective is in Grand Lobby
  const targetClue = hotel.clues.find((c) => c.room === 'Kitchen')
  applySuspectAction(hotel, krell, { kind: 'burnClue', clueId: targetClue.id })
  assert.equal(targetClue.burned, true)
  assert.equal(targetClue.kind, 'burnt_remnant')
})

test('5. Native V8 execution of all 5 suspects & Inspector Ada across multiple beats including ctx.decide()', async () => {
  const hotel = createHotel({ caseId: 0 })
  const mind = createMind({ forceOffline: true })
  try {
    // Raise Krell's nervousness to trigger ctx.decide() in both Krell and Ada!
    getSuspect(hotel, 'krell').nervousness = 55
    const r1 = await stepHotelBeat(hotel, mind, { allowAdapt: false })
    assert.equal(r1.beat, 1)
    assert.ok(hotel.ada.lastAction)
    assert.equal(hotel.ada.lastError, null)
    for (const s of hotel.suspects) {
      assert.ok(s.lastAction, `${s.id} should have executed an action in Native V8`)
      assert.ok(s.memories.length >= 2, `${s.id} should have logged private memories`)
    }
    const r2 = await stepHotelBeat(hotel, mind, { allowAdapt: false })
    assert.equal(r2.beat, 2)
    assert.ok(mind.telemetry.recent(20).some((e) => e.type === 'decision'), 'Should have recorded ctx.decide telemetry')
  } finally {
    await mind.close()
  }
})

test('6. verifyBehavior rehearsal gate for Inspector Ada (5 core + directive check) & Suspect schemes', async () => {
  const hotel = createHotel({ caseId: 0 })
  const initCheck = await verifyAdaCode(hotel.ada.codeStore.code())
  assert.equal(initCheck.ok, true, `Initial Ada code must pass all 5 rehearsals: ${initCheck.problems.join('; ')}`)
  assert.equal(initCheck.results.length, 5)

  // Reject broken TypeScript / invalid room
  const badRoom = await verifyAdaCode(`return ctx.moveTo('Secret Moon Base' as any);`)
  assert.equal(badRoom.ok, false)
  assert.ok(badRoom.problems.length > 0)

  // Reject code that ignores player's stakeout directive
  const wrongBehavior = await verifyAdaCode(`return ctx.moveTo('Kitchen');`, {
    directive: 'Stake out the Telegraph Office and watch for wires',
  })
  assert.equal(wrongBehavior.ok, false)

  // Accept code that honors player's stakeout directive
  const goodStakeout = await verifyAdaCode(
    `if (ctx.uncheckedWires > 0) return ctx.checkTelegraph('Audit wire');
     return ctx.stakeout('Telegraph Office', 'Watching wires');`,
    { directive: 'Stake out the Telegraph Office and watch for wires' },
  )
  assert.equal(goodStakeout.ok, true)
  assert.equal(goodStakeout.results.length, 6)

  // Verify all 5 initial suspect schemes pass their 3 rehearsals
  for (const s of hotel.suspects) {
    const sCheck = await verifySuspectScheme(s.schemeStore.code(), s, hotel.artifactName, hotel.truth.hidingRoom)
    assert.equal(sCheck.ok, true, `${s.id} scheme failed rehearsal: ${sCheck.problems.join('; ')}`)
    assert.equal(sCheck.results.length, 3)
  }
})

test('7. Ada natural-language order, codebase diff, manual edit, and instant rollback', async () => {
  const hotel = createHotel({ caseId: 1 })
  const mind = createMind({ forceOffline: true })
  try {
    const v1Code = hotel.ada.codeStore.code()
    const ordered = await orderAda(hotel, mind, 'Tail anyone who enters the Clockwork Vault or Wine Cellar')
    assert.equal(ordered.ok, true)
    assert.equal(ordered.revision.version, 2)
    assert.ok(ordered.revision.diff.some((d) => d.kind === 'add'))
    assert.equal(ordered.verification.results.length, 6)

    // Direct manual valid edit
    const edited = await updateAdaCodeDirect(hotel, `return ctx.stakeout('Library', 'Manual watch');`, 'Manual watch')
    assert.equal(edited.ok, true)
    assert.equal(edited.revision.version, 3)

    // Direct invalid edit rejected without replacing active code
    const badEdit = await updateAdaCodeDirect(hotel, `return ctx.nonExistentMethod();`)
    assert.equal(badEdit.ok, false)
    assert.equal(hotel.ada.codeStore.current().version, 3)

    // Rollback to v1
    const rolled = hotel.ada.codeStore.rollback(1)
    assert.equal(rolled.version, 1)
    assert.equal(hotel.ada.codeStore.code(), v1Code)
  } finally {
    await mind.close()
  }
})

test('8. Interrogation triggers contradiction & live suspect scheme adaptation', async () => {
  const hotel = createHotel({ caseId: 0 })
  const mind = createMind({ forceOffline: true })
  try {
    moveDetective(hotel, 'Clockwork Vault')
    const inspected = inspectCurrentRoom(hotel)
    const clueIds = inspected.found.map((c) => c.id)

    const { record, adapted } = await interrogateSuspect(hotel, mind, {
      suspectId: 'krell',
      question: 'Explain the watchmaker oil on the vault dial at midnight!',
      clueIds,
    })
    assert.ok(record.reply.length > 10)
    assert.ok(record.newContradictions.length >= 1, 'Krell fabricated alibi should be caught by vault clue')
    assert.equal(adapted, true, 'Cornered mastermind should adapt their live TypeScript scheme')
    const krell = getSuspect(hotel, 'krell')
    assert.equal(krell.adaptationCount, 1)
    assert.equal(krell.schemeStore.current().version, 2)
    assert.ok(krell.schemeStore.current().diff.some((d) => d.kind === 'add'))
  } finally {
    await mind.close()
  }
})

test('9. Accusation grading & Behind-the-Curtain unlock', () => {
  const hotel = createHotel({ caseId: 2 }) // Beatrice + Clara + Library
  assert.equal(getRevealState(hotel).unlocked, false)
  const acc = gradeAccusation(hotel, {
    mastermind: 'beatrice',
    accomplice: 'clara',
    hidingRoom: 'Library',
  })
  assert.equal(acc.won, true)
  assert.equal(acc.score, 100)
  const reveal = getRevealState(hotel)
  assert.equal(reveal.unlocked, true)
  assert.equal(reveal.suspects.length, 5)
  assert.ok(reveal.suspects.find((s) => s.id === 'beatrice').currentCode.includes('ctx.'))
})

test('10. Full HTTP API end-to-end test across all routes', async () => {
  const app = createNoirServer({ caseId: 0, forceOffline: true, autoTick: false })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`
  const req = async (path, method = 'GET', body = null) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }

  try {
    const health = await req('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.data.ok, true)

    const st = await req('/api/state')
    assert.equal(st.status, 200)
    assert.equal(st.data.rooms.length, 8)
    assert.equal(st.data.suspects.length, 5)

    // Locked reveal while active
    const lockedReveal = await req('/api/reveal')
    assert.equal(lockedReveal.status, 403)

    // Move & inspect
    const moved = await req('/api/move', 'POST', { room: 'Clockwork Vault' })
    assert.equal(moved.status, 200)
    assert.equal(moved.data.moved.room, 'Clockwork Vault')

    const insp = await req('/api/inspect', 'POST', {})
    assert.equal(insp.status, 200)
    assert.ok(insp.data.found.length >= 1)

    // Interrogate Krell in Clockwork Vault
    const intRes = await req('/api/interrogate', 'POST', {
      suspectId: 'krell',
      question: 'Where were you at midnight?',
      clueIds: insp.data.found.map((c) => c.id),
    })
    assert.equal(intRes.status, 200)
    assert.ok(intRes.data.record.newContradictions.length >= 1)

    // Order Ada, direct edit, rollback
    const adaOrd = await req('/api/ada/order', 'POST', {
      directive: 'Stake out the Telegraph Office and alert me whenever Orlov sends a wire',
    })
    assert.equal(adaOrd.status, 200)
    assert.equal(adaOrd.data.ok, true)

    const adaEdit = await req('/api/ada/code', 'POST', {
      code: `return ctx.stakeout('Wine Cellar', 'Guarding stash');`,
    })
    assert.equal(adaEdit.status, 200)
    assert.equal(adaEdit.data.ok, true)

    const adaRb = await req('/api/ada/rollback', 'POST', {})
    assert.equal(adaRb.status, 200)
    assert.equal(adaRb.data.ok, true)

    // Pause, speed, step
    assert.equal((await req('/api/pause', 'POST', { paused: true })).data.paused, true)
    assert.equal((await req('/api/speed', 'POST', { speed: 2 })).data.speed, 2)
    const stepped = await req('/api/step', 'POST', {})
    assert.equal(stepped.status, 200)
    assert.equal(stepped.data.stepped.beat, 1)

    // Accuse -> unlocks reveal
    const acc = await req('/api/accuse', 'POST', {
      mastermind: 'krell',
      accomplice: 'tomas',
      hidingRoom: 'Wine Cellar',
    })
    assert.equal(acc.status, 200)
    assert.equal(acc.data.accusation.score >= 70, true)
    assert.ok(acc.data.verdict.headline)

    const unlocked = await req('/api/reveal')
    assert.equal(unlocked.status, 200)
    assert.equal(unlocked.data.unlocked, true)
    assert.equal(unlocked.data.suspects.length, 5)

    // New case resets everything
    const fresh = await req('/api/new', 'POST', { caseId: 1 })
    assert.equal(fresh.status, 200)
    assert.equal(fresh.data.state.caseId, 1)
    assert.equal(fresh.data.state.beat, 0)

    // Static asset check
    const htmlRes = await fetch(base + '/')
    assert.equal(htmlRes.status, 200)
    const html = await htmlRes.text()
    assert.ok(html.includes('NOIR LEDGER'))
    assert.ok(html.includes('Commission New Case'))

    // Wave 2 HTTP endpoints: /api/forensics & /api/case/commission
    await req('/api/move', 'POST', { room: 'Library' })
    const searchRes = await req('/api/inspect', 'POST', { searchPassage: true })
    assert.equal(searchRes.status, 200)
    assert.ok(searchRes.data.discoveredPassages.length >= 1)

    await req('/api/move', 'POST', { room: 'Telegraph Office' })
    await req('/api/inspect', 'POST', {})
    const decodeRes = await req('/api/forensics', 'POST', { action: 'decode_cipher' })
    assert.equal(decodeRes.status, 200)
    assert.equal(decodeRes.data.ok, true)

    const commRes = await req('/api/case/commission', 'POST', {
      premise: 'Blackmail negatives stolen from a jazz club vault during the storm',
    })
    assert.equal(commRes.status, 200)
    assert.equal(commRes.data.ok, true)
    assert.equal(commRes.data.validation.valid, true)
    assert.equal(commRes.data.state.beat, 0)
    assert.ok(commRes.data.state.customPremise.includes('jazz club'))
  } finally {
    await app.close()
  }
})

test('11. Secret Passages: 1-beat covert traversal, impossible-alibi trace, and Detective/Ada discovery', () => {
  const hotel = createHotel({ caseId: 0 })
  assert.equal(SECRET_PASSAGES.length, 2)
  assert.equal(roomDistance('Library', 'Wine Cellar'), 3) // normally 3 beats via Grand Lobby + Vault/Kitchen
  assert.equal(roomDistance('Library', 'Wine Cellar', { passablePassages: SECRET_PASSAGES }), 1)
  assert.equal(roomDistance('Penthouse Suite', 'Kitchen'), 3) // normally 3 beats
  assert.equal(roomDistance('Penthouse Suite', 'Kitchen', { passablePassages: SECRET_PASSAGES }), 1)

  // Conspirator exploits Library -> Wine Cellar secret bookcase in 1 beat!
  const krell = getSuspect(hotel, 'krell')
  krell.room = 'Library'
  hotel.beat = 3
  applySuspectAction(hotel, krell, { kind: 'useSecretPassage', room: 'Wine Cellar', reason: 'bypass lobby' })
  assert.equal(krell.room, 'Wine Cellar')
  assert.ok(hotel.clues.some((c) => c.room === 'Wine Cellar' && c.kind === 'passage_trace' && c.suspectId === 'krell'))

  // Inspector Ada searches Penthouse Suite and uncovers the Service Dumbwaiter!
  hotel.ada.room = 'Penthouse Suite'
  applyAdaAction(hotel, { kind: 'searchPassage', reason: 'checking linen alcove' })
  const dumbwaiter = hotel.secretPassages.find((p) => p.id === 'passage-dumbwaiter')
  assert.equal(dumbwaiter.discovered, true)
  assert.equal(dumbwaiter.discoveredBy, 'ada')

  // Detective inspects Wine Cellar passage trace -> uncovers Revolving Bookcase!
  moveDetective(hotel, 'Wine Cellar')
  const insp = inspectCurrentRoom(hotel)
  assert.ok(insp.discoveredPassages.some((p) => p.id === 'passage-bookcase'))
  assert.equal(getPublicState(hotel).secretPassages.filter((p) => p.discovered).length, 2)
})

test('12. Dramatic Timed Gala Events: 00:50 Champagne Toast, 01:40–02:00 3-Beat Blackout, 02:30 Express Wire', () => {
  const hotel = createHotel({ caseId: 0 })
  assert.equal(SCHEDULED_EVENTS.length, 3)

  // Beat 5 (00:50 AM): Midnight Champagne Toast pulls innocent guests toward Grand Lobby
  getSuspect(hotel, 'clara').room = 'Conservatory'
  hotel.beat = 5
  const ev5 = applyScheduledEvents(hotel)
  assert.equal(ev5.length, 1)
  assert.equal(ev5[0].id, 'champagne_toast')
  assert.equal(getSuspect(hotel, 'clara').room, 'Grand Lobby')

  // Beats 10, 11, 12 (01:40–02:00 AM): 3-beat Storm Power Blackout!
  hotel.beat = 10
  const ev10 = applyScheduledEvents(hotel)
  assert.equal(ev10[0].id, 'storm_blackout')
  assert.equal(hotel.blackout.active, true)
  assert.equal(hotel.blackout.beatsRemaining, 3)

  hotel.beat = 11
  applyScheduledEvents(hotel)
  assert.equal(hotel.blackout.active, true)
  assert.equal(hotel.blackout.beatsRemaining, 2)

  hotel.beat = 12
  applyScheduledEvents(hotel)
  assert.equal(hotel.blackout.active, true)
  assert.equal(hotel.blackout.beatsRemaining, 1)

  // Beat 13 (02:10 AM): Lights restore!
  hotel.beat = 13
  applyScheduledEvents(hotel)
  assert.equal(hotel.blackout.active, false)

  // Beat 15 (02:30 AM): Express Telegraph Drop delivers fresh coded wire & cipher scrap!
  const wiresBefore = hotel.telegraph.length
  hotel.beat = 15
  const ev15 = applyScheduledEvents(hotel)
  assert.equal(ev15[0].id, 'express_telegraph')
  assert.equal(hotel.telegraph.length, wiresBefore + 1)
  assert.ok(hotel.clues.some((c) => c.room === 'Telegraph Office' && c.kind === 'cipher_scrap' && c.beat === 15))
})

test('13. Forensic Lab: cipher decoding, residue/passage matching, decoy exposure, and blackmail red herring', async () => {
  const hotel = createHotel({ caseId: 0 }) // Krell mastermind, Tomas accomplice, Orlov blackmailed innocent
  const mind = createMind({ forceOffline: true })
  try {
    // 1. Before blackmail is exposed, Orlov (innocent victim) lies with his coverRoom (Grand Lobby) red herring!
    const orlov = getSuspect(hotel, 'orlov')
    assert.equal(orlov.secretRole, 'innocent')
    assert.equal(orlov.isBlackmailed, true)
    moveDetective(hotel, orlov.room)
    const beforeExpose = await interrogateSuspect(hotel, mind, {
      suspectId: 'orlov',
      question: 'Where were you at midnight?',
      clueIds: [],
    })
    assert.equal(beforeExpose.record.alibi.claimedRoom, hotel.blackmail.coverRoom)
    assert.ok(beforeExpose.record.nervousnessDelta > 0)

    // 2. Forensic Lab cross-link between Krell and Orlov exposes the Blackmail Lever!
    const cross = runForensicAction(hotel, { action: 'cross_link', suspectA: 'krell', suspectB: 'orlov' })
    assert.equal(cross.ok, true)
    assert.equal(cross.blackmailExposed, true)
    assert.equal(cross.report.kind, 'blackmail')
    assert.ok(hotel.links.some((l) => l.kind === 'blackmail'))

    // 3. Re-interrogate Orlov -> drops the lie, names Krell, and drops nervousness!
    const afterExpose = await interrogateSuspect(hotel, mind, {
      suspectId: 'orlov',
      question: 'We uncovered Krell’s Zurich promissory notes. Tell the truth!',
      clueIds: [],
    })
    assert.ok(afterExpose.record.reply.includes('Krell'))
    assert.ok(afterExpose.record.nervousnessDelta < 0)

    // 4. Decode Library cipher scrap via Forensic Lab
    moveDetective(hotel, 'Library')
    inspectCurrentRoom(hotel)
    const dec = runForensicAction(hotel, { action: 'decode_cipher' })
    assert.equal(dec.ok, true)
    assert.ok(dec.report.summary.includes('CIPHER DECODED'))

    // 5. Plant a decoy clue by Krell framing Clara, inspect it, then expose the planter via match_sample!
    const krell = getSuspect(hotel, 'krell')
    krell.room = 'Conservatory'
    applySuspectAction(hotel, krell, { kind: 'plantDecoy', room: 'Conservatory', targetId: 'clara' })
    const decoy = hotel.clues.find((c) => c.isDecoy)
    moveDetective(hotel, 'Conservatory')
    inspectCurrentRoom(hotel, decoy.id)
    const matched = runForensicAction(hotel, { action: 'match_sample', clueId: decoy.id })
    assert.equal(matched.ok, true)
    assert.equal(decoy.exposedPlanterId, 'krell')
    assert.ok(matched.report.summary.includes('DECOY EXPOSED'))
  } finally {
    await mind.close()
  }
})

test('14. Generative Custom Mystery Architect: validation, solvability repair, and playable codebases', async () => {
  // Deliberately malformed raw spec (invalid rooms, identical mastermind/accomplice, guilty blackmail victim, empty clues)
  const brokenRaw = {
    title: 'The Poisoned Masquerade Ring',
    artifactName: 'Diplomat Cipher Ring',
    crimeScene: 'Nonexistent Ballroom',
    mastermind: 'beatrice',
    accomplice: 'beatrice',
    hidingRoom: 'Nonexistent Attic',
    blackmail: { victimId: 'beatrice', lever: 'test', coverRoom: 'Mars' },
    initialClues: [],
  }
  const validated = validateAndNormalizeCaseSpec(brokenRaw, {
    premise: "A poisoned diplomat's cipher ring during a masquerade ball",
  })
  assert.equal(validated.valid, true)
  assert.ok(validated.repairs.length >= 4)
  assert.notEqual(validated.normalized.mastermind, validated.normalized.accomplice)
  assert.notEqual(validated.normalized.blackmail.victimId, validated.normalized.mastermind)
  assert.notEqual(validated.normalized.blackmail.victimId, validated.normalized.accomplice)
  assert.ok(ROOM_IDS.includes(validated.normalized.crimeScene))
  assert.ok(ROOM_IDS.includes(validated.normalized.hidingRoom))
  assert.ok(validated.normalized.initialClues.some((c) => c.kind === 'cipher_scrap'))

  // Commission end-to-end and verify all 5 generated suspect codebases pass Native V8 rehearsals!
  const mind = createMind({ forceOffline: true })
  try {
    const commissioned = await commissionCustomCase(
      mind,
      "A poisoned diplomat's cipher ring during a masquerade ball",
    )
    assert.equal(commissioned.validation.valid, true)
    assert.equal(commissioned.hotel.suspects.length, 5)
    for (const s of commissioned.hotel.suspects) {
      const check = await verifySuspectScheme(
        s.schemeStore.code(),
        s,
        commissioned.hotel.artifactName,
        commissioned.hotel.truth.hidingRoom,
      )
      assert.equal(check.ok, true, `Custom case scheme for ${s.id} failed: ${check.problems.join('; ')}`)
    }
    // Step 1 beat on commissioned case cleanly
    const step = await stepHotelBeat(commissioned.hotel, mind, { allowAdapt: false })
    assert.equal(step.beat, 1)
  } finally {
    await mind.close()
  }
})

test('15. CSP Temporal Alibi Solver (ctx.csp.checkAlibi): FEASIBLE, IMPOSSIBLE, PASSAGE-REQUIRED, and zero-peeking in Native V8', async () => {
  const hotel = createHotel({ caseId: 0 }) // Krell has uninspected clue in Clockwork Vault at beat 0

  // Zero-peeking check: before inspecting Clockwork Vault clue, Krell has 0 observed anchors -> any room feasible
  const preSnap = buildAdaCspSnapshot(hotel)
  const preProof = checkAlibiTemporal(preSnap, 'krell', 'Conservatory', 0)
  assert.equal(preProof.anchorsChecked, 0)
  assert.equal(preProof.status, 'FEASIBLE')
  assert.equal(preProof.feasible, true)

  // Inspect Clockwork Vault clue -> anchors Krell in Clockwork Vault at beat 0
  moveDetective(hotel, 'Clockwork Vault')
  inspectCurrentRoom(hotel)

  // Also record an Ada sighting of Krell in Library at beat 2
  hotel.beat = 2
  const krell = getSuspect(hotel, 'krell')
  krell.room = 'Library'
  recordAdaSighting(hotel, krell, 'Spotted Krell by Library shelves at 00:20 AM.')

  // Run ctx.csp.checkAlibi directly INSIDE Ada's Native V8 sandbox!
  const adaObs = buildAdaObservation(hotel)
  const sandboxCheck = await run(
    `const imp = ctx.csp.checkAlibi('krell', 'Conservatory', 0);
     const passReq = ctx.csp.checkAlibi('krell', 'Wine Cellar', 3);
     const feas = ctx.csp.checkAlibi('krell', 'Grand Lobby', 3);
     ctx.state.imp = imp;
     ctx.state.passReq = passReq;
     ctx.state.feas = feas;
     return ctx.report('CSP checked: ' + imp.status + '/' + passReq.status + '/' + feas.status);`,
    structuredClone(adaObs),
    { install: installAdaHelpers, steps: 1200, memoryMB: 16 },
  )
  assert.equal(sandboxCheck.kind, 'done')
  // IMPOSSIBLE: Krell anchored at Clockwork Vault @ beat 0, claimed Conservatory @ beat 0 (dt=0, dist=2)
  assert.equal(sandboxCheck.state.imp.status, 'IMPOSSIBLE')
  assert.equal(sandboxCheck.state.imp.feasible, false)
  assert.equal(sandboxCheck.state.imp.requiresSecretPassage, false)
  assert.ok(sandboxCheck.state.imp.minTravelBeats >= 2)
  assert.ok(sandboxCheck.state.imp.anchorConflicts.length >= 1)

  // PASSAGE-REQUIRED: Krell anchored at Library @ beat 2, claimed Wine Cellar @ beat 3 (dt=1, corridorDist=3, passageDist=1!)
  assert.equal(sandboxCheck.state.passReq.status, 'PASSAGE-REQUIRED')
  assert.equal(sandboxCheck.state.passReq.feasible, true)
  assert.equal(sandboxCheck.state.passReq.requiresSecretPassage, true)
  assert.equal(sandboxCheck.state.passReq.minTravelBeats, 3)
  assert.ok(sandboxCheck.state.passReq.passageHypotheses.length >= 1)
  // Because bookcase isn't discovered yet, hint must NOT reveal the undiscovered name, only a hypothesis
  assert.ok(sandboxCheck.state.passReq.passageHypotheses[0].includes('Hypothesized'))

  // FEASIBLE: Grand Lobby @ beat 3 is 1 step from Library @ beat 2 and 1 step from Clockwork Vault @ beat 0
  assert.equal(sandboxCheck.state.feas.status, 'FEASIBLE')
  assert.equal(sandboxCheck.state.feas.feasible, true)
  assert.equal(sandboxCheck.state.feas.requiresSecretPassage, false)
  assert.equal(sandboxCheck.state.feas.anchorConflicts.length, 0)
})

test('16. Bayesian Suspect Ranking (ctx.csp.rankSuspects) & Cryptanalysis (ctx.crypto.crackCipher) with strict zero-peeking', async () => {
  const hotel = createHotel({ caseId: 0 }) // Krell mastermind, Tomas accomplice, Orlov blackmailed innocent

  // At beat 0 with zero inspected clues, every suspect MUST have identical uniform 0.20 posterior (zero peeking!)
  const priorRanks = rankSuspectsCsp(buildAdaCspSnapshot(hotel), hotel.suspects, 0)
  assert.equal(priorRanks.length, 5)
  for (const r of priorRanks) {
    assert.equal(r.posterior, 0.2, `Prior for ${r.suspectId} must be uniform 0.20 before any legal clues`)
  }
  // Cryptanalysis before inspecting any cipher scrap returns ok: false (zero peeking!)
  assert.equal(crackCipherProgrammatic(buildAdaCryptoSnapshot(hotel).ciphers).ok, false)

  // Inspect Clockwork Vault (Krell vault_scratch) + Library (Krell cipher_scrap) + Telegraph Office (Krell wire)
  moveDetective(hotel, 'Clockwork Vault')
  inspectCurrentRoom(hotel)
  moveDetective(hotel, 'Library')
  inspectCurrentRoom(hotel)
  moveDetective(hotel, 'Telegraph Office')
  inspectCurrentRoom(hotel)

  // Expose blackmail victim Orlov via Forensic Lab -> Orlov posterior drops, Krell posterior surges!
  runForensicAction(hotel, { action: 'cross_link', suspectA: 'krell', suspectB: 'orlov' })

  const adaObs = buildAdaObservation(hotel)
  const out = await run(
    `const ranked = ctx.csp.rankSuspects();
     const ciphers = ctx.crypto.availableCiphers();
     const cracked = ctx.crypto.crackCipher(ciphers[0].id);
     ctx.state.ranked = ranked;
     ctx.state.ciphers = ciphers;
     ctx.state.cracked = cracked;
     return ctx.tail(ranked[0].suspectId, 'Top Bayesian lead');`,
    structuredClone(adaObs),
    { install: installAdaHelpers, steps: 1200, memoryMB: 16 },
  )
  assert.equal(out.kind, 'done')
  assert.equal(out.value.kind, 'tail')
  assert.equal(out.state.ranked[0].suspectId, 'krell', 'Krell should rank #1 after vault trace, wire, cipher, and blackmail proof')
  const sum = out.state.ranked.reduce((acc, r) => acc + r.posterior, 0)
  assert.ok(Math.abs(sum - 1) < 0.02, `Posteriors must sum to ~1.0, got ${sum}`)
  const orlovEntry = out.state.ranked.find((r) => r.suspectId === 'orlov')
  assert.equal(orlovEntry.blackmailCleared, true)
  assert.ok(orlovEntry.posterior < 0.1, 'Cleared blackmail victim posterior should be low')

  // Verify programmatic cryptanalysis cracked the Library cipher scrap ("K-9 // CASK-1912 // FOLIO-DROP")
  assert.equal(out.state.cracked.ok, true)
  assert.ok(out.state.cracked.entropy > 2)
  assert.ok(out.state.cracked.matchedSuspects.includes('krell'))
  assert.ok(out.state.cracked.matchedRooms.includes('Wine Cellar'))
  assert.equal(out.state.cracked.suspectedPassage, true)
})

test('17. Suspect Adversarial Deception API (ctx.deception.exposureRisk & fabricateAlibiWindow) in Native V8', async () => {
  const hotel = createHotel({ caseId: 0 })
  const krell = getSuspect(hotel, 'krell')
  krell.room = 'Library'
  hotel.detective.room = 'Grand Lobby'
  hotel.ada.room = 'Clockwork Vault'
  hotel.beat = 6

  // Run inside Krell's Native V8 sandbox!
  const obsNormal = buildSuspectObservation(hotel, krell)
  const resNormal = await run(
    `const lobbyRisk = ctx.deception.exposureRisk('Grand Lobby');
     const cellarRisk = ctx.deception.exposureRisk('Wine Cellar');
     const alibi = ctx.deception.fabricateAlibiWindow();
     ctx.state.lobbyRisk = lobbyRisk;
     ctx.state.cellarRisk = cellarRisk;
     ctx.state.alibi = alibi;
     return ctx.useSecretPassage('Wine Cellar', 'Low exposure shaft');`,
    structuredClone(obsNormal),
    { install: installSuspectHelpers, steps: 1200, memoryMB: 16 },
  )
  assert.equal(resNormal.kind, 'done')
  assert.ok(resNormal.state.lobbyRisk.risk > resNormal.state.cellarRisk.risk, 'Detective-occupied Grand Lobby must carry higher exposureRisk than secret-passage Wine Cellar')
  assert.equal(resNormal.state.cellarRisk.viaSecretPassage, true)
  assert.equal(resNormal.state.cellarRisk.passageName, 'Revolving Bookcase')
  assert.ok(ROOM_IDS.includes(resNormal.state.alibi.claimedRoom))
  assert.notEqual(resNormal.state.alibi.claimedRoom, hotel.truth.hidingRoom, 'Fabricated alibi should avoid drawing attention to hidingRoom')

  // During Storm Blackout, sightline exposure risk along corridors drops noticeably!
  hotel.blackout.active = true
  const obsBlackout = buildSuspectObservation(hotel, krell)
  const riskLit = computeExposureRisk(obsNormal._deception, 'Conservatory')
  const riskDark = computeExposureRisk(obsBlackout._deception, 'Conservatory')
  assert.ok(riskDark.risk < riskLit.risk, `Blackout should lower exposureRisk (${riskDark.risk} < ${riskLit.risk})`)
  const alibiHost = computeFabricateAlibiWindow(obsNormal._deception)
  assert.equal(alibiHost.claimedRoom, resNormal.state.alibi.claimedRoom)
})

test('18. Continuous Autonomous Code-Writing Loop (Ada + Suspects) & Zero-Spoiler /api/coding-stream', async () => {
  const app = createNoirServer({ caseId: 0, forceOffline: true, autoTick: false })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`
  const req = async (path, method = 'GET', body = null) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }

  try {
    const hotel = app.getHotel()
    const initVer = hotel.ada.codeStore.current().version
    assert.equal(initVer, 1)

    // 1. Trigger 1 for Ada: Secret Passage uncovered via /api/inspect -> Ada autonomously rewrites & rehearses!
    await req('/api/move', 'POST', { room: 'Library' })
    const searchRes = await req('/api/inspect', 'POST', { searchPassage: true })
    assert.equal(searchRes.status, 200)
    assert.ok(searchRes.data.discoveredPassages.length >= 1)
    assert.ok(hotel.ada.codeStore.current().version > initVer, 'Ada should autonomously hot-swap code when secret passage is uncovered')

    // 2. Trigger 2 for Ada + Cornered Suspect: Prove contradiction against Krell -> both Ada AND Krell rewrite via createLiveCodingLoop!
    const verBeforeContra = hotel.ada.codeStore.current().version
    await req('/api/move', 'POST', { room: 'Clockwork Vault' })
    const inspVault = await req('/api/inspect', 'POST', {})
    const intRes = await req('/api/interrogate', 'POST', {
      suspectId: 'krell',
      question: 'Explain the watchmaker oil at midnight!',
      clueIds: inspVault.data.found.map((c) => c.id),
    })
    assert.equal(intRes.status, 200)
    assert.equal(intRes.data.adapted, true)
    assert.ok(hotel.ada.codeStore.current().version > verBeforeContra, 'Ada should autonomously rewrite CSP code when contradiction is proved')

    // 3. Trigger 3 for Ada: Storm Blackout hits at beat 10 -> Ada autonomously rewrites for Blackout protocol!
    const verBeforeBlackout = hotel.ada.codeStore.current().version
    hotel.beat = 9
    const step10 = await req('/api/step', 'POST', {})
    assert.equal(step10.status, 200)
    assert.equal(step10.data.stepped.blackoutActive, true)
    assert.ok(hotel.ada.codeStore.current().version > verBeforeBlackout, 'Ada should autonomously rewrite code when Storm Blackout hits')

    // 4. Verify GET /api/coding-stream & /api/state expose live coding + CSP matrix WITHOUT spoiling hidden culprit identity while active!
    const streamRes = await req('/api/coding-stream')
    assert.equal(streamRes.status, 200)
    assert.equal(streamRes.data.ok, true)
    assert.ok(streamRes.data.ada.acceptedSyntheses >= 3)
    assert.equal(streamRes.data.suspects.redacted, true)
    assert.ok(streamRes.data.suspects.totalSwaps >= 1)
    assert.ok(streamRes.data.csp.posteriors.length === 5)
    assert.ok(streamRes.data.csp.alibiProofs.some((p) => p.status === 'IMPOSSIBLE'))

    const suspectStreamEvents = streamRes.data.stream.filter((e) => e.actorKind === 'suspect')
    assert.ok(suspectStreamEvents.length >= 1, 'Coding stream should record suspect counter-signal')
    for (const ev of suspectStreamEvents) {
      assert.equal(ev.redacted, true)
      assert.equal(ev.agentId, 'syndicate-signal')
      assert.equal(ev.diff, null)
      assert.ok(!ev.agentName.toLowerCase().includes('krell'), 'Must NOT leak culprit name while active!')
    }

    // 5. After Accusation closes the case, /api/coding-stream unredacts suspect coding events!
    await req('/api/accuse', 'POST', {
      mastermind: 'krell',
      accomplice: 'tomas',
      hidingRoom: hotel.truth.hidingRoom,
    })
    const postStream = await req('/api/coding-stream')
    assert.equal(postStream.status, 200)
    assert.equal(postStream.data.suspects.redacted, false)
    assert.ok(postStream.data.stream.some((e) => e.actorKind === 'suspect' && e.redacted === false))
  } finally {
    await app.close()
  }
})

test('19. Covert Listening Bugs: max 2 cap, whisper & secret-passage latch interception, bug sweep exposure, Ada ctx.plantBug', async () => {
  const hotel = createHotel({ caseId: 0 }) // Krell mastermind, Tomas accomplice
  assert.equal(MAX_BUGS, 2)

  // 1. Plant 2 bugs (Wine Cellar & Library), then planting a 3rd relocates oldest to enforce max 2 active!
  const b1 = plantListeningBug(hotel, 'Wine Cellar', 'detective')
  assert.equal(b1.ok, true)
  assert.equal(b1.activeCount, 1)

  // Ada plants a bug in Library via Native V8 ctx.plantBug()!
  hotel.ada.room = 'Library'
  const adaObs = buildAdaObservation(hotel)
  const adaOut = await run(
    `return ctx.plantBug('Library', 'Monitoring bookcase panel');`,
    structuredClone(adaObs),
    { install: installAdaHelpers, steps: 1200, memoryMB: 16 },
  )
  assert.equal(adaOut.kind, 'done')
  assert.equal(adaOut.value.kind, 'plantBug')
  applyAdaAction(hotel, adaOut.value)
  assert.equal(hotel.bugs.filter((b) => b.active).length, 2)

  // Planting a 3rd bug in Kitchen retires the oldest (Wine Cellar) -> active stays 2, then put Wine Cellar back
  const b3 = plantListeningBug(hotel, 'Kitchen', 'detective')
  assert.equal(b3.activeCount, 2)
  assert.equal(b3.replacedBug.room, 'Wine Cellar')
  removeListeningBug(hotel, 'Kitchen')
  plantListeningBug(hotel, 'Wine Cellar', 'detective')

  // 2. Whispered conspiracy in Wine Cellar is intercepted automatically and adds wiretap link + CSP anchor!
  const krell = getSuspect(hotel, 'krell')
  const tomas = getSuspect(hotel, 'tomas')
  krell.room = 'Wine Cellar'
  tomas.room = 'Wine Cellar'
  hotel.beat = 3
  applySuspectAction(hotel, krell, { kind: 'whisper', targetId: 'tomas', msg: 'Hold the Cipher behind the 1912 cask.' })
  assert.ok(hotel.bugIntercepts.some((t) => t.kind === 'whisper' && t.room === 'Wine Cellar' && t.suspectId === 'krell' && t.partnerId === 'tomas'))
  assert.ok(hotel.links.some((l) => l.kind === 'wiretap'))

  // 3. Secret passage jump from Library -> Wine Cellar triggers passage_latch intercept AND discovers the Revolving Bookcase!
  krell.room = 'Library'
  hotel.beat = 4
  applySuspectAction(hotel, krell, { kind: 'useSecretPassage', room: 'Wine Cellar' })
  assert.ok(hotel.bugIntercepts.some((t) => t.kind === 'passage_latch' && t.suspectId === 'krell'))
  assert.equal(hotel.secretPassages.find((p) => p.id === 'passage-bookcase').discovered, true)

  // 4. Suspect runs ctx.sweepForBugs() in Native V8 -> rips out the Wine Cellar bug, exposing themselves!
  const krellObs = buildSuspectObservation(hotel, krell)
  const sweepOut = await run(
    `return ctx.sweepForBugs('Paranoid microphone sweep');`,
    structuredClone(krellObs),
    { install: installSuspectHelpers, steps: 1200, memoryMB: 16 },
  )
  assert.equal(sweepOut.kind, 'done')
  assert.equal(sweepOut.value.kind, 'sweepForBugs')
  applySuspectAction(hotel, krell, sweepOut.value)
  assert.ok(hotel.bugIntercepts.some((t) => t.kind === 'bug_sweep' && t.suspectId === 'krell'))
  assert.ok(hotel.bugs.some((b) => b.room === 'Wine Cellar' && !b.active && b.sweptBy === 'krell'))
  assert.ok(hotel.clues.some((c) => c.kind === 'bug_tamper' && c.suspectId === 'krell' && c.inspected))

  // 5. Ada directive to plant a bug passes 6-scenario rehearsal verification!
  const mind = createMind({ forceOffline: true })
  try {
    const ordered = await orderAda(hotel, mind, 'Plant a listening bug in the Wine Cellar and monitor it')
    assert.equal(ordered.ok, true)
    assert.equal(ordered.verification.results.length, 6)
  } finally {
    await mind.close()
  }
})

test('20. Counter-Sting Decoy Traps: UV counterfeit bait & false telegraph leak catch conspirators red-handed', async () => {
  // Part A: UV-Marked Counterfeit Artifact Bait in Conservatory
  const h1 = createHotel({ caseId: 0 })
  const krell = getSuspect(h1, 'krell')
  krell.room = 'Library' // 1 step from Conservatory
  const sting1 = launchCounterSting(h1, { kind: 'counterfeit_artifact', room: 'Conservatory' })
  assert.equal(sting1.ok, true)
  assert.equal(h1.sting.active, true)

  const mind = createMind({ forceOffline: true })
  try {
    // On the very next beat, Krell sees lureAlert and walks into Conservatory -> caught red-handed by UV bait!
    await stepHotelBeat(h1, mind, { allowAdapt: false })
    assert.equal(h1.sting.caughtRedHanded, true, 'Mastermind stepping into UV counterfeit bait room should be caught red-handed')
    assert.equal(h1.sting.caughtSuspectId, 'krell')
    assert.equal(h1.sting.caughtRoom, 'Conservatory')
    assert.ok(h1.clues.some((c) => c.kind === 'sting_catch' && c.suspectId === 'krell' && c.inspected))

    // Part B: False Telegraph Leak flushes Accomplice (Tomas) in Wine Cellar to move the real artifact!
    const h2 = createHotel({ caseId: 0 })
    const tomas = getSuspect(h2, 'tomas')
    tomas.room = 'Wine Cellar' // hidingRoom
    h2.ada.room = 'Wine Cellar' // Ada waiting on stakeout!
    const sting2 = launchCounterSting(h2, { kind: 'telegraph_leak' })
    assert.equal(sting2.ok, true)
    assert.ok(h2.telegraph.some((w) => w.isStingBait))

    await stepHotelBeat(h2, mind, { allowAdapt: false })
    assert.equal(h2.sting.caughtRedHanded, true, 'False telegraph leak should lure culprit to retrieve the real artifact into a red-handed catch')
    assert.ok(['krell', 'tomas'].includes(h2.sting.caughtSuspectId))
    const pub = getPublicState(h2)
    assert.equal(pub.sting.caughtRedHanded, true)
    assert.equal(pub.csp.posteriors[0].suspectId, h2.sting.caughtSuspectId)
  } finally {
    await mind.close()
  }
})

test('21. High-Drama Confrontation Proof: CSP IMPOSSIBLE / PASSAGE-REQUIRED breakdown, Accomplice betrayal & Dual-Alibi clash', async () => {
  const hotel = createHotel({ caseId: 0 }) // Krell mastermind, Tomas accomplice, Orlov blackmailed innocent
  const mind = createMind({ forceOffline: true })
  try {
    // 1. Mastermind Confrontation with PASSAGE-REQUIRED CSP proof -> Mastermind breakdown + live scheme mutation!
    const krell = getSuspect(hotel, 'krell')
    hotel.beat = 2
    krell.room = 'Library'
    recordAdaSighting(hotel, krell, 'Spotted Krell in Library at 00:20 AM.')
    hotel.beat = 3
    krell.room = 'Wine Cellar'
    recordAlibi(hotel, 'krell', { claimedRoom: 'Wine Cellar', beatStart: 3, beatEnd: 3, summary: 'Claimed Wine Cellar at 00:30 AM.' })
    moveDetective(hotel, 'Wine Cellar')

    const mmConf = await confrontSuspect(hotel, mind, { suspectId: 'krell', proofType: 'csp_proof' })
    assert.equal(mmConf.confrontation.proof.status, 'PASSAGE-REQUIRED')
    assert.equal(mmConf.confrontation.outcome, 'breakdown')
    assert.equal(mmConf.adapted, true, 'Confronted mastermind must immediately mutate their secret scheme')
    assert.ok(mmConf.confrontation.nervousnessAfter >= 50)

    // 2. Accomplice Confrontation with IMPOSSIBLE CSP proof -> Accomplice Betrayal naming Mastermind & hiding room + Syndicate link!
    const tomas = getSuspect(hotel, 'tomas')
    tomas.room = 'Wine Cellar'
    inspectCurrentRoom(hotel) // inspects Tomas's Wine Cellar passage_trace at beat 0
    recordAlibi(hotel, 'tomas', { claimedRoom: 'Penthouse Suite', beatStart: 0, beatEnd: 1, summary: 'Claimed Penthouse Suite at midnight.' })

    const acConf = await confrontSuspect(hotel, mind, { suspectId: 'tomas', proofType: 'csp_proof' })
    assert.equal(acConf.confrontation.proof.status, 'IMPOSSIBLE')
    assert.equal(acConf.confrontation.outcome, 'betrayal')
    assert.ok(acConf.confrontation.revealedIntel.includes('Krell') || acConf.confrontation.reply.includes('Krell'))
    assert.ok(hotel.links.some((l) => l.kind === 'syndicate'))
    assert.ok(hotel.clues.some((c) => c.kind === 'confession_lead' && c.suspectId === 'krell'))

    // 3. Dual-Alibi Confrontation against Blackmailed Innocent (Orlov vs Krell) -> Blackmail Confession exposing Krell!
    const orlov = getSuspect(hotel, 'orlov')
    recordAlibi(hotel, 'orlov', { claimedRoom: 'Grand Lobby', beatStart: 0, beatEnd: 2, summary: 'Claimed Grand Lobby.' })
    moveDetective(hotel, orlov.room)
    const bmConf = await confrontSuspect(hotel, mind, {
      suspectId: 'orlov',
      proofType: 'dual_alibi',
      secondSuspectId: 'krell',
    })
    assert.equal(bmConf.confrontation.outcome, 'blackmail_confession')
    assert.equal(hotel.blackmail.exposed, true)
    assert.ok(hotel.links.some((l) => l.kind === 'blackmail'))
  } finally {
    await mind.close()
  }
})

test('22. Full Temporal Replay Export & HTTP API (/api/bug, /api/sting, /api/confront, /api/reveal replayFrames)', async () => {
  const app = createNoirServer({ caseId: 0, forceOffline: true, autoTick: false })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`
  const req = async (path, method = 'GET', body = null) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }

  try {
    const hotel = app.getHotel()

    // 1. Plant bug via POST /api/bug
    const bugRes = await req('/api/bug', 'POST', { room: 'Wine Cellar' })
    assert.equal(bugRes.status, 200)
    assert.equal(bugRes.data.ok, true)
    assert.equal(bugRes.data.state.bugs.filter((b) => b.active).length, 1)

    // 2. Launch Counter-Sting via POST /api/sting
    const stingRes = await req('/api/sting', 'POST', { kind: 'telegraph_leak' })
    assert.equal(stingRes.status, 200)
    assert.equal(stingRes.data.ok, true)
    assert.equal(stingRes.data.state.sting.active, true)

    // 3. Step 3 beats to populate temporal replay frames (including secret-passage jump / clue burn / scheme mutation)
    await req('/api/step', 'POST', {})
    const krell = getSuspect(hotel, 'krell')
    krell.room = 'Library'
    applySuspectAction(hotel, krell, { kind: 'useSecretPassage', room: 'Wine Cellar' })
    captureReplayFrame(hotel)
    await req('/api/step', 'POST', {})

    // 4. Confront Krell via POST /api/confront with an IMPOSSIBLE alibi proof
    await req('/api/move', 'POST', { room: 'Clockwork Vault' })
    await req('/api/inspect', 'POST', {})
    recordAlibi(hotel, 'krell', { claimedRoom: 'Conservatory', beatStart: 0, beatEnd: 1, summary: 'Claimed Conservatory.' })
    await req('/api/move', 'POST', { room: krell.room })
    const confRes = await req('/api/confront', 'POST', { suspectId: 'krell', proofType: 'csp_proof' })
    assert.equal(confRes.status, 200)
    assert.equal(confRes.data.ok, true)
    assert.equal(confRes.data.confrontation.outcome, 'breakdown')

    // 5. While case is active, /api/reveal must remain locked (403) and getRevealState must withhold replayFrames!
    assert.equal((await req('/api/reveal')).status, 403)
    assert.equal(getRevealState(hotel).replayFrames.length, 0)

    // 6. Accuse -> unlocks full Temporal Replay Frames (beat 0..current) in GET /api/reveal!
    const acc = await req('/api/accuse', 'POST', {
      mastermind: 'krell',
      accomplice: 'tomas',
      hidingRoom: hotel.truth.hidingRoom,
    })
    assert.equal(acc.status, 200)
    const rev = await req('/api/reveal')
    assert.equal(rev.status, 200)
    assert.equal(rev.data.unlocked, true)
    assert.ok(Array.isArray(rev.data.replayFrames) && rev.data.replayFrames.length >= 3, 'Replay frames must span beat 0..N')
    assert.equal(rev.data.replayFrames[0].beat, 0)
    assert.equal(rev.data.replayFrames[0].time, '00:00 AM')
    assert.ok(rev.data.replayFrames.some((f) => f.suspects.some((s) => s.usedPassageId === 'passage-bookcase')))
    assert.ok(rev.data.replayFrames.some((f) => f.suspects.some((s) => s.mutatedCode)))
    assert.ok(rev.data.replayFrames.every((f) => f.suspects.length === 5 && Boolean(f.hidingRoom)))
  } finally {
    await app.close()
  }
})

test('23. Iteration 5 Showcase: Ada Quick Directives (6/6 rehearsals), API health/state/stream & static assets', async () => {
  const app = createNoirServer({ caseId: 0, forceOffline: true, autoTick: false })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`

  const reqJson = async (path, method = 'GET', body = null) => {
    const res = await fetch(base + path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    })
    return { status: res.status, data: await res.json() }
  }

  try {
    // 1. Core API endpoints respond cleanly with 200
    const health = await reqJson('/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.data.ok, true)
    assert.equal(health.data.game, 'noir-ledger')

    const stateRes = await reqJson('/api/state')
    assert.equal(stateRes.status, 200)
    assert.ok(Array.isArray(stateRes.data.rooms) && stateRes.data.rooms.length === 8)
    assert.ok(stateRes.data.csp && stateRes.data.liveCoding)

    const streamRes = await reqJson('/api/coding-stream')
    assert.equal(streamRes.status, 200)
    assert.equal(streamRes.data.ok, true)
    assert.equal(streamRes.data.suspects.redacted, true)

    // 2. All 3 Iteration 5 Ada Quick Directives forge & pass 6/6 rehearsals cleanly
    const quickDirectives = [
      'Run Full CSP Alibi Audit & Bug the Vault',
      'Stake Out Telegraph & Crack Ciphers',
      'Sweep for Secret Passages During Blackout',
    ]
    for (const directive of quickDirectives) {
      const ord = await reqJson('/api/ada/order', 'POST', { directive })
      assert.equal(ord.status, 200, `Expected 200 for quick directive "${directive}", got ${ord.status}: ${JSON.stringify(ord.data.problems)}`)
      assert.equal(ord.data.ok, true)
      assert.equal(ord.data.verification.ok, true)
      assert.equal(ord.data.verification.results.length, 6)
    }

    // 3. Static frontend assets serve cleanly with Iteration 5 syntax highlighting, quick directives & shortcuts
    const assets = [
      ['/', 'text/html', ['onboardingBanner', 'data-quick-order', 'adaCodeHighlight', 'btnMidnightShowcase', 'knowledgePlaybookList']],
      ['/app.js', 'text/javascript', ['highlightTs', 'tok-ctx-csp', 'tok-ctx-deception', 'dispatchAdaDirective', 'switchDrawerTab', 'renderKnowledgePlaybook', 'EventSource']],
      ['/blueprint.js', 'text/javascript', ['glassDrops', 'ADA WATCH', 'BUG LIVE', 'triggerClueFlash', 'triggerContradictionSlam']],
      ['/style.css', 'text/css', ['.tok-ctx-csp', '.tok-ctx-deception', '.onboarding-banner', '.quick-directive-btn', '.knowledge-list']],
    ]
    for (const [assetPath, mimePrefix, needles] of assets) {
      const res = await fetch(base + assetPath)
      assert.equal(res.status, 200, `Asset ${assetPath} must return 200`)
      assert.ok((res.headers.get('content-type') || '').startsWith(mimePrefix), `${assetPath} content-type mismatch`)
      const text = await res.text()
      for (const needle of needles) {
        assert.ok(text.includes(needle), `Asset ${assetPath} missing expected Iteration 5 marker "${needle}"`)
      }
    }
  } finally {
    await app.close()
  }
})

test('23. Start-paused presence + 15s idle auto-pause, shared Knowledge Ledger (zero-spoiler), SSE coding stream & Live Midnight Showcase', async () => {
  const app = createNoirServer({ caseId: 0, forceOffline: true, autoTick: false, idlePauseMs: 500 })
  await new Promise((resolve) => app.server.listen(0, '127.0.0.1', resolve))
  const { port } = app.server.address()
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. Starts paused before any player client connects (even after /api/health probe)
    assert.equal(app.getHotel().paused, true, 'Server must start paused until first client connects')
    const health = await (await fetch(`${base}/api/health`)).json()
    assert.equal(health.paused, true, '/api/health must not unpause the Storm Clock')

    // 2. First client GET /api/state connects -> auto-resumes & exposes knowledge snapshot
    const state1 = await (await fetch(`${base}/api/state`)).json()
    assert.equal(state1.paused, false, 'First /api/state client connection should resume the clock')
    assert.ok(state1.seenAt > 0)
    assert.ok(state1.knowledge && Array.isArray(state1.knowledge.entries))

    // 3. Idle beyond idlePauseMs -> auto-pauses cleanly
    app.setSeenAtForTest(Date.now() - 2000)
    assert.equal(app.checkIdlePause(), true)
    assert.equal(app.getHotel().paused, true, 'Idle clock should auto-pause after idlePauseMs')

    // 4. 1-click Live Midnight Showcase unpauses, sparks Ada CSP audit + suspect adaptation & populates Knowledge Ledger
    const scRes = await fetch(`${base}/api/showcase`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(scRes.status, 200)
    const sc = await scRes.json()
    assert.equal(sc.ok, true)
    assert.equal(sc.adaSwapped, true)
    assert.equal(sc.suspectSwapped, true)
    assert.equal(sc.state.paused, false)
    assert.ok(sc.state.knowledge.count >= 2, 'Shared Knowledge Ledger should record showcase & swap lessons')
    // Zero-spoiler check on suspect entries while active
    const redactedEntries = sc.state.knowledge.entries.filter((e) => e.redacted)
    assert.ok(redactedEntries.length >= 1, 'Suspect ledger entries must be redacted while case is active')
    for (const e of redactedEntries) {
      assert.equal(e.author, 'syndicate-signal')
    }

    // 5. SSE /api/coding-stream?sse=1 streams initial coding + knowledge event
    const ac = new AbortController()
    const sseRes = await fetch(`${base}/api/coding-stream?sse=1`, { signal: ac.signal })
    assert.equal(sseRes.status, 200)
    assert.ok((sseRes.headers.get('content-type') || '').includes('text/event-stream'))
    const reader = sseRes.body.getReader()
    const chunk = await reader.read()
    const text = new TextDecoder().decode(chunk.value)
    ac.abort()
    assert.ok(text.includes('event: coding'), 'SSE stream must emit coding event')
    assert.ok(text.includes('"knowledge"'), 'SSE coding payload must include knowledge snapshot')
  } finally {
    await app.close()
  }
})
