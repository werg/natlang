// Cloudlift: Skyward Rescue — Cockpit Controller, Live Tinker Radio, Mission Forge,
// Squad Memory & Autonomous Self-Upgrade Proposals, Flight Computer & Procedural Audio.
import {
  start,
  BASE_POS,
  ISLANDS,
  PILOTS,
  missions,
  cargo,
  launch,
  total,
  over,
  weatherAt,
  jetStreamAt,
  jetStreamRelation,
  islandPosOf,
  fuelCost,
  canAfford,
  shieldedIsland,
  detectSynergies,
  normalizeOrders,
  computeSortieRating,
} from './flight.js'
import { createSky } from './sky.js'

const $ = (id) => document.getElementById(id)

const PUFF_SVG =
  '<svg viewBox="0 0 34 29" aria-hidden="true"><path d="M3 19C0 14 4 11 6 10Q8 4 14 4L13 1Q19 0 21 5Q29 6 29 12C38 21 24 27 17 26Q4 26 3 19Z" fill="#fff" stroke="#1b3858" stroke-width="2"/><path d="M12 12v4m10-4v4" stroke="#1b3858" stroke-width="3" stroke-linecap="round"/><path d="M14 17h6l-3 3Z" fill="#ff9820"/></svg>'

function pilotAvatar(p) {
  if (p === 0) {
    return `<svg class="pilot-avatar" viewBox="0 0 76 72" aria-hidden="true">
      <ellipse cx="38" cy="67" rx="22" ry="4" fill="#19335222"/>
      <path d="M38 6v15M24 54v8m28-8v8" stroke="#193352" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="38" cy="7" rx="30" ry="3.2" fill="#193352"/><circle cx="38" cy="7" r="4.5" fill="#ffb02b"/>
      <rect x="10" y="16" width="56" height="42" rx="21" fill="#ec651f"/>
      <rect x="14" y="18" width="48" height="34" rx="17" fill="#ff9643"/>
      <rect x="18" y="25" width="40" height="24" rx="12" fill="#182f49"/>
      <path d="M29 34v7m18-7v7" stroke="#abffff" stroke-width="5" stroke-linecap="round"/>
      <circle cx="65" cy="40" r="6" fill="#ffbe2e" stroke="#193352" stroke-width="3"/>
    </svg>`
  }
  if (p === 1) {
    return `<svg class="pilot-avatar" viewBox="0 0 76 72" aria-hidden="true">
      <ellipse cx="38" cy="67" rx="26" ry="4" fill="#19335222"/>
      <path d="M15 9v15M61 9v15M20 55v8m36-8v8" stroke="#193352" stroke-width="5" stroke-linecap="round"/>
      <ellipse cx="15" cy="9" rx="14" ry="3" fill="#193352"/><ellipse cx="61" cy="9" rx="14" ry="3" fill="#193352"/>
      <rect x="4" y="24" width="68" height="12" rx="5" fill="#ffb02b"/>
      <rect x="9" y="18" width="58" height="42" rx="15" fill="#087c89"/>
      <rect x="13" y="20" width="50" height="35" rx="13" fill="#20cabc"/>
      <rect x="17" y="27" width="42" height="24" rx="11" fill="#182f49"/>
      <path d="M28 36v7m20-7v7" stroke="#abffff" stroke-width="5" stroke-linecap="round"/>
    </svg>`
  }
  return `<svg class="pilot-avatar" viewBox="0 0 76 72" aria-hidden="true">
    <ellipse cx="38" cy="67" rx="24" ry="4" fill="#19335222"/>
    <ellipse cx="14" cy="14" rx="12" ry="3" fill="#193352"/><ellipse cx="62" cy="14" rx="12" ry="3" fill="#193352"/>
    <polygon points="38,14 64,26 60,52 38,60 16,52 12,26" fill="#6b42c4" stroke="#193352" stroke-width="3"/>
    <polygon points="38,19 57,28 54,48 38,54 22,48 19,28" fill="#9f7aea"/>
    <rect x="21" y="27" width="34" height="18" rx="9" fill="#182f49"/>
    <path d="M30 33v6m16-6v6" stroke="#45f5ff" stroke-width="5" stroke-linecap="round"/>
    <circle cx="38" cy="54" r="6" fill="#45f5ff" stroke="#193352" stroke-width="2.5"/>
  </svg>`
}

// --- Procedural Aviation Web Audio Synthesizer (Default ON, auto-unlocked on first gesture) -----------
const AUDIO_PREF_KEY = 'cloudlift:audio'
let audioPrefOn = true
try {
  const saved = localStorage.getItem(AUDIO_PREF_KEY)
  if (saved !== null) audioPrefOn = saved !== '0' && saved !== 'false'
} catch {}
let audioCtx = null
const soundOn = () => audioPrefOn && audioCtx && audioCtx.state === 'running'

function syncSoundButton() {
  const btn = $('sound')
  if (!btn) return
  btn.ariaPressed = String(audioPrefOn)
  btn.title = audioPrefOn ? 'Aviation audio ON (click to mute)' : 'Aviation audio muted (click to enable)'
}
syncSoundButton()

async function ensureAudioUnlocked() {
  if (!audioPrefOn) return
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)()
    if (audioCtx.state === 'suspended') await audioCtx.resume()
  } catch {
    // autoplay blocked until next gesture
  }
}
for (const evName of ['pointerdown', 'keydown']) {
  window.addEventListener(
    evName,
    () => {
      if (audioPrefOn && (!audioCtx || audioCtx.state !== 'running')) void ensureAudioUnlocked()
    },
    { passive: true },
  )
}

function playTone(hz, dur = 0.22, { type = 'sine', vol = 0.055, delay = 0 } = {}) {
  if (!soundOn()) return
  const t0 = audioCtx.currentTime + delay
  const osc = audioCtx.createOscillator()
  const gain = audioCtx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(hz, t0)
  gain.gain.setValueAtTime(0.0008, t0)
  gain.gain.exponentialRampToValueAtTime(vol, t0 + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0008, t0 + dur)
  osc.connect(gain).connect(audioCtx.destination)
  osc.start(t0)
  osc.stop(t0 + dur + 0.02)
}

const sfx = {
  radioChirp: () => {
    playTone(920, 0.07, { type: 'triangle', vol: 0.04, delay: 0 })
    playTone(1240, 0.09, { type: 'triangle', vol: 0.04, delay: 0.06 })
  },
  propHum: () => {
    if (!soundOn()) return
    const t0 = audioCtx.currentTime
    const osc = audioCtx.createOscillator()
    const gain = audioCtx.createGain()
    osc.type = 'sawtooth'
    osc.frequency.setValueAtTime(85, t0)
    osc.frequency.exponentialRampToValueAtTime(145, t0 + 0.45)
    osc.frequency.exponentialRampToValueAtTime(105, t0 + 1.4)
    gain.gain.setValueAtTime(0.001, t0)
    gain.gain.linearRampToValueAtTime(0.035, t0 + 0.12)
    gain.gain.exponentialRampToValueAtTime(0.001, t0 + 1.45)
    const filter = audioCtx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 340
    osc.connect(filter).connect(gain).connect(audioCtx.destination)
    osc.start(t0)
    osc.stop(t0 + 1.5)
  },
  shieldChime: () => {
    ;[523, 659, 784, 1046].forEach((hz, i) => playTone(hz, 0.34, { type: 'sine', vol: 0.05, delay: i * 0.055 }))
  },
  flareWhoosh: () => {
    ;[440, 622, 880].forEach((hz, i) => playTone(hz, 0.2, { type: 'triangle', vol: 0.05, delay: i * 0.06 }))
  },
  synergyFanfare: () => {
    ;[587, 880, 1174, 1480].forEach((hz, i) => playTone(hz, 0.26, { type: 'triangle', vol: 0.055, delay: i * 0.065 }))
  },
  thermalWhoosh: () => {
    ;[392, 523, 659].forEach((hz, i) => playTone(hz, 0.24, { type: 'sine', vol: 0.045, delay: i * 0.05 }))
  },
  jetSlingshot: () => {
    ;[523, 784, 1046, 1568].forEach((hz, i) => playTone(hz, 0.22, { type: 'sine', vol: 0.05, delay: i * 0.045 }))
  },
  fuelTransfer: () => {
    ;[440, 554, 659, 880].forEach((hz, i) => playTone(hz, 0.22, { type: 'triangle', vol: 0.048, delay: i * 0.055 }))
  },
  thunder: () => {
    if (!soundOn()) return
    const buf = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.6, audioCtx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (audioCtx.sampleRate * 0.22))
    const src = audioCtx.createBufferSource()
    src.buffer = buf
    const lp = audioCtx.createBiquadFilter()
    lp.type = 'lowpass'
    lp.frequency.value = 180
    const gain = audioCtx.createGain()
    gain.gain.value = 0.22
    src.connect(lp).connect(gain).connect(audioCtx.destination)
    src.start()
  },
  victory: () => {
    ;[523, 659, 784, 1046, 1318, 1568].forEach((hz, i) => playTone(hz, 0.32, { type: 'triangle', vol: 0.055, delay: i * 0.085 }))
  },
  loss: () => {
    ;[392, 330, 262, 196].forEach((hz, i) => playTone(hz, 0.32, { type: 'sawtooth', vol: 0.035, delay: i * 0.11 }))
  },
}

$('sound').onclick = async () => {
  audioPrefOn = !audioPrefOn
  try {
    localStorage.setItem(AUDIO_PREF_KEY, audioPrefOn ? '1' : '0')
  } catch {}
  if (audioPrefOn) {
    await ensureAudioUnlocked()
    sfx.radioChirp()
  } else if (audioCtx && audioCtx.state === 'running') {
    await audioCtx.suspend().catch(() => {})
  }
  syncSoundButton()
}

// --- Application State --------------------------------------------------------------------------------
let s = start(0)
let orders = normalizeOrders([null, null, null])
let pinned = [false, false, false]
let pilotMeta = [null, null, null]
let squadState = null
let selectedPilot = 1
let pilotMode = ['pickup', 'pickup', 'shield']
let flying = false
let planning = false
let revision = 0
let lastTurnNote = ''
let endlessSeed = 1337
let drawerTab = 'pip'
let drawerOpen = false
let healthSnapshot = null
let doctrineCache = {}
let telemetryEvents = []
let activeProposalByPilot = {}
let toastTimer = null
let aeroOverlay = false
let cameraPreset = 'overview'
let lastRadioPackets = []
let lastStormForecast = []
let liveCodingState = { active: false, pilots: {}, events: [] }
let codingEventSource = null
let showcaseActive = false
let showcaseRunId = 0

function buildMissionSelector() {
  const sel = $('mission-select')
  sel.replaceChildren(
    ...missions.map((m, i) => {
      const opt = document.createElement('option')
      opt.value = String(i)
      opt.textContent = `Mission 0${i + 1} · ${m.name}`
      return opt
    }),
  )
}
buildMissionSelector()

for (let i = 0; i < ISLANDS.length; i++) {
  const b = document.createElement('button')
  b.id = 'site' + i
  b.className = 'marker'
  b.onclick = () => onIslandClick(i)
  $('markers').append(b)
}

const sky = createSky(document.querySelector('canvas'), onIslandClick)
$('reset-cam').onclick = () => sky.resetCamera()

function setAeroOverlayUi(enabled) {
  aeroOverlay = Boolean(enabled)
  $('aero-toggle').ariaPressed = String(aeroOverlay)
  $('aero-toggle').classList.toggle('active', aeroOverlay)
  sky.setAeroOverlay(aeroOverlay)
}

$('aero-toggle').onclick = () => {
  setAeroOverlayUi(!aeroOverlay)
  sfx.radioChirp()
}

