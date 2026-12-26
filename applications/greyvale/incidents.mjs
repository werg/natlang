// Living Rumor Network, Emergent Valley Incidents & Marshal Vey's Adaptive Counter-Campaign.
// Policy lives in NatLang (`behaviors/incident.nl`, `council/vey.nl`); this module prepares
// pure snapshots, validates & commits bounded world effects, mutates rumors hop-by-hop, and
// derives the directed social web for `/api/rumors` and the 3D Mind Lens.
import { residents, cast, queue } from './actors.mjs'
import { rememberFact, readerFor } from './memory.mjs'
import { revise } from './cognition.mjs'
import { regard } from './regard.mjs'
import { compile } from './charter.mjs'
import { atlas, news, log } from './world.mjs'
import { centers, point } from './public/paths.mjs'
import { lifeOf } from './lives.mjs'
import { isModelOff, STORY } from './minds.mjs'
import { buildCodeLineage, circulateEdition, pendingTribunalCases } from './epistemic.mjs'

const VALID_SITES = Object.keys(atlas)
const VALID_KINDS = ['sabotage', 'scribe', 'smugglers', 'debate', 'shortage', 'patronage']
const VEY_AGENTS = ['thorn', 'rose', 'fox', 'ed', 'hugh']
const DISINFO_LIEUTENANTS = ['thorn', 'fox', 'rose']
const STORE_FALLBACK = {
  keep: 'keep',
  watch: 'keep',
  mill: 'mill',
  west: 'mill',
  bridge: 'keep',
  east: 'red',
  red: 'red',
  ford: 'ford',
}

const clampInt = (n, lo, hi, def = 0) => {
  const v = Number(n)
  return Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : def
}
const pickSite = (site, fallback = 'bridge') => (VALID_SITES.includes(site) ? site : fallback)
const siteName = (site) => atlas[site]?.[0] ?? site
const personById = (s, id) => cast(s).find((a) => a.id === id)

function nextSerial(s, prefix) {
  s.serial = (s.serial ?? 0) + 1
  return prefix + '-' + s.serial
}

// Seed authentic opening rumors so the Rumor Web & 3D Mind Lens arcs are alive from Hour 1
// without altering fresh() memory counts for existing unit tests.
export function ensureRumorNetwork(s) {
  s.incidents ??= []
  s.veyMoves ??= []
  s.tribunals ??= []
  s.editions ??= []
  if (!Array.isArray(s.rumors)) s.rumors = []
  if (s.rumors.length === 0) {
    s.rumors.push(
      {
        id: 'rumor-opening-toll',
        originHour: 1,
        originSite: 'west',
        originSiteName: siteName('west'),
        originator: 'Moss',
        originatorId: 'moss',
        kind: 'gossip',
        side: 'vale',
        originalText: 'Serein still hides the winter toll roll beneath the Elms while Greykeep counts loaves.',
        currentText: 'They say Greykeep hid the winter toll roll at Amber Mill to raise the flour levy.',
        carriers: ['moss', 'orsa', 'pella'],
        hops: [
          {
            hour: 1,
            from: 'Moss',
            fromId: 'moss',
            to: 'Orsa',
            toId: 'orsa',
            site: 'mill',
            mutation: 'tied to flour weights',
            text: 'Word from the Elms: Serein hides the winter toll roll, and flour carts will pay dearly.',
          },
          {
            hour: 1,
            from: 'Orsa',
            fromId: 'orsa',
            to: 'Pella',
            toId: 'pella',
            site: 'keep',
            mutation: 'exaggerated by bakers',
            text: 'They say Greykeep hid the winter toll roll at Amber Mill to raise the flour levy.',
          },
        ],
      },
      {
        id: 'rumor-opening-redhaven',
        originHour: 1,
        originSite: 'ford',
        originSiteName: siteName('ford'),
        originator: 'Sable',
        originatorId: 'fox',
        kind: 'propaganda',
        side: 'red',
        originalText: 'Redhaven wagons are already climbing High Fell with fresh rye for whoever rings the bell.',
        currentText: 'Redhaven promises dry crossings and full sacks at Crown Bridge before dusk.',
        carriers: ['fox', 'noll', 'ashby'],
        hops: [
          {
            hour: 1,
            from: 'Sable',
            fromId: 'fox',
            to: 'Noll',
            toId: 'noll',
            site: 'ford',
            mutation: 'echoed by ferryman',
            text: 'Sable swears Redhaven brings full sacks and will guard the eastern toll.',
          },
          {
            hour: 1,
            from: 'Noll',
            fromId: 'noll',
            to: 'Ashby',
            toId: 'ashby',
            site: 'bridge',
            mutation: 'carried to Crown Bridge',
            text: 'Redhaven promises dry crossings and full sacks at Crown Bridge before dusk.',
          },
        ],
      },
    )
  }
  return s
}

