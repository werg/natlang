// Verdant Crown Client Controller: REST API state sync, interactive hex clicking,
// Grand Vizier Code Forge with diff & rehearsal badges, Live Diplomatic Envoys,
// Rival Intelligence, Crown Lens, Auto-Advance, and Procedural Web Audio.

import { HexMapRenderer, hexDistClient } from './hexmap.js'

const $ = (id) => document.getElementById(id)

// Procedural Web Audio Synthesizer (Zero External Files)
class RoyalAudio {
  constructor() {
    this.enabled = true
    this.ctx = null
  }
  _ctx() {
    if (!this.enabled) return null
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (AC) this.ctx = new AC()
    }
    if (this.ctx?.state === 'suspended') this.ctx.resume().catch(() => {})
    return this.ctx
  }
  _tone(freq, dur, { type = 'triangle', gain = 0.08, delay = 0, slideTo = null } = {}) {
    const ac = this._ctx()
    if (!ac) return
    const t0 = ac.currentTime + delay
    const osc = ac.createOscillator()
    const g = ac.createGain()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t0)
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur)
    g.gain.setValueAtTime(0.0001, t0)
    g.gain.linearRampToValueAtTime(gain, t0 + 0.015)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur)
    osc.connect(g)
    g.connect(ac.destination)
    osc.start(t0)
    osc.stop(t0 + dur + 0.02)
  }
  click() {
    this._tone(420, 0.06, { type: 'sine', gain: 0.05, slideTo: 280 })
  }
  coin() {
    this._tone(1180, 0.12, { type: 'sine', gain: 0.06 })
    this._tone(1560, 0.16, { type: 'sine', gain: 0.055, delay: 0.06 })
  }
  clash() {
    this._tone(210, 0.16, { type: 'sawtooth', gain: 0.07, slideTo: 95 })
    this._tone(640, 0.12, { type: 'square', gain: 0.035, delay: 0.04, slideTo: 240 })
  }
  harp() {
    ;[523.25, 659.25, 783.99, 1046.5].forEach((f, i) =>
      this._tone(f, 0.28, { type: 'triangle', gain: 0.055, delay: i * 0.065 }),
    )
  }
  fanfare() {
    ;[392, 523.25, 659.25, 783.99].forEach((f, i) =>
      this._tone(f, 0.34, { type: 'sawtooth', gain: 0.045, delay: i * 0.09 }),
    )
  }
  forge() {
    this._tone(330, 0.18, { type: 'triangle', gain: 0.08, slideTo: 495 })
    this._tone(660, 0.25, { type: 'sine', gain: 0.06, delay: 0.08 })
  }
  horn() {
    this._tone(220, 0.28, { type: 'sawtooth', gain: 0.055, slideTo: 293.66 })
    this._tone(293.66, 0.36, { type: 'sawtooth', gain: 0.055, delay: 0.16, slideTo: 440 })
  }
  wonder() {
    ;[392, 493.88, 587.33, 783.99, 987.77].forEach((f, i) =>
      this._tone(f, 0.42, { type: 'triangle', gain: 0.06, delay: i * 0.07 }),
    )
  }
}

const audio = new RoyalAudio()
const SEASON_ICONS = { Spring: '🌸', Summer: '☀', Autumn: '🍂', Winter: '❄' }

let state = null
let selectedHex = null
let activeRival = 'ironhold'
let activeTab = 'forge'
let autoTimer = null
let autonomousMode = false
let busy = false
let editorDirty = false
let lastShownEmissaryId = null

const canvas = $('hex-canvas')
const renderer = new HexMapRenderer(canvas, {
  onHover: handleHover,
  onClick: handleHexClick,
})

function toast(msg) {
  const el = $('toast')
  el.textContent = msg
  el.classList.remove('hidden')
  clearTimeout(toast._t)
  toast._t = setTimeout(() => el.classList.add('hidden'), 3200)
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    method: opts.method || 'GET',
    headers: opts.body ? { 'Content-Type': 'application/json' } : undefined,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok && !data.problems) {
    throw new Error(data.error || data.message || `HTTP ${res.status}`)
  }
  return { ok: res.ok, status: res.status, data }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Single-pass TypeScript Syntax Highlighter tailored for Verdant Crown Sovereign Doctrines
const TS_KEYWORDS = new Set([
  'const',
  'let',
  'var',
  'if',
  'else',
  'for',
  'of',
  'in',
  'while',
  'do',
  'return',
  'await',
  'async',
  'function',
  'new',
  'true',
  'false',
  'null',
  'undefined',
  'as',
  'type',
  'interface',
  'break',
  'continue',
  'typeof',
  'switch',
  'case',
  'default',
  'try',
  'catch',
  'throw',
])

const TS_TYPES = new Set([
  'KingdomId',
  'Biome',
  'SeasonName',
  'UnitKind',
  'BuildingKind',
  'TechId',
  'WonderId',
  'TreatyKind',
  'TreatyProposalKind',
  'SpyKind',
  'CongressVoteChoice',
  'TurnOrder',
  'SovereignCtx',
  'Set',
  'Map',
  'Math',
  'Object',
  'Array',
  'Number',
  'String',
])

