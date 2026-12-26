// The hold as exact state: the map, items, stations, dwarves, crawlers and the clock. Nothing here decides
// anything semantic. Routines choose jobs (routine.mjs runs them); this file validates, commits and
// advances them, one tick at a time.
export const W = 56,
  H = 40,
  DAY = 360,
  HOUR = DAY / 24,
  SURFACE = 34
export const GOAL = { wealth: 400, days: 12 }
export const MIGRANTS = [150, 300]
export const MERCHANT_DAYS = [3, 6, 9]
export const DILEMMA_DAYS = [2, 4, 6, 8, 10]
// Wealth is worked goods and built workshops. Raw stone, ore, gems, wood and mushrooms count for nothing until a
// dwarf works them: digging alone cannot win, only a hold that crafts.
export const VALUE = { stone: 0, ore: 0, gem: 0, wood: 0, mushroom: 0, meal: 2, ale: 6, ingot: 12, block: 4, jewel: 30, runegear: 55, relic: 60 }
export const STATION_VALUE = { bed: 3, kitchen: 10, forge: 15, mason: 10, brazier: 8, ballista: 18, tavern: 14, enchanter: 24, pillar: 6 }
export const NEEDS = {
  bed: { wood: 1 },
  kitchen: { stone: 2, wood: 1 },
  forge: { stone: 3 },
  mason: { stone: 2 },
  brazier: { stone: 2, wood: 1 },
  ballista: { stone: 2, wood: 2 },
  tavern: { stone: 2, wood: 2 },
  enchanter: { stone: 3, gem: 1 },
  pillar: { stone: 1, wood: 1 },
}
export const RECIPES = {
  meal: { station: 'kitchen', inputs: { mushroom: 1, wood: 1 }, output: 'meal', count: 2, skill: 'cooking' },
  ale: { station: 'tavern', inputs: { mushroom: 2 }, output: 'ale', count: 2, skill: 'cooking' },
  ingot: { station: 'forge', inputs: { ore: 1, wood: 1 }, output: 'ingot', count: 1, skill: 'smithing' },
  block: { station: 'mason', inputs: { stone: 1 }, output: 'block', count: 1, skill: 'masonry' },
  jewel: { station: 'mason', inputs: { gem: 1 }, output: 'jewel', count: 1, skill: 'masonry' },
  runegear: { station: 'enchanter', inputs: { ingot: 1, gem: 1 }, output: 'runegear', count: 1, skill: 'smithing' },
  bolt: { station: 'ballista', inputs: { wood: 1 }, output: 'bolt', count: 0, loadAmmo: 4, skill: 'building' },
}
export const ENEMIES = {
  crawler: { name: 'crawler', health: 6, step: 3, damage: 1, armor: 0 },
  stalker: { name: 'stone stalker', health: 14, step: 4, damage: 1.5, armor: 0.3 },
  skitterer: { name: 'shadow skitterer', health: 4, step: 2, damage: 0.8, armor: 0 },
}
export const VERBS = ['dig', 'haul', 'harvest', 'chop', 'build', 'craft', 'eat', 'sleep', 'fight', 'flee', 'wander', 'idle']
const SKILL_OF = { dig: 'mining', haul: 'hauling', harvest: 'farming', chop: 'farming', build: 'building', fight: 'fighting' }
const WALKABLE = new Set(['floor', 'moss', 'grass', 'stump', 'crack'])
const DIGGABLE = new Set(['rock', 'copper', 'iron', 'gem', 'relic'])
const DIG_WORK = { rock: 10, copper: 12, iron: 14, gem: 16, relic: 18 }
const STEP = 2 // ticks per tile

export const idx = (x, y) => y * W + x
export const inside = (x, y) => x >= 0 && y >= 0 && x < W && y < H
export const walkable = (s, i) => WALKABLE.has(s.tiles[i])
export const hourOf = (t) => Math.floor((t % DAY) / HOUR)
export const dayOf = (t) => Math.floor(t / DAY) + 1
export const isNight = (t) => hourOf(t) >= 20 || hourOf(t) < 5

// --- random numbers -------------------------------------------------------------------------------------
function mulberry(a) {
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}
export function random(s) {
  const r = mulberry(s.rng)()
  s.rng = (s.rng + 0x6d2b79f5) >>> 0
  return r
}
export const hash = (n) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}

// --- the map --------------------------------------------------------------------------------------------
function blob(tiles, rand, kind, cx, cy, n, allow = ['rock']) {
  let x = cx,
    y = cy
  for (let k = 0; k < n; k++) {
    if (inside(x, y) && y > 1 && y < SURFACE - 1 && x > 0 && x < W - 1 && allow.includes(tiles[idx(x, y)])) tiles[idx(x, y)] = kind
    const d = Math.floor(rand() * 4)
    x += [1, -1, 0, 0][d]
    y += [0, 0, 1, -1][d]
    if (!inside(x, y)) ((x = cx), (y = cy))
  }
}
function cave(tiles, rand, cx, cy, rx, ry, floor) {
  for (let y = Math.floor(cy - ry - 2); y <= cy + ry + 2; y++)
    for (let x = Math.floor(cx - rx - 2); x <= cx + rx + 2; x++) {
      if (!inside(x, y) || x < 1 || y < 1 || x > W - 2 || y > SURFACE - 2) continue
      const d = ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 + (rand() - 0.5) * 0.35
      if (d < 1) tiles[idx(x, y)] = floor
    }
}

export const BEDROCK = 'bedrock'
export function generate(seed = 1) {
  const rand = mulberry(seed)
  const tiles = Array(W * H).fill('rock')
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      if (y >= SURFACE) tiles[idx(x, y)] = rand() < 0.11 && Math.abs(x - 28) > 3 ? 'tree' : 'grass'
      else if (x === 0 || y === 0 || x === W - 1) tiles[idx(x, y)] = BEDROCK
    }
  // Natural places: the lake to the west, the mushroom cavern to the east, the crack & magma pools to the north.
  cave(tiles, rand, 9, 15, 6, 5, 'floor')
  cave(tiles, rand, 9, 15, 4, 3, 'water')
  cave(tiles, rand, 46, 19, 6, 5, 'moss')
  cave(tiles, rand, 17, 6, 3.6, 2.2, 'floor')
  cave(tiles, rand, 17, 6, 2.3, 1.3, 'magma')
  cave(tiles, rand, 39, 6, 3.6, 2.2, 'floor')
  cave(tiles, rand, 39, 6, 2.3, 1.3, 'magma')
  cave(tiles, rand, 28, 5, 5, 2, 'floor')
  for (let x = 25; x <= 31; x++) tiles[idx(x, 3)] = 'crack'
  tiles[idx(23, 4)] = 'magma'
  tiles[idx(24, 4)] = 'magma'
  tiles[idx(32, 4)] = 'magma'
  tiles[idx(33, 4)] = 'magma'
  for (let k = 0; k < 9; k++) blob(tiles, rand, 'copper', 4 + Math.floor(rand() * 48), 14 + Math.floor(rand() * 17), 14)
  for (let k = 0; k < 6; k++) blob(tiles, rand, 'iron', 4 + Math.floor(rand() * 48), 4 + Math.floor(rand() * 14), 12)
  for (let k = 0; k < 7; k++) blob(tiles, rand, 'gem', 4 + Math.floor(rand() * 48), 3 + Math.floor(rand() * 22), 3)
  // Deep crystal pockets hiding Ancient Relics (unearthed and hauled to the Great Hall for +60 wealth).
  const relicZones = [[12, 8], [44, 9], [28, 13]]
  for (const [zx, zy] of relicZones) {
    const rx = Math.max(3, Math.min(W - 4, zx + Math.floor((rand() - 0.5) * 8)))
    const ry = Math.max(4, Math.min(20, zy + Math.floor((rand() - 0.5) * 4)))
    if (tiles[idx(rx, ry)] === 'rock' || tiles[idx(rx, ry)] === 'gem') {
      tiles[idx(rx, ry)] = 'relic'
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const ni = idx(rx + dx, ry + dy)
        if (tiles[ni] === 'rock' && rand() < 0.65) tiles[ni] = 'gem'
      }
    }
  }
  // The founders' work: a tunnel from the entrance and the great hall.
  for (let y = 26; y < SURFACE; y++) for (let x = 27; x <= 29; x++) tiles[idx(x, y)] = 'floor'
  for (let y = 24; y <= 29; y++) for (let x = 22; x <= 34; x++) tiles[idx(x, y)] = 'floor'
  // A moss grotto opens off the hall's west side: the first food.
  cave(tiles, rand, 17, 27, 3.2, 2.4, 'moss')
  for (let y = 26; y <= 28; y++) for (let x = 19; x <= 21; x++) tiles[idx(x, y)] = 'moss'
  return tiles
}

export const TRAITS = [
  'a proud miner who thinks hauling is beneath her',
  'a glutton who never lets the larder run low',
  'a night owl who sleeps through the morning',
  'a worrier who runs from any crawler',
  'a tidy soul who cannot stand loose stone on the floor',
  'a brawler itching for a fight',
  'a cook who believes a good meal fixes anything',
  'a gem-hunter who would dig through the mountain for one jewel',
  'a builder who wants every dwarf to have a bed',
]
const NAMES = ['Kesh', 'Bodil', 'Ragna', 'Torvi', 'Hesta', 'Dunmar', 'Ylva', 'Grimm', 'Asra', 'Orik', 'Mabli', 'Fenn']
const CLANS = ['Ironmantle', 'Ashcomb', 'Deepdelve', 'Gravelbeard', 'Lanternjaw', 'Copperhand', 'Stonewhistle']
const COLORS = ['#c0392b', '#2e86c1', '#d4ac0d', '#7d3c98', '#1e8449', '#ca6f1e', '#5d6d7e', '#a93226', '#117a65']

export function newDwarf(s, { trait, at } = {}) {
  const n = s.dwarves.length
  const r = () => random(s)
  const skills = { mining: 2, hauling: 2, farming: 2, building: 2, cooking: 2, smithing: 1, masonry: 1, fighting: 1 }
  const keys = Object.keys(skills)
  for (let k = 0; k < 3; k++) skills[keys[Math.floor(r() * keys.length)]] += 2 + Math.floor(r() * 3)
  const name = NAMES[(s.seed * 7 + n * 5) % NAMES.length] + ' ' + CLANS[(s.seed * 3 + n * 4) % CLANS.length]
  const [x, y] = at ?? [28, 33]
  return {
    id: 'd' + (n + 1),
    name,
    trait: trait ?? TRAITS[(s.seed + n * 4) % TRAITS.length],
    color: COLORS[n % COLORS.length],
    beard: ['#e8e2d0', '#8e5b2c', '#c46b2a', '#3b2a1e', '#b8b0a0'][Math.floor(r() * 5)],
    x, y, fx: x, fy: y,
    hunger: 2 + Math.floor(r() * 3), rest: 1 + Math.floor(r() * 3), mood: 7, health: 10,
    skills, job: null, carrying: null, state: {}, orders: [], heard: [],
    routine: null, history: [], pondering: null, said: null, dead: false,
    report: emptyReport(), seenThreats: [],
  }
}
export function emptyReport() {
  return { done: {}, idle: 0, hungry: 0, exhausted: 0, errors: [], rejected: [], wounds: 0, asked: 0, collisions: 0, lockWaits: 0, hazards: 0 }
}

export function fresh(seed = 1) {
  const s = {
    seed, rng: seed >>> 0, t: 6 * HOUR, version: 1, tiles: generate(seed),
    seen: Array(W * H).fill(0), marks: Array(W * H).fill(0), ripe: Array(W * H).fill(0), regrow: {},
    roofStress: Array(W * H).fill(0), flood: {}, steamVents: [], caveIns: 0, lastCaveIn: -999,
    items: [], stations: [], dwarves: [], crawlers: [], claims: {}, locks: {}, board: {},
    stockpile: { x0: 23, y0: 27, x1: 26, y1: 29 }, hall: [28, 26],
    orders: [], plan: { priorities: ['dig', 'haul', 'harvest', 'craft', 'build', 'chop'], note: '' },
    log: [], serial: 0, migrants: 0, end: null, dawn: null, sounds: [], signals: [], bolts: [], popups: [],
    bonds: {}, bondEvents: [], merchant: null, merchantDays: [], dilemma: null, dilemmaDue: null, dilemmaDays: [], pastDilemmas: [], scrolls: [],
    lineages: [], telemetry: [],
  }
  for (let i = 0; i < W * H; i++) if (s.tiles[i] === 'moss' && hash(i + seed) < 0.6) s.ripe[i] = 1
  for (let y = SURFACE - 1; y < H; y++) for (let x = 0; x < W; x++) s.seen[idx(x, y)] = 1
  for (let i = idx(0, 23); i < idx(0, SURFACE); i++) if (s.tiles[i] === 'floor' || s.tiles[i] === 'moss') reveal(s, i % W, Math.floor(i / W), false)
  const drop = (kind, n) => {
    for (let k = 0; k < n; k++) item(s, kind, 23 + (k % 4), 27 + (Math.floor(k / 4) % 3))
  }
  drop('meal', 8)
  drop('wood', 6)
  drop('mushroom', 3)
  for (let k = 0; k < 4; k++) s.dwarves.push(newDwarf(s, { at: [26 + k, 28] }))
  chronicle(s, 'Four dwarves of the Ember clan settle under the mountain.', 'arrival')
  return s
}