/** Snapshot fed to `behaviors/incident.nl`. */
export function incidentSituation(s) {
  ensureRumorNetwork(s)
  return {
    hour: s.t,
    daypart: ['dawn', 'noon', 'dusk', 'night'][(s.t - 1) % 4],
    weather: s.weather ?? 'Clear',
    bells: { greykeep: s.bells?.[0] ?? 0, redhaven: s.bells?.[1] ?? 0 },
    stores: Object.fromEntries(Object.entries(s.stores ?? {}).map(([k, v]) => [k, { place: siteName(k), rations: v }])),
    recentChronicle: (s.chronicle ?? []).slice(0, 6).map((c) => 'H' + c.t + ': ' + c.text),
    recentIncidents: (s.incidents ?? []).slice(0, 6).map((i) => ({ title: i.title, kind: i.kind, site: i.site })),
    activeRumors: (s.rumors ?? []).slice(0, 5).map((r) => ({ site: r.originSite, text: r.currentText })),
    sites: Object.fromEntries(VALID_SITES.map((id) => [id, siteName(id)])),
  }
}

const FALLBACK_INCIDENTS = [
  {
    title: 'Mill Wheel Sabotage at Amber Mill',
    kind: 'sabotage',
    site: 'mill',
    summary: 'Iron wedges were jammed into Amber Mill’s sluice gate before dawn, splintering two paddles and spoiling a cart of wet flour.',
    rumor: 'Someone in a red cloak jammed Amber Mill’s waterwheel to starve Greykeep before the bell.',
    rumorSource: 'Orsa',
    stockDelta: -4,
    moraleDelta: -1,
    witnessNote: 'Amber Mill’s sluice was sabotaged with iron wedges, costing four rations of flour.',
    scriptTitle: '',
    scriptVerse: '',
  },
  {
    title: 'Wandering Scribe at The Elms',
    kind: 'scribe',
    site: 'west',
    summary: 'An ink-stained travelling scribe rested beneath the Elm bower and left a freshly stitched Living Script for whoever first claims it.',
    rumor: 'A wandering scribe left a living folio at The Elms that teaches guards how to weigh bridge rumours.',
    rumorSource: 'Moss',
    stockDelta: 0,
    moraleDelta: 1,
    witnessNote: 'A wandering scribe left a rare Living Script satchel beneath the Elms.',
    scriptTitle: 'Treatise of the Two Banks',
    scriptVerse: 'Hear both banks before drawing bread or steel; share surplus loaves with the hungry and hold faith at the bell.',
  },
  {
    title: 'Redhaven Grain Smugglers at Fox Hollow Ford',
    kind: 'smugglers',
    site: 'ford',
    summary: 'Muleteers slipped sacks of untaxed rye across Fox Hollow Ford under cover of mist, skimming local stores for Redhaven’s banner.',
    rumor: 'Noll’s ferry carried secret Redhaven grain sacks across Fox Hollow Ford in the dark.',
    rumorSource: 'Kitt',
    stockDelta: -3,
    moraleDelta: -1,
    witnessNote: 'Smugglers ferried rye sacks across Fox Hollow Ford under Redhaven’s mark.',
    scriptTitle: '',
    scriptVerse: '',
  },
  {
    title: 'Public Bread-Price Debate at Crown Bridge',
    kind: 'debate',
    site: 'bridge',
    summary: 'Bakers and drovers crowded Crown Bridge beneath the bronze bell, fiercely arguing whether Greykeep or Redhaven will keep the crossing free.',
    rumor: 'At Crown Bridge, Ashby warned that whichever house hoards flour will lose the villagers’ voices at the bell.',
    rumorSource: 'Ashby',
    stockDelta: 0,
    moraleDelta: 1,
    witnessNote: 'Villagers debated the bread toll right beneath Crown Bell and watched both banners closely.',
    scriptTitle: '',
    scriptVerse: '',
  },
  {
    title: 'Seized Toll Cart at Pine Watch',
    kind: 'patronage',
    site: 'watch',
    summary: 'Hillside shepherds led a stranded flour cart down from Pine Watch, sharing dry loaves with every watchman who helped clear the road.',
    rumor: 'Pine Watch brought down a full hillside flour cart and promised warm bread to loyal watchmen.',
    rumorSource: 'Ada',
    stockDelta: 4,
    moraleDelta: 2,
    witnessNote: 'A rescued flour cart at Pine Watch added fresh rations to the western stores.',
    scriptTitle: '',
    scriptVerse: '',
  },
  {
    title: 'Damp Flour Shortage at Greykeep Granary',
    kind: 'shortage',
    site: 'keep',
    summary: 'River damp crept through the lower masonry of Greykeep’s granary, ruining three sacks of spring rye before the bakers could dry them.',
    rumor: 'Greykeep’s granary is running thin after damp ruined its lower sacks.',
    rumorSource: 'Pella',
    stockDelta: -3,
    moraleDelta: -1,
    witnessNote: 'Damp spoiled three rations in Greykeep’s granary before dawn.',
    scriptTitle: '',
    scriptVerse: '',
  },
]

export function fallbackIncident(s, opts = {}) {
  ensureRumorNetwork(s)
  const seen = new Set((s.incidents ?? []).map((i) => i.title))
  if (opts.kind && VALID_KINDS.includes(opts.kind)) {
    const match = FALLBACK_INCIDENTS.find((x) => x.kind === opts.kind && !seen.has(x.title))
      ?? FALLBACK_INCIDENTS.find((x) => x.kind === opts.kind)
    if (match) return { ...match, site: opts.site ? pickSite(opts.site, match.site) : match.site }
  }
  const freshChoice = FALLBACK_INCIDENTS.find((x) => !seen.has(x.title))
  const pick = freshChoice ?? FALLBACK_INCIDENTS[(s.t + (s.incidents?.length ?? 0)) % FALLBACK_INCIDENTS.length]
  return { ...pick, site: opts.site ? pickSite(opts.site, pick.site) : pick.site }
}