const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\])*`)|(\bctx\.(gameTheory|auctions|congress|logistics|economics|diplomacy)(?:\.([A-Za-z_$][\w$]*))?)|(\bctx\.([A-Za-z_$][\w$]*))|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_$][\w$]*)\b/g

function highlightTypeScript(code) {
  const src = String(code ?? '')
  let out = ''
  let lastIdx = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > lastIdx) {
      out += escapeHtml(src.slice(lastIdx, m.index))
    }
    if (m[1]) {
      out += `<span class="ts-comment">${escapeHtml(m[1])}</span>`
    } else if (m[2]) {
      out += `<span class="ts-str">${escapeHtml(m[2])}</span>`
    } else if (m[3]) {
      const ns = escapeHtml(m[4])
      const fn = m[5] ? `.<span class="ts-api-fn">${escapeHtml(m[5])}</span>` : ''
      out += `<span class="ts-ctx">ctx</span>.<span class="ts-api-ns">${ns}</span>${fn}`
    } else if (m[6]) {
      const prop = escapeHtml(m[7])
      const isAction = /^(decide|moveArmy|recruit|build|research|buildWonder|hireMercenary|swayFreeCity|proposeTreaty|sendCaravan|spy|bidAuction|voteCongress|hexDist|neighbors|stepToward|orders)$/.test(
        m[7],
      )
      out += `<span class="ts-ctx">ctx</span>.<span class="${isAction ? 'ts-api-fn' : 'ts-api-ns'}">${prop}</span>`
    } else if (m[8]) {
      out += `<span class="ts-num">${escapeHtml(m[8])}</span>`
    } else if (m[9]) {
      const word = m[9]
      if (TS_KEYWORDS.has(word)) {
        out += `<span class="ts-kw">${escapeHtml(word)}</span>`
      } else if (TS_TYPES.has(word)) {
        out += `<span class="ts-type">${escapeHtml(word)}</span>`
      } else if (src[m.index + word.length] === '(') {
        out += `<span class="ts-fn">${escapeHtml(word)}</span>`
      } else {
        out += escapeHtml(word)
      }
    }
    lastIdx = TS_TOKEN_RE.lastIndex
  }
  if (lastIdx < src.length) {
    out += escapeHtml(src.slice(lastIdx))
  }
  return out
}

function syncCodeHighlight() {
  const ed = $('doctrine-editor')
  const hl = $('doctrine-highlight')
  if (!ed || !hl) return
  const val = ed.value || ''
  hl.innerHTML = highlightTypeScript(val) + (val.endsWith('\n') ? ' ' : '\n')
  hl.scrollTop = ed.scrollTop
  hl.scrollLeft = ed.scrollLeft
}

function getTile(q, r) {
  return state?.hexes?.find((h) => h.q === q && h.r === r) || null
}

function handleHover(coord, px, py) {
  const tip = $('hex-tooltip')
  if (!coord || !state) {
    tip.classList.add('hidden')
    return
  }
  const tile = getTile(coord.q, coord.r)
  if (!tile) {
    tip.classList.add('hidden')
    return
  }
  const city = state.cities.find((c) => c.q === coord.q && c.r === coord.r)
  const army = state.armies.find((a) => a.q === coord.q && a.r === coord.r)
  const ownerName = tile.ownerId ? state.meta[tile.ownerId]?.name : 'Unclaimed'
  const lines = [
    `<strong>${tile.biome.toUpperCase()} (${coord.q}, ${coord.r})</strong>`,
    `Realm: ${escapeHtml(ownerName)} · Def +${Math.round(tile.defenseBonus * 100)}%`,
    `Yield: ${tile.yieldGold}g / ${tile.yieldGrain}gr / ${tile.yieldIron}ir`,
  ]
  if (tile.frozenPass) {
    lines.push(`<span style="color:#bae6fd">❄ Frozen Mountain Pass — impassable until Spring thaw!</span>`)
  }
  if (tile.hasRelic) {
    lines.push(`<span style="color:#5eead4">✦ Ancient Relic: ${escapeHtml(tile.relicName || 'Shrine')} (+14 CP)</span>`)
  }
  if (city) {
    const wonderName = city.wonder ? state.wonderCatalog?.[city.wonder]?.name : null
    lines.push(
      `<strong>🏰 ${escapeHtml(city.name)}</strong> (${city.hp}/${city.maxHp} HP)${
        city.isFreeCity ? ` · Free City (Sway: ${city.swayCostGold}g/${city.swayCostInfluence}inf)` : ''
      }${city.buildings.length ? ' · ' + city.buildings.join(', ') : ''}${
        wonderName ? `<br/><span style="color:#fef08a">★ Wonder: ${escapeHtml(wonderName)}</span>` : ''
      }`,
    )
  }
  if (army) {
    const spec = state.unitStats[army.kind]
    lines.push(
      `<strong>⚔ ${escapeHtml(state.meta[army.ownerId]?.name)} ${escapeHtml(spec?.name || army.kind)}</strong> — Str ${army.strength}/${army.maxStrength}, Moves ${army.movesLeft}`,
    )
  }
  tip.innerHTML = lines.join('<br/>')
  tip.classList.remove('hidden')
  const tipW = tip.offsetWidth || 230
  const tipH = tip.offsetHeight || 110
  const maxX = Math.max(8, canvas.clientWidth - tipW - 10)
  const maxY = Math.max(8, canvas.clientHeight - tipH - 10)
  const left = px + 16 > maxX ? Math.max(8, px - tipW - 14) : Math.max(8, px + 16)
  const top = py + 16 > maxY ? Math.max(8, py - tipH - 14) : Math.max(8, py + 16)
  tip.style.left = `${left}px`
  tip.style.top = `${top}px`
}

async function handleHexClick(coord) {
  if (!state) return
  audio.click()

  // If a friendly Aurelia army with moves is already selected and we clicked a reachable tile -> MOVE/ATTACK!
  if (selectedHex) {
    const selArmy = state.armies.find(
      (a) => a.q === selectedHex.q && a.r === selectedHex.r && a.ownerId === 'aurelia' && a.movesLeft > 0,
    )
    const clickedTile = getTile(coord.q, coord.r)
    if (
      selArmy &&
      clickedTile?.passable &&
      !(coord.q === selArmy.q && coord.r === selArmy.r) &&
      hexDistClient(selArmy.q, selArmy.r, coord.q, coord.r) <= selArmy.movesLeft
    ) {
      const friendlyHere = state.armies.find((a) => a.q === coord.q && a.r === coord.r && a.ownerId === 'aurelia')
      if (!friendlyHere) {
        try {
          const { ok, data } = await api('/api/action', {
            method: 'POST',
            body: { type: 'move', armyId: selArmy.id, q: coord.q, r: coord.r },
          })
          if (ok && data.state) {
            applyState(data.state, { triggerAnimations: true })
            selectedHex = { q: coord.q, r: coord.r }
            renderer.setSelectedHex(selectedHex)
            renderSelectionPanel()
            if (data.state.animations?.some((a) => a.kind === 'battle')) audio.clash()
            else if (data.state.animations?.some((a) => a.kind === 'relic')) audio.harp()
            toast(data.message || 'Army marched!')
            return
          } else {
            toast(data.message || 'Move blocked.')
          }
        } catch (err) {
          toast(err.message)
        }
      }
    }
  }

  selectedHex = coord
  renderer.setSelectedHex(selectedHex)
  renderSelectionPanel()
}

function applyState(nextState, { triggerAnimations = false } = {}) {
  state = nextState
  renderer.setState(state, { triggerAnimations })
  renderAll()
}

function renderAll() {
  if (!state) return
  const me = state.kingdoms.aurelia
  const sName = state.seasonName || state.event.seasonName || 'Spring'
  const sIcon = SEASON_ICONS[sName] || '✦'
  $('season-badge').textContent = `${sIcon} Season ${Math.min(state.season, state.maxSeasons)} / ${state.maxSeasons} · ${sName}`
  $('event-name').textContent = `${state.event.name} — ${state.event.effect}`
  if ($('season-rule')) {
    $('season-rule').textContent = state.event.seasonRule || state.seasonRules?.[sName] || ''
  }
  $('event-pill').textContent = `${sIcon} ${sName}`

  const techCount = (me.techs || []).length
  const wonderCount = Object.keys(state.wondersBuilt || {}).length
  if ($('btn-tech-wonders')) {
    $('btn-tech-wonders').textContent = `🏛 Tech ${techCount}/6 · ★ ${wonderCount}/3`
  }

  $('res-gold').textContent = me.gold
  $('res-grain').textContent = me.grain
  $('res-iron').textContent = me.iron
  $('res-inf').textContent = me.influence
  $('res-cp').textContent = `${me.crownPoints} / ${state.victoryTarget}`
  $('cp-fill').style.width = `${Math.min(100, Math.round((me.crownPoints / state.victoryTarget) * 100))}%`
  $('chk-vizier').checked = Boolean(state.autoVizier)

  const latestChron = state.chronicle?.[0]
  if (latestChron) {
    $('chron-headline').textContent = latestChron.headline
    $('chron-subline').textContent = latestChron.subline
  }

  const ver = state.doctrine?.current?.version || 1
  $('doctrine-ver-pill').textContent = `v${ver}`
  $('forge-ver-label').textContent = `v${ver}`

  renderSelectionPanel()
  renderContinentalSealBanner()
  renderStandings()
  renderTurnLog()
  renderForgeDrawer()
  renderObservatoryDrawer()
  renderTechAndWondersDrawer()
  renderDiplomacyDrawer()
  renderIntelDrawer()
  renderEmissaryModal()
  renderVictoryModal()
}

function renderContinentalSealBanner() {
  const banner = $('continental-seal-banner')
  if (!banner || !state) return
  const auc = state.activeAuction
  const cong = state.activeCongress
  const dec = state.activeDecree

  if (!auc && !cong && !dec) {
    banner.classList.add('hidden')
    banner.innerHTML = ''
    return
  }

  const cards = []
  const me = state.kingdoms.aurelia

  if (auc) {
    const defaultBid = auc.myBid || Math.min(me.gold, Math.max(auc.reserveGold, Math.round(auc.estimatedValueGold * 0.75)))
    const canAfford = me.gold + (auc.myBid || 0) >= auc.reserveGold
    cards.push(`
      <div class="seal-card seal-auction">
        <div class="seal-emblem seal-emblem-gold">⚖</div>
        <div class="seal-content">
          <div class="seal-kicker">Sealed Continental Auction · First-Price Bid</div>
          <div class="seal-title">${escapeHtml(auc.name)} <span class="pill">+${auc.crownPoints} CP</span></div>
          <div class="seal-desc">${escapeHtml(auc.description)} · Reserve ${auc.reserveGold}g · Est. ${auc.estimatedValueGold}g · ${auc.bidderCount} sealed bid(s)</div>
          <div class="seal-actions">
            <input type="number" id="hud-auction-bid" class="seal-input" min="${auc.reserveGold}" max="${me.gold + (auc.myBid || 0)}" value="${Math.max(auc.reserveGold, defaultBid)}" />
            <button type="button" class="btn btn-sm btn-gold" id="btn-hud-bid" ${canAfford ? '' : 'disabled'}>
              ${auc.myBid ? `Update Bid (${auc.myBid}g)` : 'Submit Sealed Bid'}
            </button>
          </div>
        </div>
      </div>
    `)
  }

  if (cong) {
    const defaultWt = cong.myVote?.weight || Math.min(me.influence, Math.max(1, Math.min(14, Math.floor(me.influence * 0.35))))
    const maxInf = me.influence + (cong.myVote?.weight || 0)
    const targetTag = cong.targetName ? ` · Target: ${escapeHtml(cong.targetName)}` : ''
    cards.push(`
      <div class="seal-card seal-congress">
        <div class="seal-emblem seal-emblem-emerald">🏛</div>
        <div class="seal-content">
          <div class="seal-kicker">Continental Congress Resolution · Vote Live</div>
          <div class="seal-title">${escapeHtml(cong.name)}${targetTag}</div>
          <div class="seal-desc">${escapeHtml(cong.description)} · Tally: <strong>${cong.ayeTotal} Aye</strong> vs <strong>${cong.nayTotal} Nay</strong>${
            cong.myVote ? ` · Your Vote: ${cong.myVote.choice.toUpperCase()} (${cong.myVote.weight} Inf)` : ''
          }</div>
          <div class="seal-actions">
            <input type="number" id="hud-congress-weight" class="seal-input" min="1" max="${Math.max(1, maxInf)}" value="${Math.max(1, defaultWt)}" title="Influence weight to spend" />
            <button type="button" class="btn btn-sm btn-emerald" id="btn-hud-aye" ${maxInf >= 1 ? '' : 'disabled'}>✓ Vote Aye</button>
            <button type="button" class="btn btn-sm btn-crimson" id="btn-hud-nay" ${maxInf >= 1 ? '' : 'disabled'}>✕ Vote Nay</button>
          </div>
        </div>
      </div>
    `)
  }

  if (dec && !cong) {
    const left = Math.max(0, dec.expiresSeason - state.season + 1)
    const targetTag = dec.targetName ? ` (${escapeHtml(dec.targetName)})` : ''
    cards.push(`
      <div class="seal-card seal-decree">
        <div class="seal-emblem seal-emblem-gold">📜</div>
        <div class="seal-content">
          <div class="seal-kicker">Active Continental Law · ${left}s left</div>
          <div class="seal-title">${escapeHtml(dec.name)}${targetTag}</div>
          <div class="seal-desc">${escapeHtml(dec.description)}</div>
        </div>
      </div>
    `)
  }

  banner.innerHTML = cards.join('')
  banner.classList.remove('hidden')

  $('btn-hud-bid')?.addEventListener('click', async () => {
    const bidVal = Number($('hud-auction-bid')?.value || 0)
    try {
      const { ok, data } = await api('/api/auction', {
        method: 'POST',
        body: { auctionId: auc.id, goldBid: bidVal },
      })
      if (ok && data.state) {
        audio.coin()
        applyState(data.state)
        toast(data.message)
      } else {
        toast(data.message || 'Could not place sealed bid.')
      }
    } catch (err) {
      toast(err.message)
    }
  })

  const castVote = async (choice) => {
    const wt = Number($('hud-congress-weight')?.value || 1)
    try {
      const { ok, data } = await api('/api/congress', {
        method: 'POST',
        body: { choice, influenceWeight: wt },
      })
      if (ok && data.state) {
        audio.harp()
        applyState(data.state)
        toast(data.message)
      } else {
        toast(data.message || 'Could not cast Congress vote.')
      }
    } catch (err) {
      toast(err.message)
    }
  }
  $('btn-hud-aye')?.addEventListener('click', () => castVote('aye'))
  $('btn-hud-nay')?.addEventListener('click', () => castVote('nay'))
}

function renderSelectionPanel() {
  const title = $('sel-title')
  const coords = $('sel-coords')
  const body = $('sel-body')
  if (!selectedHex || !state) {
    title.textContent = 'Imperial Map Command'
    coords.textContent = 'Click any hex'
    return
  }
  const tile = getTile(selectedHex.q, selectedHex.r)
  const city = state.cities.find((c) => c.q === selectedHex.q && c.r === selectedHex.r)
  const army = state.armies.find((a) => a.q === selectedHex.q && a.r === selectedHex.r)
  coords.textContent = `(${selectedHex.q}, ${selectedHex.r})`

  const parts = []
  if (city) {
    title.textContent = `🏰 ${city.name}`
    const owner = city.ownerId ? state.meta[city.ownerId]?.name : 'Independent Free City'
    const wonderObj = city.wonder ? state.wonderCatalog?.[city.wonder] : null
    parts.push(
      `<div><strong>${escapeHtml(owner)}</strong> · HP ${city.hp}/${city.maxHp} · Buildings: ${
        city.buildings.length ? city.buildings.join(', ') : 'None'
      }</div>`,
    )
    if (wonderObj) {
      parts.push(`<div class="wonder-owner-banner">★ World Wonder: ${escapeHtml(wonderObj.name)}</div>`)
    }
    if (city.isFreeCity) {
      parts.push(
        `<p class="muted">An autonomous Free City. Conquer it by force, or peacefully sway its council with Influence &amp; Gold!</p>`,
      )
      parts.push(
        `<button class="btn btn-sm btn-emerald" data-act="sway_city" data-city="${city.id}">
          🕊 Sway Free City (${city.swayCostGold}g / ${city.swayCostInfluence}inf)
        </button>`,
      )
    }
    if (city.ownerId === 'aurelia') {
      parts.push(`<div class="muted">Muster Army or Hire Mercenaries:</div>`)
      const unitBtns = Object.values(state.unitStats)
        .filter((u) => u.kind !== 'mercenary')
        .map(
          (u) =>
            `<button class="btn btn-sm" data-act="recruit" data-city="${city.id}" data-kind="${u.kind}">
              ${u.name} (${u.gold}g${u.iron ? `/${u.iron}ir` : ''})
            </button>`,
        )
        .join('')
      const mercBtn = `<button class="btn btn-sm btn-parchment" data-act="hire_mercenary" data-city="${city.id}" title="Immediate Str 26 Free Company ready to march!">
        ⚔ Free Company (${state.mercenaryCost || 65}g)
      </button>`
      parts.push(`<div class="action-grid">${unitBtns}${mercBtn}</div>`)

      parts.push(`<div class="muted">Construct Upgrade:</div>`)
      const bBtns = Object.values(state.buildingStats)
        .filter((b) => !city.buildings.includes(b.kind))
        .map(
          (b) =>
            `<button class="btn btn-sm" data-act="build" data-city="${city.id}" data-building="${b.kind}">
              ${b.name} (${b.gold}g${b.iron ? `/${b.iron}ir` : ''})
            </button>`,
        )
        .join('')
      parts.push(`<div class="action-grid">${bBtns || '<span class="muted">Fully upgraded!</span>'}</div>`)

      // Caravan options
      const partners = state.treaties
        .filter((t) => (t.a === 'aurelia' || t.b === 'aurelia') && (t.kind === 'trade_pact' || t.kind === 'alliance'))
        .map((t) => (t.a === 'aurelia' ? t.b : t.a))
      const destCities = state.cities.filter(
        (c) => c.id !== city.id && c.ownerId && (c.ownerId === 'aurelia' || partners.includes(c.ownerId)),
      )
      if (destCities.length > 0) {
        const bestDest = destCities.find((c) => c.ownerId !== 'aurelia') || destCities[0]
        parts.push(
          `<button class="btn btn-sm btn-gold" data-act="caravan" data-from="${city.id}" data-to="${bestDest.id}">
            🐪 Send Trade Caravan → ${escapeHtml(bestDest.name)} (15g)
          </button>`,
        )
      }
    }
  } else if (army) {
    const spec = state.unitStats[army.kind]
    title.textContent = `⚔ ${spec?.name || army.kind}`
    parts.push(
      `<div><strong>${escapeHtml(state.meta[army.ownerId]?.name)}</strong> · Strength ${army.strength}/${army.maxStrength} · Moves Left: ${army.movesLeft}</div>`,
    )
    if (army.ownerId === 'aurelia' && army.movesLeft > 0) {
      parts.push(`<p class="muted">Click any glowing emerald hex on the map to march, claim a Relic, or engage!</p>`)
    }
  } else if (tile) {
    title.textContent = `${tile.biome.toUpperCase()} Tile`
    parts.push(
      `<div>Defense +${Math.round(tile.defenseBonus * 100)}% · Yield ${tile.yieldGold}g / ${tile.yieldGrain}gr / ${tile.yieldIron}ir</div>`,
    )
    if (tile.frozenPass) {
      parts.push(`<div style="color:#bae6fd">❄ Frozen Mountain Pass — snowbound until Spring thaw!</div>`)
    }
    if (tile.hasRelic) {
      parts.push(`<div style="color:#5eead4">✦ Unclaimed Ancient Relic: ${escapeHtml(tile.relicName)} (+14 Crown Points!)</div>`)
    }
  }

  body.innerHTML = parts.join('')
  body.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const act = btn.dataset.act
      let payload = null
      if (act === 'recruit') payload = { type: 'recruit', cityId: btn.dataset.city, unitKind: btn.dataset.kind }
      else if (act === 'hire_mercenary') payload = { type: 'hire_mercenary', cityId: btn.dataset.city }
      else if (act === 'sway_city') payload = { type: 'sway_city', cityId: btn.dataset.city }
      else if (act === 'build') payload = { type: 'build', cityId: btn.dataset.city, building: btn.dataset.building }
      else if (act === 'caravan') payload = { type: 'caravan', fromCityId: btn.dataset.from, toCityId: btn.dataset.to }
      if (!payload) return
      try {
        const { ok, data } = await api('/api/action', { method: 'POST', body: payload })
        if (ok && data.state) {
          if (act === 'sway_city') audio.harp()
          else audio.coin()
          applyState(data.state, { triggerAnimations: true })
          toast(data.message)
        } else {
          toast(data.message || 'Action could not be executed.')
        }
      } catch (err) {
        toast(err.message)
      }
    })
  })
}

function renderStandings() {
  const list = $('standings-list')
  const ranked = Object.values(state.kingdoms).sort((a, b) => b.crownPoints - a.crownPoints)
  list.innerHTML = ranked
    .map((k) => {
      const m = state.meta[k.id]
      const citiesCount = state.cities.filter((c) => c.ownerId === k.id).length
      const armiesCount = state.armies.filter((a) => a.ownerId === k.id).length
      const intel = state.rivalIntel?.[k.id]
      const treaty = intel?.treaty || null
      return `<div class="kingdom-row ${k.id === 'aurelia' ? 'is-player' : ''}">
        <div class="k-top">
          <span><span class="k-dot" style="background:${m.color}"></span>${escapeHtml(m.name)}</span>
          <span>${k.crownPoints} CP</span>
        </div>
        <div class="k-meta">
          <span>🏰 ${citiesCount} · ⚔ ${armiesCount} · ✦ ${k.relics}</span>
          ${treaty ? `<span class="treaty-badge treaty-${treaty}">${treaty.replace('_', ' ')}</span>` : '<span>Your Realm</span>'}
        </div>
        ${
          k.id !== 'aurelia'
            ? `<div class="k-actions">
                <button class="btn btn-sm btn-parchment" data-envoy="${k.id}">🕊 Envoy</button>
                <button class="btn btn-sm" data-spy="${k.id}" data-kind="scout">👁 Scout (15g)</button>
                <button class="btn btn-sm" data-spy="${k.id}" data-kind="sabotage">🗡 Sabotage (30g)</button>
              </div>`
            : ''
        }
      </div>`
    })
    .join('')

  list.querySelectorAll('button[data-envoy]').forEach((b) =>
    b.addEventListener('click', () => {
      activeRival = b.dataset.envoy
      openDrawer('diplomacy')
    }),
  )
  list.querySelectorAll('button[data-spy]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const { ok, data } = await api('/api/action', {
          method: 'POST',
          body: { type: 'spy', rivalId: b.dataset.spy, spyKind: b.dataset.kind },
        })
        if (ok && data.state) {
          audio.forge()
          applyState(data.state, { triggerAnimations: true })
          toast(data.message)
          if (b.dataset.kind === 'scout') openDrawer('intel')
        } else {
          toast(data.message || 'Espionage failed.')
        }
      } catch (err) {
        toast(err.message)
      }
    }),
  )
}

function renderTurnLog() {
  const el = $('turn-log')
  const entries = [...(state.turnLog || [])].reverse().slice(0, 16)
  if (entries.length === 0) {
    el.innerHTML = '<div class="muted">No dispatches yet. Issue commands or end Season 1.</div>'
    return
  }
  el.innerHTML = entries
    .map((e) => `<div class="log-entry"><strong>S${e.season}:</strong> ${escapeHtml(e.text)}</div>`)
    .join('')
}

function renderDiffHtml(diff) {
  if (!diff || diff.length === 0) return '<span class="diff-same">(no changes)</span>'
  return diff
    .map((d) => {
      const cls = d.kind === 'add' ? 'diff-add' : d.kind === 'del' ? 'diff-del' : 'diff-same'
      const prefix = d.kind === 'add' ? '+' : d.kind === 'del' ? '-' : ' '
      return `<span class="${cls}"><span class="diff-prefix">${prefix}</span>${highlightTypeScript(d.line)}</span>`
    })
    .join('')
}

function renderRehearsalBadges(rehearsal) {
  if (!rehearsal?.results?.length) return ''
  return rehearsal.results
    .map(
      (r) =>
        `<span class="r-badge ${r.ok ? 'pass' : 'fail'}" title="${escapeHtml(r.problem || 'Passed')}">
          ${r.ok ? '✓' : '✕'} ${escapeHtml(r.label)}
        </span>`,
    )
    .join('')
}

function renderForgeDrawer() {
  const doc = state.doctrine
  if (!doc) return

  const strip = $('forge-live-strip')
  if (strip && state.codingLoops) {
    const chips = Object.values(state.codingLoops)
      .filter(Boolean)
      .map(
        (l) =>
          `<span class="stage-pill stage-${escapeHtml(l.stage || 'idle')}" title="${escapeHtml(l.lastNote || '')}">
            <span class="k-dot" style="background:${l.color};margin-right:2px"></span>
            ${escapeHtml(l.kingdomName.split(' ')[0])} v${l.version} · ${escapeHtml(l.stage || 'idle')}
          </span>`,
      )
      .join('')
    strip.innerHTML = `<div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap"><strong>Live Sovereign Loops:</strong> ${chips}</div>
      <button type="button" class="btn btn-sm btn-ghost" id="btn-jump-obs">Payoff Matrix ▸</button>`
    $('btn-jump-obs')?.addEventListener('click', () => openDrawer('observatory'))
  }

  if (!editorDirty) {
    $('doctrine-editor').value = doc.current?.code || ''
    syncCodeHighlight()
  }

  $('active-directives').innerHTML = (state.directives || [])
    .map((d) => `<span class="dir-pill">📜 ${escapeHtml(d)}</span>`)
    .join('')

  const propBox = $('proposal-box')
  if (doc.pendingProposal) {
    propBox.classList.remove('hidden')
    $('proposal-note').textContent = `${doc.pendingProposal.note} (${doc.pendingProposal.model} · ${doc.pendingProposal.latencyMs}ms)`
    $('proposal-badges').innerHTML = renderRehearsalBadges(doc.pendingProposal.rehearsal)
    $('proposal-diff').innerHTML = renderDiffHtml(doc.pendingProposal.diff)
  } else {
    propBox.classList.add('hidden')
  }

  $('doctrine-history').innerHTML = [...(doc.history || [])]
    .reverse()
    .map(
      (rev) => `<div class="hist-item">
        <div>
          <strong>v${rev.version}</strong> ${rev.accepted ? '✓' : '✕ Rejected'} · ${escapeHtml(rev.note)}
          <div class="muted">by ${escapeHtml(rev.author)}</div>
        </div>
        ${
          rev.accepted && rev.version !== doc.current?.version
            ? `<button class="btn btn-sm" data-rollback="${rev.version}">Restore v${rev.version}</button>`
            : `<span class="pill pill-emerald">${rev.version === doc.current?.version ? 'Active' : 'Rejected'}</span>`
        }
      </div>`,
    )
    .join('')

  $('doctrine-history')
    .querySelectorAll('button[data-rollback]')
    .forEach((b) =>
      b.addEventListener('click', async () => {
        try {
          const { ok, data } = await api('/api/rollback', { method: 'POST', body: { version: Number(b.dataset.rollback) } })
          if (ok && data.state) {
            editorDirty = false
            audio.forge()
            applyState(data.state)
            toast(`Rolled back to doctrine v${data.revision.version}.`)
          }
        } catch (err) {
          toast(err.message)
        }
      }),
    )
}

function renderCrownPointsChart() {
  const wrap = $('obs-cp-chart')
  if (!wrap || !state?.kingdoms) return
  const ids = ['aurelia', 'ironhold', 'azure', 'sylvan']
  const series = ids.map((id) => {
    const k = state.kingdoms[id]
    const rawHist = k?.crownPointHistory?.length
      ? k.crownPointHistory
      : state.analytics?.crownPointHistory?.[id] || [{ season: state.season, cp: k?.crownPoints || 0 }]
    return {
      id,
      name: state.meta?.[id]?.name || id,
      color: state.meta?.[id]?.color || '#e6bf64',
      cp: k?.crownPoints || 0,
      points: rawHist,
    }
  })

  const allSeasons = series.flatMap((s) => s.points.map((p) => p.season))
  const minS = Math.min(1, ...allSeasons)
  const maxS = Math.max(minS + 3, state.season, ...allSeasons)
  const targetCp = state.victoryTarget || 120
  const maxCp = Math.max(targetCp, ...series.flatMap((s) => s.points.map((p) => p.cp)) , 60)

  const W = 640
  const H = 185
  const padL = 38
  const padR = 26
  const padT = 16
  const padB = 26
  const plotW = W - padL - padR
  const plotH = H - padT - padB

  const xOf = (s) => padL + ((s - minS) / Math.max(1, maxS - minS)) * plotW
  const yOf = (cp) => padT + plotH - (Math.max(0, cp) / maxCp) * plotH

  const gridTicks = [0, 30, 60, 90, 120]
  const gridSvg = gridTicks
    .filter((v) => v <= maxCp)
    .map((v) => {
      const y = yOf(v).toFixed(1)
      const isTarget = v === targetCp
      return `
        <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}"
          stroke="${isTarget ? 'rgba(247, 217, 139, 0.55)' : 'rgba(255, 255, 255, 0.08)'}"
          stroke-width="${isTarget ? '1.3' : '1'}"
          ${isTarget ? 'stroke-dasharray="5 4"' : ''} />
        <text x="${padL - 7}" y="${Number(y) + 3.5}" text-anchor="end"
          fill="${isTarget ? '#f7d98b' : '#8aa69c'}" font-size="10">${v}</text>
      `
    })
    .join('')

  const seasonStep = maxS - minS > 10 ? 2 : 1
  const xTicks = []
  for (let s = minS; s <= maxS; s += seasonStep) {
    const x = xOf(s).toFixed(1)
    xTicks.push(`<text x="${x}" y="${H - 7}" text-anchor="middle" fill="#8aa69c" font-size="10">S${s}</text>`)
  }

  const linesSvg = series
    .map((s) => {
      const pts = s.points.map((p) => `${xOf(p.season).toFixed(1)},${yOf(p.cp).toFixed(1)}`)
      const last = s.points[s.points.length - 1]
      const lx = xOf(last.season).toFixed(1)
      const ly = yOf(last.cp).toFixed(1)
      let area = ''
      if (s.id === 'aurelia' && s.points.length >= 2) {
        const first = s.points[0]
        const base = (padT + plotH).toFixed(1)
        area = `<polygon points="${xOf(first.season).toFixed(1)},${base} ${pts.join(' ')} ${lx},${base}" fill="rgba(36, 180, 126, 0.14)" />`
      }
      const polyline =
        pts.length >= 2
          ? `<polyline fill="none" stroke="${s.color}" stroke-width="${s.id === 'aurelia' ? '2.8' : '2'}" stroke-linecap="round" stroke-linejoin="round" points="${pts.join(' ')}" />`
          : ''
      const dots = s.points
        .map(
          (p, idx) =>
            `<circle cx="${xOf(p.season).toFixed(1)}" cy="${yOf(p.cp).toFixed(1)}" r="${
              idx === s.points.length - 1 ? (s.id === 'aurelia' ? '4.5' : '3.6') : '2'
            }" fill="${s.color}" stroke="#091512" stroke-width="1.2">
              <title>${escapeHtml(s.name)} — Season ${p.season}: ${p.cp} CP</title>
            </circle>`,
        )
        .join('')
      return `${area}${polyline}${dots}`
    })
    .join('')

  const legendHtml = [...series]
    .sort((a, b) => b.cp - a.cp)
    .map(
      (s) => `<span class="cp-legend-item">
        <span class="k-dot" style="background:${s.color};margin-right:3px"></span>
        <span>${escapeHtml(s.name.split(' ')[0])}</span>
        <strong style="color:${s.color}">${s.cp} CP</strong>
      </span>`,
    )
    .join('')

  wrap.innerHTML = `
    <svg class="cp-chart-svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Crown Points History Line Chart">
      ${gridSvg}
      <text x="${W - padR}" y="${(yOf(targetCp) - 4).toFixed(1)}" text-anchor="end" fill="#f7d98b" font-size="9.5" font-weight="700">♛ 120 CP Victory</text>
      ${xTicks.join('')}
      ${linesSvg}
    </svg>
    <div class="cp-chart-legend">${legendHtml}</div>
  `
}

function renderObservatoryDrawer() {
  renderCrownPointsChart()
  const analytics = state?.analytics
  const cwEl = $('obs-coalition-winter')
  const pmEl = $('obs-payoff-matrix')
  const roiEl = $('obs-roi-table')
  const loopsEl = $('obs-coding-loops')
  const feedEl = $('obs-coding-feed')
  if (!analytics || !cwEl || !pmEl || !roiEl || !loopsEl || !feedEl) return

  // 1. Coalition Equilibrium & Winter Logistics Cards
  const ct = analytics.coalitionThreat
  const wf = analytics.winterForecast
  const threatCls =
    ct?.threatLevel === 'critical' ? 'threat-critical' : ct?.threatLevel === 'high' ? 'threat-high' : ''
  const winterCls = wf && wf.seasonsUntilWinter <= 1 && wf.exposedArmies?.length ? 'winter-alert' : ''

  cwEl.innerHTML = `
    <div class="obs-card ${threatCls}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>⚖ Coalition Equilibrium</strong>
        <span class="pill">${escapeHtml((ct?.threatLevel || 'low').toUpperCase())}</span>
      </div>
      <div>Leader: <strong>${escapeHtml(ct?.leaderName || '—')}</strong> (${ct?.leaderCp ?? 0} CP · +${ct?.cpPerSeason ?? 0}/s)</div>
      <div class="muted">
        Est. Victory: ${ct?.seasonsToLeaderVictory ?? '—'}s ·
        ${
          ct?.coalitionRequired
            ? `<strong style="color:#fde047">Anti-Leader Coalition Required!</strong> (${(ct.recommendedAllies || [])
                .map((id) => state.meta[id]?.name || id)
                .join(', ') || 'Sabotage'})`
            : `Recommended: ${escapeHtml((ct?.recommendedAction || 'expand').replace(/_/g, ' '))}`
        }
      </div>
    </div>
    <div class="obs-card ${winterCls}">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <strong>❄ Winter Logistics Forecast</strong>
        <span class="pill">${wf?.isWinterNow ? 'WINTER ACTIVE' : `${wf?.seasonsUntilWinter ?? 0}s to Winter`}</span>
      </div>
      <div>Mountain Passes Freezing: <strong>${wf?.frozenPasses?.length ?? 0}</strong> · Attrition: -${wf?.attritionPerSeason ?? 4} Str</div>
      <div class="muted">
        ${
          wf?.exposedArmies?.length
            ? `<strong style="color:#bae6fd">${wf.exposedArmies.length} Exposed Armies</strong> (-${wf.totalProjectedAttrition} projected Str): ${escapeHtml(wf.exposedArmies.join(', '))}`
            : 'All deployed armies currently sheltered or within supply range.'
        }
      </div>
    </div>
  `

  // 2. 4-Season Game-Theoretic Payoff Matrix Table
  const strategies = [
    { key: 'tradePact', label: 'Trade Pact' },
    { key: 'alliance', label: 'Alliance' },
    { key: 'war', label: 'War' },
    { key: 'sabotage', label: 'Sabotage' },
    { key: 'neutrality', label: 'Neutrality' },
  ]
  const rows = (analytics.payoffs || [])
    .map((m) => {
      const meta = state.meta[m.rivalId]
      const cells = strategies
        .map(({ key }) => {
          const p = m[key]
          if (!p) return '<td>—</td>'
          const isBest = m.bestStrategy === key
          const cpSign = p.expectedCp >= 0 ? '+' : ''
          const gSign = p.expectedGold >= 0 ? '+' : ''
          const cpCls = p.expectedCp > 0 ? 'pos' : p.expectedCp < 0 ? 'neg' : ''
          return `<td title="${escapeHtml(p.rationale)}">
            <div class="payoff-cell ${isBest ? 'best' : ''}">
              <div class="payoff-cp ${cpCls}">${isBest ? '★ ' : ''}${cpSign}${p.expectedCp} CP</div>
              <div class="payoff-sub">${gSign}${p.expectedGold}g · ${Math.round((p.acceptanceProb ?? 1) * 100)}%</div>
            </div>
          </td>`
        })
        .join('')
      return `<tr>
        <td>
          <strong style="color:${meta?.color || '#fff'}">${escapeHtml(m.rivalName)}</strong>
          <div class="payoff-sub">${escapeHtml(m.currentTreaty.replace('_', ' '))} · Mil ${m.militaryRatio}x · Rel ${m.relation}</div>
        </td>
        ${cells}
      </tr>`
    })
    .join('')

  pmEl.innerHTML = `<table class="payoff-table">
    <thead>
      <tr>
        <th>Rival House</th>
        ${strategies.map((s) => `<th>${s.label}</th>`).join('')}
      </tr>
    </thead>
    <tbody>${rows}</tbody>
  </table>`

  // 3. 6-Season Macro-Economic ROI Table
  const roiRows = (analytics.roiTable || []).slice(0, 6)
  roiEl.innerHTML = roiRows
    .map((r) => {
      const gSign = r.marginalGold6s >= 0 ? '+' : ''
      return `<div class="roi-row ${r.affordableNow ? 'affordable' : ''}">
        <div>
          <strong>${escapeHtml(r.label)}</strong>
          <div class="payoff-sub">${r.costGold}g${r.costIron ? `/${r.costIron}ir` : ''}${r.costInfluence ? `/${r.costInfluence}inf` : ''} · ${r.category}</div>
        </div>
        <div style="text-align:right">
          <div class="payoff-cp pos">+${r.marginalCp6s} CP</div>
          <div class="payoff-sub">${gSign}${r.marginalGold6s}g · ${r.affordableNow ? '✓ Ready' : 'Saving'}</div>
        </div>
      </div>`
    })
    .join('')

  // 4. Live Sovereign Coding Loops Status Grid
  const loops = Object.values(state.codingLoops || {}).filter(Boolean)
  loopsEl.innerHTML = loops
    .map(
      (l) => `<div class="coding-agent-chip ${l.active ? 'is-active' : ''}">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="color:${l.color}">${escapeHtml(l.kingdomName)} (v${l.version})</strong>
          <span class="stage-pill stage-${escapeHtml(l.stage || 'idle')}">${escapeHtml(l.stage || 'idle')}</span>
        </div>
        <div class="payoff-sub">Swaps: ${l.acceptedSyntheses} ✓ · Rej: ${l.rejectedSyntheses} · ${escapeHtml(l.lastNote || 'Monitoring continent')}</div>
      </div>`,
    )
    .join('')

  // 5. Real-Time Sovereign Code-Writing Feed
  const feed = state.codingFeed || []
  if (feed.length === 0) {
    feedEl.innerHTML = `<div class="muted">Live sovereign coding loops are watching for rival CP surges, approaching Winter attrition, Wonder races, and treaty breaks. End a season or click <strong>Synthesize Live Doctrine</strong> to watch live TypeScript synthesis!</div>`
  } else {
    feedEl.innerHTML = feed
      .slice(0, 12)
      .map((item) => {
        const isSwap = item.stage === 'swapped'
        const trig = String(item.triggerKind || 'shift').replace(/_/g, ' ')
        return `<div class="coding-feed-card" style="border-left-color:${item.color || '#34d399'}">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
            <span><strong style="color:${item.color}">${escapeHtml(item.kingdomName)}</strong> · S${item.season} · v${item.version}</span>
            <div style="display:flex;gap:5px;align-items:center">
              <span class="trigger-badge">${escapeHtml(trig)}</span>
              <span class="stage-pill stage-${escapeHtml(item.stage)}">${
                isSwap ? `✓ ${item.rehearsalPassed}/${item.rehearsalTotal} rehearsed` : '✕ rejected'
              }</span>
            </div>
          </div>
          <div>${escapeHtml(item.note)}</div>
          <div class="payoff-sub">Trigger: ${escapeHtml(item.reason)} · +${item.diffSummary?.added ?? 0}/-${item.diffSummary?.removed ?? 0} lines · by ${escapeHtml(item.author || 'live')}</div>
          ${
            item.diff?.length
              ? `<details style="margin-top:3px">
                  <summary style="cursor:pointer;color:var(--gold-bright);font-size:11px">Inspect Live TypeScript Diff</summary>
                  <pre class="diff-view" style="margin-top:5px;max-height:150px">${renderDiffHtml(item.diff)}</pre>
                </details>`
              : ''
          }
        </div>`
      })
      .join('')
  }

  // 6. Royal Strategy Playbook (Shared Knowledge Aggregation Ledger)
  const kbEl = $('obs-knowledge-playbook')
  const kbMeta = $('obs-knowledge-meta')
  const kb = state?.knowledge
  if (kbEl && kbMeta) {
    if (!kb || !kb.entries?.length) {
      kbMeta.textContent = '0 lessons · cross-season'
      kbEl.innerHTML =
        '<div class="muted">Verified tactical lessons, Wonder races, and live doctrine adaptations across all four houses accumulate here.</div>'
    } else {
      kbMeta.textContent = `${kb.verifiedCount || 0} verified · ${kb.rejectedCount || 0} pitfalls · ${kb.count} total`
      kbEl.innerHTML = kb.entries
        .slice(0, 10)
        .map((e) => {
          const kMeta = state.meta?.[e.author]
          const authorColor = kMeta?.color || '#f7d98b'
          const authorName = kMeta?.name || e.author || 'Council'
          const isPitfall = e.outcome === 'rejected'
          return `<div class="kb-card ${isPitfall ? 'kb-pitfall' : ''}" style="border-left-color:${isPitfall ? '#f97316' : authorColor}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:6px">
              <span><strong style="color:${authorColor}">${escapeHtml(authorName)}</strong> · <span class="trigger-badge">${escapeHtml(e.category || 'strategy')}</span></span>
              <span class="payoff-sub">×${e.observations || 1}</span>
            </div>
            <div style="margin-top:3px;font-size:12px">${escapeHtml(e.rule)}</div>
            ${e.evidence ? `<div class="payoff-sub">${escapeHtml(e.evidence)}</div>` : ''}
          </div>`
        })
        .join('')
    }
  }
}

function renderTechAndWondersDrawer() {
  const me = state.kingdoms.aurelia
  const techCatalog = Object.values(state.techCatalog || {})
  const wonderCatalog = Object.values(state.wonderCatalog || {})
  const unlocked = new Set(me.techs || [])
  const pill = $('tech-count-pill')
  if (pill) pill.textContent = `${unlocked.size} / ${techCatalog.length} Unlocked`

  const techGrid = $('tech-grid')
  if (techGrid) {
    techGrid.innerHTML = techCatalog
      .map((t) => {
        const has = unlocked.has(t.id)
        const canAfford = me.gold >= t.gold && me.influence >= t.influence
        return `<div class="tech-card ${has ? 'unlocked' : ''}">
          <div class="tech-head">
            <span class="tech-name">${t.icon} ${escapeHtml(t.name)}</span>
            <span class="pill ${has ? 'pill-emerald' : ''}">+${t.crownPoints} CP</span>
          </div>
          <div class="tech-effect">${escapeHtml(t.effect)}</div>
          <div class="tech-foot">
            <span class="muted">${t.gold}g · ${t.influence}inf</span>
            ${
              has
                ? `<span class="pill pill-emerald">✓ Unlocked</span>`
                : `<button class="btn btn-sm btn-emerald" data-tech="${t.id}" ${canAfford ? '' : 'disabled'}>Research</button>`
            }
          </div>
        </div>`
      })
      .join('')

    techGrid.querySelectorAll('button[data-tech]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          const { ok, data } = await api('/api/action', {
            method: 'POST',
            body: { type: 'research', tech: btn.dataset.tech },
          })
          if (ok && data.state) {
            audio.wonder()
            applyState(data.state, { triggerAnimations: true })
            toast(data.message)
          } else {
            toast(data.message || 'Could not research technology.')
          }
        } catch (err) {
          toast(err.message)
        }
      }),
    )
  }

  // City picker for Wonders
  const eligibleCities = state.cities.filter((c) => c.ownerId === 'aurelia' && !c.wonder)
  const sel = $('wonder-city-select')
  if (sel) {
    const prevVal = sel.value
    sel.innerHTML = eligibleCities.length
      ? eligibleCities.map((c) => `<option value="${c.id}">${escapeHtml(c.name)}</option>`).join('')
      : `<option value="">No open city</option>`
    if (eligibleCities.some((c) => c.id === prevVal)) sel.value = prevVal
  }

  const wonderGrid = $('wonder-grid')
  if (wonderGrid) {
    const builtMap = state.wondersBuilt || {}
    wonderGrid.innerHTML = wonderCatalog
      .map((w) => {
        const claim = builtMap[w.id]
        const canAfford = me.gold >= w.gold && me.iron >= w.iron && me.influence >= w.influence && eligibleCities.length > 0
        const ownerName = claim ? state.meta[claim.kingdomId]?.name || claim.kingdomId : null
        const hostCity = claim ? state.cities.find((c) => c.id === claim.cityId)?.name : null
        return `<div class="wonder-card ${claim ? 'claimed' : ''}">
          <div class="tech-head">
            <span class="tech-name">${w.icon} ${escapeHtml(w.name)}</span>
            <span class="pill" style="color:#fef08a;border-color:rgba(253,224,71,0.5)">+${w.crownPoints} CP</span>
          </div>
          <div class="tech-effect">${escapeHtml(w.effect)}</div>
          <div class="tech-foot">
            <span class="muted">${w.gold}g · ${w.iron}ir · ${w.influence}inf</span>
            ${
              claim
                ? `<span class="wonder-owner-banner">★ Built by ${escapeHtml(ownerName)}${hostCity ? ` in ${escapeHtml(hostCity)}` : ''} (S${claim.season})</span>`
                : `<button class="btn btn-sm btn-gold" data-wonder="${w.id}" ${canAfford ? '' : 'disabled'}>★ Construct Wonder</button>`
            }
          </div>
        </div>`
      })
      .join('')

    wonderGrid.querySelectorAll('button[data-wonder]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        const cityId = sel?.value
        if (!cityId) return toast('No eligible city without a Wonder.')
        try {
          const { ok, data } = await api('/api/action', {
            method: 'POST',
            body: { type: 'build_wonder', cityId, wonder: btn.dataset.wonder },
          })
          if (ok && data.state) {
            audio.wonder()
            applyState(data.state, { triggerAnimations: true })
            toast(data.message)
          } else {
            toast(data.message || 'Could not construct Wonder.')
          }
        } catch (err) {
          toast(err.message)
        }
      }),
    )
  }
}

function renderDiplomacyDrawer() {
  const rivals = ['ironhold', 'azure', 'sylvan']
  $('diplomacy-rivals').innerHTML = rivals
    .map((id) => {
      const intel = state.rivalIntel[id]
      return `<button class="rival-tab ${activeRival === id ? 'active' : ''}" data-rival="${id}">
        <div style="font-weight:700;color:${intel.color}">${escapeHtml(intel.name)}</div>
        <div class="muted">${intel.treaty.replace('_', ' ')} · Rel ${intel.relation}</div>
      </button>`
    })
    .join('')

  $('diplomacy-rivals')
    .querySelectorAll('button[data-rival]')
    .forEach((b) =>
      b.addEventListener('click', () => {
        activeRival = b.dataset.rival
        renderDiplomacyDrawer()
      }),
    )

  const cur = state.rivalIntel[activeRival]
  const rk = state.kingdoms[activeRival]
  const grudgeHtml = (cur.grudges || []).length
    ? `<div style="display:flex;flex-wrap:wrap;gap:5px;margin-top:7px">${cur.grudges
        .slice(0, 4)
        .map((g) => `<span class="grudge-pill">⚠ ${escapeHtml(g)}</span>`)
        .join('')}</div>`
    : ''
  $('diplomacy-card').innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:4px">
      <strong style="color:${cur.color};font-size:15px">${escapeHtml(cur.sovereign)}</strong>
      <span class="treaty-badge treaty-${cur.treaty}">${cur.treaty.replace('_', ' ')}</span>
    </div>
    <div class="muted">${escapeHtml(cur.archetype)} · Crown Points: ${rk.crownPoints} · Relation: ${cur.relation}${
      cur.betrayedByPlayer ? ' · <strong style="color:#fca5a5">BETRAYED</strong>' : ''
    }${cur.borderProvocations ? ` · Provocations: ${cur.borderProvocations}` : ''}</div>
    ${grudgeHtml}
  `

  const spBox = $('secret-pact-box')
  if (spBox) {
    const pacts = state.secretPacts || []
    const otherTargets = ['ironhold', 'azure', 'sylvan'].filter((id) => id !== activeRival)
    const pactPills = pacts.length
      ? pacts
          .map((p) => {
            const pNames = p.parties.map((id) => state.meta[id]?.name || id).join(' + ')
            const tName = state.meta[p.targetId]?.name || p.targetId
            return `<span class="secret-pact-pill">
              ${p.discoveredByIntel ? '👁 Uncovered:' : '🗝 Secret Pincer:'} ${escapeHtml(pNames)} → <strong>${escapeHtml(tName)}</strong> (until S${p.expiresSeason})
            </span>`
          })
          .join('')
      : '<span class="muted">No active or uncovered Secret Back-Channel Pacts.</span>'

    const pactBtns = otherTargets
      .map(
        (tId) =>
          `<button type="button" class="btn btn-sm btn-violet" data-sp-rival="${activeRival}" data-sp-target="${tId}">
            🗝 Secret Pincer vs ${escapeHtml(state.meta[tId]?.name || tId)} (12 Inf)
          </button>`,
      )
      .join('')

    spBox.innerHTML = `
      <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
        <strong style="color:#d8b4fe;font-size:12px">🗝 Secret Back-Channel Pacts (Hidden unless Scouted · +20%–25% Pincer)</strong>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px">${pactPills}</div>
      <div style="display:flex;gap:6px;flex-wrap:wrap">${pactBtns}</div>
    `
    spBox.querySelectorAll('button[data-sp-rival]').forEach((btn) =>
      btn.addEventListener('click', async () => {
        try {
          const { ok, data } = await api('/api/secret-pact', {
            method: 'POST',
            body: { rivalId: btn.dataset.spRival, targetId: btn.dataset.spTarget },
          })
          if (ok && data.state) {
            audio.forge()
            applyState(data.state)
            toast(data.message)
          } else {
            toast(data.message || 'Could not negotiate secret pact.')
          }
        } catch (err) {
          toast(err.message)
        }
      }),
    )
  }

  const log = state.diplomacyLog?.[activeRival] || []
  const thread = $('diplomacy-thread')
  if (log.length === 0) {
    thread.innerHTML = `<div class="muted">No envoys exchanged with ${escapeHtml(cur.name)} yet. Send a custom offer, alliance pitch, peace term, or warning!</div>`
  } else {
    thread.innerHTML = log
      .map(
        (m) => `<div class="msg-bubble ${m.speaker === 'House Aurelia' ? 'msg-player' : 'msg-rival'}">
          <div style="font-size:10.5px;color:var(--gold-bright);margin-bottom:2px"><strong>${escapeHtml(m.speaker)}</strong> · S${m.season}</div>
          <div>${escapeHtml(m.text)}</div>
          ${m.summary ? `<div class="muted" style="margin-top:4px">↳ ${escapeHtml(m.summary)}</div>` : ''}
        </div>`,
      )
      .join('')
    thread.scrollTop = thread.scrollHeight
  }
}

