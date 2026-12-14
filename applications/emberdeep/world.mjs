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
// Wealth is worked goods and built workshops. Raw stone, ore, gems, wood and mushrooms count for nothing until a
// dwarf works them: digging alone cannot win, only a hold that crafts.
export const VALUE = { stone: 0, ore: 0, gem: 0, wood: 0, mushroom: 0, meal: 2, ingot: 12, block: 4, jewel: 30 }
export const STATION_VALUE = { bed: 3, kitchen: 10, forge: 15, mason: 10 }
export const NEEDS = { bed: { wood: 1 }, kitchen: { stone: 2, wood: 1 }, forge: { stone: 3 }, mason: { stone: 2 } }
export const RECIPES = {
  meal: { station: 'kitchen', inputs: { mushroom: 1, wood: 1 }, output: 'meal', count: 2, skill: 'cooking' },
  ingot: { station: 'forge', inputs: { ore: 1, wood: 1 }, output: 'ingot', count: 1, skill: 'smithing' },
  block: { station: 'mason', inputs: { stone: 1 }, output: 'block', count: 1, skill: 'masonry' },
  jewel: { station: 'mason', inputs: { gem: 1 }, output: 'jewel', count: 1, skill: 'masonry' },
}
export const VERBS = ['dig', 'haul', 'harvest', 'chop', 'build', 'craft', 'eat', 'sleep', 'fight', 'flee', 'wander', 'idle']
const SKILL_OF = { dig: 'mining', haul: 'hauling', harvest: 'farming', chop: 'farming', build: 'building', fight: 'fighting' }
const WALKABLE = new Set(['floor', 'moss', 'grass', 'stump', 'crack'])
const DIGGABLE = new Set(['rock', 'copper', 'iron', 'gem'])
const DIG_WORK = { rock: 10, copper: 12, iron: 14, gem: 16 }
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
  // Natural places: the lake to the west, the mushroom cavern to the east, the crack to the north.
  cave(tiles, rand, 9, 15, 6, 5, 'floor')
  cave(tiles, rand, 9, 15, 4, 3, 'water')
  cave(tiles, rand, 46, 19, 6, 5, 'moss')
  cave(tiles, rand, 28, 5, 5, 2, 'floor')
  for (let x = 25; x <= 31; x++) tiles[idx(x, 3)] = 'crack'
  for (let k = 0; k < 9; k++) blob(tiles, rand, 'copper', 4 + Math.floor(rand() * 48), 14 + Math.floor(rand() * 17), 14)
  for (let k = 0; k < 6; k++) blob(tiles, rand, 'iron', 4 + Math.floor(rand() * 48), 4 + Math.floor(rand() * 14), 12)
  for (let k = 0; k < 7; k++) blob(tiles, rand, 'gem', 4 + Math.floor(rand() * 48), 3 + Math.floor(rand() * 22), 3)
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
  return { done: {}, idle: 0, hungry: 0, exhausted: 0, errors: [], rejected: [], wounds: 0, asked: 0 }
}

export function fresh(seed = 1) {
  const s = {
    seed, rng: seed >>> 0, t: 6 * HOUR, version: 1, tiles: generate(seed),
    seen: Array(W * H).fill(0), marks: Array(W * H).fill(0), ripe: Array(W * H).fill(0), regrow: {},
    items: [], stations: [], dwarves: [], crawlers: [], claims: {},
    stockpile: { x0: 23, y0: 27, x1: 26, y1: 29 }, hall: [28, 26],
    orders: [], plan: { priorities: ['dig', 'haul', 'harvest', 'craft', 'build', 'chop'], note: '' },
    log: [], serial: 0, migrants: 0, end: null, dawn: null, sounds: [],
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
const inPile = (s, x, y) => x >= s.stockpile.x0 && x <= s.stockpile.x1 && y >= s.stockpile.y0 && y <= s.stockpile.y1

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
        if (flood && !seen.has(i) && ['floor', 'moss', 'water', 'crack'].includes(s.tiles[i]) && !(nx === cx && ny === cy)) {
          seen.add(i)
          queue.push([nx, ny])
        }
      }
  }
}