function buildScribeLivingScript(s, title, verse) {
  const safeTitle = String(title || 'Treatise of the Two Banks').trim().slice(0, 72)
  const safeVerse = String(
    verse || 'Weigh every whisper by who shared bread, not who shouted loudest.',
  ).trim().slice(0, 260)
  // Valid, compiled async TypeScript event listener body for onHear!
  const body = `if (!event.voice?.understood) return
const verdict = await this.decide('verse', 'How should I weigh this valley report?', ['trust', 'doubt', 'verify'], event.voice)
await this.believe(event.voice.speaker || 'Valley rumour', event.voice.text, verdict === 'trust' ? 'likely' : 'doubtful', 'Weighed by ' + ${JSON.stringify(safeTitle)})`
  compile(body)
  return {
    id: nextSerial(s, 'scribe-book'),
    version: 1,
    kind: 'book',
    title: safeTitle,
    hook: 'onHear',
    verse: safeVerse,
    body,
  }
}

function mutateRumorText(baseText, teller, listener) {
  const clean = String(baseText || '').trim().replace(/\.$/, '')
  if (!clean) return { text: 'Strange whispers travel along the Grey.', mutation: 'faint murmur' }
  const rank = (listener?.rank || '').toLowerCase()
  const tellerSide = teller?.side ?? 'vale'
  const listenerSide = listener?.side ?? 'vale'
  if (listenerSide === 'red' && tellerSide !== 'red') {
    return {
      text: clean + ' — Redhaven must move before Greykeep turns it to their advantage.',
      mutation: 'sharpened by Redhaven',
    }
  }
  if (listenerSide === 'blue' && tellerSide !== 'blue') {
    return {
      text: clean + ' — the watch says Greykeep should verify this before the next bell.',
      mutation: 'hedged by Greykeep',
    }
  }
  if (rank.includes('baker') || rank.includes('miller') || rank.includes('drover')) {
    return {
      text: clean + ', and the price of a rye loaf will double before market day.',
      mutation: 'tied to bread prices',
    }
  }
  if (rank.includes('weaver') || rank.includes('ferry') || rank.includes('cobbler')) {
    return {
      text: 'Word grows louder: ' + clean.charAt(0).toLowerCase() + clean.slice(1) + ' — twice as bad as first told!',
      mutation: 'exaggerated in gossip',
    }
  }
  return {
    text: 'Folk at ' + siteName(listener?.at ?? 'bridge') + ' whisper that ' + clean.charAt(0).toLowerCase() + clean.slice(1) + '.',
    mutation: 'retold down the road',
  }
}