function renderIntelDrawer() {
  const list = $('rival-intel-list')
  list.innerHTML = Object.values(state.rivalIntel || {})
    .map(
      (r) => `<div class="intel-card">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <strong style="color:${r.color}">${escapeHtml(r.name)} (Doctrine v${r.version})</strong>
          <span class="pill">${r.adaptedCount} adaptations</span>
        </div>
        <div class="muted" style="margin:4px 0">Latest Edict: ${escapeHtml(r.lastAdaptationNote)}</div>
        <div class="muted" style="margin:3px 0">
          Techs: ${r.techs?.length ? r.techs.map((t) => state.techCatalog?.[t]?.name || t).join(', ') : 'None'}
          · Wonders: ${r.wonders?.length ? r.wonders.map((w) => state.wonderCatalog?.[w]?.name || w).join(', ') : 'None'}
        </div>
        ${
          r.grudges?.length
            ? `<div style="display:flex;flex-wrap:wrap;gap:4px;margin:5px 0">${r.grudges
                .slice(0, 3)
                .map((g) => `<span class="grudge-pill">⚠ ${escapeHtml(g)}</span>`)
                .join('')}</div>`
            : ''
        }
        ${
          r.scouted && r.code
            ? `<details open style="margin-top:6px">
                <summary style="cursor:pointer;color:var(--emerald-bright)">Revealed Live TypeScript Doctrine</summary>
                <pre class="diff-view ts-code-view" style="margin-top:6px">${highlightTypeScript(r.code)}</pre>
              </details>`
            : `<button class="btn btn-sm" data-intel-scout="${r.id}">👁 Deploy Spy to Reveal Code (${state.spyCosts?.scout?.gold ?? 15}g / ${state.spyCosts?.scout?.influence ?? 10}inf)</button>`
        }
      </div>`,
    )
    .join('')

  list.querySelectorAll('button[data-intel-scout]').forEach((b) =>
    b.addEventListener('click', async () => {
      try {
        const { ok, data } = await api('/api/action', {
          method: 'POST',
          body: { type: 'spy', rivalId: b.dataset.intelScout, spyKind: 'scout' },
        })
        if (ok && data.state) {
          audio.forge()
          applyState(data.state)
          toast(data.message)
        } else {
          toast(data.message || 'Insufficient gold/influence to scout.')
        }
      } catch (err) {
        toast(err.message)
      }
    }),
  )

  const feed = $('decision-feed')
  const decs = state.decisions || []
  if (decs.length === 0) {
    feed.innerHTML = '<div class="muted">End a season to see live Tinker logprob decision confidences here.</div>'
    return
  }
  feed.innerHTML = decs
    .slice(0, 10)
    .map((d) => {
      const bars = (d.probabilities || [])
        .map(
          (p) => `<div class="prob-row">
            <span style="min-width:115px;color:${p.value === d.chosen ? '#f7d98b' : '#9eb7ad'}">${escapeHtml(p.value)}</span>
            <div class="prob-bar-wrap"><div class="prob-bar-fill" style="width:${Math.round(p.probability * 100)}%"></div></div>
            <span style="min-width:34px;text-align:right">${Math.round(p.probability * 100)}%</span>
          </div>`,
        )
        .join('')
      return `<div class="decision-card">
        <div style="display:flex;justify-content:space-between">
          <strong>${escapeHtml(d.kingdomName)} · S${d.season}</strong>
          <span class="muted">${escapeHtml(d.model)} · ${d.ms}ms</span>
        </div>
        <div class="muted" style="margin:3px 0">${escapeHtml(d.question)}</div>
        ${bars || `<div>Chose: <strong>${escapeHtml(d.chosen)}</strong></div>`}
      </div>`
    })
    .join('')
}