export function item(s, kind, x, y) {
  const it = { id: 'i' + ++s.serial, kind, x, y, holder: null }
  s.items.push(it)
  return it
}
export function chronicle(s, text, kind = 'event') {
  s.log.push({ t: s.t, day: dayOf(s.t), hour: hourOf(s.t), text, kind })
  if (s.log.length > 200) s.log.splice(0, s.log.length - 200)
}
export function addPopup(s, text, x, y, kind = 'info') {
  const list = (s.popups ??= [])
  list.push({ id: 'p' + ++s.serial, text: String(text), x, y, kind, t: s.t })
  if (list.length > 32) list.splice(0, list.length - 32)
}
export function rally(s, d, text) {
  const line = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!line) return null
  const list = (s.signals ??= [])
  const sig = { id: 'sig' + ++s.serial, from: d.name, dwarfId: d.id, msg: line, x: d.x, y: d.y, t: s.t }
  list.push(sig)
  if (list.length > 16) list.splice(0, list.length - 16)
  speak(s, d, line)
  sound(s, 'signal', d)
  addPopup(s, 'RALLY: ' + line.slice(0, 26), d.x, d.y, 'rally')
  if (!d._lastSignalLog || s.t - d._lastSignalLog >= 36) {
    d._lastSignalLog = s.t
    chronicle(s, `${d.name} rallied the hold: “${line}”`, 'signal')
  }
  // Rallying builds camaraderie with nearby dwarves.
  for (const o of s.dwarves) {
    if (o !== d && !o.dead && Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 10) {
      adjustBond(s, d, o, 0.7, 'rallied together')
    }
  }
  return sig
}
const inPile = (s, x, y) => x >= s.stockpile.x0 && x <= s.stockpile.x1 && y >= s.stockpile.y0 && y <= s.stockpile.y1

// --- social bonds & morale web --------------------------------------------------------------------------
export const bondKey = (a, b) => (a < b ? `${a}:${b}` : `${b}:${a}`)
export function bondStatus(score) {
  if (score >= 4) return 'ally'
  if (score >= 1.5) return 'friend'
  if (score <= -4) return 'feud'
  if (score <= -1.5) return 'rival'
  return 'neutral'
}
export function getBond(s, a, b) {
  if (!a || !b || a === b) return 0
  return (s.bonds ?? {})[bondKey(a, b)]?.score ?? 0
}
export function adjustBond(s, d1, d2, delta, reason = '') {
  if (!d1 || !d2 || d1.id === d2.id || d1.dead || d2.dead || !delta) return 0
  const map = (s.bonds ??= {})
  const key = bondKey(d1.id, d2.id)
  const cur = map[key] ?? { a: d1.id < d2.id ? d1.id : d2.id, b: d1.id < d2.id ? d2.id : d1.id, score: 0, reasons: [], lastAt: -999 }
  const prevStatus = bondStatus(cur.score)
  cur.score = Math.max(-10, Math.min(10, round(cur.score + delta)))
  if (reason) cur.reasons = [...(cur.reasons ?? []), reason].slice(-5)
  const cooldownOk = s.t - (cur.lastEventAt ?? -999) >= 18
  cur.lastAt = s.t
  map[key] = cur
  const nextStatus = bondStatus(cur.score)
  if (cooldownOk || Math.abs(delta) >= 1.0) {
    cur.lastEventAt = s.t
    const events = (s.bondEvents ??= [])
    events.push({
      id: 'be' + ++s.serial,
      a: d1.id,
      b: d2.id,
      x: (d1.x + d2.x) / 2,
      y: (d1.y + d2.y) / 2,
      kind: delta >= 0 ? 'heart' : 'spark',
      delta: round(delta),
      reason,
      t: s.t,
    })
    if (events.length > 24) events.splice(0, events.length - 24)
    if (delta >= 0.8) {
      sound(s, 'bond', d1)
      addPopup(s, `♥ ${d1.name.split(' ')[0]} & ${d2.name.split(' ')[0]}`, (d1.x + d2.x) / 2, (d1.y + d2.y) / 2, 'bond')
    } else if (delta <= -0.6) {
      sound(s, 'rival', d1)
      addPopup(s, `⚡ Tension`, (d1.x + d2.x) / 2, (d1.y + d2.y) / 2, 'rival')
    }
  }
  if (prevStatus !== nextStatus && (nextStatus === 'ally' || nextStatus === 'feud')) {
    chronicle(
      s,
      nextStatus === 'ally'
        ? `${d1.name} and ${d2.name} became sworn allies (${reason || 'shared toil'}).`
        : `A bitter feud erupted between ${d1.name} and ${d2.name} (${reason || 'clashing wills'}).`,
      'bond',
    )
  }
  return cur.score
}
export function bondsOf(s, d) {
  const out = []
  for (const o of s.dwarves) {
    if (o.id === d.id || o.dead) continue
    const rec = (s.bonds ?? {})[bondKey(d.id, o.id)]
    const score = rec?.score ?? 0
    out.push({
      id: o.id,
      with: o.name,
      color: o.color,
      score: round(score),
      status: bondStatus(score),
      ...(rec?.reasons?.length ? { lastReason: rec.reasons.at(-1) } : {}),
    })
  }
  return out.sort((a, b) => Math.abs(b.score) - Math.abs(a.score) || a.with.localeCompare(b.with))
}
export function guildRoleOf(d) {
  const sk = d.skills ?? {}
  const sorted = Object.entries(sk).sort((a, b) => b[1] - a[1])
  const [topSkill, topVal] = sorted[0] ?? ['mining', 2]
  const tier = topVal >= 8 ? 'Grandmaster' : topVal >= 5.5 ? 'Master' : topVal >= 3.5 ? 'Journeyman' : 'Apprentice'
  const titles = {
    mining: 'Deep Delver',
    smithing: 'Runesmith',
    masonry: 'Gemwright',
    cooking: 'Brewmaster',
    building: 'Artificer',
    fighting: 'Shieldbearer',
    farming: 'Grotto Keeper',
    hauling: 'Caravan Porter',
  }
  return { skill: topSkill, level: round(topVal), tier, title: `${tier} ${titles[topSkill] ?? 'Artisan'}` }
}
export function nearTavern(s, x, y, radius = 6) {
  const r2 = radius * radius
  for (const st of s.stations) {
    if (st.built && st.kind === 'tavern') {
      const dx = st.x - x, dy = st.y - y
      if (dx * dx + dy * dy <= r2) return true
    }
  }
  return false
}
export function hasRunegear(s) {
  return s.items.some((it) => it.kind === 'runegear')
}

// --- visiting merchant caravans -------------------------------------------------------------------------
const CARAVANS = [
  {
    name: 'Orin Brasscart',
    title: 'Deep-Road Timber & Ore Peddler',
    greeting: 'Fresh timber from the high pines and uncut stones from the deep roads! What will Emberdeep barter?',
    wares: ['wood', 'gem', 'ore', 'meal', 'habit scroll'],
    offers: [
      { id: 'o1', label: 'Timber Bundle', give: { block: 2 }, receive: { wood: 6 }, desc: '2 stone blocks → 6 wood' },
      { id: 'o2', label: 'Uncut Gems', give: { ingot: 1 }, receive: { gem: 2 }, desc: '1 ingot → 2 gems' },
      { id: 'o3', label: 'Tavern Supplies', give: { stone: 3 }, receive: { mushroom: 5 }, desc: '3 stone → 5 mushrooms' },
      { id: 'o4', label: 'Artisan Habit Scroll', give: { mushroom: 4 }, receive: {}, scroll: 'Prioritize forging ingots, cutting jewels, and enchanting runic gear whenever stations are free.', desc: '4 mushrooms → Guild Habit Scroll' },
    ],
  },
  {
    name: 'Vela Deepstrider',
    title: 'Crystal Caravan Quartermaster',
    greeting: 'Fine gems, deep-forged iron, and rare relics strapped to my pack-mule. Strike a deal before dusk!',
    wares: ['gem', 'ingot', 'relic', 'wood', 'ale', 'habit scroll'],
    offers: [
      { id: 'o1', label: 'Smelter Crate', give: { block: 3 }, receive: { ore: 4, wood: 3 }, desc: '3 blocks → 4 ore + 3 wood' },
      { id: 'o2', label: 'Crystal Pouch', give: { ale: 3 }, receive: { gem: 2 }, desc: '3 mushroom ale → 2 gems' },
      { id: 'o3', label: 'Relic of the Deep Roads', give: { ingot: 2, ale: 2 }, receive: { relic: 1 }, desc: '2 ingots + 2 ale → 1 Ancient Relic (+60 wealth)' },
      { id: 'o4', label: 'Warden Habit Scroll', give: { ingot: 1 }, receive: {}, scroll: 'Rally the hold when threats appear and keep runic ballistas loaded with bolts.', desc: '1 ingot → Warden Habit Scroll' },
    ],
  },
  {
    name: 'Krag Ambermule',
    title: 'Relic & Runecraft Broker',
    greeting: 'Last caravan through the ridge! Bring me ingots, jewels, or ale and claim masterwork treasures.',
    wares: ['relic', 'runegear', 'gem', 'wood', 'habit scroll'],
    offers: [
      { id: 'o1', label: 'Runic Relic Exchange', give: { jewel: 1, ale: 2 }, receive: { relic: 1 }, desc: '1 jewel + 2 ale → 1 Ancient Relic (+60 wealth)' },
      { id: 'o2', label: 'Enchanter Kit', give: { block: 3, mushroom: 3 }, receive: { gem: 3, wood: 4 }, desc: '3 blocks + 3 mushrooms → 3 gems + 4 wood' },
      { id: 'o3', label: 'Masterwork Runic Gear', give: { ingot: 2, gem: 2 }, receive: { runegear: 1 }, desc: '2 ingots + 2 gems → 1 Runic Gear (+55 wealth & buffs)' },
      { id: 'o4', label: 'Brewmaster Scroll', give: { ore: 3 }, receive: {}, scroll: 'Keep mushroom ale brewed at the tavern and share cheer before digging deep.', desc: '3 ore → Brewmaster Habit Scroll' },
    ],
  },
]

export function spawnMerchant(s, day = dayOf(s.t)) {
  const idxPick = Math.max(0, MERCHANT_DAYS.indexOf(day)) % CARAVANS.length
  const tmpl = CARAVANS[idxPick >= 0 ? idxPick : (day + s.seed) % CARAVANS.length]
  const m = {
    active: true,
    id: 'm' + ++s.serial,
    day,
    name: tmpl.name,
    title: tmpl.title,
    greeting: tmpl.greeting,
    wares: [...tmpl.wares],
    offers: tmpl.offers.map((o) => ({ ...o, give: { ...o.give }, receive: { ...o.receive } })),
    x: 28,
    y: SURFACE + 2,
    arrivedAt: s.t,
    departAt: s.t + 15 * HOUR,
    history: [],
  }
  s.merchant = m
  s.merchantDays = [...new Set([...(s.merchantDays ?? []), day])]
  sound(s, 'barter', m)
  addPopup(s, `Caravan: ${m.name}!`, m.x, m.y, 'wealth')
  chronicle(s, `${m.name} (${m.title}) arrived at the surface entrance with a loaded pack-mule!`, 'merchant')
  return m
}

export function dismissMerchant(s) {
  if (!s.merchant?.active) return false
  const name = s.merchant.name
  s.merchant.active = false
  chronicle(s, `${name}'s caravan packed up and departed down the mountain trail.`, 'merchant')
  return true
}

const VALID_RESOURCES = new Set(Object.keys(VALUE))

/** Exactly validate and commit a barter deal against the hold's stockpile. */
export function executeBarter(s, deal) {
  if (!s.merchant?.active) return { ok: false, error: 'No merchant caravan is visiting right now.' }
  if (!deal || typeof deal !== 'object') return { ok: false, error: 'Invalid barter deal.' }
  const reply = String(deal.reply ?? '').trim().slice(0, 220) || 'A fair bargain!'
  if (!deal.accepted) {
    s.merchant.history = [...(s.merchant.history ?? []), { t: s.t, accepted: false, reply }].slice(-8)
    return { ok: true, accepted: false, reply, give: {}, receive: {}, scroll: '' }
  }
  const stock = stockOf(s)
  const cleanGive = {}
  const cleanReceive = {}
  for (const [k, raw] of Object.entries(deal.give ?? {})) {
    const qty = Math.floor(Number(raw))
    if (!VALID_RESOURCES.has(k) || !Number.isFinite(qty) || qty <= 0) continue
    cleanGive[k] = qty
  }
  for (const [k, raw] of Object.entries(deal.receive ?? {})) {
    const qty = Math.floor(Number(raw))
    if (!VALID_RESOURCES.has(k) || !Number.isFinite(qty) || qty <= 0) continue
    const cap = k === 'relic' || k === 'runegear' ? 1 : 12
    cleanReceive[k] = Math.min(cap, qty)
  }
  const scroll = String(deal.scroll ?? '').trim().slice(0, 180)
  if (!Object.keys(cleanGive).length || (!Object.keys(cleanReceive).length && !scroll)) {
    return { ok: true, accepted: false, reply: reply || 'Name what you give and what you want in return.', give: {}, receive: {}, scroll: '' }
  }
  for (const [k, n] of Object.entries(cleanGive)) {
    if ((stock[k] ?? 0) < n) {
      return { ok: false, accepted: false, error: `The stockpile only holds ${stock[k] ?? 0} ${k} (needs ${n}).`, reply: `You don't have ${n} ${k} in your stockpile!` }
    }
  }
  for (const [k, n] of Object.entries(cleanGive)) take(s, k, n)
  let dropIdx = 0
  for (const [k, n] of Object.entries(cleanReceive)) {
    for (let c = 0; c < n; c++) {
      const px = s.stockpile.x0 + (dropIdx % (s.stockpile.x1 - s.stockpile.x0 + 1))
      const py = s.stockpile.y0 + (Math.floor(dropIdx / (s.stockpile.x1 - s.stockpile.x0 + 1)) % (s.stockpile.y1 - s.stockpile.y0 + 1))
      const created = item(s, k, px, py)
      if (k === 'relic') created.secured = true
      dropIdx++
    }
  }
  if (scroll) {
    ;(s.scrolls ??= []).push({ id: 'sc' + ++s.serial, text: scroll, from: s.merchant.name, t: s.t })
    s.orders = [...s.orders, { text: scroll, t: s.t }].slice(-4)
  }
  sound(s, 'barter', s.merchant)
  const gaveTxt = Object.entries(cleanGive).map(([k, n]) => `${n} ${k}`).join(', ')
  const gotParts = Object.entries(cleanReceive).map(([k, n]) => `${n} ${k}`)
  if (scroll) gotParts.push('a Habit Scroll')
  const gotTxt = gotParts.join(', ')
  addPopup(s, `Traded: +${gotTxt}`, s.merchant.x, s.merchant.y, 'wealth')
  chronicle(s, `Bartered with ${s.merchant.name}: gave ${gaveTxt} for ${gotTxt}.`, 'merchant')
  s.merchant.history = [...(s.merchant.history ?? []), { t: s.t, accepted: true, reply, give: cleanGive, receive: cleanReceive, scroll }].slice(-8)
  return { ok: true, accepted: true, reply, give: cleanGive, receive: cleanReceive, scroll }
}