/** Commit a validated ValleyIncident onto world state `s`. */
export function applyIncident(s, raw, { source = 'tinker' } = {}) {
  ensureRumorNetwork(s)
  const kind = VALID_KINDS.includes(raw?.kind) ? raw.kind : 'debate'
  const site = pickSite(raw?.site, 'bridge')
  const title = String(raw?.title || 'Valley Stirring at ' + siteName(site)).trim().slice(0, 96)
  const summary = String(raw?.summary || 'News stirred the folk around ' + siteName(site) + '.').trim().slice(0, 320)
  const rumorText = String(raw?.rumor || summary).trim().slice(0, 260)
  const rumorSource = String(raw?.rumorSource || 'A passing traveller').trim().slice(0, 64)
  const witnessNote = String(raw?.witnessNote || summary).trim().slice(0, 240)
  const stockDelta = clampInt(raw?.stockDelta, -6, 6, 0)
  const moraleDelta = clampInt(raw?.moraleDelta, -2, 2, 0)

  // 1. Update real stores (using site store or nearest granary/mill if site lacks a store).
  let stockSite = site
  let actualStockDelta = 0
  if (stockDelta !== 0) {
    if (!Object.hasOwn(s.stores ?? {}, stockSite)) stockSite = STORE_FALLBACK[site] ?? 'keep'
    if (Object.hasOwn(s.stores ?? {}, stockSite)) {
      const before = s.stores[stockSite]
      const after = Math.max(0, before + stockDelta)
      s.stores[stockSite] = after
      actualStockDelta = after - before
    }
  }

  // 2. Spawn rare physical Living Script if Wandering Scribe incident.
  let scriptId = null
  let scriptTitle = ''
  if (kind === 'scribe') {
    const book = buildScribeLivingScript(s, raw?.scriptTitle, raw?.scriptVerse)
    scriptId = book.id
    scriptTitle = book.title
    const spot = centers[site]
    ;(s.caches ??= []).push({
      x: spot.x + 1.4,
      z: spot.z - 1.2,
      name: 'Wandering Scribe’s Satchel',
      pack: [book],
    })
  }

  // 3. Update morale, memories, beliefs & mailboxes of real witnesses at the site.
  const witnesses = residents(s).filter((a) => a.at === site)
  for (const a of witnesses) {
    if (moraleDelta !== 0) a.morale = Math.max(1, Math.min(10, (a.morale ?? 8) + moraleDelta))
    rememberFact(s, a, 'incident', title + ' · ' + witnessNote, { person: rumorSource, at: site })
    revise(s, a, {
      topic: title,
      claim: witnessNote,
      confidence: 'likely',
      reason: 'Witnessed at ' + siteName(site) + ' (Hour ' + s.t + ')',
    })
    const voice = {
      hour: s.t,
      clock: s.clock ?? 0,
      volume: 'speak',
      db: 60,
      understood: true,
      direct: false,
      overheard: true,
      speaker: rumorSource,
      side: 'vale',
      text: rumorText,
    }
    ;(a.heard ??= []).push(voice)
    queue(s, a, 'onHear', { voice })
  }

  // 4. Seed the live rumor in the Rumor Network.
  const rumorId = nextSerial(s, 'rumor')
  const originPerson = witnesses.find((w) => w.name.toLowerCase() === rumorSource.toLowerCase()) ?? witnesses[0] ?? null
  const rumor = {
    id: rumorId,
    originHour: s.t,
    originSite: site,
    originSiteName: siteName(site),
    originator: originPerson?.name ?? rumorSource,
    originatorId: originPerson?.id ?? null,
    kind: 'incident',
    side: 'vale',
    originalText: rumorText,
    currentText: rumorText,
    carriers: witnesses.map((w) => w.id),
    hops: [],
  }
  // If another witness is at the site, record the first natural whisper hop right away.
  if (witnesses.length >= 2) {
    const from = originPerson ?? witnesses[0]
    const to = witnesses.find((w) => w.id !== from.id)
    if (to) {
      const m = mutateRumorText(rumorText, from, to)
      rumor.currentText = m.text
      rumor.hops.push({
        hour: s.t,
        from: from.name,
        fromId: from.id,
        to: to.name,
        toId: to.id,
        site,
        mutation: m.mutation,
        text: m.text,
      })
    }
  }
  s.rumors.unshift(rumor)
  if (s.rumors.length > 20) s.rumors.length = 20

  // 5. Record incident & broadcast to valley chronicle + journal.
  const incident = {
    id: nextSerial(s, 'inc'),
    hour: s.t,
    clock: s.clock ?? 0,
    title,
    kind,
    site,
    siteName: siteName(site),
    summary,
    rumor: rumorText,
    rumorSource,
    stockDelta: actualStockDelta,
    stockSite: actualStockDelta ? stockSite : null,
    moraleDelta,
    witnessNote,
    witnessCount: witnesses.length,
    scriptId,
    scriptTitle,
    rumorId,
    source,
    appliedAt: Date.now(),
  }
  s.incidents.unshift(incident)
  if (s.incidents.length > 24) s.incidents.length = 24

  news(s, site, title + ' · ' + summary)
  if (site !== 'keep') log(s, '[' + siteName(site) + '] ' + title + ' — ' + summary)
  if (s.journey?.journal) {
    s.journey.journal.push({
      who: 'Valley Incident · ' + siteName(site),
      text: title + ' — ' + summary + (scriptTitle ? ' (' + scriptTitle + ' awaits pickup.)' : ''),
    })
  }
  s.version = (s.version ?? 0) + 1
  return incident
}

/** Generate & apply a Valley Incident (uses Tinker `behaviors/incident.nl` when live). */
export async function triggerValleyIncident(s, minds = null, opts = {}) {
  const situation = incidentSituation(s)
  let raw = null
  let source = 'fallback'
  if (minds && !opts.offline && !isModelOff()) {
    try {
      raw = await minds.run('incident', situation, { tier: 'frontier', priority: STORY, owner: 'valley' })
      source = 'tinker'
    } catch {
      raw = null
    }
  }
  if (!raw || typeof raw !== 'object') {
    raw = fallbackIncident(s, opts)
    source = 'fallback'
  }
  return applyIncident(s, raw, { source })
}

/** Snapshot fed to `council/vey.nl` (Marshal Vey is proud, not omniscient). */
export function veySituation(s) {
  ensureRumorNetwork(s)
  const vey = s.units.find((u) => u.id === 'regent')
  const redUnits = s.units
    .filter((u) => u.side === 'red')
    .map((u) => ({
      id: u.id,
      name: u.name,
      rank: u.rank,
      at: u.at,
      place: siteName(u.at),
      food: u.food,
      morale: u.morale,
      order: u.order || '',
      doing: u.doing?.kind ?? null,
    }))
  const [blueBells, redBells] = s.bells ?? [0, 0]
  return {
    hour: s.t,
    weather: s.weather ?? 'Clear',
    bells: { greykeep: blueBells, redhaven: redBells },
    momentum:
      blueBells > redBells
        ? 'Greykeep leads Crown Bridge'
        : redBells > blueBells
          ? 'Redhaven holds the lead'
          : 'Crown Bridge is tied',
    redStores: { red: s.stores?.red ?? 0, ford: s.stores?.ford ?? 0 },
    redUnits,
    priorMoves: (s.veyMoves ?? []).slice(0, 4).map((m) => ({
      hour: m.hour,
      orderTarget: m.orderTarget,
      destination: m.destination,
      propagandaSite: m.propagandaSite,
    })),
    knownRumors: (s.rumors ?? []).slice(0, 5).map((r) => ({ site: r.originSite, text: r.currentText })),
    recentIncidents: (s.incidents ?? []).slice(0, 3).map((i) => ({ title: i.title, site: i.site, summary: i.summary })),
    veyBeliefs: vey?.beliefs ?? [],
  }
}