function renderEmissaryModal({ forceOpen = false } = {}) {
  const modal = $('emissary-modal')
  const alertBtn = $('btn-emissary-alert')
  const em = state?.pendingEmissary
  if (!em || state?.gameOver) {
    modal?.classList.add('hidden')
    alertBtn?.classList.add('hidden')
    return
  }

  alertBtn?.classList.remove('hidden')
  alertBtn.textContent = `📜 Envoy: ${em.rivalName}`

  const badge = $('emissary-badge')
  badge.textContent = em.kind.replace(/_/g, ' ')
  badge.className = `emissary-kind-badge ${
    em.kind === 'royal_marriage' ? 'dynastic' : ['ultimatum', 'coalition_warning', 'tribute_demand'].includes(em.kind) ? 'hostile' : ''
  }`

  $('emissary-season').textContent = `${SEASON_ICONS[em.seasonName] || ''} Season ${em.season} · ${em.seasonName}`
  $('emissary-sovereign').textContent = `${em.sovereign} (${em.rivalName})`
  $('emissary-sovereign').style.color = em.color || '#f7d98b'
  $('emissary-card').style.borderColor = em.color || '#f7d98b'
  $('emissary-title').textContent = em.title
  $('emissary-speech').textContent = em.speech

  const grudgesEl = $('emissary-grudges')
  const pills = (em.grudges || []).slice(0, 3).map((g) => `<span class="grudge-pill">⚠ ${escapeHtml(g)}</span>`)
  if (em.triggerReason && pills.length === 0) {
    pills.push(`<span class="pill">${escapeHtml(em.triggerReason)}</span>`)
  }
  grudgesEl.innerHTML = pills.join('')

  const terms = []
  if (em.demandGold > 0) terms.push(`<span class="term-chip">● Demand: ${em.demandGold} Gold</span>`)
  if (em.demandIron > 0) terms.push(`<span class="term-chip">◆ Demand: ${em.demandIron} Iron</span>`)
  if (em.demandGrain > 0) terms.push(`<span class="term-chip">✦ Demand: ${em.demandGrain} Grain</span>`)
  if (em.proposedTreaty && em.proposedTreaty !== 'keep') {
    terms.push(`<span class="term-chip">🕊 Pact: ${escapeHtml(em.proposedTreaty.replace('_', ' '))}</span>`)
  }
  if (em.targetRivalId && (em.kind === 'secret_backstab' || em.kind === 'coalition_warning')) {
    const tName = state.meta[em.targetRivalId]?.name || em.targetRivalId
    terms.push(`<span class="term-chip">⚔ Target: ${escapeHtml(tName)}</span>`)
  }
  if (terms.length === 0) terms.push(`<span class="term-chip">🕊 Diplomatic Proposal (No Tribute Demanded)</span>`)
  $('emissary-terms').innerHTML = terms.join('')

  $('emissary-accept-desc').textContent = em.acceptSummary
  $('emissary-counter-desc').textContent = em.counterSummary
  $('emissary-defy-desc').textContent = em.defySummary

  if (forceOpen || (lastShownEmissaryId !== em.id && !autonomousMode)) {
    lastShownEmissaryId = em.id
    modal.classList.remove('hidden')
    if (!forceOpen) audio.horn()
  } else if (lastShownEmissaryId !== em.id && autonomousMode) {
    lastShownEmissaryId = em.id
    toast(`📜 ${em.rivalName} sent an Emissary Decree — click the top-bar alert to answer!`)
  }
}