// --- emergent underground dilemmas ----------------------------------------------------------------------
export function setDilemma(s, dilemma) {
  if (!dilemma || !dilemma.title || !Array.isArray(dilemma.options) || dilemma.options.length < 2) return null
  const clean = {
    id: 'dil' + ++s.serial,
    day: dayOf(s.t),
    t: s.t,
    title: String(dilemma.title).slice(0, 80),
    kicker: String(dilemma.kicker || 'Underground Omen').slice(0, 32),
    description: String(dilemma.description || '').slice(0, 500),
    options: dilemma.options.slice(0, 3).map((o, i) => ({
      index: i,
      label: String(o.label || `Option ${i + 1}`).slice(0, 64),
      hint: String(o.hint || '').slice(0, 180),
      outcome: String(o.outcome || o.hint || 'The hold endures.').slice(0, 220),
      effect: {
        stock: o.effect?.stock && typeof o.effect.stock === 'object' ? o.effect.stock : {},
        moodDelta: Math.max(-3, Math.min(3, Number(o.effect?.moodDelta) || 0)),
        bondDelta: Math.max(-3, Math.min(3, Number(o.effect?.bondDelta) || 0)),
        special: ['none', 'new_dwarf', 'spawn_threat', 'reveal_vein', 'heal_all', 'grant_scroll'].includes(o.effect?.special) ? o.effect.special : 'none',
        detail: String(o.effect?.detail || '').slice(0, 180),
      },
    })),
  }
  s.dilemma = clean
  s.dilemmaDue = null
  s.dilemmaDays = [...new Set([...(s.dilemmaDays ?? []), clean.day])]
  sound(s, 'dilemma', { x: s.hall[0], y: s.hall[1] })
  chronicle(s, `Dilemma: ${clean.title} — awaiting the overseer's counsel.`, 'dilemma')
  return clean
}

/** Commit the overseer's chosen dilemma option with exact, bounded world effects. */
export function resolveDilemma(s, optionIndex) {
  const dil = s.dilemma
  if (!dil) return { ok: false, error: 'No active dilemma to resolve.' }
  const opt = dil.options[Number(optionIndex)]
  if (!opt) return { ok: false, error: 'Invalid dilemma option.' }
  const eff = opt.effect ?? {}
  const changes = []
  const stock = stockOf(s)
  let dropIdx = 0
  for (const [k, raw] of Object.entries(eff.stock ?? {})) {
    const delta = Math.round(Number(raw))
    if (!VALID_RESOURCES.has(k) || !Number.isFinite(delta) || delta === 0) continue
    if (delta < 0) {
      const spend = Math.min(stock[k] ?? 0, Math.abs(delta))
      if (spend > 0) {
        take(s, k, spend)
        changes.push(`-${spend} ${k}`)
      }
    } else {
      const grant = Math.min(k === 'relic' || k === 'runegear' ? 1 : 8, delta)
      for (let c = 0; c < grant; c++) {
        const px = s.stockpile.x0 + (dropIdx % (s.stockpile.x1 - s.stockpile.x0 + 1))
        const py = s.stockpile.y0 + (Math.floor(dropIdx / (s.stockpile.x1 - s.stockpile.x0 + 1)) % (s.stockpile.y1 - s.stockpile.y0 + 1))
        const it = item(s, k, px, py)
        if (k === 'relic') it.secured = true
        dropIdx++
      }
      changes.push(`+${grant} ${k}`)
    }
  }
  const living = s.dwarves.filter((d) => !d.dead)
  if (eff.moodDelta) {
    for (const d of living) d.mood = Math.max(0, Math.min(10, round(d.mood + eff.moodDelta)))
    changes.push(`${eff.moodDelta > 0 ? '+' : ''}${eff.moodDelta} mood`)
  }
  if (eff.bondDelta && living.length >= 2) {
    for (let i = 0; i < living.length; i++) {
      for (let j = i + 1; j < living.length; j++) {
        adjustBond(s, living[i], living[j], eff.bondDelta, dil.title)
      }
    }
    changes.push(`${eff.bondDelta > 0 ? '+' : ''}${eff.bondDelta} clan bonds`)
  }
  if (eff.special === 'new_dwarf') {
    const newcomer = newDwarf(s, { trait: eff.detail || 'an exiled master smith seeking refuge under the mountain', at: [28, SURFACE + 1] })
    s.dwarves.push(newcomer)
    s.arrivals = [...(s.arrivals ?? []), newcomer.id]
    chronicle(s, `${newcomer.name}, ${newcomer.trait}, joins the hold!`, 'arrival')
    changes.push(`New dwarf: ${newcomer.name}`)
  } else if (eff.special === 'spawn_threat') {
    const kind = dayOf(s.t) >= 4 ? 'stalker' : 'crawler'
    const c = spawnEnemy(s, kind, 28, 5)
    sound(s, 'horn', c)
    changes.push(`A ${ENEMIES[kind].name} stirred in the north!`)
  } else if (eff.special === 'reveal_vein') {
    const vx = 20 + Math.floor(random(s) * 16)
    const vy = 10 + Math.floor(random(s) * 10)
    for (const [dx, dy, kind] of [[0, 0, 'gem'], [1, 0, 'gem'], [-1, 0, 'iron'], [0, 1, 'iron']]) {
      const ti = idx(vx + dx, vy + dy)
      if (inside(vx + dx, vy + dy) && s.tiles[ti] === 'rock') s.tiles[ti] = kind
    }
    revealRadius(s, vx, vy, 3)
    addPopup(s, 'Hidden Vein Exposed!', vx, vy, 'find')
    changes.push('Exposed a hidden crystal & iron vein')
  } else if (eff.special === 'heal_all') {
    for (const d of living) d.health = Math.min(10, round(d.health + 4))
    changes.push('All dwarves restored +4 health')
  } else if (eff.special === 'grant_scroll' && eff.detail) {
    ;(s.scrolls ??= []).push({ id: 'sc' + ++s.serial, text: eff.detail, from: dil.title, t: s.t })
    s.orders = [...s.orders, { text: eff.detail, t: s.t }].slice(-4)
    changes.push('Granted a Guild Habit Scroll')
  }
  s.pastDilemmas = [...(s.pastDilemmas ?? []), dil.title].slice(-12)
  s.dilemma = null
  const summary = changes.length ? `${opt.outcome} (${changes.join(', ')})` : opt.outcome
  chronicle(s, `${dil.title}: ${summary}`, 'dilemma')
  addPopup(s, dil.title, s.hall[0], s.hall[1], 'wealth')
  sound(s, 'dilemma', { x: s.hall[0], y: s.hall[1] })
  return { ok: true, title: dil.title, label: opt.label, outcome: opt.outcome, changes, summary }
}

function revealRadius(s, cx, cy, radius) {
  let changed = false
  for (let dy = -radius; dy <= radius; dy++)
    for (let dx = -radius; dx <= radius; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue
      const nx = cx + dx, ny = cy + dy
      if (!inside(nx, ny)) continue
      const i = idx(nx, ny)
      if (!s.seen[i]) ((s.seen[i] = 1), (changed = true))
    }
  if (changed) s.version++
}

export function nearBrazier(s, x, y, radius = 6.5) {
  const r2 = radius * radius
  for (const st of s.stations) {
    if (st.built && st.kind === 'brazier') {
      const dx = st.x - x, dy = st.y - y
      if (dx * dx + dy * dy <= r2) return true
    }
  }
  return false
}

// Reveal around a newly opened tile; a breached natural cavern is revealed whole.
export function reveal(s, x, y, flood = true) {
  const queue = [[x, y]]
  const seen = new Set()
  for (let q = 0; q < queue.length && q < 2000; q++) {
    const [cx, cy] = queue[q]
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) {
        const nx = cx + dx,
          ny = cy + dy
        if (!inside(nx, ny)) continue
        const i = idx(nx, ny)
        if (!s.seen[i]) s.version++
        s.seen[i] = 1
        if (flood && !seen.has(i) && ['floor', 'moss', 'water', 'magma', 'crack'].includes(s.tiles[i]) && !(nx === cx && ny === cy)) {
          seen.add(i)
          queue.push([nx, ny])
        }
      }
  }
}

// --- paths ----------------------------------------------------------------------------------------------
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
/** Shortest path distances over walkable tiles from (x, y), moving in eight directions without cutting corners.
 * Flooded tiles cost 3 instead of 1, rewarding flow-field routing around flooded corridors. */
export function field(s, x, y) {
  const dist = new Int16Array(W * H).fill(-1)
  const prev = new Int32Array(W * H).fill(-1)
  const start = idx(x, y)
  dist[start] = 0
  const flood = s.flood
  const hasFlood = flood && Object.keys(flood).length > 0
  if (!hasFlood) {
    const queue = [start]
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q],
        cx = i % W,
        cy = (i / W) | 0
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx,
          ny = cy + dy
        if (!inside(nx, ny)) continue
        const n = idx(nx, ny)
        if (dist[n] >= 0 || !walkable(s, n)) continue
        if (dx && dy && (!walkable(s, idx(cx + dx, cy)) || !walkable(s, idx(cx, cy + dy)))) continue
        dist[n] = dist[i] + 1
        prev[n] = i
        queue.push(n)
      }
    }
    return { dist, prev }
  }
  // Dial's bucketed Dijkstra for weighted flood costs (dry = 1, flooded = 3)
  const buckets = [[start]]
  for (let d = 0; d < buckets.length; d++) {
    const bucket = buckets[d]
    if (!bucket) continue
    for (let q = 0; q < bucket.length; q++) {
      const i = bucket[q]
      if (dist[i] !== d) continue
      const cx = i % W,
        cy = (i / W) | 0
      for (const [dx, dy] of DIRS) {
        const nx = cx + dx,
          ny = cy + dy
        if (!inside(nx, ny)) continue
        const n = idx(nx, ny)
        if (!walkable(s, n)) continue
        if (dx && dy && (!walkable(s, idx(cx + dx, cy)) || !walkable(s, idx(cx, cy + dy)))) continue
        const nd = d + (flood[n] ? 3 : 1)
        if (dist[n] < 0 || nd < dist[n]) {
          dist[n] = nd
          prev[n] = i
          ;(buckets[nd] ??= []).push(n)
        }
      }
    }
  }
  return { dist, prev }
}
function pathTo(f, goal) {
  const path = []
  for (let i = goal; i >= 0 && f.dist[i] > 0; i = f.prev[i]) path.push(i)
  return path.reverse()
}
/** The nearest walkable tile from which `i` can be worked (itself if walkable, else a side neighbour). */
function stand(s, f, i) {
  if (walkable(s, i) && f.dist[i] >= 0) return i
  let best = -1
  const x = i % W,
    y = (i / W) | 0
  for (const [dx, dy] of DIRS.slice(0, 4)) {
    if (!inside(x + dx, y + dy)) continue
    const n = idx(x + dx, y + dy)
    if (f.dist[n] >= 0 && (best < 0 || f.dist[n] < f.dist[best])) best = n
  }
  return best
}
function pileTile(s, f) {
  let best = -1
  for (let y = s.stockpile.y0; y <= s.stockpile.y1; y++)
    for (let x = s.stockpile.x0; x <= s.stockpile.x1; x++) {
      const i = idx(x, y)
      if (f.dist[i] >= 0 && (best < 0 || f.dist[i] < f.dist[best])) best = i
    }
  return best
}

// --- what a dwarf sees ----------------------------------------------------------------------------------
export function stockOf(s) {
  const stock = Object.fromEntries(Object.keys(VALUE).map((k) => [k, 0]))
  for (const it of s.items) if (!it.holder && !it.reserved && inPile(s, it.x, it.y)) stock[it.kind]++
  return stock
}
export function wealth(s) {
  let w = 0
  for (const it of s.items) {
    if (it.kind === 'relic') {
      if (it.secured || (!it.holder && inPile(s, it.x, it.y))) w += VALUE.relic
    } else {
      w += VALUE[it.kind] ?? 0
    }
  }
  for (const st of s.stations) if (st.built) w += STATION_VALUE[st.kind] ?? 0
  return w
}
const claimed = (s, key, d) => s.claims[key] && s.claims[key] !== d.id
const spot = (id, i, dist) => ({ id, x: i % W, y: (i / W) | 0, distance: dist })
const canMake = (stock, kind, st = null) =>
  Object.entries(RECIPES)
    .filter(([, r]) => {
      if (r.station !== kind) return false
      if (r.loadAmmo && (st?.ammo ?? 0) >= 6) return false
      return Object.entries(r.inputs).every(([k, n]) => (stock[k] ?? 0) >= n)
    })
    .map(([name]) => name)