function buildVerifiableAnchor(s, propagandaSite) {
  const weather = s.weather ?? 'Clear'
  const [blueBells, redBells] = s.bells ?? [0, 0]
  const millStock = s.stores?.mill ?? 0
  const keepStock = s.stores?.keep ?? 0
  if (propagandaSite === 'mill' || propagandaSite === 'west') {
    return `Amber Mill holds ${millStock} rations under ${weather} skies at Hour ${s.t ?? 1}`
  }
  if (propagandaSite === 'keep' || propagandaSite === 'watch') {
    return `Greykeep’s granary holds ${keepStock} rations while the bells stand ${blueBells} to ${redBells}`
  }
  return `Crown Bridge stands ${blueBells} to ${redBells} in ${weather} weather at Hour ${s.t ?? 1}`
}

export function fallbackVeyDirective(s) {
  const [blueBells, redBells] = s.bells ?? [0, 0]
  const h = s.t ?? 1
  if (blueBells > redBells) {
    const dest = h % 2 === 0 ? 'bridge' : 'west'
    const trueAnchor = buildVerifiableAnchor(s, 'west')
    const fabricatedClaim = 'Greykeep secretly locked the granary to double the bread toll once they hold six bells'
    return {
      assessment: 'Greykeep rings ahead at Crown Bridge. Redhaven must mass steel at the crossing and launder credible doubt through The Elms.',
      orderTarget: 'thorn',
      orderText: 'Force-march to ' + siteName(dest) + ' at once and contest the bell before dusk.',
      destination: dest,
      propagandaSite: 'west',
      disinfoLieutenant: 'thorn',
      trueAnchor,
      fabricatedClaim,
      propagandaRumor: `${trueAnchor}, yet folk swear ${fabricatedClaim}.`,
      targetHouse: 'vale',
    }
  }
  if (redBells > blueBells) {
    const trueAnchor = buildVerifiableAnchor(s, 'mill')
    const fabricatedClaim = 'Greykeep’s captains are secretly hoarding flour at the keep while Amber Mill grinds for nothing'
    return {
      assessment: 'Redhaven holds the rope. Keep rations flowing from Fox Hollow and slip credibility-laundered whispers into Amber Mill.',
      orderTarget: 'rose',
      orderText: 'Carry fresh loaves from Redhaven to Crown Bridge so Lio’s watch never falters.',
      destination: 'bridge',
      propagandaSite: 'mill',
      disinfoLieutenant: 'rose',
      trueAnchor,
      fabricatedClaim,
      propagandaRumor: `${trueAnchor}, though drovers whisper ${fabricatedClaim}.`,
      targetHouse: 'blue',
    }
  }
  const target = h % 2 === 1 ? 'fox' : 'thorn'
  const propSite = h % 2 === 1 ? 'bridge' : 'keep'
  const trueAnchor = buildVerifiableAnchor(s, propSite)
  const fabricatedClaim = 'Greykeep already drafted a secret bridge levy that will empty western carts before market day'
  return {
    assessment: 'The bell stands even. Strike first with swift scouts and blend real road facts with one sharpened falsehood.',
    orderTarget: target,
    orderText: 'Take Crown Bridge ahead of Alden’s watch and rally every waverer to Redhaven’s banner.',
    destination: 'bridge',
    propagandaSite: propSite,
    disinfoLieutenant: target === 'fox' ? 'fox' : 'thorn',
    trueAnchor,
    fabricatedClaim,
    propagandaRumor: `${trueAnchor}, yet travelers swear ${fabricatedClaim}.`,
    targetHouse: 'vale',
  }
}