function setCameraPresetUi(preset) {
  cameraPreset = sky.setCameraPreset(preset)
  const ov = $('cam-overview')
  const fl = $('cam-follow')
  if (ov) {
    ov.classList.toggle('active', cameraPreset === 'overview')
    ov.ariaPressed = String(cameraPreset === 'overview')
  }
  if (fl) {
    fl.classList.toggle('active', cameraPreset === 'follow')
    fl.ariaPressed = String(cameraPreset === 'follow')
  }
}

if ($('cam-overview')) {
  $('cam-overview').onclick = () => {
    setCameraPresetUi('overview')
    sfx.radioChirp()
  }
}
if ($('cam-follow')) {
  $('cam-follow').onclick = () => {
    setCameraPresetUi('follow')
    sfx.radioChirp()
  }
}

const esc = (str) =>
  String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

// --- Crisp Single-Pass TypeScript Syntax Highlighter (Flight Computer & Diffs) -----------------------
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(ctx\.aero\.(?:vector|fuelIntegral|stormForecast|jetStream))\b|\b(ctx\.radio\.(?:broadcast|inbox))\b|\b(ctx\.(?:transferFuel|assistPartner|pickIsland|shieldIsland|flareIsland|refuel|decide))\b|\b(ctx(?:\.[A-Za-z_]\w*)?)\b|\b(async|await|function|const|let|var|return|if|else|for|of|in|while|switch|case|default|break|continue|new|try|catch|throw|true|false|null|undefined|interface|type|export|import|from|typeof|as)\b|\b(PilotCtx|FlightOrder|IslandInfo|PartnerPlan|WeatherInfo|AeroVector|FuelIntegralReport|StormForecastEntry|JetStreamCorridor|RadioPacket|Promise|Math|Array|Number|String|Boolean|Record|Object|JSON)\b|\b(\d+(?:\.\d+)?)\b/g

function highlightTs(source) {
  const raw = String(source ?? '')
  let out = ''
  let lastIdx = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(raw)) !== null) {
    if (m.index > lastIdx) out += esc(raw.slice(lastIdx, m.index))
    const tok = esc(m[0])
    if (m[1]) out += `<span class="ts-cmt">${tok}</span>`
    else if (m[2]) out += `<span class="ts-str">${tok}</span>`
    else if (m[3]) out += `<span class="ts-aero">${tok}</span>`
    else if (m[4]) out += `<span class="ts-radio">${tok}</span>`
    else if (m[5]) out += `<span class="ts-action">${tok}</span>`
    else if (m[6]) out += `<span class="ts-ctx">${tok}</span>`
    else if (m[7]) out += `<span class="ts-kw">${tok}</span>`
    else if (m[8]) out += `<span class="ts-type">${tok}</span>`
    else if (m[9]) out += `<span class="ts-num">${tok}</span>`
    else out += tok
    lastIdx = TS_TOKEN_RE.lastIndex
  }
  if (lastIdx < raw.length) out += esc(raw.slice(lastIdx))
  return out
}

function renderCodeBlock(code) {
  const lines = String(code ?? '').split('\n')
  return lines
    .map(
      (line, idx) =>
        `<span class="code-line"><span class="ln">${idx + 1}</span><span class="lc">${highlightTs(line) || ' '}</span></span>`,
    )
    .join('')
}

function renderDiffLines(diff, maxLines = 48) {
  return (diff || [])
    .filter((d) => d.kind !== 'same')
    .slice(0, maxLines)
    .map((d) => {
      const sign = d.kind === 'add' ? '+' : '−'
      return `<span class="diff-${d.kind}"><span class="diff-sign">${sign}</span>${highlightTs(d.line)}</span>`
    })
    .join('')
}

// --- Quick Cockpit Radio Directive Presets (1-click in Wing Radio deck) ------------------------------
const QUICK_RADIO_PRESETS = [
  {
    label: '⚡ Jet-Streams & Fuel → Roo',
    pilot: 'pip',
    directive: 'Ride Jet-Streams & Transfer Fuel to Roo whenever Roo needs fuel for an outer lift.',
  },
  {
    label: '🏥 VIP Medics & Clear Ash',
    pilot: 'pip',
    directive: 'Prioritize VIP Medics & Clear Ash Clouds with lidar recon before standard pickups.',
  },
  {
    label: '🛡 Proactive Cyclone Shield',
    pilot: 'vex',
    directive: 'Proactive Vex Cyclone Shielding: always deploy Aegis Dome on Cyclone Cells, lightning, or escorting Roo.',
  },
]

function buildQuickRadioPresets() {
  const host = $('quick-presets')
  if (!host) return
  host.replaceChildren(
    ...QUICK_RADIO_PRESETS.map((preset) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = 'quick-preset-chip'
      btn.textContent = preset.label
      btn.title = `${preset.pilot.toUpperCase()}: ${preset.directive}`
      btn.onclick = async () => {
        if (flying) return
        const pIdx = PILOTS.findIndex((m) => m.id === preset.pilot)
        if (pIdx >= 0) selectedPilot = pIdx
        $('quick-pilot').value = preset.pilot
        $('quick-input').value = preset.directive
        render()
        const res = await submitDirective(preset.pilot, preset.directive)
        if (res.ok) $('quick-input').value = ''
      }
      return btn
    }),
  )
}
buildQuickRadioPresets()

function showSynergyToast(text) {
  const el = $('synergy-toast')
  if (!el) return
  el.textContent = text
  el.hidden = false
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => {
    el.hidden = true
  }, 3600)
}

function formatActionPill(p, ord, load) {
  if (!ord || ord.action === 'refuel') return '🔋 Refuel @ Base'
  if (ord.action === 'transfer') {
    const loc = ord.island !== null && s.islands[ord.island] ? ` @ ${s.islands[ord.island].name}` : ' (Corridor)'
    return `⛽ Tanker +${ord.transferAmount || 1}🔋 → ${ord.transferTo || 'Roo'}${loc}`
  }
  if (ord.island === null) return '🔋 Refuel @ Base'
  const isl = s.islands[ord.island]?.name ?? ''
  if (ord.action === 'shield') return `🛡 Aegis Dome → ${isl}`
  if (ord.action === 'flare') return `🔥 Rescue Flare → ${isl}`
  return `📦 Pickup ×${load} → ${isl}`
}

function renderProbBar(dec) {
  if (!dec || !dec.options?.length) return ''
  const probs = dec.probabilities
  const probMap = {}
  if (Array.isArray(probs)) {
    for (const item of probs) {
      if (item && typeof item.value === 'string' && typeof item.probability === 'number') {
        probMap[item.value] = item.probability
      }
    }
  } else if (probs && typeof probs === 'object') {
    Object.assign(probMap, probs)
  }
  const palette = ['#ff922b', '#20c997', '#7950f2', '#339af0']
  const entries = dec.options.map((opt) => ({
    opt,
    label: ISLANDS.find((x) => x.id === opt)?.name || opt,
    p: typeof probMap[opt] === 'number' ? probMap[opt] : opt === dec.chosen ? 1 : 0,
  }))
  const sum = entries.reduce((a, e) => a + e.p, 0) || 1
  entries.forEach((e) => (e.pct = Math.round((e.p / sum) * 100)))
  entries.sort((a, b) => b.pct - a.pct)
  return `
    <div class="prob-box">
      <div class="prob-label">
        <span>Tinker ${dec.scored ? 'Scored' : 'Choice'} · ${esc(dec.key)}</span>
        <span>${dec.latencyMs ? dec.latencyMs + 'ms' : ''}</span>
      </div>
      <div class="prob-bar">
        ${entries
          .map(
            (e, i) =>
              `<div class="prob-seg" style="width:${Math.max(6, e.pct)}%;background:${palette[i % palette.length]}"></div>`,
          )
          .join('')}
      </div>
      <div class="prob-legend">
        ${entries.map((e) => `<span>${esc(e.label)} <b>${e.pct}%</b></span>`).join('')}
      </div>
    </div>`
}