/** The observation a routine receives. `f` is the dwarf's distance field. */
export function observe(s, d, f = field(s, d.x, d.y)) {
  const stock = stockOf(s)
  const reach = (i) => {
    const at = stand(s, f, i)
    return at < 0 ? -1 : f.dist[at] + (at === i ? 0 : 1)
  }
  const near = (list) => list.filter((x) => x.distance >= 0).sort((a, b) => a.distance - b.distance || a.id.localeCompare(b.id)).slice(0, 12)
  const digs = [],
    mushrooms = [],
    trees = []
  for (let i = 0; i < W * H; i++) {
    if (s.marks[i] && DIGGABLE.has(s.tiles[i]) && !claimed(s, 't' + i, d)) digs.push(spot('t' + i, i, reach(i)))
    if (s.ripe[i] && s.tiles[i] === 'moss' && !claimed(s, 't' + i, d)) mushrooms.push(spot('t' + i, i, reach(i)))
    if (s.tiles[i] === 'tree' && !claimed(s, 't' + i, d)) trees.push(spot('t' + i, i, reach(i)))
  }
  const loose = s.items
    .filter((it) => !it.holder && !it.reserved && !inPile(s, it.x, it.y) && !claimed(s, it.id, d))
    .map((it) => ({ ...spot(it.id, idx(it.x, it.y), reach(idx(it.x, it.y))), kind: it.kind }))
  const sites = s.stations
    .filter((st) => !st.built && !claimed(s, st.id, d))
    .map((st) => ({
      ...spot(st.id, idx(st.x, st.y), reach(idx(st.x, st.y))),
      kind: st.kind,
      ready: st.supplied || Object.entries(NEEDS[st.kind]).every(([k, n]) => stock[k] >= n),
    }))
  const stations = s.stations
    .filter((st) => st.built && st.kind !== 'bed' && st.kind !== 'brazier' && st.kind !== 'pillar' && !claimed(s, st.id, d))
    .map((st) => ({
      ...spot(st.id, idx(st.x, st.y), reach(idx(st.x, st.y))),
      kind: st.kind,
      canMake: canMake(stock, st.kind, st),
      ...(st.kind === 'ballista' ? { ammo: st.ammo ?? 0 } : {}),
    }))
  const beds = s.stations.filter((st) => st.built && st.kind === 'bed' && !claimed(s, st.id, d)).map((st) => spot(st.id, idx(st.x, st.y), reach(idx(st.x, st.y))))
  const threats = s.crawlers.map((c) => ({ ...spot(c.id, idx(c.x, c.y), reach(idx(c.x, c.y))), health: round(c.health), kind: c.kind ?? 'crawler' }))
  const others = s.dwarves
    .filter((o) => o !== d && !o.dead)
    .map((o) => ({ name: o.name, x: o.x, y: o.y, distance: f.dist[idx(o.x, o.y)], doing: o.pondering ? 'ponder' : o.job?.do ?? 'idle', hunger: round(o.hunger), health: round(o.health) }))
  const orders = [...s.orders, ...d.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
  const signals = (s.signals ?? [])
    .filter((sig) => s.t - sig.t <= 120)
    .slice(-6)
    .map((sig) => ({
      from: sig.from,
      msg: sig.msg,
      x: sig.x,
      y: sig.y,
      distance: f.dist[idx(sig.x, sig.y)] >= 0 ? f.dist[idx(sig.x, sig.y)] : Math.abs(sig.x - d.x) + Math.abs(sig.y - d.y),
      age: s.t - sig.t,
    }))
  const bonds = bondsOf(s, d).map(({ with: w, score, status, lastReason }) => ({
    with: w,
    score,
    status,
    ...(lastReason ? { lastReason } : {}),
  }))
  const merchant = s.merchant?.active
    ? {
        name: s.merchant.name,
        x: s.merchant.x,
        y: s.merchant.y,
        distance: reach(idx(s.merchant.x, s.merchant.y)),
        wares: [...(s.merchant.wares ?? [])],
      }
    : null
  const dilemma = s.dilemma
    ? { title: s.dilemma.title, kicker: s.dilemma.kicker, options: s.dilemma.options.map((o) => o.label) }
    : null
  return {
    now: s.t, day: dayOf(s.t), hour: hourOf(s.t), night: isNight(s.t),
    name: d.name, trait: d.trait, x: d.x, y: d.y, hunger: round(d.hunger), rest: round(d.rest), mood: round(d.mood), health: round(d.health), carrying: d.carrying?.kind ?? null, skills: Object.fromEntries(Object.entries(d.skills).map(([k, v]) => [k, round(v)])),
    state: d.state, others, bonds, stock, priorities: s.plan.priorities, orders,
    digs: near(digs), loose: near(loose), mushrooms: near(mushrooms), trees: near(trees), sites: near(sites),
    stations: near(stations), beds: near(beds), threats: near(threats), heard: d.heard.map((h) => h.text).slice(-5), signals,
    merchant, dilemma,
  }
}
const round = (n) => Math.round(n * 10) / 10

// --- committing a job -----------------------------------------------------------------------------------
/**
 * Check a job a routine returned against the world and, when `commit`, claim what it needs and start it.
 * Returns null when it is valid (and committed), or one sentence saying why it cannot be done.
 */
export function assign(s, d, job, { commit = true, f = field(s, d.x, d.y) } = {}) {
  if (!job || typeof job !== 'object' || typeof job.do !== 'string') return 'Return a job made by one of the ctx job methods, such as ctx.dig(ctx.digs[0]) or ctx.idle().'
  if (!VERBS.includes(job.do)) return `"${job.do}" is not a job. Use one of ${VERBS.join(', ')}.`
  const tileOf = (id) => (typeof id === 'string' && /^t\d+$/.test(id) ? Number(id.slice(1)) : -1)
  const go = (goal, extra = {}) => {
    if (goal < 0 || f.dist[goal] < 0) return 'That place cannot be reached from here.'
    if (commit) start(s, d, { ...job, ...extra, path: pathTo(f, goal) })
    return null
  }
  const claim = (key) => commit && (s.claims[key] = d.id)
  const collide = (key, msg) => {
    if (commit) {
      d.report.collisions = (d.report.collisions ?? 0) + 1
      const holder = s.dwarves.find((o) => o.id === s.claims[key])
      if (holder) adjustBond(s, d, holder, -0.8, 'clashed over a claim')
    }
    return msg
  }
  const stock = stockOf(s)
  switch (job.do) {
    case 'dig':
    case 'harvest':
    case 'chop': {
      const i = tileOf(job.id)
      if (i < 0) return `Pass a spot from ctx.${job.do === 'dig' ? 'digs' : job.do === 'harvest' ? 'mushrooms' : 'trees'} to ctx.${job.do}.`
      if (claimed(s, job.id, d)) return collide(job.id, 'Someone else is already working there.')
      if (job.do === 'dig' && !(s.marks[i] && DIGGABLE.has(s.tiles[i]))) return 'That rock is not marked for digging.'
      if (job.do === 'harvest' && !(s.tiles[i] === 'moss' && s.ripe[i])) return 'No ripe mushroom grows there.'
      if (job.do === 'chop' && s.tiles[i] !== 'tree') return 'No tree stands there.'
      const at = stand(s, f, i)
      if (at < 0) return 'That place cannot be reached from here.'
      claim(job.id)
      return go(at, { tile: i })
    }
    case 'haul': {
      const it = s.items.find((x) => x.id === job.id)
      if (!it || it.holder || it.reserved) return 'Pass an item from ctx.loose to ctx.haul.'
      if (inPile(s, it.x, it.y)) return 'That item is already in the stockpile.'
      if (claimed(s, it.id, d)) return collide(it.id, 'Someone else is already hauling it.')
      if (pileTile(s, field(s, it.x, it.y)) < 0) return 'The stockpile cannot be reached from that item.'
      claim(it.id)
      return go(idx(it.x, it.y), { leg: 'fetch' })
    }
    case 'build': {
      const st = s.stations.find((x) => x.id === job.id && !x.built)
      if (!st) return 'Pass a site from ctx.sites to ctx.build.'
      if (claimed(s, st.id, d)) return collide(st.id, 'Someone else is already building it.')
      if (!st.supplied && !Object.entries(NEEDS[st.kind]).every(([k, n]) => stock[k] >= n))
        return `The stockpile lacks the materials for a ${st.kind}: ${Object.entries(NEEDS[st.kind]).map(([k, n]) => n + ' ' + k).join(' and ')}.`
      const at = stand(s, f, idx(st.x, st.y))
      if (at < 0) return 'That site cannot be reached from here.'
      if (commit) {
        if (!st.supplied) for (const [k, n] of Object.entries(NEEDS[st.kind])) take(s, k, n)
        st.supplied = true
      }
      claim(st.id)
      return go(at)
    }
    case 'craft': {
      const st = s.stations.find((x) => x.id === job.id && x.built && x.kind !== 'bed' && x.kind !== 'brazier' && x.kind !== 'pillar')
      if (!st) return 'Pass a station from ctx.stations to ctx.craft.'
      if (claimed(s, st.id, d)) return collide(st.id, 'Someone else is using that station.')
      const options = canMake(stock, st.kind, st)
      const recipe = job.recipe ?? options[0]
      if (!RECIPES[recipe] || RECIPES[recipe].station !== st.kind)
        return `A ${st.kind} makes ${Object.entries(RECIPES).filter(([, r]) => r.station === st.kind).map(([k]) => k).join(' or ')}.`
      if (!options.includes(recipe)) {
        if (RECIPES[recipe].loadAmmo && (st.ammo ?? 0) >= 6) return 'That ballista is already loaded with bolts.'
        return `The stockpile lacks the inputs for ${recipe}: ${Object.entries(RECIPES[recipe].inputs).map(([k, n]) => n + ' ' + k).join(' and ')}.`
      }
      const at = stand(s, f, idx(st.x, st.y))
      if (at < 0) return 'That station cannot be reached from here.'
      if (commit) for (const [k, n] of Object.entries(RECIPES[recipe].inputs)) take(s, k, n)
      claim(st.id)
      return go(at, { recipe })
    }
    case 'eat': {
      const kind = (d.mood < 6.5 && stock.ale) ? 'ale' : stock.meal ? 'meal' : stock.ale ? 'ale' : stock.mushroom ? 'mushroom' : null
      if (!kind) return 'There is no meal, ale or mushroom in the stockpile.'
      const food = s.items.find((it) => it.kind === kind && !it.holder && !it.reserved && inPile(s, it.x, it.y))
      if (f.dist[idx(food.x, food.y)] < 0) return 'The stockpile cannot be reached from here.'
      if (commit) food.reserved = d.id
      return go(idx(food.x, food.y), { food: food.id })
    }
    case 'sleep': {
      if (job.id) {
        const bed = s.stations.find((x) => x.id === job.id && x.built && x.kind === 'bed')
        if (!bed) return 'Pass a bed from ctx.beds, or call ctx.sleep() to sleep on the floor.'
        if (claimed(s, bed.id, d)) return collide(bed.id, 'Someone else sleeps in that bed.')
        claim(bed.id)
        return go(idx(bed.x, bed.y), { bed: bed.id })
      }
      return go(idx(d.x, d.y))
    }
    case 'fight': {
      const c = s.crawlers.find((x) => x.id === job.id)
      if (!c) return 'Pass a crawler from ctx.threats to ctx.fight.'
      if (f.dist[idx(c.x, c.y)] < 0) return 'That crawler cannot be reached from here.'
      if (commit) {
        // Answering a recent rally call strengthens bonds with the rallier.
        const recent = (s.signals ?? []).find((sig) => s.t - sig.t <= 45 && sig.dwarfId && sig.dwarfId !== d.id)
        if (recent) {
          const rallier = s.dwarves.find((o) => o.id === recent.dwarfId)
          if (rallier) adjustBond(s, d, rallier, 1.3, 'answered the rally')
        }
      }
      return go(idx(c.x, c.y), { target: c.id })
    }
    case 'flee':
      return go(idx(...s.hall))
    case 'wander': {
      const options = []
      for (let i = 0; i < W * H; i++) if (f.dist[i] > 0 && f.dist[i] <= 6) options.push(i)
      if (!options.length) return go(idx(d.x, d.y), { do: 'idle', ticks: 8 })
      return go(options[Math.floor(hash(s.t + d.x * 31 + d.y) * options.length)])
    }
    case 'idle':
      return go(idx(d.x, d.y), { ticks: Math.max(1, Math.min(60, Math.round(Number(job.ticks) || 8))) })
  }
}
function take(s, kind, n) {
  for (let k = 0; k < n; k++) {
    const i = s.items.findIndex((it) => it.kind === kind && !it.holder && !it.reserved && inPile(s, it.x, it.y))
    if (i >= 0) s.items.splice(i, 1)
  }
}
function start(s, d, job) {
  d.job = { ...job, work: 0, beat: 0, began: s.t }
  if (job.say) speak(s, d, job.say)
}
export function speak(s, d, text) {
  const line = String(text).replace(/\s+/g, ' ').trim().slice(0, 80)
  if (!line) return
  d.said = { text: line, t: s.t }
  for (const o of s.dwarves)
    if (o !== d && !o.dead && Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 8) {
      o.heard.push({ text: d.name.split(' ')[0] + ': ' + line, t: s.t })
      if (o.heard.length > 8) o.heard.shift()
    }
}
// A job ends: claims and reservations go, anything carried is set down, and the dwarf's program learns how it ended.
function release(s, d, reason = null) {
  if (d.job) d.ended = reason ? { ok: false, reason } : { ok: true }
  for (const [k, v] of Object.entries(s.claims)) if (v === d.id) delete s.claims[k]
  for (const it of s.items) if (it.reserved === d.id) it.reserved = null
  if (d.carrying) {
    d.carrying.holder = null
    d.carrying.x = d.x
    d.carrying.y = d.y
    d.carrying = null
  }
  d.job = null
}
export function cancel(s, d, reason = 'The job was called off.') {
  release(s, d, reason)
}
function finish(s, d, verb) {
  d.report.done[verb] = (d.report.done[verb] ?? 0) + 1
  const skill = SKILL_OF[verb]
  if (skill) d.skills[skill] = Math.min(10, d.skills[skill] + 0.15)
  release(s, d)
}
const speed = (s, d, skill) => {
  const allyBoost = s.dwarves.some((o) => o !== d && !o.dead && Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 5 && getBond(s, d.id, o.id) >= 2) ? 1.1 : 1
  const aleBoost = d.aleUntil && s.t < d.aleUntil ? 1.2 : 1
  const runeBoost = skill === 'mining' && hasRunegear(s) ? 1.18 : 1
  return (
    (1 + (d.skills[skill] ?? 2) / 8) *
    (d.mood < 3 ? 0.7 : 1) *
    (d.hunger >= 10 ? 0.6 : 1) *
    (nearBrazier(s, d.x, d.y) ? 1.25 : 1) *
    allyBoost *
    aleBoost *
    runeBoost
  )
}

function slayEnemy(s, c, killerName) {
  s.crawlers = s.crawlers.filter((x) => x !== c)
  const spec = ENEMIES[c.kind] ?? ENEMIES.crawler
  chronicle(s, `${killerName} slew a ${spec.name}.`, 'fight')
  if (c.kind === 'stalker') {
    item(s, 'gem', c.x, c.y)
    addPopup(s, '+Gem!', c.x, c.y, 'wealth')
  } else if (c.kind === 'skitterer') {
    if (hash(s.t + c.x) < 0.25) item(s, 'mushroom', c.x, c.y)
  } else if (hash(s.t) < 0.3) {
    item(s, 'gem', c.x, c.y)
    addPopup(s, '+Gem', c.x, c.y, 'wealth')
  }
}

// --- advancing ------------------------------------------------------------------------------------------
function advanceJob(s, d) {
  const job = d.job
  if (job.path.length) {
    const nextTile = job.path[0]
    const stepTicks = s.flood?.[nextTile] ? STEP * 2 : STEP
    job.step = (job.step ?? 0) + 1
    if (job.step < stepTicks) return
    job.step = 0
    const next = job.path[0]
    if (!walkable(s, next)) {
      d.report.rejected.push('The way was blocked.')
      return release(s, d, 'The way was blocked.')
    }
    job.path.shift()
    d.fx = d.x
    d.fy = d.y
    d.x = next % W
    d.y = (next / W) | 0
    if (d.carrying) ((d.carrying.x = d.x), (d.carrying.y = d.y))
    return
  }
  switch (job.do) {
    case 'dig': {
      job.maxWork = DIG_WORK[s.tiles[job.tile]] ?? 10
      job.work += speed(s, d, 'mining')
      if (++job.beat % 3 === 0) sound(s, 'pick', d)
      if (job.work < job.maxWork) return
      const kind = s.tiles[job.tile]
      const x = job.tile % W,
        y = (job.tile / W) | 0
      s.tiles[job.tile] = 'floor'
      s.marks[job.tile] = 0
      s.version++
      if (kind === 'rock' && hash(job.tile + s.seed) < 0.5) item(s, 'stone', x, y)
      if (kind === 'copper') item(s, 'ore', x, y)
      if (kind === 'iron') (item(s, 'ore', x, y), item(s, 'ore', x, y))
      if (kind === 'gem') {
        item(s, 'gem', x, y)
        chronicle(s, `${d.name} struck a gem.`, 'find')
        addPopup(s, '+Gem', x, y, 'find')
      }
      if (kind === 'relic') {
        item(s, 'relic', x, y)
        chronicle(s, `${d.name} unearthed an Ancient Relic! Haul it to the Great Hall for +60 wealth.`, 'find')
        addPopup(s, 'ANCIENT RELIC!', x, y, 'relic')
        sound(s, 'relic', d)
      }
      const before = s.seen.reduce((a, b) => a + b, 0)
      reveal(s, x, y)
      const opened = s.seen.reduce((a, b) => a + b, 0) - before
      if (opened > 20) chronicle(s, `${d.name} broke into a cavern.`, 'find')
      updateRoofStress(s, { immediate: true })
      if (nearAquifer(s, x, y)) triggerFlood(s, x, y, { radius: 2, duration: 180, causeDwarf: d })
      sound(s, 'rubble', d)
      return finish(s, d, 'dig')
    }
    case 'harvest':
    case 'chop': {
      job.maxWork = job.do === 'chop' ? 12 : 6
      job.work += speed(s, d, 'farming')
      if (job.work < job.maxWork) return
      const x = job.tile % W,
        y = (job.tile / W) | 0
      if (job.do === 'harvest') {
        if (s.ripe[job.tile]) {
          s.ripe[job.tile] = 0
          s.regrow[job.tile] = s.t + 500 + Math.floor(hash(job.tile + s.t) * 400)
          item(s, 'mushroom', x, y)
        }
      } else if (s.tiles[job.tile] === 'tree') {
        s.tiles[job.tile] = 'stump'
        s.regrow[job.tile] = s.t + 540
        s.version++
        item(s, 'wood', d.x, d.y)
        item(s, 'wood', d.x, d.y)
        sound(s, 'timber', d)
      }
      return finish(s, d, job.do)
    }
    case 'haul': {
      const it = s.items.find((x) => x.id === job.id)
      if (!it) return release(s, d, 'The item is gone.')
      if (job.leg === 'fetch') {
        it.holder = d.id
        d.carrying = it
        const f = field(s, d.x, d.y)
        const pile = pileTile(s, f)
        if (pile < 0) return release(s, d, 'The stockpile cannot be reached from here.')
        job.leg = 'deliver'
        job.path = pathTo(f, pile)
        return
      }
      it.holder = null
      it.x = d.x
      it.y = d.y
      d.carrying = null
      if (it.kind === 'relic' && !it.secured) {
        it.secured = true
        sound(s, 'relic_secured', d)
        addPopup(s, '+60 Wealth · Relic!', d.x, d.y, 'relic')
        chronicle(s, `${d.name} secured an Ancient Relic in the Great Hall! (+60 wealth)`, 'milestone')
      }
      return finish(s, d, 'haul')
    }
    case 'build': {
      job.maxWork = 20
      job.work += speed(s, d, 'building')
      if (job.work < 20) return
      const st = s.stations.find((x) => x.id === job.id)
      if (st) {
        st.built = true
        if (st.kind === 'brazier') {
          revealRadius(s, st.x, st.y, 6)
          drainFloodNear(s, st.x, st.y, 3.5)
          addPopup(s, 'Beacon Lit!', st.x, st.y, 'wealth')
        }
        if (st.kind === 'pillar') {
          updateRoofStress(s, { immediate: true })
          drainFloodNear(s, st.x, st.y, 3.5)
          sound(s, 'pillar', d)
          addPopup(s, 'Roof Reinforced!', st.x, st.y, 'wealth')
        }
        if (st.kind === 'ballista') {
          st.ammo = 4
          st.cool = 0
          addPopup(s, 'Turret Armed', st.x, st.y, 'wealth')
        }
        s.version++
        chronicle(s, `${d.name} built a ${st.kind}.`, 'build')
        const val = STATION_VALUE[st.kind] ?? 0
        if (val > 0) addPopup(s, `+${val} Wealth`, st.x, st.y, 'wealth')
      }
      return finish(s, d, 'build')
    }
    case 'craft': {
      const r = RECIPES[job.recipe]
      job.maxWork = r.loadAmmo ? 10 : r.station === 'enchanter' ? 20 : 16
      job.work += speed(s, d, r.skill)
      if (++job.beat % 4 === 0)
        sound(
          s,
          r.station === 'forge'
            ? 'anvil'
            : r.station === 'kitchen'
              ? 'sizzle'
              : r.station === 'ballista'
                ? 'load'
                : r.station === 'tavern'
                  ? 'brew'
                  : r.station === 'enchanter'
                    ? 'enchant'
                    : 'chisel',
          d,
        )
      if (job.work < job.maxWork) return
      const st = s.stations.find((x) => x.id === job.id)
      if (r.loadAmmo && st) {
        st.ammo = Math.min(8, (st.ammo ?? 0) + r.loadAmmo)
        sound(s, 'load', d)
        addPopup(s, `+${r.loadAmmo} Bolts`, st.x, st.y, 'info')
      } else {
        for (let k = 0; k < r.count; k++) item(s, r.output, st?.x ?? d.x, st?.y ?? d.y)
        const gained = (VALUE[r.output] ?? 0) * r.count
        if (r.output === 'runegear') {
          sound(s, 'enchant', d)
          addPopup(s, '+55 Wealth · Runic Gear!', st?.x ?? d.x, st?.y ?? d.y, 'relic')
          chronicle(s, `${d.name} enchanted Masterwork Runic Gear! (+55 wealth, buffs fighting & mining)`, 'milestone')
        } else if (r.output === 'ale') {
          sound(s, 'brew', d)
          d.mood = Math.min(10, d.mood + 1.2)
          addPopup(s, `+${gained} Wealth · Ale!`, st?.x ?? d.x, st?.y ?? d.y, 'bond')
          for (const o of s.dwarves) {
            if (o !== d && !o.dead && Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 5) {
              adjustBond(s, d, o, 1.0, 'shared a round at the tavern')
            }
          }
        } else if (gained > 0) addPopup(s, `+${gained} Wealth`, st?.x ?? d.x, st?.y ?? d.y, 'wealth')
      }
      d.skills[r.skill] = Math.min(10, d.skills[r.skill] + 0.2)
      if (r.output === 'jewel') chronicle(s, `${d.name} cut a jewel.`, 'craft')
      if (r.output === 'ale') chronicle(s, `${d.name} brewed a keg of Mushroom Ale.`, 'craft')
      return finish(s, d, 'craft')
    }
    case 'eat': {
      job.maxWork = 4
      job.work += 1
      if (job.work < 4) return
      const i = s.items.findIndex((x) => x.id === job.food)
      if (i >= 0) {
        const kind = s.items[i].kind
        s.items.splice(i, 1)
        if (kind === 'ale') {
          d.hunger = Math.max(0, d.hunger - 4)
          d.mood = Math.min(10, d.mood + 3)
          d.aleUntil = s.t + 220
          sound(s, 'brew', d)
          addPopup(s, 'Ale Cheer! +Speed', d.x, d.y, 'bond')
        } else {
          d.hunger = Math.max(0, d.hunger - (kind === 'meal' ? 7 : 4))
          d.mood = Math.min(10, d.mood + (kind === 'meal' ? 1 : 0.3))
        }
        // Sharing a meal or mug of ale with nearby dwarves builds friendship.
        for (const o of s.dwarves) {
          if (o !== d && !o.dead && Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 4) {
            adjustBond(s, d, o, kind === 'ale' ? 1.3 : 1.0, kind === 'ale' ? 'shared mushroom ale' : 'shared a meal')
          }
        }
      }
      return finish(s, d, 'eat')
    }
    case 'sleep': {
      d.rest = Math.max(0, d.rest - (job.bed ? 1 / 7 : 1 / 12))
      d.health = Math.min(10, d.health + 1 / 40)
      if (d.rest > 0.3) return
      if (!job.bed) d.mood = Math.max(0, d.mood - 0.5)
      return finish(s, d, 'sleep')
    }
    case 'fight': {
      const c = s.crawlers.find((x) => x.id === job.target)
      if (!c) return finish(s, d, 'fight')
      if (Math.max(Math.abs(c.x - d.x), Math.abs(c.y - d.y)) > 1) {
        const f = field(s, d.x, d.y)
        if (f.dist[idx(c.x, c.y)] < 0) return release(s, d, 'The crawler is out of reach.')
        job.path = pathTo(f, idx(c.x, c.y)).slice(0, -1)
        if (!job.path.length) job.path = pathTo(f, idx(c.x, c.y))
        return
      }
      job.work += 1
      if (job.work % 3) return
      const armed = stockOf(s).ingot > 0 ? 1 : 0
      const runic = hasRunegear(s) ? 1.2 : 0
      const spec = ENEMIES[c.kind] ?? ENEMIES.crawler
      const dmg = (1 + d.skills.fighting / 5 + armed + runic) * (1 - (spec.armor ?? 0))
      c.health -= dmg
      sound(s, 'clash', d)
      addPopup(s, `-${dmg.toFixed(1)}`, c.x, c.y, 'damage')
      // Fighting side-by-side forges lasting camaraderie.
      for (const o of s.dwarves) {
        if (o !== d && !o.dead && (o.job?.do === 'fight' || Math.abs(o.x - d.x) + Math.abs(o.y - d.y) <= 3)) {
          adjustBond(s, d, o, c.health <= 0 ? 1.8 : 0.6, 'fought side-by-side')
        }
      }
      if (c.health <= 0) {
        slayEnemy(s, c, d.name)
        return finish(s, d, 'fight')
      }
      return
    }
    case 'flee':
      return finish(s, d, 'flee')
    case 'wander':
      return finish(s, d, 'wander')
    case 'idle': {
      job.maxWork = job.ticks ?? 8
      job.work += 1
      d.report.idle++
      if (job.work < job.maxWork) return
      return finish(s, d, 'idle')
    }
  }
}
function sound(s, kind, d) {
  s.sounds.push({ kind, x: d.x, y: d.y, t: s.t })
  if (s.sounds.length > 40) s.sounds.shift()
}

function needs(s, d) {
  const asleep = d.job?.do === 'sleep' && !d.job.path.length
  d.hunger = Math.min(10, d.hunger + 1 / 45)
  if (!asleep) d.rest = Math.min(10, d.rest + 1 / 55)
  if (d.hunger >= 10) {
    d.health -= 1 / 60
    d.report.hungry++
  } else if (d.hunger >= 8) d.report.hungry++
  if (d.rest >= 10) d.report.exhausted++
  const beaconBonus = nearBrazier(s, d.x, d.y) ? 1.5 : 0
  const tavernBonus = nearTavern(s, d.x, d.y) ? 1.5 : 0
  const aleBonus = d.aleUntil && s.t < d.aleUntil ? 1.2 : 0
  let socialBonus = 0
  for (const o of s.dwarves) {
    if (o === d || o.dead) continue
    const dist = Math.abs(o.x - d.x) + Math.abs(o.y - d.y)
    if (dist > 5) continue
    const b = getBond(s, d.id, o.id)
    if (b >= 2) socialBonus = Math.max(socialBonus, 1.0)
    else if (b <= -2 && dist <= 4) socialBonus = Math.min(socialBonus, -1.0)
  }
  const target = Math.max(0, Math.min(10, 7 + beaconBonus + tavernBonus + aleBonus + socialBonus - (d.hunger >= 7 ? 3 : 0) - (d.rest >= 8 ? 2 : 0) - (d.health < 5 ? 2 : 0)))
  d.mood += (target - d.mood) / 300
  if (!d.job && !d.pondering) d.report.idle++
}

function turrets(s) {
  if (!s.crawlers.length) return
  for (const st of s.stations) {
    if (!st.built || st.kind !== 'ballista') continue
    if (st.cool > 0) {
      st.cool--
      continue
    }
    if ((st.ammo ?? 0) <= 0) continue
    let best = null, bestD = 82 // 9 tiles squared = 81
    for (const c of s.crawlers) {
      const d2 = (c.x - st.x) ** 2 + (c.y - st.y) ** 2
      if (d2 <= bestD) ((best = c), (bestD = d2))
    }
    if (!best) continue
    st.ammo--
    st.cool = 6
    best.health -= 3.5
    sound(s, 'ballista', st)
    const bolts = (s.bolts ??= [])
    bolts.push({ id: 'b' + ++s.serial, x0: st.x, y0: st.y, x1: best.x, y1: best.y, t: s.t })
    if (bolts.length > 24) bolts.splice(0, bolts.length - 24)
    addPopup(s, '-3.5', best.x, best.y, 'damage')
    if (best.health <= 0) slayEnemy(s, best, 'A runic ballista')
  }
}

export function spawnEnemy(s, kind, x, y) {
  const spec = ENEMIES[kind] ?? ENEMIES.crawler
  const c = { id: 'c' + ++s.serial, kind: ENEMIES[kind] ? kind : 'crawler', x, y, fx: x, fy: y, health: spec.health, maxHealth: spec.health, cool: 0, step: 0 }
  s.crawlers.push(c)
  return c
}

function crawlers(s) {
  const night = isNight(s.t)
  const day = dayOf(s.t)
  const cracks = []
  for (let i = 0; i < W * H; i++) if (s.tiles[i] === 'crack') cracks.push(i)
  if (night && day >= 2 && s.crawlers.length < 1 + Math.floor(day / 2) && random(s) < 0.0045 * (1 + day * 0.22)) {
    const i = cracks[Math.floor(random(s) * cracks.length)]
    const roll = random(s)
    const kind = day >= 3 && roll < 0.28 ? 'stalker' : roll < 0.65 ? 'skitterer' : 'crawler'
    const c = spawnEnemy(s, kind, i % W, (i / W) | 0)
    if (s.seen[i]) {
      const line =
        c.kind === 'stalker'
          ? 'An armored stone stalker lumbers out of the deep breach!'
          : c.kind === 'skitterer'
            ? 'A fast shadow skitterer darts from the crack toward the stockpile!'
            : 'Something crawls out of the crack.'
      chronicle(s, line, 'danger')
      sound(s, 'horn', c)
    }
  }
  const alive = s.dwarves.filter((d) => !d.dead)
  for (const c of [...s.crawlers]) {
    if (!night && hourOf(s.t) === 6) {
      s.crawlers = s.crawlers.filter((x) => x !== c)
      continue
    }
    const spec = ENEMIES[c.kind] ?? ENEMIES.crawler
    const adjacent = alive.find((d) => Math.max(Math.abs(d.x - c.x), Math.abs(d.y - c.y)) <= 1)
    if (adjacent) {
      if (++c.cool % 4 === 0) {
        adjacent.health -= spec.damage
        adjacent.report.wounds++
        sound(s, 'hiss', adjacent)
        addPopup(s, `-${spec.damage} HP`, adjacent.x, adjacent.y, 'damage')
      }
      continue
    }
    // Shadow skitterers raid stockpile items if they reach the stockpile.
    if (c.kind === 'skitterer' && inPile(s, c.x, c.y)) {
      const lootIdx = s.items.findIndex((it) => !it.holder && !it.reserved && inPile(s, it.x, it.y) && ['meal', 'mushroom', 'ore', 'wood'].includes(it.kind))
      if (lootIdx >= 0) {
        if (++c.cool % 12 === 0) {
          const stolen = s.items.splice(lootIdx, 1)[0]
          sound(s, 'hiss', c)
          addPopup(s, `-1 ${stolen.kind}!`, c.x, c.y, 'damage')
          chronicle(s, `A shadow skitterer stole ${stolen.kind} from the stockpile!`, 'danger')
        }
        continue
      }
    }
    if (++c.step % spec.step) continue
    const f = field(s, c.x, c.y)
    let next = -1
    if (c.kind === 'skitterer') {
      const hasStock = s.items.some((it) => !it.holder && !it.reserved && inPile(s, it.x, it.y) && ['meal', 'mushroom', 'ore', 'wood'].includes(it.kind))
      const pile = hasStock ? pileTile(s, f) : -1
      if (pile >= 0 && f.dist[pile] > 0) next = pathTo(f, pile)[0] ?? -1
    }
    if (next < 0) {
      let target = null
      for (const d of alive) if (f.dist[idx(d.x, d.y)] >= 0 && (!target || f.dist[idx(d.x, d.y)] < f.dist[idx(target.x, target.y)])) target = d
      if (target) next = pathTo(f, idx(target.x, target.y))[0] ?? -1
      else {
        const options = []
        for (const [dx, dy] of DIRS) if (inside(c.x + dx, c.y + dy) && walkable(s, idx(c.x + dx, c.y + dy))) options.push(idx(c.x + dx, c.y + dy))
        next = options.length ? options[Math.floor(random(s) * options.length)] : -1
      }
    }
    if (next >= 0) {
      c.fx = c.x
      c.fy = c.y
      c.x = next % W
      c.y = (next / W) | 0
    }
  }
}

/** Advance the world by one tick. Free dwarves are left for the host to run their routines. */
export function tick(s) {
  if (s.end) return
  s.t++
  pruneLocks(s)
  pruneFloods(s)
  if (s.t % 10 === 0) updateRoofStress(s)
  if (s.t % HOUR === 0) recordTelemetry(s)
  for (const [k, at] of Object.entries(s.regrow))
    if (s.t >= at) {
      const i = Number(k)
      if (s.tiles[i] === 'moss') s.ripe[i] = 1
      if (s.tiles[i] === 'stump') ((s.tiles[i] = 'tree'), s.version++)
      delete s.regrow[k]
    }
  for (const d of s.dwarves) {
    if (d.dead) continue
    needs(s, d)
    if (d.job) advanceJob(s, d)
    // A crawler close by interrupts any job but fighting or fleeing, once per crawler.
    for (const c of s.crawlers)
      if (Math.abs(c.x - d.x) + Math.abs(c.y - d.y) <= 4 && !d.seenThreats.includes(c.id)) {
        d.seenThreats.push(c.id)
        if (d.job && !['fight', 'flee'].includes(d.job.do)) release(s, d, 'A crawler came close.')
        d.startled = s.t
      }
    if (d.health <= 0) {
      d.dead = true
      release(s, d, 'Fallen.')
      releaseAllLocks(s, d.id)
      chronicle(s, `${d.name} has fallen.`, 'death')
    }
    if (d.said && s.t - d.said.t > 48) d.said = null
  }
  turrets(s)
  crawlers(s)
  // Periodic tavern socializing: dwarves resting or lingering near a built tavern cheer together!
  if (s.t % 30 === 0) {
    const taverns = s.stations.filter((st) => st.built && st.kind === 'tavern')
    for (const tv of taverns) {
      const patrons = s.dwarves.filter(
        (d) => !d.dead && Math.abs(d.x - tv.x) + Math.abs(d.y - tv.y) <= 4 && (!d.job || ['idle', 'wander', 'eat', 'craft'].includes(d.job.do)),
      )
      for (let i = 0; i < patrons.length; i++) {
        patrons[i].mood = Math.min(10, patrons[i].mood + 0.5)
        for (let j = i + 1; j < patrons.length; j++) {
          adjustBond(s, patrons[i], patrons[j], 0.8, 'socialized at the tavern')
        }
      }
    }
  }
  // Visiting subterranean merchant caravans arrive on days 3, 6, 9 at hour 7 and depart after 15 hours.
  const curDay = dayOf(s.t)
  if (MERCHANT_DAYS.includes(curDay) && hourOf(s.t) === 7 && s.t % HOUR === 0 && !(s.merchantDays ?? []).includes(curDay)) {
    spawnMerchant(s, curDay)
  }
  if (s.merchant?.active && s.t >= s.merchant.departAt) {
    dismissMerchant(s)
  }
  // Emergent Hold Event Director: flag a generative underground dilemma on days 2, 4, 6, 8, 10 at hour 9.
  if (DILEMMA_DAYS.includes(curDay) && hourOf(s.t) === 9 && s.t % HOUR === 0 && !s.dilemma && !s.dilemmaDue && !(s.dilemmaDays ?? []).includes(curDay)) {
    s.dilemmaDue = curDay
  }
  if (s.t % DAY === 6 * HOUR) {
    s.dawn = { day: dayOf(s.t), reports: Object.fromEntries(s.dwarves.filter((d) => !d.dead).map((d) => [d.id, d.report])) }
    for (const d of s.dwarves) ((d.report = emptyReport()), (d.seenThreats = []))
    chronicle(s, `Dawn of day ${dayOf(s.t)}.`, 'dawn')
  }
  const w = wealth(s)
  if (s.migrants < MIGRANTS.length && w >= MIGRANTS[s.migrants]) {
    s.migrants++
    const d = newDwarf(s, { at: [28, 35] })
    s.dwarves.push(d)
    s.arrivals = [...(s.arrivals ?? []), d.id]
    chronicle(s, `${d.name}, ${d.trait}, arrives from the surface.`, 'arrival')
  }
  if (!s.dwarves.some((d) => !d.dead)) s.end = { won: false, text: 'The hold is silent. Every dwarf has fallen.' }
  else if (w >= GOAL.wealth) s.end = { won: true, text: `The hold prospers: ${w} in wealth by day ${dayOf(s.t)}.` }
  else if (dayOf(s.t) > GOAL.days) s.end = { won: false, text: `Day ${GOAL.days} has passed with ${w} in wealth. The clan moves on.` }
  if (s.end) chronicle(s, s.end.text, 'end')
}

// --- the overseer's marks -------------------------------------------------------------------------------
/** Mark every diggable tile in the rectangle. Returns how many were marked. */
export function markRect(s, x0, y0, x1, y1, on = true) {
  let n = 0
  for (let y = Math.max(0, Math.min(y0, y1)); y <= Math.min(H - 1, Math.max(y0, y1)); y++)
    for (let x = Math.max(0, Math.min(x0, x1)); x <= Math.min(W - 1, Math.max(x0, x1)); x++) {
      const i = idx(x, y)
      if (DIGGABLE.has(s.tiles[i]) && s.marks[i] !== (on ? 1 : 0)) ((s.marks[i] = on ? 1 : 0), n++)
    }
  if (n) s.version++
  return n
}
/** Mark a one-tile tunnel from the nearest open floor to (x, y): along x first, then y. */
export function markTunnel(s, x, y) {
  let best = null
  for (let i = 0; i < W * H; i++)
    if (walkable(s, i) && (i / W) < SURFACE) {
      const fx = i % W,
        fy = (i / W) | 0
      const d = Math.abs(fx - x) + Math.abs(fy - y)
      if (!best || d < best.d) best = { fx, fy, d }
    }
  if (!best) return 0
  let n = 0
  const step = (a, b) => Math.sign(b - a)
  let cx = best.fx,
    cy = best.fy
  for (let k = 0; k < W + H && (cx !== x || cy !== y); k++) {
    if (cx !== x) cx += step(cx, x)
    else cy += step(cy, y)
    n += markRect(s, cx, cy, cx, cy)
  }
  return n
}
/** Place a building site on the nearest open floor tile to (x, y) that holds no station. */
export function placeSite(s, kind, x, y) {
  if (!NEEDS[kind]) return null
  let best = null
  for (let i = 0; i < W * H; i++) {
    if (!['floor', 'moss'].includes(s.tiles[i]) || (i / W) >= SURFACE) continue
    const fx = i % W,
      fy = (i / W) | 0
    if (s.stations.some((st) => st.x === fx && st.y === fy) || inPile(s, fx, fy)) continue
    const d = Math.abs(fx - x) + Math.abs(fy - y)
    if (!best || d < best.d) best = { fx, fy, d }
  }
  if (!best) return null
  const st = { id: 's' + ++s.serial, kind, x: best.fx, y: best.fy, built: false, supplied: false }
  s.stations.push(st)
  s.version++
  return st
}

/** Named places the overseer's words can refer to, as tiles. */
export function landmarks(s, cursor) {
  const marks = {
    'the entrance': [28, SURFACE - 1],
    'the great hall': s.hall,
    'the stockpile': [s.stockpile.x0 + 1, s.stockpile.y0 + 1],
    'the lake': [9, 15],
    'the mushroom cavern': [46, 19],
    'the crack': [28, 4],
    'the surface': [28, SURFACE + 2],
  }
  if (cursor) marks['the marked spot'] = cursor
  const nearest = (kind) => {
    let best = null
    for (let i = 0; i < W * H; i++)
      if (s.tiles[i] === kind && s.seen[i]) {
        const d = Math.abs((i % W) - s.hall[0]) + Math.abs(((i / W) | 0) - s.hall[1])
        if (!best || d < best.d) best = { i, d }
      }
    return best && [best.i % W, (best.i / W) | 0]
  }
  for (const [kind, name] of [['copper', 'the copper vein'], ['iron', 'the iron vein'], ['gem', 'the gems'], ['relic', 'the ancient relic'], ['magma', 'the magma pools']]) {
    const at = nearest(kind)
    if (at) marks[name] = at
  }
  if (s.merchant?.active) marks['the merchant caravan'] = [s.merchant.x, s.merchant.y]
  for (const st of s.stations) marks['the ' + st.kind + (s.stations.filter((x) => x.kind === st.kind).length > 1 ? ' ' + st.id : '')] = [st.x, st.y]
  for (const d of s.dwarves) if (!d.dead) marks[d.name.split(' ')[0]] = [d.x, d.y]
  return marks
}

// --- spatial concurrency locks, supply-chain DAG bottlenecks, flow-field queries & hold blackboard ------

/** Prune expired or dead-owner spatial mutex locks. */
export function pruneLocks(s) {
  const map = (s.locks ??= {})
  const living = new Set(s.dwarves.filter((d) => !d.dead).map((d) => d.id))
  for (const [key, entry] of Object.entries(map)) {
    if (!entry || entry.expiresAt <= s.t || !living.has(entry.ownerId)) delete map[key]
  }
}

function releaseAllLocks(s, ownerId) {
  const map = s.locks ?? {}
  for (const [key, entry] of Object.entries(map)) {
    if (entry?.ownerId === ownerId) delete map[key]
  }
}

/**
 * Acquire or renew a distributed spatial/station claim mutex for `ttlTicks` ticks (4..240, default 40).
 * Returns true if acquired (or already held by this dwarf), false if held by another living dwarf.
 */
export function acquireLock(s, d, key, ttlTicks = 40) {
  const cleanKey = String(key ?? '').trim().slice(0, 64)
  if (!cleanKey) return false
  const ttl = Math.max(4, Math.min(240, Math.round(Number(ttlTicks) || 40)))
  pruneLocks(s)
  const map = (s.locks ??= {})
  const cur = map[cleanKey]
  if (cur && cur.ownerId !== d.id) {
    d.report.lockWaits = (d.report.lockWaits ?? 0) + 1
    return false
  }
  map[cleanKey] = {
    key: cleanKey,
    ownerId: d.id,
    ownerName: d.name,
    color: d.color,
    acquiredAt: cur ? cur.acquiredAt : s.t,
    expiresAt: s.t + ttl,
    ttl,
  }
  return true
}

/** Release a mutex lock if currently held by this dwarf. */
export function releaseLock(s, d, key) {
  const cleanKey = String(key ?? '').trim().slice(0, 64)
  if (!cleanKey) return false
  pruneLocks(s)
  const cur = (s.locks ?? {})[cleanKey]
  if (!cur || cur.ownerId !== d.id) return false
  delete s.locks[cleanKey]
  return true
}

/** Return the name of the dwarf holding `key`, or null if unlocked/expired. */
export function lockHeldBy(s, key) {
  const cleanKey = String(key ?? '').trim().slice(0, 64)
  if (!cleanKey) return null
  pruneLocks(s)
  return (s.locks ?? {})[cleanKey]?.ownerName ?? null
}

/** Snapshot of all active spatial mutex locks for HUD & telemetry. */
export function activeLocks(s) {
  pruneLocks(s)
  return Object.values(s.locks ?? {})
    .map((entry) => ({
      key: entry.key,
      ownerId: entry.ownerId,
      ownerName: entry.ownerName,
      color: entry.color,
      ttlRemaining: Math.max(0, entry.expiresAt - s.t),
      ttl: entry.ttl,
      acquiredAt: entry.acquiredAt,
      expiresAt: entry.expiresAt,
    }))
    .sort((a, b) => a.ttlRemaining - b.ttlRemaining || a.key.localeCompare(b.key))
}

export function locksOfDwarf(s, dwarfId) {
  pruneLocks(s)
  return Object.values(s.locks ?? {})
    .filter((entry) => entry.ownerId === dwarfId)
    .map((entry) => entry.key)
}

/**
 * Real-time supply-chain DAG bottleneck analyzer across every crafting recipe.
 * Ranks recipes by input starvation, built-station readiness, food urgency, and projected wealth per tick.
 */
export function analyzeBottlenecks(s) {
  const stock = stockOf(s)
  const aliveDwarves = s.dwarves.filter((d) => !d.dead).length
  const foodLow = (stock.meal ?? 0) + (stock.mushroom ?? 0) + (stock.ale ?? 0) < Math.max(3, aliveDwarves * 2)
  pruneLocks(s)
  const locks = Object.values(s.locks ?? {})

  const rows = []
  for (const [recipe, r] of Object.entries(RECIPES)) {
    const workTicks = r.loadAmmo ? 10 : r.station === 'enchanter' ? 20 : 16
    const outputWealth = (VALUE[r.output] ?? 0) * r.count
    const inputWealth = Object.entries(r.inputs).reduce((sum, [k, n]) => sum + (VALUE[k] ?? 0) * n, 0)
    const netWealth = r.loadAmmo ? 6 : Math.max(1, outputWealth - inputWealth)
    const projectedWealthPerTick = Math.round((netWealth / workTicks) * 100) / 100

    const matchingBuilt = s.stations.filter((st) => st.built && st.kind === r.station)
    const stationBuilt = matchingBuilt.length > 0
    const lowAmmoBallista = r.loadAmmo ? matchingBuilt.some((st) => (st.ammo ?? 0) < 4) : true

    // Queue depth: active dwarves crafting/heading to this station kind + distinct station/recipe lock holders.
    const activeCrafts = s.dwarves.filter((d) => {
      if (d.dead || !d.job || d.job.do !== 'craft') return false
      if (d.job.recipe === recipe) return true
      const st = s.stations.find((x) => x.id === d.job.id)
      return st?.kind === r.station
    }).length
    const lockContenders = locks.filter((l) => l.key.includes(r.station) || l.key.includes(recipe)).length
    const stationQueueDepth = Math.max(activeCrafts, lockContenders)

    let totalNeeded = 0
    let totalMissing = 0
    let missingInput = null
    let worstRatio = -1
    for (const [inputKind, need] of Object.entries(r.inputs)) {
      totalNeeded += need
      const have = stock[inputKind] ?? 0
      const deficit = Math.max(0, need - have)
      totalMissing += deficit
      if (deficit > 0 && (!r.loadAmmo || lowAmmoBallista)) {
        const ratio = deficit / need
        if (ratio > worstRatio) {
          worstRatio = ratio
          missingInput = inputKind
        }
      }
    }
    const starvationRate = totalNeeded > 0 && (!r.loadAmmo || lowAmmoBallista) ? Math.round((totalMissing / totalNeeded) * 100) / 100 : 0

    // Priority score: starving built workshops and urgent food come first, weighted by wealth/tick.
    let priority = projectedWealthPerTick * 24
    if (stationBuilt) priority += 120
    if (missingInput) priority += 40 + starvationRate * 25
    if (recipe === 'meal' && foodLow) priority += 180
    if (r.loadAmmo && !lowAmmoBallista) priority -= 150

    rows.push({
      recipe,
      station: r.station,
      missingInput,
      projectedWealthPerTick,
      stationQueueDepth,
      stationBuilt,
      starvationRate,
      _priority: priority,
    })
  }
  rows.sort((a, b) => b._priority - a._priority || b.projectedWealthPerTick - a.projectedWealthPerTick || a.recipe.localeCompare(b.recipe))
  return rows.map(({ _priority, ...rest }) => rest)
}

/** Return the single top supply-chain bottleneck across the hold's recipe DAG. */
export function analyzeBottleneck(s) {
  const list = analyzeBottlenecks(s)
  return list.find((r) => r.stationBuilt && r.missingInput) ?? list.find((r) => r.missingInput) ?? list[0]
}

/**
 * Exact BFS flow-field path cost from dwarf `d` to tile `(x, y)` through open walkable tunnels.
 * Returns -1 when unreachable (never uses Euclidean shortcuts through solid rock!).
 */
export function flowDistance(s, d, x, y, f = field(s, d.x, d.y)) {
  const tx = Math.round(Number(x))
  const ty = Math.round(Number(y))
  if (!Number.isFinite(tx) || !Number.isFinite(ty) || !inside(tx, ty)) return -1
  const target = idx(tx, ty)
  if (walkable(s, target)) return f.dist[target]
  const at = stand(s, f, target)
  return at < 0 ? -1 : f.dist[at] + 1
}

/**
 * Find the nearest reachable explored feature of `kind` using exact BFS path distance.
 * Supports tile kinds (copper, iron, gem, relic, moss, tree, magma, crack...), station kinds (forge, mason, kitchen, tavern, enchanter, ballista, bed, brazier),
 * item kinds (ore, stone, gem, wood, mushroom, meal, ale, ingot, block, jewel, runegear, relic), and landmarks ('stockpile', 'hall').
 */
export function flowNearestByKind(s, d, kind, f = field(s, d.x, d.y)) {
  const k = String(kind ?? '').trim().toLowerCase()
  if (!k) return null
  let best = null
  const consider = (cand) => {
    if (cand.distance < 0) return
    if (!best || cand.distance < best.distance || (cand.distance === best.distance && cand.id.localeCompare(best.id) < 0)) {
      best = cand
    }
  }
  const reach = (i) => {
    if (walkable(s, i)) return f.dist[i]
    const at = stand(s, f, i)
    return at < 0 ? -1 : f.dist[at] + 1
  }

  if (k === 'stockpile') {
    const pt = pileTile(s, f)
    if (pt >= 0) return { id: 'stockpile', kind: 'stockpile', x: pt % W, y: (pt / W) | 0, distance: f.dist[pt], source: 'landmark' }
    return null
  }
  if (k === 'hall') {
    const hi = idx(s.hall[0], s.hall[1])
    if (f.dist[hi] >= 0) return { id: 'hall', kind: 'hall', x: s.hall[0], y: s.hall[1], distance: f.dist[hi], source: 'landmark' }
    return null
  }

  // 1. Stations matching kind
  if (NEEDS[k]) {
    for (const st of s.stations) {
      if (st.kind !== k) continue
      const dist = reach(idx(st.x, st.y))
      consider({ id: st.id, kind: st.kind, x: st.x, y: st.y, distance: dist, source: 'station' })
    }
  }

  // 2. Loose unheld items matching kind
  if (k in VALUE) {
    for (const it of s.items) {
      if (it.kind !== k || it.holder || it.reserved) continue
      if (inPile(s, it.x, it.y)) continue
      const dist = reach(idx(it.x, it.y))
      consider({ id: it.id, kind: it.kind, x: it.x, y: it.y, distance: dist, source: 'item' })
    }
  }

  // 3. Explored tiles matching kind (and alias 'ore' -> copper/iron veins, 'food' -> ripe moss, 'unstable'/'flood' hazards)
  if (k === 'unstable') {
    ensureHazards(s)
    for (let i = 0; i < W * H; i++) {
      if (!s.seen[i]) continue
      const x = i % W, y = (i / W) | 0
      const stress = Math.max(s.roofStress[i] ?? 0, structuralRisk(s, x, y) * 0.7)
      if (stress < 0.45) continue
      const dist = reach(i)
      if (dist < 0) continue
      consider({ id: 't' + i, kind: 'unstable', x, y, distance: dist, source: 'tile' })
    }
    return best
  }
  if (k === 'flood') {
    for (const key of Object.keys(s.flood ?? {})) {
      const i = Number(key)
      if (!s.seen[i]) continue
      const dist = reach(i)
      if (dist < 0) continue
      consider({ id: 't' + i, kind: 'flood', x: i % W, y: (i / W) | 0, distance: dist, source: 'tile' })
    }
    return best
  }
  const matchTile = (tileKind, i) => {
    if (k === 'ore') return tileKind === 'copper' || tileKind === 'iron'
    if (k === 'mushroom') return tileKind === 'moss' && s.ripe[i] === 1
    return tileKind === k
  }
  for (let i = 0; i < W * H; i++) {
    if (!s.seen[i]) continue
    if (!matchTile(s.tiles[i], i)) continue
    const dist = reach(i)
    if (dist < 0) continue
    consider({ id: 't' + i, kind: s.tiles[i], x: i % W, y: (i / W) | 0, distance: dist, source: 'tile' })
  }

  return best
}

function sanitizePayload(payload) {
  if (payload === null || payload === undefined) return {}
  if (typeof payload === 'string') return payload.slice(0, 240)
  if (typeof payload === 'number' || typeof payload === 'boolean') return payload
  if (typeof payload === 'object') {
    try {
      const json = JSON.stringify(payload)
      if (json.length <= 512) return JSON.parse(json)
      return { summary: json.slice(0, 240) }
    } catch {
      return { summary: String(payload).slice(0, 240) }
    }
  }
  return String(payload).slice(0, 240)
}

/** Post a structured message onto the Hold Blackboard channel for multi-dwarf pipelines. */
export function boardPost(s, d, channel, payload) {
  const ch = String(channel ?? '').trim().toLowerCase().slice(0, 40)
  if (!ch) return null
  const board = (s.board ??= {})
  const list = (board[ch] ??= [])
  const entry = {
    id: 'bb' + ++s.serial,
    channel: ch,
    from: d.name,
    fromId: d.id,
    color: d.color,
    x: d.x,
    y: d.y,
    t: s.t,
    payload: sanitizePayload(payload),
  }
  list.push(entry)
  if (list.length > 12) list.splice(0, list.length - 12)
  const keys = Object.keys(board)
  if (keys.length > 16) {
    keys.sort((a, b) => (board[a].at(-1)?.t ?? 0) - (board[b].at(-1)?.t ?? 0))
    delete board[keys[0]]
  }
  return { id: entry.id, channel: entry.channel, from: entry.from, x: entry.x, y: entry.y, age: 0, payload: entry.payload }
}

/** Read recent entries (last 1 day) from a Hold Blackboard channel, newest last. */
export function boardRead(s, channel) {
  const ch = String(channel ?? '').trim().toLowerCase().slice(0, 40)
  if (!ch) return []
  const list = (s.board ?? {})[ch] ?? []
  return list
    .filter((e) => s.t - e.t <= DAY)
    .map((e) => ({ id: e.id, channel: e.channel, from: e.from, x: e.x, y: e.y, age: Math.max(0, s.t - e.t), payload: e.payload }))
}

/** Flat chronological snapshot of recent Hold Blackboard posts across all channels for HUD & API. */
export function boardSnapshot(s, limit = 16) {
  const out = []
  for (const [ch, list] of Object.entries(s.board ?? {})) {
    for (const e of list) {
      if (s.t - e.t <= DAY) {
        out.push({ id: e.id, channel: ch, from: e.from, fromId: e.fromId, color: e.color, x: e.x, y: e.y, age: Math.max(0, s.t - e.t), t: e.t, payload: e.payload })
      }
    }
  }
  out.sort((a, b) => b.t - a.t)
  return out.slice(0, limit)
}

// --- underground engineering hazards: roof instability, support pillars, aquifer floods & telemetry ------
const round2 = (n) => Math.round(n * 100) / 100
const OPEN_ROOF = new Set(['floor', 'moss', 'crack'])
const IN_FOUNDERS_HALL = (x, y) => x >= 22 && x <= 34 && y >= 24 && y <= 29

function ensureHazards(s) {
  if (!Array.isArray(s.roofStress) || s.roofStress.length !== W * H) s.roofStress = Array(W * H).fill(0)
  if (!s.flood || typeof s.flood !== 'object') s.flood = {}
  if (!Array.isArray(s.steamVents)) s.steamVents = []
  if (!Array.isArray(s.lineages)) s.lineages = []
  if (!Array.isArray(s.telemetry)) s.telemetry = []
}

/**
 * Pure structural roof stress risk (0 to 1) at underground tile (x, y).
 * Wide excavated chambers without nearby solid rock walls or a built Support Pillar (radius 4.5) become unstable.
 */
export function structuralRisk(s, x, y) {
  if (!inside(x, y) || y <= 0 || y >= SURFACE) return 0
  const i = idx(x, y)
  if (!OPEN_ROOF.has(s.tiles[i])) return 0
  // Any built Support Pillar within 4.5 tiles completely stabilizes the local cavern ceiling.
  for (const st of s.stations) {
    if (st.built && st.kind === 'pillar') {
      const dx = st.x - x, dy = st.y - y
      if (dx * dx + dy * dy <= 20.25) return 0
    }
  }
  let openCount = 0
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const nx = x + dx, ny = y + dy
      if (!inside(nx, ny) || ny >= SURFACE) continue
      const t = s.tiles[idx(nx, ny)]
      if (OPEN_ROOF.has(t) || t === 'water' || t === 'magma') openCount++
    }
  }
  if (openCount < 19) return 0
  let raw = Math.min(1, (openCount - 17) / 8)
  if (IN_FOUNDERS_HALL(x, y)) raw = Math.max(0, raw - 0.45)
  return round2(raw)
}