async function respondToEmissary(choice) {
  try {
    const { ok, data } = await api('/api/emissary', { method: 'POST', body: { choice } })
    if (ok && data.state) {
      $('emissary-modal').classList.add('hidden')
      if (choice === 'defy') audio.clash()
      else audio.harp()
      applyState(data.state, { triggerAnimations: true })
      toast(data.message)
    } else {
      toast(data.message || 'Could not resolve emissary.')
    }
  } catch (err) {
    toast(err.message)
  }
}

function renderVictoryModal() {
  const modal = $('victory-modal')
  if (!state?.gameOver) {
    modal.classList.add('hidden')
    return
  }
  stopAuto()
  modal.classList.remove('hidden')
  const winner = state.meta[state.winnerId]
  $('victory-title').textContent =
    state.winnerId === 'aurelia' ? 'Victory! House Aurelia Claims the Verdant Crown!' : `${winner?.name || 'A Rival'} Claimed the Verdant Crown`
  $('victory-reason').textContent = state.winReason || ''
  const ranked = Object.values(state.kingdoms).sort((a, b) => b.crownPoints - a.crownPoints)
  $('victory-standings').innerHTML = ranked
    .map(
      (k, idx) =>
        `<div style="display:flex;justify-content:space-between;padding:5px 8px;background:rgba(255,255,255,0.06);border-radius:6px">
          <span>#${idx + 1} ${escapeHtml(state.meta[k.id].name)}</span>
          <strong>${k.crownPoints} CP (✦ ${k.relics} Relics)</strong>
        </div>`,
    )
    .join('')
}