// --- paths ----------------------------------------------------------------------------------------------
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]
/** Breadth-first distances over walkable tiles from (x, y), moving in eight directions without cutting corners. */
export function field(s, x, y) {
  const dist = new Int16Array(W * H).fill(-1)
  const prev = new Int32Array(W * H).fill(-1)
  const start = idx(x, y)
  dist[start] = 0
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
  for (const it of s.items) w += VALUE[it.kind] ?? 0
  for (const st of s.stations) if (st.built) w += STATION_VALUE[st.kind]
  return w
}
const claimed = (s, key, d) => s.claims[key] && s.claims[key] !== d.id
const spot = (id, i, dist) => ({ id, x: i % W, y: (i / W) | 0, distance: dist })
const canMake = (stock, kind) =>
  Object.entries(RECIPES)
    .filter(([, r]) => r.station === kind && Object.entries(r.inputs).every(([k, n]) => stock[k] >= n))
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
    .filter((st) => st.built && st.kind !== 'bed' && !claimed(s, st.id, d))
    .map((st) => ({ ...spot(st.id, idx(st.x, st.y), reach(idx(st.x, st.y))), kind: st.kind, canMake: canMake(stock, st.kind) }))
  const beds = s.stations.filter((st) => st.built && st.kind === 'bed' && !claimed(s, st.id, d)).map((st) => spot(st.id, idx(st.x, st.y), reach(idx(st.x, st.y))))
  const threats = s.crawlers.map((c) => ({ ...spot(c.id, idx(c.x, c.y), reach(idx(c.x, c.y))), health: c.health }))
  const others = s.dwarves
    .filter((o) => o !== d && !o.dead)
    .map((o) => ({ name: o.name, x: o.x, y: o.y, distance: f.dist[idx(o.x, o.y)], doing: o.pondering ? 'ponder' : o.job?.do ?? 'idle', hunger: round(o.hunger), health: round(o.health) }))
  const orders = [...s.orders, ...d.orders].sort((a, b) => a.t - b.t).map((o) => o.text)
  return {
    now: s.t, day: dayOf(s.t), hour: hourOf(s.t), night: isNight(s.t),
    name: d.name, trait: d.trait, x: d.x, y: d.y, hunger: round(d.hunger), rest: round(d.rest), mood: round(d.mood), health: round(d.health), carrying: d.carrying?.kind ?? null, skills: Object.fromEntries(Object.entries(d.skills).map(([k, v]) => [k, round(v)])),
    state: d.state, others, stock, priorities: s.plan.priorities, orders,
    digs: near(digs), loose: near(loose), mushrooms: near(mushrooms), trees: near(trees), sites: near(sites),
    stations: near(stations), beds: near(beds), threats: near(threats), heard: d.heard.map((h) => h.text).slice(-5),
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
  const stock = stockOf(s)
  switch (job.do) {
    case 'dig':
    case 'harvest':
    case 'chop': {
      const i = tileOf(job.id)
      if (i < 0) return `Pass a spot from ctx.${job.do === 'dig' ? 'digs' : job.do === 'harvest' ? 'mushrooms' : 'trees'} to ctx.${job.do}.`
      if (claimed(s, job.id, d)) return 'Someone else is already working there.'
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
      if (claimed(s, it.id, d)) return 'Someone else is already hauling it.'
      if (pileTile(s, field(s, it.x, it.y)) < 0) return 'The stockpile cannot be reached from that item.'
      claim(it.id)
      return go(idx(it.x, it.y), { leg: 'fetch' })
    }
    case 'build': {
      const st = s.stations.find((x) => x.id === job.id && !x.built)
      if (!st) return 'Pass a site from ctx.sites to ctx.build.'
      if (claimed(s, st.id, d)) return 'Someone else is already building it.'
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
      const st = s.stations.find((x) => x.id === job.id && x.built && x.kind !== 'bed')
      if (!st) return 'Pass a station from ctx.stations to ctx.craft.'
      if (claimed(s, st.id, d)) return 'Someone else is using that station.'
      const options = canMake(stock, st.kind)
      const recipe = job.recipe ?? options[0]
      if (!RECIPES[recipe] || RECIPES[recipe].station !== st.kind)
        return `A ${st.kind} makes ${Object.entries(RECIPES).filter(([, r]) => r.station === st.kind).map(([k]) => k).join(' or ')}.`
      if (!options.includes(recipe)) return `The stockpile lacks the inputs for ${recipe}: ${Object.entries(RECIPES[recipe].inputs).map(([k, n]) => n + ' ' + k).join(' and ')}.`
      const at = stand(s, f, idx(st.x, st.y))
      if (at < 0) return 'That station cannot be reached from here.'
      if (commit) for (const [k, n] of Object.entries(RECIPES[recipe].inputs)) take(s, k, n)
      claim(st.id)
      return go(at, { recipe })
    }
    case 'eat': {
      const kind = stock.meal ? 'meal' : stock.mushroom ? 'mushroom' : null
      if (!kind) return 'There is no meal or mushroom in the stockpile.'
      const food = s.items.find((it) => it.kind === kind && !it.holder && !it.reserved && inPile(s, it.x, it.y))
      if (f.dist[idx(food.x, food.y)] < 0) return 'The stockpile cannot be reached from here.'
      if (commit) food.reserved = d.id
      return go(idx(food.x, food.y), { food: food.id })
    }
    case 'sleep': {
      if (job.id) {
        const bed = s.stations.find((x) => x.id === job.id && x.built && x.kind === 'bed')
        if (!bed) return 'Pass a bed from ctx.beds, or call ctx.sleep() to sleep on the floor.'
        if (claimed(s, bed.id, d)) return 'Someone else sleeps in that bed.'
        claim(bed.id)
        return go(idx(bed.x, bed.y), { bed: bed.id })
      }
      return go(idx(d.x, d.y))
    }
    case 'fight': {
      const c = s.crawlers.find((x) => x.id === job.id)
      if (!c) return 'Pass a crawler from ctx.threats to ctx.fight.'
      if (f.dist[idx(c.x, c.y)] < 0) return 'That crawler cannot be reached from here.'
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
const speed = (d, skill) => (1 + (d.skills[skill] ?? 2) / 8) * (d.mood < 3 ? 0.7 : 1) * (d.hunger >= 10 ? 0.6 : 1)

// --- advancing ------------------------------------------------------------------------------------------
function advanceJob(s, d) {
  const job = d.job
  if (job.path.length) {
    job.step = (job.step ?? 0) + 1
    if (job.step < STEP) return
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
      job.work += speed(d, 'mining')
      if (++job.beat % 3 === 0) sound(s, 'pick', d)
      if (job.work < (DIG_WORK[s.tiles[job.tile]] ?? 10)) return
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
      }
      const before = s.seen.reduce((a, b) => a + b, 0)
      reveal(s, x, y)
      const opened = s.seen.reduce((a, b) => a + b, 0) - before
      if (opened > 20) chronicle(s, `${d.name} broke into a cavern.`, 'find')
      sound(s, 'rubble', d)
      return finish(s, d, 'dig')
    }
    case 'harvest':
    case 'chop': {
      job.work += speed(d, 'farming')
      if (job.work < (job.do === 'chop' ? 12 : 6)) return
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
      return finish(s, d, 'haul')
    }
    case 'build': {
      job.work += speed(d, 'building')
      if (job.work < 20) return
      const st = s.stations.find((x) => x.id === job.id)
      if (st) {
        st.built = true
        s.version++
        chronicle(s, `${d.name} built a ${st.kind}.`, 'build')
      }
      return finish(s, d, 'build')
    }
    case 'craft': {
      const r = RECIPES[job.recipe]
      job.work += speed(d, r.skill)
      if (++job.beat % 4 === 0) sound(s, r.station === 'forge' ? 'anvil' : r.station === 'kitchen' ? 'sizzle' : 'chisel', d)
      if (job.work < 16) return
      const st = s.stations.find((x) => x.id === job.id)
      for (let k = 0; k < r.count; k++) item(s, r.output, st?.x ?? d.x, st?.y ?? d.y)
      d.skills[r.skill] = Math.min(10, d.skills[r.skill] + 0.2)
      if (r.output === 'jewel') chronicle(s, `${d.name} cut a jewel.`, 'craft')
      return finish(s, d, 'craft')
    }
    case 'eat': {
      job.work += 1
      if (job.work < 4) return
      const i = s.items.findIndex((x) => x.id === job.food)
      if (i >= 0) {
        const kind = s.items[i].kind
        s.items.splice(i, 1)
        d.hunger = Math.max(0, d.hunger - (kind === 'meal' ? 7 : 4))
        d.mood = Math.min(10, d.mood + (kind === 'meal' ? 1 : 0.3))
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
      c.health -= 1 + d.skills.fighting / 5 + armed
      sound(s, 'clash', d)
      if (c.health <= 0) {
        s.crawlers = s.crawlers.filter((x) => x !== c)
        chronicle(s, `${d.name} slew a crawler.`, 'fight')
        if (hash(s.t) < 0.3) item(s, 'gem', c.x, c.y)
        return finish(s, d, 'fight')
      }
      return
    }
    case 'flee':
      return finish(s, d, 'flee')
    case 'wander':
      return finish(s, d, 'wander')
    case 'idle': {
      job.work += 1
      d.report.idle++
      if (job.work < (job.ticks ?? 8)) return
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
  const target = 7 - (d.hunger >= 7 ? 3 : 0) - (d.rest >= 8 ? 2 : 0) - (d.health < 5 ? 2 : 0)
  d.mood += (target - d.mood) / 300
  if (!d.job && !d.pondering) d.report.idle++
}

function crawlers(s) {
  const night = isNight(s.t)
  const day = dayOf(s.t)
  const cracks = []
  for (let i = 0; i < W * H; i++) if (s.tiles[i] === 'crack') cracks.push(i)
  if (night && day >= 2 && s.crawlers.length < 1 + Math.floor(day / 3) && random(s) < 0.004 * (1 + day * 0.2)) {
    const i = cracks[Math.floor(random(s) * cracks.length)]
    s.crawlers.push({ id: 'c' + ++s.serial, x: i % W, y: (i / W) | 0, fx: i % W, fy: (i / W) | 0, health: 6, cool: 0, step: 0 })
    if (s.seen[i]) chronicle(s, 'Something crawls out of the crack.', 'danger')
  }
  const alive = s.dwarves.filter((d) => !d.dead)
  for (const c of [...s.crawlers]) {
    if (!night && hourOf(s.t) === 6) {
      s.crawlers = s.crawlers.filter((x) => x !== c)
      continue
    }
    const adjacent = alive.find((d) => Math.max(Math.abs(d.x - c.x), Math.abs(d.y - c.y)) <= 1)
    if (adjacent) {
      if (++c.cool % 4 === 0) {
        adjacent.health -= 1
        adjacent.report.wounds++
        sound(s, 'hiss', adjacent)
      }
      continue
    }
    if (++c.step % 3) continue
    const f = field(s, c.x, c.y)
    let target = null
    for (const d of alive) if (f.dist[idx(d.x, d.y)] >= 0 && (!target || f.dist[idx(d.x, d.y)] < f.dist[idx(target.x, target.y)])) target = d
    let next = -1
    if (target) next = pathTo(f, idx(target.x, target.y))[0] ?? -1
    else {
      const options = []
      for (const [dx, dy] of DIRS) if (inside(c.x + dx, c.y + dy) && walkable(s, idx(c.x + dx, c.y + dy))) options.push(idx(c.x + dx, c.y + dy))
      next = options.length ? options[Math.floor(random(s) * options.length)] : -1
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
      chronicle(s, `${d.name} has fallen.`, 'death')
    }
    if (d.said && s.t - d.said.t > 48) d.said = null
  }
  crawlers(s)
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
  for (const [kind, name] of [['copper', 'the copper vein'], ['iron', 'the iron vein'], ['gem', 'the gems']]) {
    const at = nearest(kind)
    if (at) marks[name] = at
  }
  for (const st of s.stations) marks['the ' + st.kind + (s.stations.filter((x) => x.kind === st.kind).length > 1 ? ' ' + st.id : '')] = [st.x, st.y]
  for (const d of s.dwarves) if (!d.dead) marks[d.name.split(' ')[0]] = [d.x, d.y]
  return marks
}