/** Trigger a localized cave-in at (x, y), dropping stone rubble and injuring nearby dwarves unless reinforced. */
export function triggerCaveIn(s, x, y) {
  ensureHazards(s)
  s.lastCaveIn = s.t
  s.caveIns = (s.caveIns ?? 0) + 1
  item(s, 'stone', x, y)
  item(s, 'stone', x, y)
  const injured = []
  for (const d of s.dwarves) {
    if (d.dead) continue
    if (Math.max(Math.abs(d.x - x), Math.abs(d.y - y)) <= 1) {
      d.health = Math.max(0, round(d.health - 2))
      d.report.wounds = (d.report.wounds ?? 0) + 1
      d.report.hazards = (d.report.hazards ?? 0) + 1
      addPopup(s, '-2 HP Cave-in!', d.x, d.y, 'damage')
      if (d.job && d.job.do !== 'flee') release(s, d, 'A cave-in dropped rubble nearby!')
      injured.push(d.name)
    }
  }
  // Relieve local ceiling stress after the collapse so collapses stay localized.
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const nx = x + dx, ny = y + dy
      if (!inside(nx, ny)) continue
      const ni = idx(nx, ny)
      s.roofStress[ni] = Math.min(s.roofStress[ni], 0.25)
    }
  }
  sound(s, 'cavein', { x, y })
  addPopup(s, 'CAVE-IN! Build Pillar', x, y, 'danger')
  chronicle(
    s,
    injured.length
      ? `A localized cave-in dropped rubble and bruised ${injured.join(', ')}! Build support pillars to reinforce wide chambers.`
      : 'A localized cave-in rained stone rubble into an unsupported cavern! Build support pillars.',
    'danger',
  )
  return { x, y, injured }
}