function render() {
  const loads = cargo(s, orders)
  const totalLift = loads.reduce((a, b) => a + b, 0)
  const shielded = shieldedIsland(s, orders)
  const flared = orders[0]?.action === 'flare' ? orders[0].island : null
  const plannedSynergies = detectSynergies(s, orders, loads)
  const w = weatherAt(s)

  $('endless-btn').classList.toggle('active', Boolean(s.endless))
  $('forge-btn').classList.toggle('active', Boolean(s.custom))
  if (!s.endless && !s.custom && s.level >= 0) $('mission-select').value = String(s.level)

  // Progress & Wing Synergy HUD
  const tot = total(s)
  const totalSyn = (squadState?.synergyCombos ?? 0) || s.synergyCombos || 0
  $('progress').innerHTML = `
    <div class="prog-top">
      <strong>${esc(s.mission.name)}</strong>
      <div class="prog-stats">
        <span>★ ${s.score}</span>
        <span>${s.saved}/${tot} Puffs</span>
      </div>
    </div>
    <div class="track">${Array.from({ length: tot }, (_, i) => `<i class="${i < s.saved ? 'done' : ''}"></i>`).join('')}</div>
    <div class="prog-sub">
      <span>${esc(lastTurnNote || s.mission.subtitle)}</span>
      <div class="charge-pills">
        <span class="charge-pill" title="Vex Aegis Dome charges (VIP rescues grant +1)">🛡 ×${s.shieldCharges}</span>
        <span class="charge-pill" title="Pip Rescue Flare charges (+1 turn deadline)">🔥 ×${s.flareCharges}</span>
        <span class="charge-pill ${totalSyn > 0 ? 'synergy' : ''}" title="Wingman Synergy Combos (+150 score & raises Pilot Trust)">⚡ Syn ×${totalSyn}</span>
      </div>
    </div>`

  // Weather strip on 3D map
  const js = jetStreamAt(s, 0)
  const weatherNotes = []
  if (js.active) weatherNotes.push(`⚡ Jet-Stream: ${js.fromName} → ${js.toName} (0🔋 Free)`)
  if (w.ashCloud !== null) weatherNotes.push(`🌋 Ash Veil: ${s.islands[w.ashCloud].name}`)
  if (w.cyclone !== null) weatherNotes.push(`🌀 Cyclone: ${s.islands[w.cyclone].name}`)
  if (w.lightning !== null) weatherNotes.push(`⚡ Lightning: ${s.islands[w.lightning].name}`)
  if (w.gust !== null) weatherNotes.push(`💨 Gusts: ${s.islands[w.gust].name}`)
  if (w.thermal !== null) weatherNotes.push(`☀ Thermal: ${s.islands[w.thermal].name} (+1🔋 & Spd)`)
  if (w.tailwind !== null) weatherNotes.push(`🍃 Tailwind: ${s.islands[w.tailwind].name}`)
  const nextDrift = lastStormForecast[0]?.maydayDrift
  if (nextDrift) weatherNotes.push(`🆘 Drift Alert: ${nextDrift.fromId} → ${nextDrift.toId}`)
  $('weather-strip').textContent = weatherNotes.length
    ? weatherNotes.join('  ·  ')
    : '☀ Clear skies & gliding Cloud-Whales — drag to orbit'

  // Planned Synergy Preview banner
  const synPrev = $('synergy-preview')
  if (plannedSynergies.length && !flying) {
    synPrev.hidden = false
    synPrev.textContent = `⚡ Wingman Synergy Ready (+${plannedSynergies.length * 150}): ${plannedSynergies.map((c) => c.pilots.join(' + ')).join(' · ')}`
  } else {
    synPrev.hidden = true
  }

  // Island markers
  const activeFuelPilot = selectedPilot
  s.islands.forEach((isl, i) => {
    const b = $('site' + i)
    const turns = isl.end - s.turn + 1
    const isShielded = shielded === i
    const isFlared = flared === i
    const isTargeted = orders.some((o) => o.action !== 'refuel' && o.island === i)
    const cost = fuelCost(s, activeFuelPilot, i)
    const affordable = canAfford(s, activeFuelPilot, i)

    b.disabled = flying || over(s) || (!isl.left && !isShielded)
    b.className =
      'marker' +
      (!isl.left ? ' empty' : turns === 1 ? ' urgent' : '') +
      (isShielded ? ' shielded' : '') +
      (isTargeted ? ' targeted' : '')

    const tags = []
    const jRel = jetStreamRelation(s, BASE_POS, islandPosOf(s, i), null, i, 0)
    if (w.jetStream && w.jetStream.to === i && isl.left) tags.push('<span class="tag-pill tag-jet">⚡ Jet 0🔋</span>')
    if (jRel.alignment === 'perpendicular' && isl.left && !isShielded) tags.push('<span class="tag-pill tag-shear">⚠ Shear</span>')
    if (w.ashCloud === i && isl.left && !isShielded) tags.push('<span class="tag-pill tag-ash">🌋 Ash</span>')
    if (isl.driftedFrom && isl.left) tags.push('<span class="tag-pill tag-drift">🆘 Drifted</span>')
    if (w.cyclone === i && !isShielded) tags.push('<span class="tag-pill tag-cyclone">🌀 Cyclone</span>')
    if (w.lightning === i && !isShielded) tags.push('<span class="tag-pill tag-lightning">⚡ Lightning</span>')
    if (w.gust === i && !isShielded) tags.push('<span class="tag-pill tag-gust">💨 Gust</span>')
    if (w.thermal === i && isl.left) tags.push('<span class="tag-pill tag-thermal">☀ Thermal</span>')
    if (w.tailwind === i && isl.left) tags.push('<span class="tag-pill tag-tailwind">🍃 −1 Fuel</span>')
    if (isShielded) tags.push('<span class="tag-pill tag-shield">🛡 Shielded</span>')
    if (isFlared) tags.push('<span class="tag-pill tag-flare">🔥 +1 Turn</span>')

    const timeTag = !isl.left ? 'Clear' : turns === 1 ? '<em>LAST FLIGHT!</em>' : `${turns} turns`
    b.innerHTML = `
      <div class="marker-top">
        <span>${esc(isl.name)}</span>
        ${isl.left ? PUFF_SVG + `<span>${isl.left}</span>` : '<span>✓</span>'}
        ${isl.vip ? '<span class="vip-badge">VIP</span>' : ''}
        ${isl.relic ? '<span class="relic-badge" title="Fragile Relic Crate (+300 intact with gentle landing or Vex escort)">🏺 Relic</span>' : ''}
        ${isl.fuelDrop ? '<span class="fueldrop-badge" title="Emergency Fuel Drop (+2 fuel)">⛽+2</span>' : ''}
      </div>
      <div class="marker-meta">
        <span>${timeTag}</span>
        ${isl.left ? `<span>🔋${cost}${affordable ? '' : '!'}</span>` : ''}
        ${tags.join('')}
      </div>`
  })

  // Wing Radio Deck (Pip, Roo, Vex) with Trust & Callsign Traits!
  $('round').textContent = `Sortie ${s.turn}${s.endless ? ' · Wave ' + s.wave : s.custom ? ' · Forged' : ''}`
  $('crew').replaceChildren(
    ...PILOTS.map((meta, p) => {
      const ord = orders[p]
      const load = loads[p]
      const info = pilotMeta[p]
      const mem = squadState?.pilots?.[meta.id]
      const trust = info?.trust ?? mem?.trust ?? 50
      const traits = info?.traits ?? mem?.traits ?? [meta.role]
      const speedBoost = s.speedBoost?.[p] ?? 0
      const fuel = s.fuel[p]
      const card = document.createElement('div')
      card.className = 'pilot-card' + (p === selectedPilot ? ' active' : '')
      card.style.setProperty('--c', meta.color)
      card.style.setProperty('--tint', meta.tint)
      card.onclick = () => {
        selectedPilot = p
        $('quick-pilot').value = meta.id
        render()
      }

      const fuelCells = Array.from({ length: meta.maxFuel }, (_, idx) => {
        const on = idx < fuel
        const cls = on ? (fuel <= 1 ? 'low' : 'on') : ''
        return `<i class="fuel-cell ${cls}"></i>`
      }).join('')

      const words = planning
        ? 'Executing Flight Doctrine…'
        : flying
          ? `Sortie in progress — ${formatActionPill(p, ord, load)}`
          : info?.radio || info?.reason || 'Standing by for orders.'

      const lastDec = info?.decisions?.length ? info.decisions[info.decisions.length - 1] : null

      let modesHtml = ''
      if (p === selectedPilot && !flying) {
        const btns = []
        btns.push(
          `<button type="button" class="mode-btn ${pilotMode[p] === 'pickup' ? 'on' : ''}" data-mode="pickup">📦 Pickup</button>`,
        )
        if (p === 2) {
          btns.push(
            `<button type="button" class="mode-btn ${pilotMode[p] === 'shield' ? 'on' : ''}" data-mode="shield" ${s.shieldCharges <= 0 ? 'disabled' : ''}>🛡 Aegis (${s.shieldCharges})</button>`,
          )
        }
        if (p === 0) {
          btns.push(
            `<button type="button" class="mode-btn ${pilotMode[p] === 'flare' ? 'on' : ''}" data-mode="flare" ${s.flareCharges <= 0 ? 'disabled' : ''}>🔥 Flare (${s.flareCharges})</button>`,
          )
        }
        if (p !== 1) {
          const tAmt = fuel >= 2 ? 2 : 1
          btns.push(
            `<button type="button" class="mode-btn" data-mode="transfer" ${fuel < 1 ? 'disabled' : ''} title="Mid-Air Tanker Relay: siphon +${tAmt} fuel mid-air to Roo (+150 Synergy!)">⛽ +${tAmt}→Roo</button>`,
          )
        }
        btns.push(`<button type="button" class="mode-btn" data-mode="refuel">🔋 Refuel</button>`)
        modesHtml = `<div class="pilot-modes">${btns.join('')}</div>`
      }

      card.innerHTML = `
        <div class="pilot-top">
          ${pilotAvatar(p)}
          <div class="pilot-info">
            <div class="pilot-name-row">
              <strong>${meta.name}</strong>
              <button type="button" class="ver-chip" data-open-fc="${meta.id}" title="Inspect ${meta.name}'s TypeScript doctrine & proposals">
                ${meta.role} · v${info?.version || 1}
              </button>
            </div>
            <div class="pilot-trust-row">
              <span class="trust-chip" title="Persistent Squad Trust (0-100)">♥ Trust ${trust}</span>
              ${traits.slice(0, 2).map((tr) => `<span class="trait-chip">${esc(tr)}</span>`).join('')}
              ${speedBoost > 0 ? '<span class="speed-chip" title="Thermal Updraft speed boost (−1 fuel cost this turn)">☀ +1 Spd</span>' : ''}
            </div>
            <div class="fuel-bar">
              <span>⚡ ${fuel}/${meta.maxFuel}</span>
              ${fuelCells}
            </div>
            <div class="pilot-action-pill">${formatActionPill(p, ord, load)}${pinned[p] ? ' · Locked' : ''}</div>
            <div class="pilot-says">${esc(words)}</div>
          </div>
        </div>
        ${renderProbBar(lastDec)}
        ${modesHtml}`

      card.querySelector('[data-open-fc]')?.addEventListener('click', (e) => {
        e.stopPropagation()
        openDrawer(meta.id)
      })
      card.querySelectorAll('[data-mode]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation()
          const m = btn.dataset.mode
          if (m === 'refuel') {
            orders[p] = { action: 'refuel', island: null }
            pinned[p] = true
            sfx.radioChirp()
            replanWing(true)
          } else if (m === 'transfer') {
            const amt = s.fuel[p] >= 2 ? 2 : 1
            const rooIsl = orders[1]?.action !== 'refuel' ? orders[1]?.island ?? null : null
            const canJoin = rooIsl !== null && s.fuel[p] >= fuelCost(s, p, rooIsl) + amt
            orders[p] = {
              action: 'transfer',
              island: canJoin ? rooIsl : null,
              transferTo: 'Roo',
              transferAmount: amt,
            }
            pinned[p] = true
            sfx.fuelTransfer()
            replanWing(true)
          } else {
            pilotMode[p] = m
            render()
          }
        })
      })
      return card
    }),
  )

  const hasAnyAction =
    totalLift > 0 ||
    orders[2].action === 'shield' ||
    orders[0].action === 'flare' ||
    orders.some((o) => o.action === 'transfer') ||
    orders.some((o, p) => o.action === 'refuel' && s.fuel[p] < PILOTS[p].maxFuel)

  const danger = s.islands.find(
    (a, i) =>
      a.left > 0 &&
      a.end === s.turn &&
      shielded !== i &&
      flared !== i &&
      a.left > orders.reduce((sum, o, p) => sum + (o.action === 'pickup' && o.island === i ? loads[p] : 0), 0),
  )

  $('tip').textContent = flying
    ? 'Wing airborne! Watch Vex’s Aegis Dome, golden Thermals, and Wingman Synergy combos.'
    : danger && !planning
      ? `⚠ ${danger.name} closes after this sortie! Send backup, deploy Vex’s Aegis Dome, or fire Pip’s Flare.`
      : `Selected: ${PILOTS[selectedPilot].name} (${pilotMode[selectedPilot]}). Click any 3D island to override, or transmit a Radio Directive!`

  $('replan').disabled = flying || planning || over(s)
  $('launch').disabled = !hasAnyAction || flying || planning || over(s)
  $('launch').textContent = flying
    ? 'Sortie Airborne…'
    : totalLift
      ? `Launch Sortie · ${totalLift} Puff${totalLift === 1 ? '' : 's'} →`
      : hasAnyAction
        ? 'Launch Support / Refuel →'
        : 'Assign a Route'

  $('map').classList.toggle('flying', flying)
  sky.update(s, orders)
}

// --- Wing Planning via /api/plan ----------------------------------------------------------------------
async function replanWing(keepPinned = false) {
  if (over(s) || flying) return
  if (!keepPinned) {
    pinned = [false, false, false]
    orders = normalizeOrders([null, null, null])
  }
  const rev = ++revision
  planning = true
  render()
  try {
    const pinnedOrders = pinned.map((isPin, p) => (isPin ? orders[p] : null))
    const res = await fetch('/api/plan', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: s, pinnedOrders, withRadio: true }),
    })
    if (!res.ok) throw Error('Plan request failed')
    const data = await res.json()
    if (rev !== revision) return
    orders = normalizeOrders(data.orders)
    pilotMeta = data.pilots || [null, null, null]
    lastRadioPackets = Array.isArray(data.radioPackets) ? data.radioPackets : []
    lastStormForecast = Array.isArray(data.stormForecast) ? data.stormForecast : []
    if (data.squad) {
      squadState = data.squad
      if (data.squad.liveCoding) {
        liveCodingState = {
          active: Boolean(data.squad.liveCoding.active),
          pilots: data.squad.liveCoding.pilots || liveCodingState.pilots,
          events: data.squad.liveCoding.recentEvents || liveCodingState.events,
        }
        updateCodingIndicator()
      }
    }
    if (Array.isArray(data.telemetry)) telemetryEvents = data.telemetry
    sfx.radioChirp()
  } catch (err) {
    console.warn('Wing plan fallback:', err)
  } finally {
    if (rev === revision) {
      planning = false
      render()
      refreshHealth()
    }
  }
}