/** Commit Marshal Vey's adaptive counter-order and credibility-laundering disinformation onto world state `s`. */
export function applyVeyDirective(s, raw, { source = 'tinker' } = {}) {
  ensureRumorNetwork(s)
  const orderTarget = VEY_AGENTS.includes(raw?.orderTarget) ? raw.orderTarget : 'thorn'
  const destination = pickSite(raw?.destination, 'bridge')
  const propagandaSite = pickSite(raw?.propagandaSite, 'west')
  const targetHouse = raw?.targetHouse === 'blue' ? 'blue' : 'vale'
  const disinfoLieutenant = DISINFO_LIEUTENANTS.includes(raw?.disinfoLieutenant)
    ? raw.disinfoLieutenant
    : DISINFO_LIEUTENANTS.includes(orderTarget)
      ? orderTarget
      : 'fox'
  const lieutenantUnit = s.units.find((u) => u.id === disinfoLieutenant)
  const lieutenantName = lieutenantUnit?.name ?? disinfoLieutenant

  const trueAnchor = String(raw?.trueAnchor || buildVerifiableAnchor(s, propagandaSite)).trim().slice(0, 160)
  const fabricatedClaim = String(
    raw?.fabricatedClaim || 'Greykeep secretly locked the granary to double the bread toll on the western bank',
  )
    .trim()
    .slice(0, 180)
  const rawRumor = String(raw?.propagandaRumor || '').trim()
  // Ensure the planted whisper truly blends the verifiable anchor + fabricated poison claim (credibility-laundering)
  const propagandaRumor = (
    rawRumor && /\b(yet|but|though|however|while)\b/i.test(rawRumor)
      ? rawRumor
      : rawRumor
        ? `${trueAnchor}, yet folk whisper ${rawRumor.charAt(0).toLowerCase() + rawRumor.slice(1)}`
        : `${trueAnchor}, yet folk whisper ${fabricatedClaim}.`
  ).slice(0, 280)

  const assessment = String(
    raw?.assessment || 'Redhaven will not yield Crown Bridge without contesting every loaf and whisper.',
  ).trim().slice(0, 280)
  const orderText = String(
    raw?.orderText || 'March to ' + siteName(destination) + ' and secure the crossing for Redhaven.',
  ).trim().slice(0, 220)

  const vey = s.units.find((u) => u.id === 'regent')
  const agent = s.units.find((u) => u.id === orderTarget && u.side === 'red')
    ?? s.units.find((u) => u.side === 'red' && u.id !== 'regent')

  // 1. Issue real tactical order to Redhaven's agent and wake their actor program!
  if (agent) {
    agent.order = orderText
    agent.state ??= {}
    agent.state.destination = destination
    agent.state.lastOrder = orderText
    agent.state.briefed = false
    rememberFact(s, agent, 'voice', orderText, { person: 'Marshal Vey', at: agent.at })
    lifeOf(s)?.interrupt(agent, 'Marshal Vey counter-order: ' + orderText, { halt: true, restart: true })
  }
  if (vey) {
    vey.state ??= {}
    vey.state.lastDirectiveHour = s.t
    vey.state.site = destination
    rememberFact(s, vey, 'note', assessment + ' Ordered ' + (agent?.name ?? orderTarget) + ' -> ' + siteName(destination))
  }

  const disinfo = {
    laundered: true,
    lieutenantId: disinfoLieutenant,
    lieutenantName,
    trueAnchor,
    fabricatedClaim,
    naiveBypassReason: 'Mixes a verifiable valley observation with one uncorroborated fabricated claim to slip past naive hearsay filters.',
  }

  // 2. Plant credibility-laundering disinformation at propagandaSite so local villagers & guards genuinely hear & weigh it!
  const listeners = residents(s).filter((a) => a.at === propagandaSite && a.side !== 'red')
  for (const a of listeners) {
    rememberFact(s, a, 'rumor', propagandaRumor, { person: lieutenantName, at: propagandaSite })
    revise(s, a, {
      topic: 'Redhaven whisper · ' + siteName(propagandaSite),
      claim: propagandaRumor,
      confidence: 'doubtful',
      reason: `Laundered whisper attributed via ${lieutenantName} at ${siteName(propagandaSite)} (Hour ${s.t})`,
    })
    const voice = {
      hour: s.t,
      clock: s.clock ?? 0,
      volume: 'whisper',
      db: 46,
      understood: true,
      direct: false,
      overheard: true,
      speaker: lieutenantName,
      side: 'red',
      text: propagandaRumor,
      disinfo,
    }
    ;(a.heard ??= []).push(voice)
    queue(s, a, 'onHear', { voice })
  }

  const rumorId = nextSerial(s, 'rumor')
  const carriers = [...new Set(['regent', disinfoLieutenant, ...(agent ? [agent.id] : []), ...listeners.map((l) => l.id)])]
  const firstListener = listeners[0] ?? null
  const hops = firstListener
    ? [
        {
          hour: s.t,
          from: lieutenantName,
          fromId: disinfoLieutenant,
          to: firstListener.name,
          toId: firstListener.id,
          site: propagandaSite,
          mutation: 'credibility-laundered by ' + lieutenantName,
          text: propagandaRumor,
        },
      ]
    : []
  s.rumors.unshift({
    id: rumorId,
    originHour: s.t,
    originSite: propagandaSite,
    originSiteName: siteName(propagandaSite),
    originator: lieutenantName,
    originatorId: disinfoLieutenant,
    kind: 'propaganda',
    subtype: 'disinformation',
    side: 'red',
    originalText: propagandaRumor,
    currentText: propagandaRumor,
    disinfo,
    carriers,
    hops,
  })
  if (s.rumors.length > 20) s.rumors.length = 20

  const move = {
    id: nextSerial(s, 'vey'),
    hour: s.t,
    clock: s.clock ?? 0,
    assessment,
    orderTarget: agent?.id ?? orderTarget,
    orderTargetName: agent?.name ?? orderTarget,
    orderText,
    destination,
    destinationName: siteName(destination),
    propagandaSite,
    propagandaSiteName: siteName(propagandaSite),
    propagandaRumor,
    disinfo,
    targetHouse,
    rumorId,
    source,
    appliedAt: Date.now(),
  }
  s.veyMoves.unshift(move)
  if (s.veyMoves.length > 16) s.veyMoves.length = 16

  log(
    s,
    'Marshal Vey counter-move · Ordered ' +
      move.orderTargetName +
      ' to ' +
      move.destinationName +
      '; ' +
      lieutenantName +
      ' planted credibility-laundered disinformation at ' +
      move.propagandaSiteName +
      '.',
  )
  if (s.journey?.journal) {
    s.journey.journal.push({
      who: 'Redhaven Disinformation · ' + lieutenantName,
      text: 'Marshal Vey tasked ' + move.orderTargetName + ' toward ' + move.destinationName + '. ' + lieutenantName + ' blended real road news with a rumor at ' + move.propagandaSiteName + ': “' + propagandaRumor + '”',
    })
  }
  s.version = (s.version ?? 0) + 1
  return move
}