/** Update structural roof stress across explored underground chambers and trigger localized cave-ins at critical stress. */
export function updateRoofStress(s, { immediate = false } = {}) {
  ensureHazards(s)
  let worstIdx = -1
  let worstStress = 0
  for (let y = 1; y < SURFACE; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y)
      if (!s.seen[i]) {
        s.roofStress[i] = 0
        continue
      }
      const risk = structuralRisk(s, x, y)
      if (risk <= 0) {
        s.roofStress[i] = immediate ? 0 : Math.max(0, round2(s.roofStress[i] - 0.18))
        continue
      }
      if (immediate) {
        s.roofStress[i] = Math.max(s.roofStress[i], round2(risk * 0.72))
      } else {
        const cap = risk >= 0.7 ? 1 : risk
        const cur = s.roofStress[i]
        s.roofStress[i] = cur < cap ? Math.min(cap, round2(cur + 0.035)) : Math.max(cap, round2(cur - 0.04))
      }
      if (s.roofStress[i] > worstStress && !inPile(s, x, y) && !s.stations.some((st) => st.x === x && st.y === y)) {
        worstStress = s.roofStress[i]
        worstIdx = i
      }
    }
  }
  if (!immediate && worstIdx >= 0 && worstStress >= 0.98 && s.t - (s.lastCaveIn ?? -999) >= 110) {
    triggerCaveIn(s, worstIdx % W, (worstIdx / W) | 0)
  }
}