function onIslandClick(i) {
  if (flying || over(s)) return
  const isl = s.islands[i]
  if (!isl.left) return
  const p = selectedPilot
  const mode = pilotMode[p]

  if (!canAfford(s, p, i)) {
    $('directive-status').className = 'directive-status err'
    $('directive-status').textContent = `${PILOTS[p].name} needs ${fuelCost(s, p, i)} fuel for ${isl.name} (has ${s.fuel[p]}). Refuel or hit a Thermal/Fuel Drop!`
    return
  }
  if (mode === 'shield' && (p !== 2 || s.shieldCharges <= 0)) pilotMode[p] = 'pickup'
  if (mode === 'flare' && (p !== 0 || s.flareCharges <= 0)) pilotMode[p] = 'pickup'

  orders[p] = { action: pilotMode[p], island: i }
  pinned[p] = true
  if (pilotMode[p] === 'shield') sfx.shieldChime()
  else if (pilotMode[p] === 'flare') sfx.flareWhoosh()
  else sfx.radioChirp()

  replanWing(true)
}

// --- Live Radio Directive Authoring (/api/directive) --------------------------------------------------
async function submitDirective(pilotId, text, statusEl = $('directive-status')) {
  const clean = String(text || '').trim()
  if (!clean) return { ok: false }
  if (statusEl) {
    statusEl.className = 'directive-status'
    statusEl.textContent = `Tinker Architect rewriting & rehearsing ${pilotId.toUpperCase()}’s TypeScript doctrine…`
  }
  $('quick-send').disabled = true
  try {
    const res = await fetch('/api/directive', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        pilot: pilotId,
        directive: clean,
        telemetryNotes: lastTurnNote ? [lastTurnNote] : [],
      }),
    })
    const data = await res.json()
    if (!res.ok || !data.ok) {
      const msg = data.problems?.[0] || data.error || 'Doctrine failed rehearsal checks.'
      if (statusEl) {
        statusEl.className = 'directive-status err'
        statusEl.textContent = `Rehearsal rejected: ${msg}`
      }
      await loadDoctrine(pilotId)
      if (drawerOpen) renderDrawer()
      return data
    }
    sfx.shieldChime()
    const passCount = data.rehearsal?.results?.filter((r) => r.ok).length ?? 0
    if (statusEl) {
      statusEl.className = 'directive-status ok'
      statusEl.textContent = `✓ ${pilotId.toUpperCase()} v${data.revision.version} live (${passCount} rehearsals passed, ${data.latencyMs}ms): “${data.note}”`
    }
    await loadDoctrine(pilotId)
    if (drawerOpen) renderDrawer()
    await replanWing(false)
    return data
  } catch (err) {
    if (statusEl) {
      statusEl.className = 'directive-status err'
      statusEl.textContent = `Directive error: ${err.message}`
    }
    return { ok: false, error: err.message }
  } finally {
    $('quick-send').disabled = false
    refreshHealth()
  }
}

$('quick-directive').onsubmit = async (e) => {
  e.preventDefault()
  const pilot = $('quick-pilot').value
  const text = $('quick-input').value.trim()
  if (!text) return
  const res = await submitDirective(pilot, text)
  if (res.ok) $('quick-input').value = ''
}

// --- Modal Helper -------------------------------------------------------------------------------------
const modal = $('modal')
function showModal(title, bodyHtml, actions) {
  $('modal-title').textContent = title
  $('modal-body').innerHTML = bodyHtml
  $('modal-actions').replaceChildren(
    ...actions.map(([label, fn, cls = '']) => {
      const b = document.createElement('button')
      b.textContent = label
      if (cls) b.className = cls
      b.onclick = () => {
        if (fn) fn(b)
        else modal.close()
      }
      return b
    }),
  )
  modal.showModal()
}

// --- Mission Forge Modal (Generate Custom Storm via Tinker) -------------------------------------------
const FORGE_PROMPTS = [
  'A volcanic ash gale over Frost Point and Coral Spire with two VIP Medics and scarce fuel.',
  'A howling blizzard over Pine Peak and Amber Mesa guarding two Fragile Relic Crates and a Cyclone Cell.',
  'High-altitude golden thermal relay across all six islands with heavy crosswinds and outer Fuel Drops.',
]

function openMissionForgeModal() {
  let forgedMission = null
  showModal(
    '✦ Mission Forge — Generate Custom Storm',
    `<p>Describe any sky-rescue scenario and Tinker will forge a bespoke, <b>mechanically solvability-checked</b> 3D mission with custom weather, cargo, and briefing.</p>
     <div class="forge-chips" style="margin-top:10px">
       ${FORGE_PROMPTS.map((p, i) => `<button type="button" class="forge-chip" data-fchip="${i}">✦ ${esc(p.slice(0, 44))}…</button>`).join('')}
     </div>
     <textarea id="forge-prompt" class="forge-textarea" placeholder="e.g. A volcanic ash gale over Frost Point and Coral Spire with two VIP Medics and scarce fuel…">${esc(FORGE_PROMPTS[0])}</textarea>
     <div id="forge-status" class="directive-status"></div>
     <div id="forge-preview"></div>`,
    [
      [
        '✦ Forge Custom Mission (Tinker)',
        async (btn) => {
          const prompt = $('forge-prompt')?.value?.trim()
          if (!prompt) return
          btn.disabled = true
          btn.textContent = 'Forging & Verifying Solvability…'
          $('forge-status').className = 'directive-status'
          $('forge-status').textContent = 'Tinker designing weather fronts & proving zero-loss solvability…'
          try {
            const res = await fetch('/api/mission/generate', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ prompt }),
            })
            const data = await res.json()
            if (!res.ok || !data.ok) throw Error(data.error || 'Forge failed')
            forgedMission = data.mission
            sfx.synergyFanfare()
            const totalPuffs = forgedMission.beds.reduce((n, b) => n + b[0], 0)
            const vipCount = forgedMission.beds.filter((b) => b[0] > 0 && b[2]).length
            const relicCount = forgedMission.beds.filter((b) => b[0] > 0 && b[3]).length
            const dropCount = forgedMission.beds.filter((b) => b[0] > 0 && b[4]).length
            $('forge-status').className = 'directive-status ok'
            $('forge-status').textContent = `✓ Solvability Verified (${data.solvability.solutionTurns}-turn winning plan · ${data.latencyMs}ms)`
            $('forge-preview').innerHTML = `
              <div class="forge-preview">
                <div><strong>${esc(forgedMission.name)}</strong> · Theme: <b>${esc(forgedMission.theme)}</b> (${esc(forgedMission.weatherParticle)})</div>
                <div style="margin-top:4px;font-size:13px">${esc(forgedMission.briefing || forgedMission.subtitle)}</div>
                <div style="margin-top:6px;font-size:12px">
                  Puffs: <b>${totalPuffs}</b> · VIPs: <b>${vipCount}</b> · Relics: <b>${relicCount}</b> · Fuel Drops: <b>${dropCount}</b> · 🛡×${forgedMission.shieldCharges} · 🔥×${forgedMission.flareCharges}
                </div>
              </div>`
            btn.disabled = false
            btn.textContent = `Launch “${forgedMission.name}” →`
            btn.className = ''
            btn.onclick = () => {
              modal.close()
              beginMission(-1, { customMission: forgedMission })
            }
          } catch (err) {
            $('forge-status').className = 'directive-status err'
            $('forge-status').textContent = `Forge error: ${err.message}`
            btn.disabled = false
            btn.textContent = 'Retry Forge'
          }
        },
        'evolve',
      ],
      ['Cancel', () => modal.close(), 'secondary'],
    ],
  )

  modal.querySelectorAll('[data-fchip]').forEach((chip) => {
    chip.onclick = () => {
      const ta = $('forge-prompt')
      if (ta) ta.value = FORGE_PROMPTS[Number(chip.dataset.fchip)]
    }
  })
}

$('forge-btn').onclick = openMissionForgeModal

// --- Proposal HTML Renderer (shared between Drawer & Post-Mission Modal) ------------------------------
function renderProposalCardHtml(prop, { light = false } = {}) {
  const results = prop.rehearsal?.results || []
  const diffLinesHtml = renderDiffLines(prop.diff, 26)

  return `
    <div class="proposal-box ${light ? 'light' : ''}" data-prop-id="${esc(prop.proposalId)}">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
        <strong>✦ ${esc(prop.pilotName)} Self-Upgrade Proposal</strong>
        <span style="font-size:11px">♥ Trust ${prop.trust} · ${esc((prop.traits || []).slice(0, 2).join(' · '))}</span>
      </div>
      <div style="margin-top:5px;font-size:13px">“${esc(prop.pitch)}”</div>
      <div style="margin-top:4px;font-size:12px;opacity:0.9"><b>Directive:</b> ${esc(prop.directive)}</div>
      <div style="margin-top:3px;font-size:11.5px;opacity:0.85"><b>Rationale:</b> ${esc(prop.rationale)}</div>
      <div class="rehearsal-grid" style="margin-top:8px">
        <span class="reh-badge ${prop.rehearsal?.ok ? 'pass' : 'fail'}">Native V8 Contract ${prop.rehearsal?.ok ? '✓' : '✕'}</span>
        ${results.map((r) => `<span class="reh-badge ${r.ok ? 'pass' : 'fail'}">${esc(r.label)} ${r.ok ? '✓' : '✕'}</span>`).join('')}
      </div>
      ${diffLinesHtml ? `<div class="diff-box" style="margin-top:8px">${diffLinesHtml}</div>` : ''}
      <div class="proposal-actions">
        <button type="button" class="btn-approve" data-decide="approve" data-pid="${esc(prop.proposalId)}" data-pilot="${esc(prop.pilot)}" ${prop.rehearsal?.ok ? '' : 'disabled'}>✓ Approve & Install</button>
        <button type="button" class="btn-reject" data-decide="reject" data-pid="${esc(prop.proposalId)}" data-pilot="${esc(prop.pilot)}">✕ Reject</button>
      </div>
    </div>`
}

function wireProposalButtons(container, onResolved) {
  container.querySelectorAll('[data-decide]').forEach((btn) => {
    btn.onclick = async () => {
      const proposalId = btn.dataset.pid
      const decision = btn.dataset.decide
      const pilotId = btn.dataset.pilot
      btn.disabled = true
      try {
        const res = await fetch('/api/pilot/proposal/decide', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ proposalId, decision }),
        })
        const data = await res.json()
        if (data.squad) squadState = data.squad
        delete activeProposalByPilot[pilotId]
        if (decision === 'approve' && data.ok) {
          sfx.shieldChime()
          await loadDoctrine(pilotId)
          showSynergyToast(`✓ Installed ${pilotId.toUpperCase()}’s self-upgrade v${data.revision?.version}!`)
        } else {
          sfx.radioChirp()
        }
        if (onResolved) onResolved(data)
        render()
      } catch (err) {
        console.warn('Proposal decide error:', err)
      }
    }
  })
}

async function requestPilotProposal(pilotId = null, stateObj = s) {
  const res = await fetch('/api/pilot/proposal', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ...(pilotId ? { pilot: pilotId } : {}), state: stateObj }),
  })
  const data = await res.json()
  if (!res.ok || !data.ok) throw Error(data.error || 'Proposal unavailable')
  activeProposalByPilot[data.pilot] = data
  return data
}