/** Run Marshal Vey's adaptive counter-strategy via `council/vey.nl` (or deterministic fallback if offline). */
export async function runVeyCounterStrategy(s, minds = null, opts = {}) {
  const situation = veySituation(s)
  let raw = null
  let source = 'fallback'
  if (minds && !opts.offline && !isModelOff()) {
    try {
      raw = await minds.run('vey', situation, { tier: 'frontier', priority: STORY, owner: 'regent' })
      source = 'tinker'
    } catch {
      raw = null
    }
  }
  if (!raw || typeof raw !== 'object') {
    raw = fallbackVeyDirective(s)
    source = 'fallback'
  }
  return applyVeyDirective(s, raw, { source })
}

/** Advance active rumors by one realistic person-to-person hop across neighboring settlements. */
export function propagateRumors(s) {
  ensureRumorNetwork(s)
  const all = residents(s)
  const newHops = []
  for (const r of s.rumors.slice(0, 6)) {
    if ((r.hops?.length ?? 0) >= 5) continue
    const carrierIds = new Set(r.carriers ?? [])
    // Pick the most recent carrier (or someone at originSite)
    const lastHop = r.hops?.at(-1)
    const teller =
      (lastHop?.toId && all.find((a) => a.id === lastHop.toId)) ||
      all.find((a) => carrierIds.has(a.id)) ||
      all.find((a) => a.at === r.originSite)
    if (!teller) continue
    const adjacent = new Set([teller.at, ...(atlas[teller.at]?.[4]?.split(' ') ?? [])])
    const listener =
      all.find((b) => b.id !== teller.id && b.at === teller.at && !carrierIds.has(b.id)) ||
      all.find((b) => b.id !== teller.id && adjacent.has(b.at) && !carrierIds.has(b.id))
    if (!listener) continue
    const mutated = mutateRumorText(r.currentText || r.originalText, teller, listener)
    const hop = {
      hour: s.t,
      from: teller.name,
      fromId: teller.id,
      to: listener.name,
      toId: listener.id,
      site: listener.at,
      mutation: mutated.mutation,
      text: mutated.text,
    }
    ;(r.hops ??= []).push(hop)
    r.currentText = mutated.text
    ;(r.carriers ??= []).push(listener.id)
    rememberFact(s, listener, 'rumor', mutated.text, { person: teller.name, at: listener.at })
    const voice = {
      hour: s.t,
      clock: s.clock ?? 0,
      volume: 'whisper',
      db: 48,
      understood: true,
      direct: false,
      overheard: true,
      speaker: teller.name,
      side: teller.side,
      text: mutated.text,
    }
    ;(listener.heard ??= []).push(voice)
    queue(s, listener, 'onHear', { voice })
    newHops.push({ rumorId: r.id, hop })
  }
  // Circulate recent viral Living Script editions one hop to co-located/adjacent residents
  for (const ed of (s.editions ?? []).slice(0, 3)) {
    circulateEdition(s, ed, { maxReaders: 2 })
  }
  return newHops
}