export function maxRoofStress(s) {
  ensureHazards(s)
  let max = 0
  for (let i = 0; i < W * SURFACE; i++) {
    if (s.seen[i] && s.roofStress[i] > max) max = s.roofStress[i]
  }
  return round2(max)
}

/**
 * Query local and hold-wide cavern roof instability & flood telemetry (`ctx.flow.instability(x?, y?)`).
 */
export function flowInstability(s, d, x = null, y = null, f = field(s, d.x, d.y)) {
  ensureHazards(s)
  const qx = x != null && Number.isFinite(Number(x)) ? Math.round(Number(x)) : d.x
  const qy = y != null && Number.isFinite(Number(y)) ? Math.round(Number(y)) : d.y
  const local = inside(qx, qy) ? round2(Math.max(s.roofStress[idx(qx, qy)] ?? 0, structuralRisk(s, qx, qy) * 0.72)) : 0
  let max = local
  let unstableTiles = 0
  let worst = null
  for (let ty = 1; ty < SURFACE; ty++) {
    for (let tx = 1; tx < W - 1; tx++) {
      const i = idx(tx, ty)
      if (!s.seen[i]) continue
      const st = round2(Math.max(s.roofStress[i] ?? 0, structuralRisk(s, tx, ty) * 0.72))
      if (st > max) max = st
      if (st >= 0.45) {
        unstableTiles++
        const dist = f.dist[i] >= 0 ? f.dist[i] : Math.abs(tx - d.x) + Math.abs(ty - d.y)
        if (!worst || st > worst.stress || (st === worst.stress && dist < worst.distance)) {
          worst = { x: tx, y: ty, stress: st, distance: dist }
        }
      }
    }
  }
  const floodedTiles = Object.keys(s.flood ?? {}).filter((k) => s.seen[Number(k)]).length
  return { local, max, worst, unstableTiles, floodedTiles }
}