// Drawer helpers
function openDrawer(tab = 'forge') {
  activeTab = tab
  $('drawer-backdrop').classList.remove('hidden')
  $('council-drawer').classList.remove('hidden')
  document.querySelectorAll('.drawer-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab))
  ;['forge', 'observatory', 'tech', 'diplomacy', 'intel'].forEach((id) =>
    $('tab-' + id)?.classList.toggle('hidden', id !== tab),
  )
}

function closeDrawer() {
  $('drawer-backdrop').classList.add('hidden')
  $('council-drawer').classList.add('hidden')
}

async function runTurn() {
  if (busy || state?.gameOver) return
  busy = true
  $('btn-turn').disabled = true
  $('btn-turn').textContent = 'Resolving Season...'
  try {
    const { ok, data } = await api('/api/turn', { method: 'POST', body: {} })
    if (ok && data.state) {
      applyState(data.state, { triggerAnimations: true })
      if (data.state.animations?.some((a) => a.kind === 'battle')) audio.clash()
      else if (data.state.animations?.some((a) => a.kind === 'relic')) audio.harp()
      else audio.fanfare()
      if (data.adaptations?.length) {
        toast(`Rival Adaptation: ${data.adaptations.map((a) => state.meta[a.rivalId]?.name).join(', ')} updated doctrine!`)
      }
    } else {
      toast(data.error || 'Could not resolve season.')
    }
  } catch (err) {
    toast(err.message)
  } finally {
    busy = false
    $('btn-turn').disabled = false
    $('btn-turn').textContent = 'End Season ▸'
  }
}

async function submitDirective(text) {
  const clean = String(text || '').trim()
  if (!clean) return
  openDrawer('forge')
  $('forge-error').classList.add('hidden')
  $('forge-spinner').classList.remove('hidden')
  $('btn-drawer-forge').disabled = true
  $('btn-quick-forge').disabled = true
  try {
    const { ok, data } = await api('/api/directive', {
      method: 'POST',
      body: { directive: clean, preview: true },
    })
    if (data.state) applyState(data.state)
    if (ok && data.proposal) {
      audio.forge()
      toast('Grand Vizier doctrine verified across all rehearsals! Review diff and click Enact.')
    } else {
      $('forge-error').textContent = `Rehearsal rejected draft: ${(data.problems || ['Verification failed']).join(' · ')}`
      $('forge-error').classList.remove('hidden')
    }
  } catch (err) {
    $('forge-error').textContent = err.message
    $('forge-error').classList.remove('hidden')
  } finally {
    $('forge-spinner').classList.add('hidden')
    $('btn-drawer-forge').disabled = false
    $('btn-quick-forge').disabled = false
  }
}

function syncAutonomousUi() {
  const topBtn = $('btn-autonomous')
  const obsBtn = $('btn-obs-autonomous')
  const pill = $('autonomous-pill')
  if (topBtn) {
    topBtn.textContent = autonomousMode ? '⏸ Autonomous: Live' : '▶ Watch Live Coding'
    topBtn.classList.toggle('is-live', autonomousMode)
  }
  if (obsBtn) {
    obsBtn.textContent = autonomousMode ? '⏸ Pause Autonomous' : '▶ Watch Live Coding'
    obsBtn.classList.toggle('is-live', autonomousMode)
  }
  if (pill) {
    pill.classList.toggle('hidden', !autonomousMode)
  }
}

function stopAuto() {
  if (autoTimer) {
    clearInterval(autoTimer)
    autoTimer = null
  }
  autonomousMode = false
  syncAutonomousUi()
}

async function toggleAutonomousMode() {
  if (autonomousMode) {
    stopAuto()
    toast('Autonomous Sovereign Mode paused — manual command restored.')
    return
  }
  if (state?.gameOver) {
    toast('Campaign ended — click New to start a fresh autonomous showcase!')
    return
  }
  autonomousMode = true
  syncAutonomousUi()
  audio.fanfare()

  // 1. Ensure Vizier Auto-Command & Crown Lens are ON so viewers see live coding & decision overlays
  if (state && !state.autoVizier) {
    try {
      const { data } = await api('/api/action', { method: 'POST', body: { type: 'auto_vizier', enabled: true } })
      if (data.state) applyState(data.state)
    } catch {
      // non-fatal
    }
  }
  if (!renderer.crownLens) {
    renderer.setCrownLens(true)
    $('btn-lens')?.classList.add('btn-active')
  }

  toast('Autonomous Sovereign Mode ON: watching live Tinker coding, auctions & Continental Congress!')

  // 2. Kick off an immediate live synthesis pass if the coding feed is empty, then advance seasons live
  if ((state?.codingFeed?.length || 0) === 0) {
    api('/api/coding-trigger', {
      method: 'POST',
      body: {
        kingdomId: 'aurelia',
        triggerKind: 'rival_cp_surge',
        reason: 'Autonomous Sovereign Mode activated — calibrating game-theoretic payoff matrix',
      },
    })
      .then(({ data }) => {
        if (data?.state) applyState(data.state)
      })
      .catch(() => {})
  }

  if (!busy && !state?.gameOver) {
    runTurn()
  }
  autoTimer = setInterval(() => {
    if (!busy && !state?.gameOver) runTurn()
  }, 3400)
}

// Wire up UI controls
$('btn-turn').addEventListener('click', runTurn)
$('btn-observatory')?.addEventListener('click', () => openDrawer('observatory'))
$('btn-council').addEventListener('click', () => openDrawer(activeTab))
$('btn-trigger-live-code')?.addEventListener('click', async () => {
  const btn = $('btn-trigger-live-code')
  if (btn) {
    btn.disabled = true
    btn.textContent = 'Synthesizing...'
  }
  try {
    const ct = state?.analytics?.coalitionThreat
    const wf = state?.analytics?.winterForecast
    const triggerKind =
      wf && wf.seasonsUntilWinter <= 1 && wf.exposedArmies?.length
        ? 'winter_attrition'
        : ct?.coalitionRequired
          ? 'rival_cp_surge'
          : 'wonder_race'
    const reason =
      triggerKind === 'winter_attrition'
        ? `Manual Observatory trigger: Winter logistics for ${wf.exposedArmies.length} exposed armies`
        : `Manual Observatory trigger: Game-theoretic equilibrium & 6-season ROI optimization`
    const { ok, data } = await api('/api/coding-trigger', {
      method: 'POST',
      body: { kingdomId: 'aurelia', triggerKind, reason },
    })
    if (data.state) applyState(data.state)
    if (ok) {
      audio.forge()
      toast(`Grand Vizier hot-swapped live Doctrine v${data.version}!`)
    } else {
      toast((data.problems || ['Live synthesis did not swap.']).join(' · '))
    }
  } catch (err) {
    toast(err.message)
  } finally {
    if (btn) {
      btn.disabled = false
      btn.textContent = '⚡ Synthesize Live Doctrine'
    }
  }
})
$('btn-tech-wonders')?.addEventListener('click', () => openDrawer('tech'))
$('btn-emissary-alert')?.addEventListener('click', () => renderEmissaryModal({ forceOpen: true }))
$('btn-emissary-accept')?.addEventListener('click', () => respondToEmissary('accept'))
$('btn-emissary-counter')?.addEventListener('click', () => respondToEmissary('counter'))
$('btn-emissary-defy')?.addEventListener('click', () => respondToEmissary('defy'))
$('btn-emissary-defer')?.addEventListener('click', () => $('emissary-modal').classList.add('hidden'))
$('btn-open-forge').addEventListener('click', () => openDrawer('forge'))
$('btn-close-drawer').addEventListener('click', closeDrawer)
$('drawer-backdrop').addEventListener('click', closeDrawer)

document.querySelectorAll('.drawer-tabs .tab').forEach((tab) =>
  tab.addEventListener('click', () => openDrawer(tab.dataset.tab)),
)

$('btn-lens').addEventListener('click', () => {
  const next = !renderer.crownLens
  renderer.setCrownLens(next)
  $('btn-lens').classList.toggle('btn-active', next)
  audio.click()
  toast(next ? 'Crown Lens ON: borders, trade routes & Tinker confidences.' : 'Crown Lens OFF.')
})

$('btn-audio').addEventListener('click', () => {
  audio.enabled = !audio.enabled
  $('btn-audio').textContent = audio.enabled ? '♪ On' : '♪ Off'
})

$('btn-autonomous')?.addEventListener('click', toggleAutonomousMode)
$('btn-obs-autonomous')?.addEventListener('click', toggleAutonomousMode)
$('btn-hud-open-obs')?.addEventListener('click', () => openDrawer('observatory'))

$('quick-preset-chips')
  ?.querySelectorAll('.preset-chip')
  .forEach((c) =>
    c.addEventListener('click', () => {
      const dir = c.dataset.dir
      if (!dir) return
      $('quick-directive-input').value = dir
      $('drawer-directive-input').value = dir
      submitDirective(dir)
    }),
  )

$('chk-vizier').addEventListener('change', async (e) => {
  try {
    const { data } = await api('/api/action', {
      method: 'POST',
      body: { type: 'auto_vizier', enabled: e.target.checked },
    })
    if (data.state) applyState(data.state)
  } catch (err) {
    toast(err.message)
  }
})

$('quick-directive-form').addEventListener('submit', (e) => {
  e.preventDefault()
  const v = $('quick-directive-input').value.trim()
  if (v) {
    $('drawer-directive-input').value = v
    submitDirective(v)
  }
})

$('drawer-directive-form').addEventListener('submit', (e) => {
  e.preventDefault()
  submitDirective($('drawer-directive-input').value)
})

$('directive-chips')
  .querySelectorAll('.chip')
  .forEach((c) =>
    c.addEventListener('click', () => {
      $('drawer-directive-input').value = c.dataset.dir
      submitDirective(c.dataset.dir)
    }),
  )

$('btn-enact-proposal').addEventListener('click', async () => {
  try {
    const { ok, data } = await api('/api/doctrine', { method: 'POST', body: { action: 'enact' } })
    if (ok && data.state) {
      editorDirty = false
      audio.harp()
      applyState(data.state)
      toast(`Enacted Grand Vizier Doctrine v${data.revision.version}!`)
    }
  } catch (err) {
    toast(err.message)
  }
})

$('btn-discard-proposal').addEventListener('click', async () => {
  const { data } = await api('/api/doctrine', { method: 'POST', body: { action: 'discard' } })
  if (data.state) applyState(data.state)
})

$('doctrine-editor').addEventListener('input', () => {
  editorDirty = true
  syncCodeHighlight()
})

$('doctrine-editor').addEventListener('scroll', () => {
  const ed = $('doctrine-editor')
  const hl = $('doctrine-highlight')
  if (ed && hl) {
    hl.scrollTop = ed.scrollTop
    hl.scrollLeft = ed.scrollLeft
  }
})

$('btn-verify-manual').addEventListener('click', async () => {
  $('forge-error').classList.add('hidden')
  const { ok, data } = await api('/api/doctrine', {
    method: 'POST',
    body: { action: 'verify', code: $('doctrine-editor').value },
  })
  $('manual-rehearsal-badges').innerHTML = renderRehearsalBadges(data.rehearsal)
  if (ok) {
    audio.forge()
    toast('TypeScript & all 5 strategic rehearsals passed!')
  } else {
    $('forge-error').textContent = (data.problems || ['Verification failed']).join(' · ')
    $('forge-error').classList.remove('hidden')
  }
})

$('btn-save-manual').addEventListener('click', async () => {
  $('forge-error').classList.add('hidden')
  const { ok, data } = await api('/api/doctrine', {
    method: 'POST',
    body: { action: 'enact', code: $('doctrine-editor').value, note: 'Manual edit in Code Forge' },
  })
  $('manual-rehearsal-badges').innerHTML = renderRehearsalBadges(data.rehearsal)
  if (ok && data.state) {
    editorDirty = false
    audio.harp()
    applyState(data.state)
    toast(`Enacted manual Doctrine v${data.revision.version}!`)
  } else {
    $('forge-error').textContent = (data.problems || ['Verification failed']).join(' · ')
    $('forge-error').classList.remove('hidden')
  }
})

$('btn-rollback').addEventListener('click', async () => {
  const { ok, data } = await api('/api/rollback', { method: 'POST', body: {} })
  if (ok && data.state) {
    editorDirty = false
    audio.forge()
    applyState(data.state)
    toast(`Rolled back to Doctrine v${data.revision.version}.`)
  } else {
    toast(data.error || 'No earlier version to roll back to.')
  }
})

$('diplomacy-chips')
  .querySelectorAll('.chip')
  .forEach((c) =>
    c.addEventListener('click', () => {
      $('diplomacy-input').value = c.dataset.msg
      $('diplomacy-input').focus()
    }),
  )

$('diplomacy-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const msg = $('diplomacy-input').value.trim()
  if (!msg) return
  $('btn-send-envoy').disabled = true
  try {
    const { ok, data } = await api('/api/diplomacy', {
      method: 'POST',
      body: { rivalId: activeRival, message: msg },
    })
    if (ok && data.state) {
      $('diplomacy-input').value = ''
      applyState(data.state, { triggerAnimations: true })
      if (data.outcome.treaty === 'war') audio.clash()
      else audio.harp()
      toast(data.outcome.summary)
    }
  } catch (err) {
    toast(err.message)
  } finally {
    $('btn-send-envoy').disabled = false
  }
})