// --- Launch Sortie, Synergy Celebrations & Post-Sortie Modals -----------------------------------------
async function executeLaunch() {
  if (flying || planning || over(s)) return false
  let next
  try {
    next = launch(s, orders)
  } catch (err) {
    $('directive-status').className = 'directive-status err'
    $('directive-status').textContent = err.message
    return false
  }

  const lastHist = next.history[next.history.length - 1]
  sfx.propHum()
  if (orders[2].action === 'shield') sfx.shieldChime()
  if (orders[0].action === 'flare') sfx.flareWhoosh()
  if (orders.some((o) => o.action === 'transfer')) sfx.fuelTransfer()
  if (lastHist?.jetStreamRiders?.length) sfx.jetSlingshot()
  const stormW = weatherAt(s)
  if (stormW.lightning !== null || stormW.cyclone !== null) {
    sfx.thunder()
    sky.triggerStormStrike(stormW.cyclone ?? stormW.lightning, stormW.cyclone !== null ? 1.15 : 0.9)
  }

  flying = true
  ++revision
  $('restart').disabled = true
  $('help').disabled = true
  render()

  await sky.fly()

  flying = false
  $('restart').disabled = false
  $('help').disabled = false

  if (lastHist?.maydayDrifts?.length) {
    const md = lastHist.maydayDrifts[0]
    sfx.flareWhoosh()
    showSynergyToast(`🆘 Mayday Drift! ${md.puffs} raft drifted ${md.fromName} → ${md.toName} (Deadline T${md.newDeadline})`)
  } else if (lastHist?.fuelTransfers?.length) {
    const ft = lastHist.fuelTransfers[0]
    sfx.fuelTransfer()
    showSynergyToast(`⛽ Mid-Air Tanker Relay: ${ft.from} siphoned +${ft.amount}🔋 to ${ft.to} (+150 Synergy!)`)
  } else if (lastHist?.jetStreamRiders?.length) {
    const jr = lastHist.jetStreamRiders[0]
    sfx.jetSlingshot()
    showSynergyToast(`⚡ Jet-Stream Free Slingshot! ${jr.pilot} rode ${jr.from} → ${jr.to} (0🔋 +75★)`)
  } else if (lastHist?.synergies?.length) {
    sfx.synergyFanfare()
    showSynergyToast(`⚡ ${lastHist.synergies[0].label} (+${lastHist.synergies.length * 150})`)
  } else if (lastHist?.thermalRiders?.length) {
    sfx.thermalWhoosh()
    showSynergyToast(`☀ Thermal Soar: ${lastHist.thermalRiders.map((x) => x.pilot).join(' & ')} (+1 Fuel & +1 Speed!)`)
  } else if (lastHist?.ashRecon?.length) {
    sfx.shieldChime()
    showSynergyToast(`🌋 Ash Veil Cleared by ${lastHist.ashRecon[0].pilot} over ${lastHist.ashRecon[0].island} (+60★)!`)
  } else if (lastHist?.relicsSavedThisTurn > 0) {
    sfx.shieldChime()
    showSynergyToast(`🏺 Fragile Relic Extracted Intact (+300)!`)
  }

  const parts = [`Sortie ${s.turn}: ${next.saved - s.saved} rescued`]
  if (next.vipSaved > s.vipSaved) parts.push(`+${next.vipSaved - s.vipSaved} VIP (+1🛡)`)
  if (lastHist?.jetStreamRiders?.length) parts.push(`⚡ Jet Slingshot ×${lastHist.jetStreamRiders.length}`)
  if (lastHist?.fuelTransfers?.length) parts.push(`⛽ Tanker +${lastHist.fuelTransfers.reduce((a, b) => a + b.amount, 0)}🔋`)
  if (lastHist?.maydayDrifts?.length) parts.push(`🆘 Raft Drifted → ${lastHist.maydayDrifts[0].toName}`)
  if (lastHist?.relicsSavedThisTurn) parts.push(`+${lastHist.relicsSavedThisTurn} Relic`)
  if (lastHist?.fuelDropPickups?.length) parts.push(`⛽ Fuel Drop`)
  if (lastHist?.synergies?.length) parts.push(`⚡ Synergy ×${lastHist.synergies.length}`)
  if (next.lost) parts.push(`${next.lost} lost`)
  lastTurnNote = parts.join(' · ')

  s = next

  // Sync sortie outcome into persistent Squad Memory & Trust
  try {
    const rec = await fetch('/api/sortie/record', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ state: s }),
    })
    if (rec.ok) {
      const d = await rec.json()
      if (d.squad) squadState = d.squad
    }
  } catch {
    // non-fatal
  }

  if (!over(s)) {
    sfx.radioChirp()
    return replanWing(false)
  }

  orders = normalizeOrders([null, null, null])
  render()

  const rating = computeSortieRating(s)
  const ratingCardHtml = `
    <div class="telemetry-rating grade-${rating.grade.toLowerCase()}">
      <div class="rating-head">
        <div class="grade-crest">${rating.grade}</div>
        <div class="rating-meta">
          <div class="rating-title">Efficiency Rating · <b>${rating.efficiencyPct}%</b></div>
          <div class="rating-headline">${esc(rating.headline)}</div>
          <div class="rating-bar"><i style="width:${rating.efficiencyPct}%"></i></div>
        </div>
      </div>
      <div class="rating-grid">
        <div><span>Score</span><b>★${rating.score}</b></div>
        <div><span>Sorties</span><b>${rating.turnsUsed} <small>(par ${rating.parTurns})</small></b></div>
        <div><span>Fuel Spent / Saved</span><b>${rating.fuelSpent}🔋 / +${rating.fuelSaved}🔋</b></div>
        <div><span>Jet Slingshots</span><b>⚡ ${rating.jetStreamsRidden}</b></div>
        <div><span>Tanker Relays</span><b>⛽ ${rating.fuelTransfers}</b></div>
        <div><span>Synergies</span><b>✦ ${rating.synergyCombos}</b></div>
        <div><span>VIP / Relics</span><b>${rating.vipSaved} / ${rating.relicsSaved}</b></div>
        <div><span>Thermals / Ash</span><b>☀ ${rating.thermalsRidden} / 🌋 ${rating.ashCleared}</b></div>
      </div>
    </div>`

  if (s.lost > 0) {
    sfx.loss()
    const missedNames = (lastHist?.missedIslands || []).map((m) => m.name).join(' & ') || 'the archipelago'
    showModal(
      `Storm Over ${missedNames}`,
      `<p>${s.lost} puff${s.lost === 1 ? '' : 's'} stranded. ${s.saved} of ${total(s)} reached Home Beacon.</p>${ratingCardHtml}<div id="debrief-slot"></div>`,
      [
        [
          '✦ Analyze & Auto-Evolve Doctrine (Tinker)',
          async (btn) => {
            btn.disabled = true
            btn.textContent = 'Running Tinker Mission Debrief…'
            try {
              const res = await fetch('/api/debrief', {
                method: 'POST',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ state: s }),
              })
              const rep = await res.json()
              const slot = $('debrief-slot')
              if (slot) {
                slot.innerHTML = `
                  <div class="debrief-box">
                    <div><strong>Diagnosis:</strong> ${esc(rep.diagnosis)}</div>
                    <div style="margin-top:6px"><strong>Upgrade ${esc(rep.targetPilot)}:</strong> “${esc(rep.proposedDirective)}”</div>
                    <div style="margin-top:6px;font-size:12px;color:#3d5c7c">Tip: ${esc(rep.tip)}</div>
                    <div id="evolve-status" class="directive-status" style="margin-top:6px"></div>
                  </div>`
              }
              btn.textContent = `Apply & Rehearse ${rep.targetPilot} Upgrade →`
              btn.disabled = false
              btn.onclick = async () => {
                btn.disabled = true
                const out = await submitDirective(
                  rep.targetPilot.toLowerCase(),
                  rep.proposedDirective,
                  $('evolve-status'),
                )
                if (out.ok) {
                  btn.textContent = '✓ Doctrine Upgraded! Retry Mission'
                  btn.disabled = false
                  btn.onclick = () => {
                    modal.close()
                    restartCurrentMission()
                  }
                } else {
                  btn.disabled = false
                  btn.textContent = 'Retry Upgrade'
                }
              }
            } catch {
              btn.textContent = 'Debrief unavailable — Retry Mission'
              btn.disabled = false
            }
          },
          'evolve',
        ],
        [
          'Try Again',
          () => {
            modal.close()
            restartCurrentMission()
          },
        ],
      ],
    )
  } else {
    sfx.victory()
    sky.celebrate()
    const statsLine = `Score: <b>★${s.score}</b> · VIPs: <b>${s.vipSaved}</b> · Relics: <b>${s.relicsSaved || 0}</b> · Synergies: <b>${s.synergyCombos || 0}</b>`

    const nextActions = []
    if (s.custom) {
      nextActions.push([
        '✦ Forge Another Custom Storm',
        () => {
          modal.close()
          openMissionForgeModal()
        },
        'evolve',
      ])
      nextActions.push(['Replay Custom Mission', () => { modal.close(); restartCurrentMission() }, 'secondary'])
    } else if (s.endless) {
      nextActions.push([
        `Next Endless Wave ${s.wave + 1} →`,
        () => {
          modal.close()
          beginMission(-1, { endless: true, seed: s.seed, wave: s.wave + 1 })
        },
      ])
    } else if (s.level + 1 < missions.length) {
      nextActions.push([
        `Mission 0${s.level + 2}: ${missions[s.level + 1].name} →`,
        () => {
          modal.close()
          beginMission(s.level + 1)
        },
      ])
    } else {
      nextActions.push([
        'Launch Endless Archipelago ∞',
        () => {
          modal.close()
          beginMission(-1, { endless: true, seed: endlessSeed, wave: 1 })
        },
        'evolve',
      ])
    }

    // Autonomous Pilot Self-Upgrade Proposal button right between missions!
    nextActions.push([
      '✦ Hear Pilot Self-Upgrade Proposal (Tinker)',
      async (btn) => {
        btn.disabled = true
        btn.textContent = 'Pilot reviewing Squad Memory & drafting code…'
        try {
          const prop = await requestPilotProposal(null, s)
          const slot = $('victory-proposal-slot')
          if (slot) {
            slot.innerHTML = renderProposalCardHtml(prop, { light: true })
            wireProposalButtons(slot, (res) => {
              slot.innerHTML = res.approved
                ? `<div class="forge-preview">✓ Approved! ${esc(prop.pilotName)}’s upgraded Flight Doctrine is now active for the next mission.</div>`
                : `<div class="debrief-box">Proposal declined — ${esc(prop.pilotName)} keeps current Flight Doctrine.</div>`
            })
          }
          btn.remove()
        } catch (err) {
          btn.disabled = false
          btn.textContent = `Proposal failed (${err.message})`
        }
      },
      'secondary',
    ])

    showModal(
      s.custom ? `${s.mission.name} Cleared!` : s.endless ? `Wave ${s.wave} Cleared!` : `${s.mission.name} Cleared!`,
      `<p>All ${s.saved}/${total(s)} puffs landed safely at Home Beacon! ${statsLine}</p>${ratingCardHtml}<div id="victory-proposal-slot"></div>`,
      nextActions,
    )
  }
  return true
}

$('launch').onclick = () => {
  if (showcaseActive) stopShowcase()
  executeLaunch()
}