/** Build the directed social web, rumor mutation log & Vey counter-campaign payload for `GET /api/rumors`. */
export function buildRumorGraph(s) {
  ensureRumorNetwork(s)
  const everyone = cast(s)
  const byId = new Map(everyone.map((a) => [a.id, a]))
  const byName = new Map(everyone.map((a) => [a.name, a]))
  const edges = []
  const edgeKeys = new Set()

  function addEdge(fromId, toId, kind, label, weight = 1, hour = s.t) {
    if (!fromId || !toId || fromId === toId) return
    const from = byId.get(fromId)
    const to = byId.get(toId)
    if (!from || !to) return
    const key = `${fromId}->${toId}:${kind}`
    if (edgeKeys.has(key)) return
    edgeKeys.add(key)
    edges.push({
      id: key,
      from: from.id,
      to: to.id,
      fromName: from.name,
      toName: to.name,
      fromAt: from.at,
      toAt: to.at,
      kind, // 'trust' | 'rivalry' | 'gossip'
      weight,
      label,
      hour,
    })
  }

  // 1. Trust / Loan / Book Compact edges (warm gold) & Broken Oath rivalries (crimson)
  for (const c of s.compacts ?? []) {
    if (c.status === 'open' || c.status === 'kept') {
      addEdge(c.owner, c.party, 'trust', 'Book bond · ' + c.title + ' (' + c.status + ')', 2, s.t)
    } else if (c.status === 'overdue' || c.status === 'late') {
      addEdge(c.owner, c.party, 'rivalry', 'Broken oath · ' + c.title + ' (' + c.status + ')', 2, s.t)
    }
  }
  for (const a of everyone) {
    for (const item of a.pack ?? []) {
      if (item.loan?.owner && item.loan.owner !== a.id) {
        addEdge(item.loan.owner, a.id, 'trust', 'Loan · ' + item.title, 2, item.loan.hour ?? s.t)
      }
    }
    if (a.superior && byId.has(a.superior)) {
      addEdge(a.superior, a.id, 'trust', 'Sworn command', 1, 1)
    }
    // Real gifts & promises from private memories
    const read = readerFor(s, a)
    for (const row of read({ source: 'gift', limit: 6 })) {
      const giver = byName.get(row.person)
      if (giver) addEdge(giver.id, a.id, 'trust', 'Shared bread', 2, row.hour)
    }
    for (const row of read({ source: 'promise', limit: 6 })) {
      const other = byName.get(row.person)
      if (other) addEdge(other.id, a.id, 'trust', 'Given word', 1.5, row.hour)
    }
  }

  // Canonical valley friendships & simmering historical rivalries from oaths
  addEdge('commander', 'mira', 'trust', 'Lieutenant & counsel', 2, 1)
  addEdge('serein', 'moss', 'trust', 'Elms confidants', 1.5, 1)
  addEdge('iol', 'ada', 'trust', 'Pine Watch kin', 1.5, 1)
  addEdge('orsa', 'pella', 'trust', 'Mill & bakery trade', 1.2, 1)
  addEdge('serein', 'commander', 'rivalry', 'Linn’s winter toll', 1.8, 1)
  addEdge('regent', 'commander', 'rivalry', 'Crown Bridge contest', 2, s.t)
  addEdge('thorn', 'ash', 'rivalry', 'Rival bridge captains', 1.8, s.t)
  addEdge('fox', 'oak', 'rivalry', 'Opposing road scouts', 1.5, s.t)
  addEdge('noll', 'ashby', 'rivalry', 'Ferry toll vs free bridge', 1.4, 1)

  // Live opposing claimants at Crown Bridge spark crimson rivalry arcs
  const claimants = everyone.filter((a) => a.doing?.kind === 'claim' || (a === s.player && a.claim))
  for (const a of claimants) {
    const aSide = a === s.player ? 'blue' : a.doing.for
    for (const b of claimants) {
      if (a.id >= b.id) continue
      const bSide = b === s.player ? 'blue' : b.doing.for
      if (aSide !== bSide) addEdge(a.id, b.id, 'rivalry', 'Contesting Crown Bell', 2.4, s.t)
      else addEdge(a.id, b.id, 'trust', 'Standing together at the bell', 2, s.t)
    }
  }

  // 2. Gossip & Rumor Exchange edges (violet) from rumor hops & recent voices
  for (const r of s.rumors ?? []) {
    for (const hop of r.hops ?? []) {
      if (hop.fromId && hop.toId) {
        addEdge(
          hop.fromId,
          hop.toId,
          'gossip',
          (r.disinfo?.laundered
            ? 'Laundered disinfo · '
            : r.kind === 'propaganda'
              ? 'Redhaven whisper · '
              : 'Rumor · ') + (hop.mutation || 'whispered'),
          r.disinfo?.laundered || r.kind === 'propaganda' ? 2.2 : 1.4,
          hop.hour ?? s.t,
        )
      }
    }
  }
  for (const a of everyone) {
    for (const v of (a.heard ?? []).slice(-4)) {
      if (!v.understood || !v.speaker) continue
      const sp = byName.get(v.speaker)
      if (sp && sp.id !== a.id) {
        addEdge(sp.id, a.id, 'gossip', 'Recent words', 1, v.hour ?? s.t)
      }
    }
  }

  // 3. Viral Executable Book / Code-Lineage edges (luminous emerald-cyan)
  const codeLineage = buildCodeLineage(s)
  for (const le of codeLineage.edges) {
    addEdge(
      le.from,
      le.to,
      'lineage',
      `Living Script · ${le.title} (G${le.generation} · ${Math.round((le.credibilityScore ?? 0.6) * 100)}%)`,
      2.3,
      le.hour ?? s.t,
    )
  }

  // 4. Crown Bridge Oath-Tribunal proof edges (radiant gold)
  for (const tr of (s.tribunals ?? []).slice(0, 6)) {
    if (tr.vindicated?.id && tr.accused?.id && tr.vindicated.id !== tr.accused.id) {
      addEdge(
        tr.vindicated.id,
        tr.accused.id,
        'tribunal',
        `Oath-Tribunal · ${tr.topic} (${tr.favoredHouseName})`,
        2.5,
        tr.hour ?? s.t,
      )
    }
  }

  const nodes = everyone.map((a) => {
    const pt = point(a)
    const reg = a.side === 'vale' ? regard(s, a) : null
    const rumorsKnown = (s.rumors ?? []).filter((r) => (r.carriers ?? []).includes(a.id)).length
    return {
      id: a.id,
      name: a.name,
      rank: a.rank ?? 'Resident',
      side: a.side ?? 'vale',
      at: a.at,
      placeName: siteName(a.at),
      x: pt.x,
      z: pt.z,
      beliefsCount: (a.beliefs ?? []).length,
      rumorsKnown,
      regard: reg?.digest ?? '',
      codeLineage: a.codeLineage ?? null,
      spreadCount: codeLineage.spreadByAuthor[a.id] ?? 0,
    }
  })

  return {
    hour: s.t,
    weather: s.weather ?? 'Clear',
    bells: [...(s.bells ?? [0, 0])],
    lastBell: s.lastBell ?? null,
    nodes,
    edges,
    rumors: s.rumors ?? [],
    incidents: s.incidents ?? [],
    veyMoves: s.veyMoves ?? [],
    tribunals: s.tribunals ?? [],
    latestTribunal: (s.tribunals ?? [])[0] ?? null,
    pendingTribunalCases: pendingTribunalCases(s),
    codeLineage,
    editions: codeLineage.editions,
    chronicle: (s.chronicle ?? []).slice(0, 28),
  }
}