async function startNewCampaign() {
  stopAuto()
  editorDirty = false
  lastShownEmissaryId = null
  selectedHex = null
  renderer.setSelectedHex(null)
  const { ok, data } = await api('/api/new', { method: 'POST', body: {} })
  if (ok && data.state) {
    audio.fanfare()
    applyState(data.state)
    toast('New Verdant Crown campaign begun!')
  }
}

$('btn-new').addEventListener('click', startNewCampaign)
$('btn-victory-new').addEventListener('click', startNewCampaign)

// Quick Guide modal & Global Keyboard Shortcuts
function toggleGuideModal(force) {
  const modal = $('guide-modal')
  if (!modal) return
  const nextHidden = force !== undefined ? !force : !modal.classList.contains('hidden')
  modal.classList.toggle('hidden', nextHidden)
}
$('btn-quick-guide')?.addEventListener('click', () => toggleGuideModal())
$('btn-close-guide')?.addEventListener('click', () => toggleGuideModal(false))
$('guide-modal')?.addEventListener('click', (ev) => {
  if (ev.target === $('guide-modal')) toggleGuideModal(false)
})

function toggleDrawerTab(tab) {
  const isOpen = !$('council-drawer')?.classList.contains('hidden')
  if (isOpen && activeTab === tab) {
    closeDrawer()
  } else {
    openDrawer(tab)
  }
}

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (!$('guide-modal')?.classList.contains('hidden')) {
      toggleGuideModal(false)
      ev.preventDefault()
      return
    }
    if (!$('emissary-modal')?.classList.contains('hidden')) {
      $('emissary-modal').classList.add('hidden')
      ev.preventDefault()
      return
    }
    if (!$('council-drawer')?.classList.contains('hidden')) {
      closeDrawer()
      ev.preventDefault()
      return
    }
    if (selectedHex) {
      selectedHex = null
      renderer.setSelectedHex(null)
      renderSelectionPanel()
      ev.preventDefault()
    }
    return
  }

  const tag = (document.activeElement?.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) {
    return
  }
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return

  if (ev.key === '?' || (ev.key === '/' && ev.shiftKey)) {
    ev.preventDefault()
    toggleGuideModal()
  } else if (ev.code === 'Space' || ev.key === 'Enter') {
    if (!$('guide-modal')?.classList.contains('hidden') || !$('emissary-modal')?.classList.contains('hidden')) return
    if (!$('council-drawer')?.classList.contains('hidden')) return
    ev.preventDefault()
    runTurn()
  } else if (ev.key === 'l' || ev.key === 'L') {
    ev.preventDefault()
    $('btn-lens')?.click()
  } else if (ev.key === 'o' || ev.key === 'O') {
    ev.preventDefault()
    toggleDrawerTab('observatory')
  } else if (ev.key === 'c' || ev.key === 'C') {
    ev.preventDefault()
    toggleDrawerTab('forge')
  } else if (ev.key === 't' || ev.key === 'T') {
    ev.preventDefault()
    toggleDrawerTab('tech')
  }
})