// --- Flight Computer Drawer (Code, Diffs, Rehearsals, Rollback, Self-Upgrades, Telemetry) -------------
const PRESET_DIRECTIVES = {
  pip: [
    'Pip, always ride the Jet-Stream slingshot (jetStreamTo) for 0 fuel whenever no island is closing.',
    'Pip, siphon 2 fuel mid-air to Roo via ctx.transferFuel when Roo broadcasts fuel-need.',
    'Pip, always fire a Rescue Flare on any closing island with 2 or more puffs before doing pickups.',
    'Pip, prioritize golden Thermal Updrafts when fuel is 2 or less for bonus fuel and speed.',
  ],
  roo: [
    'Roo, ride Jet-Stream slingshots (jetStreamTo) and avoid perpendicular Jet-Stream shear when choosing heavy lifts.',
    'Roo, prioritize Fragile Relic Crates whenever relicSafe is true and two islands have equal load.',
    'Roo, scoop Emergency Fuel Drops on outer islands when fuel is 2 or less.',
  ],
  vex: [
    'Vex, always deploy an Aegis Dome on any Cyclone Cell or lightning island with stranded puffs.',
    'Vex, siphon fuel to Roo via ctx.transferFuel when Roo is low and no storms need shielding.',
    'Vex, shield gusty Fragile Relic islands to trigger Wingman Synergy with Roo.',
  ],
}

async function loadDoctrine(pilotId) {
  try {
    const res = await fetch('/api/doctrine/' + pilotId)
    if (res.ok) doctrineCache[pilotId] = await res.json()
  } catch {
    // ignore
  }
}

async function loadAllDoctrines() {
  try {
    const res = await fetch('/api/doctrine')
    if (res.ok) {
      const data = await res.json()
      for (const p of data.pilots || []) doctrineCache[p.pilot] = p
      if (data.squad) squadState = data.squad
      if (data.codingStream) {
        liveCodingState = {
          active: Boolean(data.codingStream.active),
          pilots: data.codingStream.pilots || liveCodingState.pilots,
          events: data.codingStream.events || liveCodingState.events,
          knowledge: data.codingStream.knowledge || data.knowledge || liveCodingState.knowledge || null,
        }
        updateCodingIndicator()
      } else if (data.knowledge) {
        liveCodingState.knowledge = data.knowledge
      }
      if (Array.isArray(data.telemetry)) telemetryEvents = data.telemetry
    }
  } catch {
    // ignore
  }
}

function updateCodingIndicator() {
  const dot = $('coding-dot')
  if (dot) dot.hidden = !liveCodingState.active
}

function connectCodingStream() {
  if (typeof EventSource === 'undefined' || codingEventSource) return
  try {
    const es = new EventSource('/api/coding-stream?stream=1')
    codingEventSource = es
    es.addEventListener('snapshot', (e) => {
      try {
        const snap = JSON.parse(e.data)
        liveCodingState = {
          active: Boolean(snap.active),
          pilots: snap.pilots || {},
          events: Array.isArray(snap.events) ? snap.events : [],
          knowledge: snap.knowledge || liveCodingState.knowledge || null,
        }
        updateCodingIndicator()
        if (drawerOpen) renderDrawer()
      } catch {
        // ignore
      }
    })
    es.addEventListener('coding', (e) => {
      try {
        const msg = JSON.parse(e.data)
        liveCodingState.active = Boolean(msg.active)
        if (msg.pilots) liveCodingState.pilots = msg.pilots
        if (msg.event) {
          liveCodingState.events = [msg.event, ...(liveCodingState.events || [])].slice(0, 30)
          if (msg.event.stage === 'swapped') {
            showSynergyToast(`⌘ Autopilot Hot-Swap: ${msg.event.pilotName} v${msg.event.version} (${msg.event.reason})`)
            loadDoctrine(msg.event.agentId).then(() => {
              if (drawerOpen) renderDrawer()
            })
          }
        }
        updateCodingIndicator()
        if (drawerOpen) renderDrawer()
      } catch {
        // ignore
      }
    })
    es.onerror = () => {
      es.close()
      codingEventSource = null
      setTimeout(connectCodingStream, 8000)
    }
  } catch {
    // fallback polling via /api/doctrine
  }
}

async function triggerPilotLiveCode(pilotId, reason = 'flight-computer-tune') {
  const res = await fetch('/api/coding/trigger', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      pilot: pilotId,
      reason,
      context: { summary: lastTurnNote || `Manual aero tune on ${s.mission?.name || 'archipelago'}` },
      force: true,
    }),
  })
  const data = await res.json()
  if (data.stream) {
    liveCodingState = {
      active: Boolean(data.stream.active),
      pilots: data.stream.pilots || liveCodingState.pilots,
      events: data.stream.events || liveCodingState.events,
    }
    updateCodingIndicator()
  }
  await loadDoctrine(pilotId)
  if (drawerOpen) renderDrawer()
  if (data.ok) {
    sfx.shieldChime()
    await replanWing(false)
  }
  return data
}