/** Compact list of explored unstable tiles `[x, y, stress]` for 3D stress cracks and HUD siren. */
export function unstableTilesSnapshot(s) {
  ensureHazards(s)
  const out = []
  for (let y = 1; y < SURFACE; y++) {
    for (let x = 1; x < W - 1; x++) {
      const i = idx(x, y)
      if (!s.seen[i]) continue
      const stress = s.roofStress[i] ?? 0
      if (stress >= 0.4) out.push([x, y, round2(stress)])
    }
  }
  out.sort((a, b) => b[2] - a[2])
  return out.slice(0, 180)
}

function nearAquifer(s, x, y) {
  // Directly tapping within 3 tiles of the western lake always triggers a pressurized aquifer vent,
  // and deep mining in the damp western strata occasionally strikes hidden aquifer pockets.
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      if (dx * dx + dy * dy > 10) continue
      const nx = x + dx, ny = y + dy
      if (inside(nx, ny) && s.tiles[idx(nx, ny)] === 'water') return true
    }
  }
  if (x <= 16 && y >= 9 && y <= 22 && hash(idx(x, y) + s.seed * 17) < 0.35) return true
  return false
}

/** Tap a pressurized aquifer at (cx, cy), flooding nearby walkable floor tiles until drained or expired. */
export function triggerFlood(s, cx, cy, { radius = 2, duration = 180, causeDwarf = null } = {}) {
  ensureHazards(s)
  if (!inside(cx, cy)) return 0
  const start = idx(cx, cy)
  const visited = new Set([start])
  const queue = [[cx, cy, 0]]
  let count = 0
  for (let q = 0; q < queue.length && count < 8; q++) {
    const [x, y, dist] = queue[q]
    const i = idx(x, y)
    if (walkable(s, i) && y < SURFACE) {
      s.flood[i] = { depth: dist === 0 ? 1 : 0.7, expiresAt: s.t + duration }
      count++
    }
    if (dist >= radius) continue
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, ny = y + dy
      if (!inside(nx, ny)) continue
      const ni = idx(nx, ny)
      if (!visited.has(ni) && walkable(s, ni) && ny < SURFACE) {
        visited.add(ni)
        queue.push([nx, ny, dist + 1])
      }
    }
  }
  if (count > 0) {
    s.steamVents.push({ id: 'sv' + ++s.serial, x: cx, y: cy, until: s.t + duration })
    if (s.steamVents.length > 12) s.steamVents.splice(0, s.steamVents.length - 12)
    sound(s, 'flood', { x: cx, y: cy })
    addPopup(s, 'AQUIFER BREACHED!', cx, cy, 'flood')
    chronicle(
      s,
      causeDwarf
        ? `${causeDwarf.name} tapped a pressurized aquifer! Flooded tiles slow movement until drained by a pillar or brazier.`
        : 'A pressurized aquifer flooded nearby tunnels! Build a pillar or brazier nearby to drain it.',
      'danger',
    )
  }
  return count
}

/** Drain/bridge any flooded tiles within `radius` of (cx, cy) (e.g. when a Pillar or Brazier is built). */
export function drainFloodNear(s, cx, cy, radius = 3.5) {
  ensureHazards(s)
  const r2 = radius * radius
  let drained = 0
  for (const key of Object.keys(s.flood)) {
    const i = Number(key)
    const x = i % W, y = (i / W) | 0
    const dx = x - cx, dy = y - cy
    if (dx * dx + dy * dy <= r2) {
      delete s.flood[key]
      drained++
    }
  }
  s.steamVents = s.steamVents.filter((v) => (v.x - cx) ** 2 + (v.y - cy) ** 2 > r2)
  if (drained > 0) {
    addPopup(s, `Drained ${drained} tile${drained === 1 ? '' : 's'}!`, cx, cy, 'info')
    chronicle(s, `Engineering stonework drained ${drained} flooded tunnel tile${drained === 1 ? '' : 's'}.`, 'build')
  }
  return drained
}

export function pruneFloods(s) {
  if (!s.flood) return
  for (const [key, entry] of Object.entries(s.flood)) {
    if (!entry || entry.expiresAt <= s.t) delete s.flood[key]
  }
  if (Array.isArray(s.steamVents)) {
    s.steamVents = s.steamVents.filter((v) => v.until > s.t)
  }
}

export function floodTilesSnapshot(s) {
  ensureHazards(s)
  const out = []
  for (const [key, entry] of Object.entries(s.flood)) {
    const i = Number(key)
    if (!s.seen[i]) continue
    out.push([i % W, (i / W) | 0, entry.depth ?? 0.8])
  }
  return out
}

export function recordTelemetry(s) {
  ensureHazards(s)
  const bn = analyzeBottleneck(s)
  s.telemetry.push({
    t: s.t,
    day: dayOf(s.t),
    hour: hourOf(s.t),
    wealth: wealth(s),
    starvation: Math.round((bn?.starvationRate ?? 0) * 100),
    locks: Object.keys(s.locks ?? {}).length,
    instability: Math.round(maxRoofStress(s) * 100),
    flooded: Object.keys(s.flood ?? {}).length,
  })
  if (s.telemetry.length > 48) s.telemetry.splice(0, s.telemetry.length - 48)
}