// Real-time SSE stream for Live Autonomous Sovereign Code-Writing Observatory
let codingEventSource = null
function connectCodingStream() {
  if (typeof EventSource === 'undefined') return
  if (codingEventSource) codingEventSource.close()
  try {
    codingEventSource = new EventSource('/api/coding-stream')
    const handleStreamPayload = (ev) => {
      try {
        const msg = JSON.parse(ev.data)
        if (!state) return
        if (msg.codingLoops) state.codingLoops = msg.codingLoops
        if (msg.codingFeed) state.codingFeed = msg.codingFeed
        if (msg.knowledge) state.knowledge = msg.knowledge
        if (msg.analytics) state.analytics = msg.analytics
        const pill = $('obs-stream-pill')
        if (pill) pill.textContent = '● Live SSE Connected'
        renderForgeDrawer()
        renderObservatoryDrawer()
        if (msg.eventType === 'swapped' && msg.detail?.kingdomName) {
          toast(`Live Code Swap: ${msg.detail.kingdomName} → v${msg.detail.version}`)
        }
      } catch {
        // Ignore malformed SSE payload
      }
    }
    codingEventSource.addEventListener('snapshot', handleStreamPayload)
    codingEventSource.addEventListener('coding', handleStreamPayload)
    codingEventSource.onerror = () => {
      const pill = $('obs-stream-pill')
      if (pill) pill.textContent = '○ Reconnecting...'
    }
  } catch {
    // Graceful degradation if EventSource unavailable
  }
}

// Bootstrap
async function init() {
  renderer.resize()
  try {
    const [{ data: health }, { data: st }] = await Promise.all([api('/api/health'), api('/api/state')])
    const badge = $('tinker-badge')
    if (health.tinker?.ok) {
      badge.classList.add('live')
      $('tinker-status').textContent = `Tinker API Live (${health.tinker.mode})`
    } else if (health.modelDisabled) {
      $('tinker-status').textContent = 'Offline Deterministic Mode'
    } else {
      $('tinker-status').textContent = 'Tinker Fallback Mode'
    }
    applyState(st)
    connectCodingStream()
  } catch (err) {
    toast('Failed to load Verdant Crown: ' + err.message)
  }
}

init()