function openDrawer(tab = drawerTab) {
  drawerTab = tab
  drawerOpen = true
  $('drawer').classList.add('open')
  $('drawer').setAttribute('aria-hidden', 'false')
  $('drawer-backdrop').hidden = false
  document.querySelectorAll('.drawer-tabs .tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === tab))
  loadAllDoctrines().then(renderDrawer)
  renderDrawer()
}

function closeDrawer() {
  drawerOpen = false
  $('drawer').classList.remove('open')
  $('drawer').setAttribute('aria-hidden', 'true')
  $('drawer-backdrop').hidden = true
}

$('drawer-toggle').onclick = () => (drawerOpen ? closeDrawer() : openDrawer(PILOTS[selectedPilot].id))
$('drawer-close').onclick = closeDrawer
$('drawer-backdrop').onclick = closeDrawer
document.querySelectorAll('.drawer-tabs .tab').forEach((btn) => {
  btn.onclick = () => openDrawer(btn.dataset.tab)
})

function renderDrawer() {
  const body = $('drawer-body')
  if (drawerTab === 'telemetry') {
    const tInfo = healthSnapshot?.tinker
    const lcPilots = liveCodingState.pilots || {}
    const lcEvents = liveCodingState.events || []
    const wingKnowledge = liveCodingState.knowledge || healthSnapshot?.knowledge || { count: 0, entries: [] }
    body.innerHTML = `
      <div class="fc-card">
        <h3>
          <span>Wing Playbook (Cross-Chapter Ledger)</span>
          <span class="reh-badge pass">${wingKnowledge.count || 0} lessons</span>
        </h3>
        ${
          wingKnowledge.entries?.length
            ? `<div class="wing-playbook">${wingKnowledge.entries
                .slice(0, 8)
                .map(
                  (k) => `<div class="wp-row ${k.outcome === 'rejected' ? 'pitfall' : 'verified'}">
                    <div class="wp-head">
                      <span class="wp-cat">${esc(k.category)}</span>
                      <span>${esc((k.authors || []).slice(0, 2).join(', ') || 'Wing')}</span>
                      ${k.observations > 1 ? `<span class="wp-cnt">×${k.observations}</span>` : ''}
                    </div>
                    <div class="wp-rule">${esc(k.rule)}</div>
                    ${k.evidence ? `<div class="wp-ev">${esc(k.evidence)}</div>` : ''}
                  </div>`,
                )
                .join('')}</div>`
            : '<div style="color:#8ea9c7;font-size:12.5px">Completed sorties, radio directives, and rehearsals populate the Wing Playbook across chapters.</div>'
        }
      </div>

      <div class="fc-card">
        <h3>
          <span>Live Autopilot Coding Stream</span>
          <span class="coding-stage-badge ${liveCodingState.active ? 'coding' : 'idle'}">${liveCodingState.active ? 'CODING LIVE' : 'STANDBY'}</span>
        </h3>
        <div class="lc-pilot-grid">
          ${PILOTS.map((m) => {
            const st = lcPilots[m.id] || { stage: 'idle', version: 1, acceptedSyntheses: 0, rejectedSyntheses: 0 }
            return `<div class="lc-pilot-chip">
              <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                <strong>${m.name} v${st.version}</strong>
                <span class="coding-stage-badge ${esc(st.stage || 'idle')}">${esc(st.stage || 'idle')}</span>
              </div>
              <div style="font-size:11px;color:#9cc2e6;margin-top:2px">✓${st.acceptedSyntheses || 0} · ✕${st.rejectedSyntheses || 0}${st.lastReason ? ' · ' + esc(st.lastReason) : ''}</div>
            </div>`
          }).join('')}
        </div>
        ${
          lcEvents.length
            ? `<div style="margin-top:8px">${lcEvents
                .slice(0, 10)
                .map(
                  (ev) => `
              <div class="telem-row">
                <span class="coding-stage-badge ${esc(ev.stage || 'idle')}">${esc(ev.stage || 'event')}</span>
                <strong>${esc(ev.pilotName || ev.agentId || '')}</strong>
                ${ev.version ? ` v${ev.version}` : ''}
                ${ev.reason ? ` · ${esc(ev.reason)}` : ''}
                ${ev.diffLines ? ` · Δ${ev.diffLines} lines` : ''}
                ${ev.rehearsalTotal ? ` · ${ev.rehearsalPassed}/${ev.rehearsalTotal} rehearsals` : ''}
                ${ev.note ? `<div style="color:#a9d0f5;margin-top:2px">${esc(ev.note)}</div>` : ''}
                ${ev.problems?.length ? `<div style="color:#ffa8a8;margin-top:2px">${esc(ev.problems[0])}</div>` : ''}
              </div>`,
                )
                .join('')}</div>`
            : '<div style="color:#8ea9c7;font-size:12.5px;margin-top:6px">Pilots continuously author & verify upgraded flight code after cyclone hits, close calls, or custom storms.</div>'
        }
      </div>

      <div class="fc-card">
        <h3>Avionics: Radio Bus (${lastRadioPackets.length}) & 2-Turn Forecast</h3>
        ${
          lastRadioPackets.length
            ? lastRadioPackets
                .map(
                  (pkt) => `<div class="radio-pkt-row"><b>${esc(pkt.from)}</b> → <code>${esc(pkt.tag)}</code> ${esc(JSON.stringify(pkt.payload || {}))}</div>`,
                )
                .join('')
            : '<div style="color:#8ea9c7;font-size:12px">No inter-pilot packets broadcast this turn yet.</div>'
        }
        ${
          lastStormForecast.length
            ? `<div style="margin-top:8px">${lastStormForecast
                .map(
                  (fc) => `<div class="forecast-row"><b>Turn ${fc.turn} (+${fc.turnsAhead}):</b> ${
                    [
                      fc.jetStreamFrom && fc.jetStreamTo ? `⚡ Jet ${fc.jetStreamFrom}→${fc.jetStreamTo}` : null,
                      fc.ashCloudIsland ? `🌋 Ash ${fc.ashCloudIsland}` : null,
                      fc.maydayDrift ? `🆘 Drift ${fc.maydayDrift.fromId}→${fc.maydayDrift.toId}` : null,
                      fc.cycloneIsland ? `🌀 ${fc.cycloneIsland}` : fc.cycloneRiskIsland ? `🌀? ${fc.cycloneRiskIsland}` : null,
                      fc.lightningIsland ? `⚡ ${fc.lightningIsland}` : null,
                      fc.gustIsland ? `💨 ${fc.gustIsland}` : null,
                      fc.thermalIsland ? `☀ ${fc.thermalIsland}` : null,
                      fc.closingIslands?.length ? `⏰ closing: ${fc.closingIslands.join(', ')}` : null,
                    ]
                      .filter(Boolean)
                      .join(' · ') || 'Clear skies'
                  }</div>`,
                )
                .join('')}</div>`
            : ''
        }
      </div>

      <div class="fc-card">
        <h3>Tinker Inference Engine</h3>
        <div style="font-size:13px;line-height:1.5">
          <div>Mode: <b>${esc(tInfo?.mode || 'checking')}</b></div>
          <div>Fast Scorer (:18710): <b>${esc(tInfo?.fast?.ok ? tInfo.fast.model + ' (' + tInfo.fast.latencyMs + 'ms)' : 'direct fallback')}</b></div>
          <div>Architect (:18711): <b>${esc(tInfo?.architect?.ok ? tInfo.architect.model + ' (' + tInfo.architect.latencyMs + 'ms)' : 'direct fallback')}</b></div>
          ${
            squadState
              ? `<div style="margin-top:6px">Squad Record: <b>${squadState.sortiesFlown} sorties</b> · <b>${squadState.totalSaved} puffs saved</b> · <b>${squadState.synergyCombos} synergy combos</b></div>`
              : ''
          }
        </div>
      </div>
      <div class="fc-card">
        <h3>Live NatLang Events (${telemetryEvents.length})</h3>
        ${
          telemetryEvents.length
            ? telemetryEvents
                .map(
                  (ev) => `
              <div class="telem-row">
                <strong>${esc(ev.type)}</strong>
                ${ev.pilot ? ` · ${esc(ev.pilot)}` : ''}
                ${ev.chosen ? ` → <b>${esc(ev.chosen)}</b>` : ''}
                ${ev.name ? ` · ${esc(ev.name)}` : ''}
                ${ev.latencyMs ? ` · ${ev.latencyMs}ms` : ''}
                ${ev.directive ? `<div style="color:#a9d0f5">“${esc(ev.directive)}”</div>` : ''}
                ${ev.error ? `<div style="color:#ffa8a8">${esc(ev.error)}</div>` : ''}
              </div>`,
                )
                .join('')
            : '<div style="color:#8ea9c7;font-size:13px">No events recorded yet. Plan, forge a mission, or transmit a directive!</div>'
        }
      </div>`
    return
  }

  const snap = doctrineCache[drawerTab]
  if (!snap) {
    body.innerHTML = '<div class="fc-card">Loading Flight Doctrine…</div>'
    return
  }

  const rehearsal = snap.rehearsal || snap.current?.rehearsal
  const results = rehearsal?.results || []
  const history = [...(snap.history || [])].reverse()
  const presets = PRESET_DIRECTIVES[drawerTab] || []
  const pendingProp = activeProposalByPilot[drawerTab]
  const loopSt = liveCodingState.pilots?.[drawerTab] || { stage: 'idle', acceptedSyntheses: 0, rejectedSyntheses: 0 }

  body.innerHTML = `
    <div class="fc-card">
      <h3>
        <span>${esc(snap.name)} — ${esc(snap.role)}</span>
        <span style="color:#ffd43b">v${snap.current.version} · ♥ ${snap.trust ?? 50}</span>
      </h3>
      <div class="lc-inline-bar">
        <span>Autopilot Loop: <span class="coding-stage-badge ${esc(loopSt.stage || 'idle')}">${esc(loopSt.stage || 'idle')}</span> · ✓${loopSt.acceptedSyntheses || 0} swaps</span>
        <button type="button" id="trigger-live-code-btn" class="live-tune-btn">⚡ Auto-Adapt Code</button>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px">
        ${(snap.traits || []).map((tr) => `<span class="reh-badge pass">${esc(tr)}</span>`).join('')}
        <button type="button" id="ask-proposal-btn" class="propose-btn">✦ Ask ${esc(snap.name)} for Self-Upgrade</button>
      </div>
      ${
        snap.memories?.length
          ? `<div style="font-size:11.5px;color:#b2d4f5;margin-bottom:8px"><b>Recent Squad Memory:</b> ${snap.memories.slice(-3).map(esc).join(' · ')}</div>`
          : ''
      }
      <div id="drawer-proposal-slot">${pendingProp ? renderProposalCardHtml(pendingProp) : ''}</div>
      <div class="preset-chips" style="margin-top:8px">
        ${presets.map((p, i) => `<button type="button" class="preset-chip" data-preset="${i}">+ ${esc(p.slice(0, 50))}…</button>`).join('')}
      </div>
      <form id="drawer-dir-form" class="directive-bar" style="margin-top:4px">
        <input id="drawer-dir-input" type="text" placeholder="Teach ${esc(snap.name)} a new flight rule…" />
        <button type="submit">Compile & Rehearse</button>
      </form>
      <div id="drawer-dir-status" class="directive-status"></div>
      ${
        snap.directives?.length
          ? `<div style="margin-top:8px;font-size:11.5px;color:#9cc2e6"><b>Standing directives:</b> ${snap.directives.map((d) => `“${esc(d)}”`).join(' · ')}</div>`
          : ''
      }
    </div>

    <div class="fc-card">
      <h3>Native V8 Behavioral Rehearsals (${results.filter((r) => r.ok).length}/${results.length} Passed)</h3>
      <div class="rehearsal-grid">
        <span class="reh-badge ${rehearsal?.ok ? 'pass' : 'fail'}">TypeScript Contract ${rehearsal?.ok ? '✓' : '✕'}</span>
        ${results
          .map(
            (r) =>
              `<span class="reh-badge ${r.ok ? 'pass' : 'fail'}" title="${esc(r.problem || 'Passed')}">${esc(r.label)} ${r.ok ? '✓' : '✕'}</span>`,
          )
          .join('')}
      </div>
    </div>

    <div class="fc-card">
      <h3>
        <span>Active TypeScript Flight Doctrine</span>
        <span style="display:flex;gap:6px;align-items:center">
          <button type="button" id="fc-edit-toggle" class="copy-code-btn" title="Edit pilot TypeScript directly &amp; run dry-run rehearsals">✎ Edit &amp; Rehearse</button>
          <button type="button" id="fc-copy-code" class="copy-code-btn" title="Copy pilot TypeScript code">📋 Copy</button>
          ${
            snap.current.version > 1
              ? `<button type="button" id="fc-rollback" class="rollback-btn">⟲ Rollback</button>`
              : ''
          }
        </span>
      </h3>
      <pre class="fc-code" id="fc-code-view">${renderCodeBlock(snap.current.code)}</pre>
      <div id="fc-editor-wrap" class="fc-editor-wrap" hidden>
        <textarea id="fc-code-editor" class="fc-code-editor" spellcheck="false" rows="13">${esc(snap.current.code)}</textarea>
        <div class="fc-editor-actions">
          <input id="fc-edit-note" type="text" placeholder="Revision note (e.g. Prioritize Jet-Stream hops)" />
          <button type="button" id="fc-dryrun-btn" class="live-tune-btn">🧪 Dry-Run Rehearse</button>
          <button type="button" id="fc-apply-code-btn" class="propose-btn">✓ Apply Doctrine</button>
        </div>
        <div id="fc-editor-result" class="fc-editor-result"></div>
      </div>
    </div>

    <div class="fc-card">
      <h3>Revision History &amp; Syntax-Highlighted Diffs (${history.length})</h3>
      ${history
        .map(
          (rev) => `
          <div class="rev-item">
            <div class="rev-head">
              <span>v${rev.version} · ${rev.accepted ? '✓ Accepted' : '✕ Rejected'} · ${esc(rev.note || rev.author)}</span>
              ${
                rev.accepted && rev.version !== snap.current.version
                  ? `<button type="button" class="rollback-btn" data-restore="${rev.version}">Restore v${rev.version}</button>`
                  : ''
              }
            </div>
            ${
              rev.problems?.length
                ? `<div style="color:#ffa8a8;font-size:11.5px;margin-bottom:4px">${rev.problems.map(esc).join('<br>')}</div>`
                : ''
            }
            ${
              rev.diff?.some((d) => d.kind !== 'same')
                ? `<div class="diff-box">${renderDiffLines(rev.diff, 48)}</div>`
                : ''
            }
          </div>`,
        )
        .join('')}
    </div>`

  const propSlot = $('drawer-proposal-slot')
  if (propSlot && pendingProp) {
    wireProposalButtons(propSlot, async () => {
      await loadAllDoctrines()
      renderDrawer()
      replanWing(false)
    })
  }

  const liveTuneBtn = $('trigger-live-code-btn')
  if (liveTuneBtn) {
    liveTuneBtn.onclick = async () => {
      liveTuneBtn.disabled = true
      liveTuneBtn.textContent = 'Synthesizing & Verifying…'
      try {
        await triggerPilotLiveCode(drawerTab, 'manual-aero-tune')
      } catch {
        liveTuneBtn.textContent = 'Retry Auto-Adapt'
        liveTuneBtn.disabled = false
      }
    }
  }

  const askPropBtn = $('ask-proposal-btn')
  if (askPropBtn) {
    askPropBtn.onclick = async () => {
      askPropBtn.disabled = true
      askPropBtn.textContent = 'Drafting proposal…'
      try {
        await requestPilotProposal(drawerTab, s)
        renderDrawer()
      } catch (err) {
        askPropBtn.textContent = `Error: ${err.message}`
        askPropBtn.disabled = false
      }
    }
  }

  body.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.onclick = () => {
      const inp = $('drawer-dir-input')
      if (inp) {
        inp.value = presets[Number(btn.dataset.preset)]
        inp.focus()
      }
    }
  })
  const form = $('drawer-dir-form')
  if (form) {
    form.onsubmit = async (e) => {
      e.preventDefault()
      const inp = $('drawer-dir-input')
      const val = inp?.value?.trim()
      if (!val) return
      const res = await submitDirective(drawerTab, val, $('drawer-dir-status'))
      if (res.ok && inp) inp.value = ''
    }
  }
  const editToggle = $('fc-edit-toggle')
  const editorWrap = $('fc-editor-wrap')
  const codeView = $('fc-code-view')
  if (editToggle && editorWrap && codeView) {
    editToggle.onclick = () => {
      const opening = editorWrap.hidden
      editorWrap.hidden = !opening
      codeView.hidden = opening
      editToggle.textContent = opening ? '👁 View Highlighted' : '✎ Edit & Rehearse'
      if (opening) $('fc-code-editor')?.focus()
    }
    const runDirectCode = async (dryRun) => {
      const code = $('fc-code-editor')?.value || ''
      const note = $('fc-edit-note')?.value?.trim() || 'Edited in Flight Computer'
      const outEl = $('fc-editor-result')
      const dryBtn = $('fc-dryrun-btn')
      const appBtn = $('fc-apply-code-btn')
      if (dryBtn) dryBtn.disabled = true
      if (appBtn) appBtn.disabled = true
      if (outEl) outEl.innerHTML = `<span style="color:#ffd43b">${dryRun ? 'Running Native V8 dry-run rehearsals…' : 'Type-checking, rehearsing & committing…'}</span>`
      try {
        const res = await fetch('/api/doctrine/' + encodeURIComponent(drawerTab) + '/code', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code, note, dryRun }),
        })
        const data = await res.json()
        if (data.knowledge) liveCodingState.knowledge = data.knowledge
        const rList = data.rehearsal?.results || []
        const badges = rList
          .map(
            (r) =>
              `<span class="reh-badge ${r.ok ? 'pass' : 'fail'}" title="${esc(r.problem || 'Passed')}">${esc(r.label)} ${r.ok ? '✓' : '✕'}</span>`,
          )
          .join('')
        if (data.ok) {
          sfx.shieldChime()
          if (outEl) {
            outEl.innerHTML = `<div style="color:#69db7c;font-weight:700;margin-bottom:4px">${
              dryRun
                ? `✓ Dry-Run Passed (${rList.filter((r) => r.ok).length}/${rList.length} Native V8 rehearsals)`
                : `✓ Committed v${data.revision?.version || ''} to ${esc(snap.name)}!`
            }</div><div class="rehearsal-grid">${badges}</div>`
          }
          if (!dryRun) {
            await loadAllDoctrines()
            renderDrawer()
            await replanWing(false)
            return
          }
        } else {
          const probs = (data.problems || [data.error || 'Verification failed']).map((p) => `<div>• ${esc(p)}</div>`).join('')
          if (outEl) {
            outEl.innerHTML = `<div style="color:#ffa8a8;font-weight:700;margin-bottom:4px">✕ Rehearsal Rejected</div><div style="color:#ffc9c9;font-size:11.5px;margin-bottom:6px">${probs}</div><div class="rehearsal-grid">${badges}</div>`
          }
        }
      } catch (err) {
        if (outEl) outEl.innerHTML = `<div style="color:#ffa8a8">Error: ${esc(err.message)}</div>`
      } finally {
        if (dryBtn) dryBtn.disabled = false
        if (appBtn) appBtn.disabled = false
      }
    }
    $('fc-dryrun-btn').onclick = () => runDirectCode(true)
    $('fc-apply-code-btn').onclick = () => runDirectCode(false)
  }

  const copyBtn = $('fc-copy-code')
  if (copyBtn) {
    copyBtn.onclick = async () => {
      try {
        await navigator.clipboard?.writeText(snap.current.code)
        copyBtn.textContent = '✓ Copied'
        setTimeout(() => {
          if (copyBtn) copyBtn.textContent = '📋 Copy'
        }, 1600)
      } catch {
        copyBtn.textContent = 'Copy unavailable'
      }
    }
  }
  const rb = $('fc-rollback')
  if (rb) rb.onclick = async () => doRollback(drawerTab)
  body.querySelectorAll('[data-restore]').forEach((btn) => {
    btn.onclick = async () => doRollback(drawerTab, Number(btn.dataset.restore))
  })
}

async function doRollback(pilotId, version) {
  const res = await fetch('/api/rollback', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ pilot: pilotId, ...(version !== undefined ? { version } : {}) }),
  })
  if (res.ok) {
    sfx.radioChirp()
    await loadDoctrine(pilotId)
    renderDrawer()
    await replanWing(false)
  }
}

// --- Tinker Health Poll -------------------------------------------------------------------------------
async function refreshHealth() {
  try {
    const res = await fetch('/api/health')
    if (!res.ok) throw Error('health failed')
    healthSnapshot = await res.json()
    if (healthSnapshot.squad) squadState = healthSnapshot.squad
    if (Array.isArray(healthSnapshot.telemetry)) telemetryEvents = healthSnapshot.telemetry
    const pill = $('tinker-pill')
    const txt = $('tinker-text')
    if (healthSnapshot.manual) {
      pill.className = 'status-pill offline'
      txt.textContent = 'Manual Mode'
    } else if (healthSnapshot.tinker?.ok) {
      pill.className = 'status-pill live'
      const ms = healthSnapshot.fastStats?.avgMs || healthSnapshot.tinker.fast?.latencyMs || 0
      txt.textContent = `Tinker ${healthSnapshot.tinker.mode === 'proxy' ? 'Live' : 'Direct'}${ms ? ' · ' + ms + 'ms' : ''}`
    } else {
      pill.className = 'status-pill offline'
      txt.textContent = 'Tinker Offline'
    }
  } catch {
    $('tinker-pill').className = 'status-pill offline'
    $('tinker-text').textContent = 'Server Offline'
  }
}

$('tinker-pill').onclick = () => openDrawer('telemetry')

// --- 1-Click Auto-Fly Showcase (Watch Live Pilots Code & Negotiate) ----------------------------------
function updateShowcaseBanner(text) {
  const banner = $('showcase-banner')
  const btn = $('showcase-btn')
  if (btn) {
    btn.classList.toggle('running', showcaseActive)
    btn.textContent = showcaseActive ? '■ Stop Showcase' : '▶ Auto-Fly Showcase'
  }
  if (!banner) return
  if (!showcaseActive) {
    banner.hidden = true
    banner.innerHTML = ''
    return
  }
  banner.hidden = false
  banner.innerHTML = `
    <span class="sc-dot"></span>
    <span class="sc-text">${esc(text)}</span>
    <button type="button" class="sc-btn" id="sc-watch-code">⌘ Code</button>
    <button type="button" class="sc-btn stop" id="sc-stop">Stop</button>`
  $('sc-watch-code')?.addEventListener('click', () => openDrawer('telemetry'))
  $('sc-stop')?.addEventListener('click', () => stopShowcase())
}

function stopShowcase() {
  if (!showcaseActive) return
  showcaseActive = false
  ++showcaseRunId
  updateShowcaseBanner('')
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function startShowcase() {
  if (showcaseActive) {
    stopShowcase()
    return
  }
  const runId = ++showcaseRunId
  showcaseActive = true
  const alive = () => showcaseActive && runId === showcaseRunId

  // Jump straight to Mission 07 (Jet-Stream Relay) with Aero Vectors & Follow Launch camera!
  if (modal.open) modal.close()
  setAeroOverlayUi(true)
  setCameraPresetUi('follow')
  updateShowcaseBanner('Auto-Fly Showcase: Loading Mission 07 (Jet-Stream Relay) with Aero Vectors…')
  await beginMission(missions.length - 1, { keepShowcase: true })
  if (!alive()) return

  const showcaseDirectives = [
    {
      turn: 1,
      pilot: 'pip',
      reason: 'showcase-jetstream-tanker',
      label: '⌘ Pip adapting TypeScript code for Jet-Stream slingshots & Roo fuel relay…',
    },
    {
      turn: 2,
      pilot: 'vex',
      reason: 'showcase-cyclone-shield',
      label: '⌘ Vex evolving proactive Aegis Dome cyclone shielding & escort code…',
    },
    {
      turn: 3,
      pilot: 'roo',
      reason: 'showcase-fuel-integral',
      label: '⌘ Roo tuning multi-hop ctx.aero.fuelIntegral() heavy-lift pathing…',
    },
  ]

  let safetyLoops = 0
  while (alive() && !over(s) && safetyLoops++ < 10) {
    const step = showcaseDirectives.find((d) => d.turn === s.turn)
    if (step) {
      updateShowcaseBanner(step.label)
      try {
        await triggerPilotLiveCode(step.pilot, step.reason)
      } catch {
        // continue showcase even in manual/offline mode
      }
      if (!alive()) return
    }

    updateShowcaseBanner(
      `Sortie ${s.turn}: Pip, Roo & Vex negotiated ${lastRadioPackets.length} radio packets — launching wing!`,
    )
    await sleep(1100)
    if (!alive() || over(s)) break

    const launched = await executeLaunch()
    if (!alive() || !launched) break
    if (over(s)) break

    updateShowcaseBanner(`Sortie ${s.turn} planning: reviewing Jet-Stream, Thermal & Drift telemetry…`)
    await sleep(1250)
  }

  if (alive()) {
    showcaseActive = false
    updateShowcaseBanner('')
  }
}

$('showcase-btn')?.addEventListener('click', () => startShowcase())

// --- Mission Navigation & Controls --------------------------------------------------------------------
function restartCurrentMission() {
  stopShowcase()
  if (s.custom) beginMission(-1, { customMission: s.mission })
  else if (s.endless) beginMission(-1, { endless: true, seed: s.seed, wave: s.wave })
  else beginMission(s.level)
}

function beginMission(level, opts = {}) {
  if (!opts.keepShowcase) stopShowcase()
  sky.resetMissionEffects()
  s = start(opts.endless || opts.customMission ? 0 : level, opts)
  lastTurnNote = opts.customMission?.briefing || ''
  orders = normalizeOrders([null, null, null])
  pinned = [false, false, false]
  selectedPilot = 1
  pilotMode = ['pickup', 'pickup', 'shield']
  $('directive-status').textContent = ''
  render()
  return replanWing(false)
}

$('mission-select').onchange = (e) => beginMission(Number(e.target.value))
$('endless-btn').onclick = () => {
  endlessSeed = Math.floor(1000 + Math.random() * 8999)
  beginMission(-1, { endless: true, seed: endlessSeed, wave: 1 })
}
$('replan').onclick = () => replanWing(false)
$('restart').onclick = () =>
  showModal('Restart Sortie?', '<p>Reset the current mission to Sortie 1? Your evolved pilot Flight Doctrines & Squad Trust stay active!</p>', [
    [
      'Restart Mission',
      () => {
        modal.close()
        restartCurrentMission()
      },
    ],
    ['Keep Flying', () => modal.close(), 'secondary'],
  ])

// --- Keyboard Shortcuts (Space launch, A aero, F Flight Computer, 1/2/3 Pip/Roo/Vex, C cam) ----------
document.addEventListener('keydown', (e) => {
  const tag = e.target?.tagName
  const isTyping = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.target?.isContentEditable
  if (e.key === 'Escape' && drawerOpen) {
    closeDrawer()
    return
  }
  if (isTyping || e.metaKey || e.ctrlKey || e.altKey || modal.open) return

  if (e.code === 'Space') {
    if (!$('launch').disabled) {
      e.preventDefault()
      if (showcaseActive) stopShowcase()
      executeLaunch()
    }
  } else if (e.key === 'a' || e.key === 'A') {
    e.preventDefault()
    setAeroOverlayUi(!aeroOverlay)
    sfx.radioChirp()
  } else if (e.key === 'f' || e.key === 'F') {
    e.preventDefault()
    if (drawerOpen) closeDrawer()
    else openDrawer(PILOTS[selectedPilot].id)
  } else if (e.key === 'c' || e.key === 'C') {
    e.preventDefault()
    setCameraPresetUi(cameraPreset === 'overview' ? 'follow' : 'overview')
    sfx.radioChirp()
  } else if (e.key === '1' || e.key === '2' || e.key === '3') {
    e.preventDefault()
    const idx = Number(e.key) - 1
    selectedPilot = idx
    $('quick-pilot').value = PILOTS[idx].id
    if (drawerOpen) openDrawer(PILOTS[idx].id)
    sfx.radioChirp()
    render()
  }
})

$('help').onclick = () =>
  showModal(
    'Cloudlift: Skyward Rescue',
    `<p>Command a living 3-aircraft autonomous rescue wing powered by live <b>TypeScript Flight Doctrines</b>, <b>Native V8</b>, and the <b>Tinker API</b>:</p>
     <p style="margin-top:8px">• <b>Jet-Streams, Tanker Relays &amp; Living Sky</b>: ride <b>Jet-Stream Corridors</b> (0🔋 free slingshot +75★), siphon fuel mid-air via <code>ctx.transferFuel</code> (+150 Synergy), ride <b>Golden Thermals</b> (+1 fuel &amp; +1 speed), clear <b>Ash Clouds</b> (+60 recon), and dissipate <b>Cyclone Cells</b> with Vex’s Aegis Dome.<br>
     • <b>Auto-Fly Showcase &amp; Flight Computer</b>: click <b>▶ Auto-Fly Showcase</b> to watch Pip, Roo &amp; Vex negotiate over radio, ride Jet-Streams, and hot-swap live syntax-highlighted TypeScript code!<br>
     • <b>Mission Forge &amp; Self-Upgrades</b>: type any custom storm scenario in <b>✦ Mission Forge</b> (solvability-verified!) and inspect autonomous pilot doctrine proposals between missions.<br>
     • <b>Keyboard Shortcuts</b>: <b>Space</b> Launch · <b>1 / 2 / 3</b> Select Pip / Roo / Vex · <b>A</b> Toggle 3D Aero Vectors · <b>F</b> Flight Computer · <b>C</b> Camera Preset (Overview / Follow Launch) · <b>Esc</b> Close Drawer.</p>`,
    [['Ready for Takeoff', () => modal.close()]],
  )

connectCodingStream()
refreshHealth()
setInterval(refreshHealth, 15000)
beginMission(0)
