// Frontend Controller for Noir Ledger: The Clockwork Syndicate (Hill-Climb Wave 2)
// Features Red-String Conspiracy Corkboard with Polaroid evidence cards, Forensic Analysis Lab,
// Live Suspect Nervousness Pulse Monitor during interrogation, Commission Custom Case modal,
// Secret Passage panel search, Inspector Ada Workshop, Accuse & Behind-the-Curtain Reveal,
// and Procedural Noir Web Audio (rain, vibraphone, typewriter, brass sting, blackout thunder).
import { BlueprintRenderer } from './blueprint.js'

// --- Procedural Noir Web Audio (Zero External Assets, Default ON & Auto-Unlocked on First Gesture) ---
class NoirAudio {
  constructor() {
    let saved = null
    try {
      saved = localStorage.getItem('noir_audio_enabled')
    } catch {
      // ignore storage errors
    }
    this.enabled = saved === null ? true : saved !== '0'
    this.ctx = null
    this.rainGain = null
    this.unlocked = false
  }

  unlockOnGesture() {
    if (!this.enabled || this.unlocked) return
    this.unlocked = true
    this.ensureCtx()
    if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 0.25)
    }
  }

  toggle() {
    this.enabled = !this.enabled
    try {
      localStorage.setItem('noir_audio_enabled', this.enabled ? '1' : '0')
    } catch {
      // ignore storage errors
    }
    if (this.enabled) {
      this.unlocked = true
      this.ensureCtx()
      if (this.rainGain && this.ctx) this.rainGain.gain.setTargetAtTime(0.035, this.ctx.currentTime, 0.25)
      this.playVibraphone()
    } else if (this.rainGain && this.ctx) {
      this.rainGain.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.2)
    }
    return this.enabled
  }

  ensureCtx() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume()
      return
    }
    const AC = window.AudioContext || window.webkitAudioContext
    if (!AC) return
    this.ctx = new AC()
    const bufferSize = this.ctx.sampleRate * 2
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate)
    const data = buffer.getChannelData(0)
    let b0 = 0, b1 = 0, b2 = 0
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1
      b0 = 0.997 * b0 + white * 0.029
      b1 = 0.985 * b1 + white * 0.032
      b2 = 0.95 * b2 + white * 0.048
      data[i] = (b0 + b1 + b2 + white * 0.02) * 0.6
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buffer
    src.loop = true
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 950
    filter.Q.value = 0.7
    this.rainGain = this.ctx.createGain()
    this.rainGain.gain.value = 0.035
    src.connect(filter)
    filter.connect(this.rainGain)
    this.rainGain.connect(this.ctx.destination)
    src.start()
  }

  playVibraphone() {
    if (!this.enabled) return
    this.ensureCtx()
    if (!this.ctx) return
    const notes = [293.66, 349.23, 440.0, 523.25, 659.25]
    const now = this.ctx.currentTime
    notes.forEach((freq, i) => {
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now + i * 0.045)
      gain.gain.setValueAtTime(0.001, now + i * 0.045)
      gain.gain.exponentialRampToValueAtTime(0.045, now + i * 0.045 + 0.03)
      gain.gain.exponentialRampToValueAtTime(0.0008, now + i * 0.045 + 1.1)
      osc.connect(gain)
      gain.connect(this.ctx.destination)
      osc.start(now + i * 0.045)
      osc.stop(now + i * 0.045 + 1.15)
    })
  }

  playTypewriter() {
    if (!this.enabled) return
    this.ensureCtx()
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    osc.type = 'square'
    osc.frequency.setValueAtTime(1100 + Math.random() * 400, now)
    gain.gain.setValueAtTime(0.025, now)
    gain.gain.exponentialRampToValueAtTime(0.0005, now + 0.03)
    osc.connect(gain)
    gain.connect(this.ctx.destination)
    osc.start(now)
    osc.stop(now + 0.035)
  }

  playBrassSting() {
    if (!this.enabled) return
    this.ensureCtx()
    if (!this.ctx) return
    const now = this.ctx.currentTime
    ;[146.83, 220.0, 277.18].forEach((freq) => {
      const osc = this.ctx.createOscillator()
      const filter = this.ctx.createBiquadFilter()
      const gain = this.ctx.createGain()
      osc.type = 'sawtooth'
      osc.frequency.setValueAtTime(freq, now)
      filter.type = 'lowpass'
      filter.frequency.setValueAtTime(750, now)
      filter.frequency.exponentialRampToValueAtTime(220, now + 0.75)
      gain.gain.setValueAtTime(0.001, now)
      gain.gain.linearRampToValueAtTime(0.05, now + 0.05)
      gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.85)
      osc.connect(filter)
      filter.connect(gain)
      gain.connect(this.ctx.destination)
      osc.start(now)
      osc.stop(now + 0.9)
    })
  }

  playThunder() {
    if (!this.enabled) return
    this.ensureCtx()
    if (!this.ctx) return
    const now = this.ctx.currentTime
    const dur = 1.6
    const buf = this.ctx.createBuffer(1, this.ctx.sampleRate * dur, this.ctx.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < d.length; i++) {
      d[i] = (Math.random() * 2 - 1) * Math.exp(-i / (this.ctx.sampleRate * 0.55))
    }
    const src = this.ctx.createBufferSource()
    src.buffer = buf
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(160, now)
    filter.frequency.exponentialRampToValueAtTime(42, now + dur)
    const gain = this.ctx.createGain()
    gain.gain.setValueAtTime(0.18, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur)
    src.connect(filter)
    filter.connect(gain)
    gain.connect(this.ctx.destination)
    src.start(now)
  }
}

// --- Live Suspect Nervousness Polygraph Pulse Monitor ---
class PulseMonitor {
  constructor(canvas, bpmEl) {
    this.canvas = canvas
    this.ctx = canvas.getContext('2d')
    this.bpmEl = bpmEl
    this.nervousness = 20
    this.spikeBoost = 0
    this.phase = 0
    this.samples = new Array(canvas.width).fill(0)
    this.active = false
    this.tick = this.tick.bind(this)
    requestAnimationFrame(this.tick)
  }

  setNervousness(val, surge = false) {
    this.nervousness = Math.max(0, Math.min(100, Number(val) || 0))
    if (surge) this.spikeBoost = 1.0
    const bpm = Math.round(62 + this.nervousness * 0.86)
    if (this.bpmEl) {
      this.bpmEl.textContent = `${bpm} BPM`
      this.bpmEl.style.color = this.nervousness >= 65 ? '#ff6f6f' : this.nervousness >= 38 ? '#f2d89b' : '#6ec496'
    }
  }

  tick() {
    if (this.active && this.ctx) {
      const n = this.nervousness / 100
      const freq = 0.045 + n * 0.075
      this.phase = (this.phase + freq) % 1
      this.spikeBoost = Math.max(0, this.spikeBoost - 0.015)

      // Stylized ECG P-QRS-T waveform
      let y = 0
      const p = this.phase
      if (p > 0.12 && p < 0.2) y = Math.sin(((p - 0.12) / 0.08) * Math.PI) * 0.18
      else if (p >= 0.24 && p < 0.28) y = -0.25
      else if (p >= 0.28 && p < 0.34) y = (0.68 + n * 0.28 + this.spikeBoost * 0.3) * Math.sin(((p - 0.28) / 0.06) * Math.PI)
      else if (p >= 0.34 && p < 0.39) y = -(0.35 + n * 0.2)
      else if (p >= 0.46 && p < 0.58) y = Math.sin(((p - 0.46) / 0.12) * Math.PI) * 0.24
      // Nervous tremor noise at higher nervousness
      y += (Math.random() - 0.5) * (0.04 + n * 0.14 + this.spikeBoost * 0.16)

      this.samples.push(y)
      if (this.samples.length > this.canvas.width) this.samples.shift()

      const ctx = this.ctx
      const W = this.canvas.width
      const H = this.canvas.height
      ctx.fillStyle = '#080606'
      ctx.fillRect(0, 0, W, H)

      // Subtle polygraph grid
      ctx.strokeStyle = 'rgba(217, 180, 108, 0.1)'
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(0, H / 2)
      ctx.lineTo(W, H / 2)
      ctx.stroke()

      const strokeColor = this.nervousness >= 65 ? '#e04343' : this.nervousness >= 38 ? '#f2c15a' : '#6ec496'
      ctx.strokeStyle = strokeColor
      ctx.lineWidth = 1.6
      ctx.beginPath()
      for (let x = 0; x < this.samples.length; x++) {
        const py = H * 0.56 - this.samples[x] * (H * 0.44)
        if (x === 0) ctx.moveTo(x, py)
        else ctx.lineTo(x, py)
      }
      ctx.stroke()

      // Glowing stylus dot at right edge
      const lastY = H * 0.56 - this.samples[this.samples.length - 1] * (H * 0.44)
      ctx.fillStyle = strokeColor
      ctx.beginPath()
      ctx.arc(W - 2, lastY, 2.4, 0, Math.PI * 2)
      ctx.fill()
    }
    requestAnimationFrame(this.tick)
  }
}

const audio = new NoirAudio()

let state = null
let revealData = null
let selectedCurtainSuspect = null
let activeInterrogationSuspectId = null
let selectedEvidenceIds = new Set()
let editorDirty = false
let lastAdaVersion = null
let lastContraCount = 0
let wasBlackout = false
let replayIndex = null
let replayPlaying = false
let replayTimer = null

const $ = (id) => document.getElementById(id)
const pulseMonitor = new PulseMonitor($('pulseCanvas'), $('intPulseBpm'))

async function api(path, method = 'GET', body = null) {
  const opts = { method, headers: {} }
  if (body !== null) {
    opts.headers['Content-Type'] = 'application/json'
    opts.body = JSON.stringify(body)
  }
  const res = await fetch(path, opts)
  const data = await res.json().catch(() => ({}))
  if (!res.ok && !data.problems) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data
}

const blueprint = new BlueprintRenderer($('blueprintCanvas'), {
  onSelectRoom: async (room) => {
    if (!state || state.caseStatus !== 'active') return
    if (state.detective.room === room) {
      await handleInspect(false)
      return
    }
    audio.playTypewriter()
    const res = await api('/api/move', 'POST', { room })
    applyState(res.state)
  },
  onSelectSuspect: async (suspectId) => {
    if (!state || state.caseStatus !== 'active') return
    const s = state.suspects.find((x) => x.id === suspectId)
    if (!s) return
    if (s.room !== state.detective.room) {
      const moved = await api('/api/move', 'POST', { room: s.room })
      applyState(moved.state)
    }
    openInterrogation(suspectId)
  },
})

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Crisp Zero-Dependency TypeScript Syntax Highlighter for Noir Ledger
// Highlights comments, strings, TS keywords/types, numbers, and live Noir SDK calls
// (ctx.csp.*, ctx.crypto.*, ctx.plantBug, ctx.deception.*, ctx.decide, etc.).
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\bctx\.csp\.[A-Za-z0-9_]+\b|\bctx\.crypto\.[A-Za-z0-9_]+\b|\bctx\.plantBug\b|\bctx\.deception\.[A-Za-z0-9_]+\b|\bctx\.[A-Za-z0-9_]+\b)|\b(const|let|var|if|else|for|of|in|while|do|return|async|await|function|try|catch|finally|throw|new|typeof|instanceof|true|false|null|undefined|switch|case|break|continue|default|export|import|from|interface|type|as)\b|\b(Promise|Record|Array|Map|Set|string|number|boolean|void|AdaAction|SuspectAction|RoomId|SuspectId|AlibiProof|SuspectPosterior)\b|\b(\d+(?:\.\d+)?)\b/g

function highlightTs(code) {
  const src = String(code ?? '')
  let out = ''
  let lastIndex = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > lastIndex) {
      out += escapeHtml(src.slice(lastIndex, m.index))
    }
    const raw = escapeHtml(m[0])
    if (m[1]) {
      out += `<span class="tok-com">${raw}</span>`
    } else if (m[2]) {
      out += `<span class="tok-str">${raw}</span>`
    } else if (m[3]) {
      const tok = m[3]
      const cls = tok.startsWith('ctx.csp.')
        ? 'tok-ctx-csp'
        : tok.startsWith('ctx.crypto.')
          ? 'tok-ctx-crypto'
          : tok === 'ctx.plantBug'
            ? 'tok-ctx-bug'
            : tok.startsWith('ctx.deception.')
              ? 'tok-ctx-deception'
              : 'tok-ctx-api'
      out += `<span class="${cls}">${raw}</span>`
    } else if (m[4]) {
      out += `<span class="tok-kw">${raw}</span>`
    } else if (m[5]) {
      out += `<span class="tok-type">${raw}</span>`
    } else if (m[6]) {
      out += `<span class="tok-num">${raw}</span>`
    } else {
      out += raw
    }
    lastIndex = TS_TOKEN_RE.lastIndex
  }
  if (lastIndex < src.length) {
    out += escapeHtml(src.slice(lastIndex))
  }
  return out
}

function renderNumberedTsCode(code) {
  const lines = String(code ?? '').split('\n')
  return lines
    .map(
      (line, idx) =>
        `<span class="code-line"><span class="code-ln">${idx + 1}</span>${highlightTs(line) || ' '}</span>`,
    )
    .join('')
}

function renderHighlightedDiff(diffLines) {
  return (diffLines || [])
    .map((d) => {
      const cls = d.kind === 'add' ? 'diff-add' : d.kind === 'del' ? 'diff-del' : 'diff-same'
      const prefix = d.kind === 'add' ? '+' : d.kind === 'del' ? '-' : ' '
      return `<span class="${cls}"><span class="diff-prefix">${prefix}</span>${highlightTs(d.line)}</span>`
    })
    .join('')
}

function syncAdaCodeHighlight() {
  const editor = $('adaCodeEditor')
  const hl = $('adaCodeHighlight')
  if (!editor || !hl) return
  const val = editor.value
  // Append a trailing space on trailing newline so scrollHeight matches textarea identically
  hl.innerHTML = highlightTs(val) + (val.endsWith('\n') ? ' ' : '')
  hl.scrollTop = editor.scrollTop
  hl.scrollLeft = editor.scrollLeft
}

function switchDrawerTab(tabName) {
  const targetBtn = document.querySelector(`.tab-btn[data-tab="${tabName}"]`)
  const targetPane = $(`tab-${tabName}`)
  if (!targetBtn || !targetPane) return
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'))
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'))
  targetBtn.classList.add('active')
  targetPane.classList.add('active')
  if (tabName === 'ada') {
    refreshCodingStream()
    syncAdaCodeHighlight()
  }
}

function renderOnboardingLoop() {
  if (!state) return
  const moved = state.detective.room !== 'Grand Lobby' || (state.beat || 0) > 0
  const inspected = (state.clues || []).some((c) => c.inspected) || (state.telegraph || []).some((w) => w.checked)
  const interrogated = (state.interrogations || []).length > 0
  const programmedAda = (state.ada?.currentRevision?.version || 1) > 1
  const confronted =
    (state.contradictions || []).length > 0 ||
    (state.confrontations || []).length > 0 ||
    Boolean(state.sting?.caughtRedHanded)
  const accused = state.caseStatus !== 'active'

  const steps = [
    ['stepMove', moved],
    ['stepInspect', inspected],
    ['stepInterrogate', interrogated],
    ['stepAda', programmedAda],
    ['stepConfront', confronted],
    ['stepAccuse', accused],
  ]

  let currentAssigned = false
  for (const [id, done] of steps) {
    const el = $(id)
    if (!el) continue
    el.classList.remove('done', 'current')
    if (done) {
      el.classList.add('done')
    } else if (!currentAssigned) {
      el.classList.add('current')
      currentAssigned = true
    }
  }
}

function applyState(next) {
  if (!next) return
  state = next
  blueprint.setState(state)

  if (state.contradictions.length > lastContraCount) {
    audio.playBrassSting()
    blueprint.triggerContradictionSlam(state.detective?.room)
    document.body.classList.remove('contra-slam')
    void document.body.offsetWidth
    document.body.classList.add('contra-slam')
    setTimeout(() => document.body.classList.remove('contra-slam'), 520)
  }
  lastContraCount = state.contradictions.length

  const isBlackoutNow = Boolean(state.blackout?.active)
  if (isBlackoutNow && !wasBlackout) {
    audio.playThunder()
  }
  wasBlackout = isBlackoutNow

  renderHeader()
  renderOnboardingLoop()
  renderRoomBar()
  renderTimeline()
  renderCasebook()
  renderAdaWorkshop()
  renderAccuseTab()

  if (activeInterrogationSuspectId) {
    renderInterrogationModal()
  }

  if (state.caseStatus !== 'active' && !revealData) {
    loadReveal()
  }
}

function renderHeader() {
  $('clockTime').textContent = state.time
  const minsLeft = state.beatsLeft * 10
  $('clockRemaining').textContent =
    state.caseStatus === 'active'
      ? `${minsLeft}m to 04:00 Express`
      : state.caseStatus === 'won'
        ? 'SYNDICATE BROKEN'
        : 'CASE CLOSED'
  $('clockProgress').style.width = `${Math.min(100, (state.beat / state.maxBeats) * 100)}%`
  $('btnPause').textContent = state.paused ? '▶ Resume' : '❚❚ Pause'
  $('btnSpeed').textContent = `${state.speed}×`
  $('caseTitle').textContent = state.title

  const banner = $('caseBanner')
  if (state.blackout?.active) {
    banner.classList.add('blackout-active')
    $('caseDispatch').textContent = `⚡ STORM POWER BLACKOUT (${state.blackout.beatsRemaining * 10}m left) — Flashlights only! Suspects are making bold covert moves in the dark.`
  } else {
    banner.classList.remove('blackout-active')
    $('caseDispatch').textContent = state.activeEvent
      ? `${state.activeEvent.time} · ${state.activeEvent.title}: ${state.activeEvent.description}`
      : state.openingDispatch
  }

  // Timed Gala Event Milestone Strip
  if (Array.isArray(state.scheduledEvents)) {
    $('eventStrip').innerHTML = state.scheduledEvents
      .map((ev) => {
        const cls = ev.active ? 'active' : ev.triggered ? 'done' : ''
        const icon = ev.id === 'champagne_toast' ? '🥂' : ev.id === 'storm_blackout' ? '⚡' : '📡'
        return `<span class="ev-pill ${cls}" title="${escapeHtml(ev.description)}">${icon} ${escapeHtml(ev.time)} ${escapeHtml(ev.title.split(' ').slice(-1)[0])}</span>`
      })
      .join('')
  }

  const badge = $('tinkerBadge')
  const mode = state.tinker?.mode || 'proxy'
  if (mode === 'offline') {
    badge.classList.add('offline')
    $('tinkerBadgeText').textContent = 'Offline Mode'
  } else {
    badge.classList.remove('offline')
    $('tinkerBadgeText').textContent = state.tinker?.fast?.ok ? 'Tinker Live · Fast + Arch' : 'Tinker Ready'
  }
}

function renderRoomBar() {
  const roomObj = state.rooms.find((r) => r.id === state.detective.room)
  $('currentRoomName').textContent = state.detective.room
  $('currentRoomAmbience').textContent = roomObj?.ambience || ''

  const uninspectedHere = state.clues.filter((c) => c.room === state.detective.room && !c.inspected).length
  const uncheckedWires =
    state.detective.room === 'Telegraph Office' ? state.telegraph.filter((w) => !w.checked).length : 0
  $('inspectCount').textContent = String(uninspectedHere + uncheckedWires)

  // Show "Search Secret Panel" when in a passage endpoint room whose secret passage isn't discovered yet
  const undiscoveredHere = (state.secretPassages || []).some(
    (p) => !p.discovered && (p.from === state.detective.room || p.to === state.detective.room),
  )
  $('btnSearchPassage').classList.toggle('hidden', !undiscoveredHere || state.caseStatus !== 'active')

  // Update Listening Bug & Counter-Sting Room Action Bar buttons
  const activeBugs = (state.bugs || []).filter((b) => b.active)
  const bugHere = activeBugs.find((b) => b.room === state.detective.room)
  const maxBugs = state.maxBugs || 2
  const bugBtn = $('btnPlantBug')
  bugBtn.disabled = state.caseStatus !== 'active'
  bugBtn.textContent = bugHere
    ? `🎙 Remove Bug (${activeBugs.length}/${maxBugs})`
    : `🎙 Plant Bug (${activeBugs.length}/${maxBugs})`
  bugBtn.className = bugHere ? 'btn-gold' : 'btn-brass'

  $('btnStingBait').disabled = state.caseStatus !== 'active'
  $('btnStingWire').disabled = state.caseStatus !== 'active'

  const hereSuspects = state.suspects.filter((s) => s.room === state.detective.room)
  const container = $('roomSuspects')
  container.innerHTML = hereSuspects.length
    ? hereSuspects
        .map(
          (s) =>
            `<button class="suspect-chip" data-int="${s.id}">
              <span class="suspect-dot" style="background:${s.color}"></span>
              <span>Question ${escapeHtml(s.name.split(' ').at(-1))}</span>
              <small style="color:${s.nervousness >= 50 ? '#ff8b8b' : '#a99b86'}">${s.nervousness}%</small>
            </button>`,
        )
        .join('')
    : '<span class="muted">No suspects in this room right now.</span>'

  container.querySelectorAll('[data-int]').forEach((btn) => {
    btn.addEventListener('click', () => openInterrogation(btn.dataset.int))
  })
}

function renderTimeline() {
  const collected = state.clues.filter((c) => c.inspected).length
  const discoveredPassages = (state.secretPassages || []).filter((p) => p.discovered).length
  $('statsStrip').textContent = `Clues: ${collected}/${state.clues.length} · Passages: ${discoveredPassages}/2 · Contradictions: ${state.contradictions.length}`

  const items = [...state.timeline].reverse().slice(0, 24)
  $('timelineFeed').innerHTML = items
    .map(
      (item) => `
      <div class="tl-item ${escapeHtml(item.kind)}">
        <span class="tl-time">${escapeHtml(item.time)}</span>
        <span>${escapeHtml(item.text)}</span>
      </div>`,
    )
    .join('')
}

function renderCorkboard() {
  const svg = $('corkboardSvg')
  const suspects = state.suspects
  const inspectedClues = state.clues.filter((c) => c.inspected).slice(-6)
  const contradictions = state.contradictions
  const links = state.links || []

  const sNodes = suspects.map((s, idx) => ({
    ...s,
    x: 56 + idx * 106,
    y: 56,
    tilt: idx % 2 === 0 ? -2.2 : 1.9,
  }))
  const cNodes = inspectedClues.map((c, idx) => ({
    ...c,
    x: 68 + idx * 82,
    y: 204,
    tilt: idx % 2 === 0 ? 1.8 : -1.6,
  }))

  let markup = ''

  // Brass threads from collected clues to implicated suspects
  for (const c of cNodes) {
    const target = sNodes.find((s) => s.id === (c.exposedPlanterId || c.suspectId))
    if (!target) continue
    const stroke = c.exposedPlanterId ? '#e04343' : c.isDecoySuspected ? '#d98236' : 'rgba(217,180,108,0.6)'
    markup += `<line x1="${c.x}" y1="${c.y - 18}" x2="${target.x}" y2="${target.y + 22}"
      stroke="${stroke}" stroke-width="1.6" stroke-dasharray="${c.isDecoySuspected && !c.exposedPlanterId ? '4 4' : 'none'}" />`
  }

  // Amber Dashed Strings for Exposed Blackmail Levers, Wiretaps & Syndicate Links!
  for (const l of links) {
    if (l.fromSuspectId && l.toSuspectId) {
      const a = sNodes.find((s) => s.id === l.fromSuspectId)
      const b = sNodes.find((s) => s.id === l.toSuspectId)
      if (!a || !b) continue
      const midX = (a.x + b.x) / 2
      const midY = l.kind === 'blackmail' ? 112 : l.kind === 'wiretap' ? 138 : 126
      const color =
        l.kind === 'blackmail'
          ? '#f5b942'
          : l.kind === 'syndicate'
            ? '#e04343'
            : l.kind === 'wiretap'
              ? '#5ec8d8'
              : '#d98236'
      const label =
        l.kind === 'blackmail'
          ? 'BLACKMAIL'
          : l.kind === 'syndicate'
            ? 'SYNDICATE'
            : l.kind === 'wiretap'
              ? 'WIRETAP'
              : 'DECOY'
      markup += `<path d="M ${a.x} ${a.y + 22} Q ${midX} ${midY} ${b.x} ${b.y + 22}"
        fill="none" stroke="${color}" stroke-width="2.2" stroke-dasharray="${l.kind === 'syndicate' ? 'none' : '5 4'}" />`
      markup += `<rect x="${midX - 30}" y="${midY - 12}" width="60" height="14" rx="2" fill="#17110e" stroke="${color}" stroke-width="1" />`
      markup += `<text x="${midX}" y="${midY - 2}" text-anchor="middle" fill="${color}" font-size="8" font-weight="bold">${label}</text>`
    }
  }

  // Taut Crimson Red Strings for Proven Contradictions!
  for (const contra of contradictions) {
    const sNode = sNodes.find((s) => s.id === contra.suspectId)
    const cNode = cNodes.find((c) => c.id === contra.evidenceId) || { x: 270, y: 140 }
    if (!sNode) continue
    markup += `<line x1="${sNode.x}" y1="${sNode.y + 22}" x2="${cNode.x}" y2="${cNode.y - 16}"
      stroke="#e04343" stroke-width="2.6" />`
    markup += `<circle cx="${(sNode.x + cNode.x) / 2}" cy="${(sNode.y + cNode.y) / 2}" r="4.5" fill="#e04343" />`
  }

  // Suspect Polaroid Pins
  for (const s of sNodes) {
    const hasContra = contradictions.some((c) => c.suspectId === s.id)
    const isVictim = s.blackmailExposed
    markup += `
      <g class="cork-node" transform="rotate(${s.tilt} ${s.x} ${s.y})">
        <rect x="${s.x - 42}" y="${s.y - 28}" width="84" height="54" rx="1.5"
          fill="#ede4d0" stroke="${hasContra ? '#e04343' : isVictim ? '#f5b942' : '#c7b898'}" stroke-width="${hasContra || isVictim ? 2 : 1}" />
        <rect x="${s.x - 37}" y="${s.y - 23}" width="74" height="28"
          fill="#1b1411" stroke="${s.color}" stroke-width="1.2" />
        <circle cx="${s.x}" cy="${s.y - 28}" r="4.2" fill="${hasContra ? '#e04343' : isVictim ? '#f5b942' : '#d9b46c'}" />
        <text x="${s.x}" y="${s.y - 6}" text-anchor="middle" fill="${s.color}" font-size="11" font-weight="bold" font-family="monospace">
          ${escapeHtml(s.monogram)}
        </text>
        <text x="${s.x}" y="${s.y + 14}" text-anchor="middle" fill="#1e1511" font-size="9.5" font-weight="bold" font-family="Georgia, serif">
          ${escapeHtml(s.name.split(' ').at(-1))}
        </text>
        <text x="${s.x}" y="${s.y + 23}" text-anchor="middle" fill="${s.nervousness >= 50 ? '#a82222' : '#57483c'}" font-size="7.8">
          ${escapeHtml(s.room.split(' ')[0])} · ${s.nervousness}%
        </text>
      </g>`
  }

  // Clue Polaroid Cards along bottom
  if (cNodes.length === 0) {
    markup += `<text x="270" y="196" text-anchor="middle" fill="#8f7f6b" font-size="11.5" font-style="italic">
      Inspect rooms or dispatch Inspector Ada to pin Polaroid clues to the corkboard
    </text>`
  } else {
    for (const c of cNodes) {
      markup += `
        <g transform="rotate(${c.tilt} ${c.x} ${c.y})">
          <rect x="${c.x - 36}" y="${c.y - 20}" width="72" height="46" rx="1.5"
            fill="#ebe2ce" stroke="${c.forensicAnalyzed ? '#58a87e' : '#c6b798'}" stroke-width="1.2" />
          <rect x="${c.x - 32}" y="${c.y - 16}" width="64" height="22" fill="#211813" />
          <circle cx="${c.x}" cy="${c.y - 20}" r="3.5" fill="${c.isDecoySuspected ? '#d98236' : '#d9b46c'}" />
          <text x="${c.x}" y="${c.y - 3}" text-anchor="middle" fill="#f2d89b" font-size="8.2" font-weight="bold" font-family="monospace">
            ${escapeHtml(c.kind.replace(/_/g, ' ').slice(0, 11))}
          </text>
          <text x="${c.x}" y="${c.y + 15}" text-anchor="middle" fill="#241a14" font-size="8" font-family="Georgia, serif">
            ${escapeHtml(c.room.split(' ')[0])} · ${escapeHtml(c.time)}
          </text>
        </g>`
    }
  }

  // Discovered Secret Passages strip at bottom of SVG
  const discPassages = (state.secretPassages || []).filter((p) => p.discovered)
  if (discPassages.length) {
    const label = discPassages.map((p) => `⚿ ${p.name}: ${p.from} ↔ ${p.to}`).join('   |   ')
    markup += `<rect x="16" y="242" width="508" height="18" rx="2" fill="rgba(24,16,10,0.9)" stroke="#f5c259" stroke-width="0.9" />`
    markup += `<text x="270" y="254" text-anchor="middle" fill="#fde6a6" font-size="8.5" font-family="monospace">${escapeHtml(label)}</text>`
  }

  svg.innerHTML = markup

  // Render tactile Polaroid Evidence Cards rack right beneath SVG!
  const polaroids = state.clues.filter((c) => c.inspected).slice(-6)
  $('polaroidRack').innerHTML = polaroids
    .map((c) => {
      const action = c.kind === 'cipher_scrap' ? 'decode_cipher' : 'match_sample'
      const btnLabel = c.kind === 'cipher_scrap' ? '🔓 Decode in Lab' : '🧪 Match Sample'
      return `
        <div class="polaroid-card">
          <div class="polaroid-pin ${c.isDecoySuspected ? 'crimson' : ''}"></div>
          <div class="polaroid-photo">
            <span class="polaroid-tag">${escapeHtml(c.time)} · ${escapeHtml(c.kind.replace(/_/g, ' '))}</span>
            <span class="polaroid-room">${escapeHtml(c.room)}</span>
          </div>
          <div class="polaroid-caption">${escapeHtml(c.summary.slice(0, 62))}${c.summary.length > 62 ? '…' : ''}</div>
          ${
            c.forensicAnalyzed
              ? `<span class="polaroid-stamp ${c.exposedPlanterId ? 'decoy' : ''}">${c.exposedPlanterId ? 'DECOY EXPOSED' : '✓ LAB VERIFIED'}</span>`
              : `<button class="polaroid-btn" data-lab-action="${action}" data-clue-id="${c.id}">${btnLabel}</button>`
          }
        </div>`
    })
    .join('')

  $('polaroidRack').querySelectorAll('[data-lab-action]').forEach((btn) => {
    btn.addEventListener('click', () => runForensics({ action: btn.dataset.labAction, clueId: btn.dataset.clueId }))
  })
}

function renderForensicLab() {
  const selA = $('forensicSuspectA')
  const selB = $('forensicSuspectB')
  if (selA.options.length === 0) {
    for (const s of state.suspects) {
      selA.add(new Option(s.name.split(' ').at(-1), s.id))
      selB.add(new Option(s.name.split(' ').at(-1), s.id))
    }
    if (selB.options.length > 1) selB.selectedIndex = 2
  }

  const pendingCiphers =
    state.clues.filter((c) => c.inspected && c.kind === 'cipher_scrap' && !c.forensicAnalyzed).length +
    state.telegraph.filter((w) => w.checked && !w.forensicAnalyzed).length
  const pendingSamples = state.clues.filter(
    (c) => c.inspected && c.kind !== 'cipher_scrap' && !c.forensicAnalyzed,
  ).length
  $('forensicMeta').textContent = `${pendingCiphers} cipher(s) · ${pendingSamples} sample(s) ready`

  const reports = state.forensics || []
  $('forensicLog').innerHTML = reports.length
    ? reports
        .slice(0, 5)
        .map(
          (r) => `
          <div class="forensic-item ${r.kind === 'blackmail' ? 'blackmail' : ''}">
            <div class="ev-meta">${escapeHtml(r.time)} · ${escapeHtml(r.action.replace(/_/g, ' ').toUpperCase())}</div>
            <div>${escapeHtml(r.summary)}</div>
          </div>`,
        )
        .join('')
    : '<p class="muted">Inspect clues or wires, then decode ciphers, match residue samples, or cross-link suspects to expose blackmail levers.</p>'
}

function renderCovertOps() {
  const bugs = state.bugs || []
  const activeBugs = bugs.filter((b) => b.active)
  const sweptBugs = bugs.filter((b) => !b.active && b.sweptBy)
  const intercepts = state.bugIntercepts || []
  const sting = state.sting

  $('opsMeta').textContent =
    `${activeBugs.length}/${state.maxBugs || 2} bugs · ${
      sting?.caughtRedHanded
        ? 'RED-HANDED CATCH!'
        : sting?.active
          ? `STING ARMED (${sting.room})`
          : 'No active sting'
    }`

  const bugPills = []
  for (const b of activeBugs) {
    bugPills.push(
      `<span class="ops-bug-pill active">🎙 ${escapeHtml(b.room)} (${b.interceptCount} tap${b.interceptCount === 1 ? '' : 's'}) <button class="bug-x" data-rm-bug="${escapeHtml(b.room)}" title="Remove bug">✕</button></span>`,
    )
  }
  for (const b of sweptBugs.slice(-2)) {
    bugPills.push(
      `<span class="ops-bug-pill swept">✕ SWEPT in ${escapeHtml(b.room)} by ${escapeHtml(b.sweptByName || b.sweptBy)}</span>`,
    )
  }
  $('opsBugsList').innerHTML = bugPills.length
    ? bugPills.join('')
    : '<span class="muted">No brass microphones planted yet. Walk to a room and click 🎙 Plant Bug (up to 2).</span>'

  $('opsBugsList').querySelectorAll('[data-rm-bug]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const res = await api('/api/bug', 'POST', { room: btn.dataset.rmBug, action: 'remove' })
        audio.playTypewriter()
        applyState(res.state)
      } catch (err) {
        console.error(err)
      }
    })
  })

  const stingEl = $('opsStingStatus')
  if (sting?.caughtRedHanded) {
    stingEl.className = 'ops-sting-box caught'
    stingEl.innerHTML = `<strong>🚨 RED-HANDED CATCH!</strong> ${escapeHtml(sting.caughtSuspectName)} trapped in <strong>${escapeHtml(sting.caughtRoom)}</strong> (${escapeHtml(sting.kind.replace(/_/g, ' '))}).`
  } else if (sting?.active) {
    stingEl.className = 'ops-sting-box armed'
    stingEl.innerHTML = `<strong>🪤 STING ARMED (${escapeHtml(sting.plantedTime)}):</strong> ${escapeHtml(sting.summary)}`
  } else {
    stingEl.className = 'ops-sting-box'
    stingEl.textContent =
      'No Counter-Sting armed. Plant UV Counterfeit Bait in any room or broadcast a False Telegraph Leak to flush conspirators red-handed.'
  }

  $('opsInterceptsList').innerHTML = intercepts.length
    ? intercepts
        .slice(0, 5)
        .map(
          (t) => `
          <div class="evidence-item ${t.kind === 'bug_sweep' ? 'contra' : 'wire'}">
            <div class="ev-meta">🎙 WIRETAP · ${escapeHtml(t.time)} · ${escapeHtml(t.room)} · ${escapeHtml(t.kind.replace(/_/g, ' ').toUpperCase())}</div>
            <div>${escapeHtml(t.summary)}</div>
            ${t.transcript ? `<div class="muted"><code>${escapeHtml(t.transcript)}</code></div>` : ''}
          </div>`,
        )
        .join('')
    : ''
}

function renderCasebook() {
  renderCorkboard()
  renderCovertOps()
  renderForensicLab()

  const contraBadge = $('tabBadgeContra')
  if (state.contradictions.length > 0) {
    contraBadge.classList.remove('hidden')
    contraBadge.textContent = String(state.contradictions.length)
    $('contradictionsCard').classList.remove('hidden')
    $('contraCount').textContent = `${state.contradictions.length} proven`
    $('contradictionsList').innerHTML = state.contradictions
      .map(
        (c) => `
        <div class="evidence-item contra">
          <div class="ev-meta">CONTRADICTION · ${escapeHtml(c.suspectName)} · ${escapeHtml(c.time)}</div>
          <div>${escapeHtml(c.summary)}</div>
        </div>`,
      )
      .join('')
  } else {
    contraBadge.classList.add('hidden')
    $('contradictionsCard').classList.add('hidden')
  }

  const collected = state.clues.filter((c) => c.inspected)
  $('clueCount').textContent = `${collected.length} / ${state.clues.length} collected`
  $('cluesList').innerHTML = collected.length
    ? collected
        .map(
          (c) => `
          <div class="evidence-item ${c.isDecoySuspected ? 'decoy' : ''}">
            <div class="ev-meta">${escapeHtml(c.time)} · ${escapeHtml(c.room)} · ${escapeHtml(c.kind.replace(/_/g, ' '))}${c.collectedBy === 'ada' ? ' (via Ada)' : ''}</div>
            <div>${escapeHtml(c.summary)}</div>
            ${c.detail ? `<div class="muted">${escapeHtml(c.detail)}</div>` : ''}
            ${c.forensicResult ? `<div style="color:#82e0aa;margin-top:3px">🔬 ${escapeHtml(c.forensicResult)}</div>` : ''}
          </div>`,
        )
        .join('')
    : '<p class="muted">No physical clues examined yet. Click a room with a pulsing magnifying glass to investigate!</p>'

  const checkedWires = state.telegraph.filter((w) => w.checked)
  $('telegraphList').innerHTML = checkedWires
    .map(
      (w) => `
      <div class="evidence-item wire">
        <div class="ev-meta">TELEGRAPH WIRE · ${escapeHtml(w.time)} · Sender: ${escapeHtml(w.senderName)}</div>
        <div><code>${escapeHtml(w.codeword)}</code></div>
        ${w.decodedMeaning ? `<div style="color:#82e0aa;margin-top:3px">🔓 ${escapeHtml(w.decodedMeaning)}</div>` : ''}
      </div>`,
    )
    .join('')

  $('suspectDossier').innerHTML = state.suspects
    .map((s) => {
      const alibisHtml = s.alibis.length
        ? s.alibis
            .map(
              (a) =>
                `<div class="alibi-tag ${a.contradicted ? 'broken' : ''}">
                  ${a.contradicted ? '✕ BROKEN ALIBI: ' : 'Alibi: '}
                  Claimed <strong>${escapeHtml(a.claimedRoom)}</strong> (${escapeHtml(a.timeWindow)})
                </div>`,
            )
            .join('')
        : '<div class="muted">No alibi recorded yet.</div>'
      const bmTag = s.blackmailExposed
        ? `<div class="alibi-tag" style="border-left-color:#f5b942;color:#fde6a6">⚠ BLACKMAILED INNOCENT — Coerced by ${escapeHtml(state.blackmail?.blackmailerName || 'Mastermind')}</div>`
        : ''
      return `
        <div class="dossier-card">
          <div class="dossier-top">
            <div class="dossier-name">
              <span class="suspect-dot" style="background:${s.color}"></span>
              <span>${escapeHtml(s.name)}</span>
              <span class="muted">(${escapeHtml(s.roleTitle)})</span>
            </div>
            <button class="btn-brass btn-sm" data-visit="${s.id}">
              ${s.room === state.detective.room ? 'Interrogate' : `Go to ${escapeHtml(s.room)}`}
            </button>
          </div>
          <div class="muted">Location: <strong>${escapeHtml(s.room)}</strong> · Nervousness: <strong>${s.nervousness}%</strong></div>
          ${bmTag}
          ${alibisHtml}
        </div>`
    })
    .join('')

  $('suspectDossier').querySelectorAll('[data-visit]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const s = state.suspects.find((x) => x.id === btn.dataset.visit)
      if (!s) return
      if (s.room !== state.detective.room) {
        const res = await api('/api/move', 'POST', { room: s.room })
        applyState(res.state)
      }
      openInterrogation(s.id)
    })
  })
}

function renderAdaWorkshop() {
  const ada = state.ada
  const rev = ada.currentRevision
  $('tabBadgeAda').textContent = `v${rev.version}`
  $('adaVersionLabel').textContent = `v${rev.version} · ${rev.author}`
  $('adaStatusMeta').textContent = `${ada.room}${ada.tailing ? ` · Tailing ${ada.tailing}` : ''}${ada.stakeoutRoom ? ` · Stakeout ${ada.stakeoutRoom}` : ''}`
  $('adaLatestAction').textContent = ada.lastAction
    ? `[${ada.lastAction.time}] ${ada.lastAction.kind}${ada.lastAction.room ? ` → ${ada.lastAction.room}` : ''}${ada.lastAction.suspectId ? ` (${ada.lastAction.suspectId})` : ''}${ada.lastAction.reason ? ` — ${ada.lastAction.reason}` : ''}`
    : 'Ready to execute investigation routine.'

  $('adaNotesList').innerHTML = ada.notes
    .slice(0, 5)
    .map((n) => `<div><strong>${escapeHtml(n.time)}</strong> ${escapeHtml(n.text)}</div>`)
    .join('')

  renderCspObservatory()
  renderLiveCodingStream()
  renderKnowledgePlaybook()

  const dec =
    ada.lastDecision ||
    state.telemetry?.find((t) => t.type === 'decision' && Array.isArray(t.probabilities))
  if (dec && Array.isArray(dec.probabilities) && dec.probabilities.length) {
    $('adaProbs').innerHTML =
      `<div class="muted">${escapeHtml(dec.question || 'Tactical decision')} (${escapeHtml(dec.actor || 'Inspector Ada')})</div>` +
      dec.probabilities
        .map((p) => {
          const pct = Math.round((Number(p.probability) || 0) * 100)
          return `
            <div class="prob-row">
              <code>${escapeHtml(p.value)}</code>
              <div class="prob-track"><div class="prob-fill" style="width:${pct}%"></div></div>
              <span>${pct}%</span>
            </div>`
        })
        .join('')
  }

  const rehearsal = ada.lastRehearsal || rev.rehearsal
  if (rehearsal?.results?.length) {
    $('rehearsalBadges').innerHTML = rehearsal.results
      .map(
        (r) =>
          `<span class="r-badge ${r.ok ? 'pass' : 'fail'}" title="${escapeHtml(r.problem || 'Passed')}">
            ${r.ok ? '✓' : '✕'} ${escapeHtml(r.label)}
          </span>`,
      )
      .join('')
  } else {
    $('rehearsalBadges').innerHTML = '<span class="r-badge pass">✓ Seed Protocol Verified (5/5)</span>'
  }

  if (!editorDirty || lastAdaVersion !== rev.version) {
    $('adaCodeEditor').value = ada.code
    editorDirty = false
    lastAdaVersion = rev.version
    syncAdaCodeHighlight()
  }

  $('adaDiffMeta').textContent = rev.note || 'Current revision'
  if (rev.diff && rev.diff.length) {
    $('adaDiffView').innerHTML = renderHighlightedDiff(rev.diff)
  } else {
    $('adaDiffView').innerHTML = '<span class="diff-same">  (Initial seed routine — click an Ada Quick Directive above to see live syntax-highlighted diffs)</span>'
  }
}

function renderCspObservatory() {
  const csp = state.csp
  if (!csp) return
  const counts = csp.counts || { feasible: 0, passageRequired: 0, impossible: 0, totalAlibis: 0, totalAnchors: 0 }
  $('cspSummaryMeta').textContent =
    `${counts.totalAnchors} anchor(s) · ${counts.feasible} FEASIBLE · ${counts.passageRequired} PASSAGE · ${counts.impossible} IMPOSSIBLE`

  const posteriors = csp.posteriors || []
  const suspectColor = new Map((state.suspects || []).map((s) => [s.id, s.color]))
  $('cspPosteriors').innerHTML = posteriors
    .map((p) => {
      const pct = Math.round((Number(p.posterior) || 0) * 100)
      const col = suspectColor.get(p.suspectId) || '#d9b46c'
      const tag = p.blackmailCleared
        ? 'CLEARED (BLACKMAIL)'
        : p.impossibleAlibis > 0
          ? `${p.impossibleAlibis} IMPOSSIBLE`
          : p.passageAlibis > 0
            ? `${p.passageAlibis} PASSAGE`
            : p.reasons?.[0] || 'prior'
      return `
        <div class="csp-post-row">
          <span class="csp-name"><i class="suspect-dot" style="background:${col}"></i>${escapeHtml(p.name.split(' ').at(-1))}</span>
          <div class="csp-track">
            <div class="csp-fill ${p.blackmailCleared ? 'cleared' : pct >= 35 ? 'hot' : ''}" style="width:${Math.max(4, pct)}%"></div>
          </div>
          <span class="csp-pct">${pct}%</span>
          <span class="csp-reason" title="${escapeHtml((p.reasons || []).join(' · '))}">${escapeHtml(tag)}</span>
        </div>`
    })
    .join('')

  // Show recorded alibi proofs first, plus live reachability probes with anchors/conflicts
  const proofs = csp.alibiProofs || []
  const activeProbes = (csp.reachabilityProbes || []).filter((r) => r.anchorsChecked > 0)
  const rows = []
  for (const a of proofs) {
    const cls = a.status === 'IMPOSSIBLE' ? 'impossible' : a.status === 'PASSAGE-REQUIRED' ? 'passage' : 'feasible'
    const conflictNote = a.anchorConflicts?.length
      ? `${a.anchorConflicts[0].anchorRoom} @ ${String(Math.floor((a.anchorConflicts[0].anchorBeat * 10) / 60)).padStart(2, '0')}:${String((a.anchorConflicts[0].anchorBeat * 10) % 60).padStart(2, '0')} AM (need ${a.anchorConflicts[0].corridorDist}b, Δt=${a.anchorConflicts[0].availableBeats}b${a.anchorConflicts[0].passageHint ? ` · ${a.anchorConflicts[0].passageHint}` : ''})`
      : `${a.anchorsChecked} anchor(s) satisfied (min ${a.minTravelBeats}b)`
    rows.push(`
      <div class="csp-row ${cls}">
        <div class="csp-row-top">
          <strong>${escapeHtml(a.suspectName.split(' ').at(-1))}</strong>
          <span class="muted">claimed ${escapeHtml(a.claimedRoom)} (${escapeHtml(a.timeWindow)})</span>
          <span class="csp-pill ${cls}">${escapeHtml(a.status)}</span>
        </div>
        <div class="csp-row-sub">${escapeHtml(conflictNote)}</div>
      </div>`)
  }
  if (!rows.length && activeProbes.length) {
    for (const r of activeProbes) {
      const cls = r.status === 'IMPOSSIBLE' ? 'impossible' : r.status === 'PASSAGE-REQUIRED' ? 'passage' : 'feasible'
      const detail = r.anchorConflicts?.length
        ? `Requires passage: ${r.passageHypotheses.join(', ') || 'corridor gap'} (min ${r.minTravelBeats}b)`
        : `${r.anchorsChecked} forensic anchor(s) consistent with ${r.room}`
      rows.push(`
        <div class="csp-row ${cls}">
          <div class="csp-row-top">
            <strong>${escapeHtml(r.suspectName.split(' ').at(-1))}</strong>
            <span class="muted">live probe · ${escapeHtml(r.room)}</span>
            <span class="csp-pill ${cls}">${escapeHtml(r.status)}</span>
          </div>
          <div class="csp-row-sub">${escapeHtml(detail)}</div>
        </div>`)
    }
  }
  $('cspMatrix').innerHTML = rows.length
    ? rows.join('')
    : '<p class="muted">Inspect clues and interrogate suspects to populate live temporal CSP alibi proofs (FEASIBLE / PASSAGE-REQUIRED / IMPOSSIBLE).</p>'

  const ciphers = (csp.cipherAnalyses || []).filter((c) => c.ok)
  const cryptoEl = $('cspCryptoStrip')
  if (ciphers.length) {
    cryptoEl.classList.remove('hidden')
    cryptoEl.innerHTML =
      `<div class="eyebrow">CRYPTANALYSIS · ctx.crypto.crackCipher()</div>` +
      ciphers
        .slice(0, 3)
        .map(
          (c) => `
          <div class="crypto-item">
            <code>${escapeHtml(c.ciphertext.slice(0, 46))}</code>
            <div class="muted">${escapeHtml(c.decodedHint)} · conf ${Math.round((c.confidence || 0) * 100)}%</div>
          </div>`,
        )
        .join('')
  } else {
    cryptoEl.classList.add('hidden')
  }
}

function renderLiveCodingStream() {
  const lc = state.liveCoding
  if (!lc) return
  const ada = lc.ada || {}
  const badge = $('codingLoopBadge')
  const stage = ada.active ? 'coding' : ada.stage || 'idle'
  badge.className = `coding-stage-pill ${stage}`
  badge.textContent = `ADA · ${String(stage).toUpperCase()} v${ada.version || state.ada?.currentRevision?.version || 1} (${ada.acceptedSyntheses || 0}/${ada.totalSyntheses || 0})`

  const sus = lc.suspects || {}
  const sigEl = $('syndicateSignalBar')
  if (sus.redacted !== false) {
    sigEl.textContent =
      `🔒 Syndicate Counter-Signals: ${sus.totalSwaps || 0} autonomous deception swap(s)` +
      (sus.activeCount > 0 ? ` · ${sus.activeCount} rewriting NOW…` : ' · identities sealed until Accusation')
  } else {
    sigEl.textContent = `🔓 Unsealed Behind the Curtain: ${sus.totalSwaps || 0} suspect scheme mutation(s) recorded`
  }

  const stream = lc.stream || []
  $('codingStreamFeed').innerHTML = stream.length
    ? stream
        .slice(0, 8)
        .map((ev) => {
          const isAda = ev.actorKind === 'ada'
          const cls = isAda ? 'ada' : ev.redacted ? 'redacted' : 'suspect'
          const verTag = ev.version ? `v${ev.version}` : 'SEALED'
          const diffTag = ev.addedLines || ev.removedLines ? `+${ev.addedLines || 0}/-${ev.removedLines || 0}` : `${ev.diffLines || 0}L`
          const rehTag = ev.rehearsalTotal ? ` · ${ev.rehearsalPassed}/${ev.rehearsalTotal} ✓` : ''
          return `
            <div class="coding-event ${cls}">
              <div class="coding-event-head">
                <span><strong>${escapeHtml(ev.agentName)}</strong> · <code>${verTag}</code> · ${escapeHtml(ev.stage.toUpperCase())}</span>
                <span class="muted">${escapeHtml(ev.time)} · ${diffTag}${rehTag}</span>
              </div>
              <div class="coding-event-reason">${escapeHtml(ev.reason)}</div>
              ${ev.note ? `<div class="muted">${escapeHtml(ev.note)}</div>` : ''}
            </div>`
        })
        .join('')
    : '<p class="muted">Autonomous code-writing stream armed: Ada rewrites her CSP protocol on contradictions, secret passages, or blackout; cornered suspects adapt in the shadows.</p>'
}

function renderKnowledgePlaybook() {
  const kb = state?.knowledge
  const metaEl = $('knowledgeMeta')
  const listEl = $('knowledgePlaybookList')
  if (!metaEl || !listEl) return
  if (!kb || !Array.isArray(kb.entries) || !kb.entries.length) {
    metaEl.textContent = '0 lessons · cross-case memory'
    listEl.innerHTML =
      '<p class="muted">Verified CSP deductions, secret-passage findings, and Ada protocol upgrades accumulate here across beats &amp; cases.</p>'
    return
  }
  metaEl.textContent = `${kb.verifiedCount || 0} verified · ${kb.rejectedCount || 0} pitfalls · ${kb.count} total`
  listEl.innerHTML = kb.entries
    .slice(0, 8)
    .map((e) => {
      const cls = e.redacted ? 'redacted' : e.outcome === 'rejected' ? 'pitfall' : 'verified'
      const badge = e.redacted ? 'SEALED' : String(e.category || 'tactic').toUpperCase()
      const authorLabel = e.redacted ? 'Syndicate Signal' : e.author === 'ada' ? 'Inspector Ada' : e.author
      return `
        <div class="kb-entry ${cls}">
          <div class="kb-entry-top">
            <span class="kb-pill ${cls}">${escapeHtml(badge)}</span>
            <span class="kb-author">${escapeHtml(authorLabel)}</span>
            <span class="muted">×${e.observations || 1}</span>
          </div>
          <div class="kb-rule">${escapeHtml(e.rule)}</div>
          ${e.evidence ? `<div class="kb-evidence">${escapeHtml(e.evidence)}</div>` : ''}
        </div>`
    })
    .join('')
}

function renderAccuseTab() {
  const mmSel = $('accuseMastermind')
  const acSel = $('accuseAccomplice')
  const rmSel = $('accuseRoom')

  if (mmSel.options.length === 0) {
    for (const s of state.suspects) {
      mmSel.add(new Option(`${s.name} (${s.roleTitle})`, s.id))
      acSel.add(new Option(`${s.name} (${s.roleTitle})`, s.id))
    }
    acSel.selectedIndex = 1
    for (const r of state.rooms) {
      rmSel.add(new Option(r.id, r.id))
    }
  }

  $('btnSubmitAccuse').disabled = state.caseStatus !== 'active'

  if (state.caseStatus !== 'active' && state.verdict) {
    $('verdictSection').classList.remove('hidden')
    $('verdictHeadline').textContent = state.verdict.headline
    $('verdictSummation').textContent = state.verdict.summation
    $('verdictTurningPoint').textContent = `Turning Point: ${state.verdict.turningPoint}`
    const acc = state.accusation
    $('verdictScoreStrip').innerHTML = acc
      ? `<span>Score: <strong>${acc.score}/100</strong></span>
         <span>Mastermind: <strong>${acc.mmRight ? '✓ Correct' : '✕ Missed'}</strong></span>
         <span>Accomplice: <strong>${acc.acRight ? '✓ Correct' : '✕ Missed'}</strong></span>
         <span>Hiding Room: <strong>${acc.roomRight ? '✓ Correct' : '✕ Missed'}</strong></span>`
      : '<span>04:00 AM Express Departed — Case Unsolved</span>'
  } else {
    $('verdictSection').classList.add('hidden')
    $('curtainSection').classList.add('hidden')
  }
}

async function loadReveal() {
  try {
    const data = await api('/api/reveal')
    if (!data.unlocked) return
    revealData = data
    selectedCurtainSuspect = data.truth.mastermind
    renderCurtainReveal()
  } catch {
    // Still locked
  }
}

function stopReplayPlayback() {
  replayPlaying = false
  if (replayTimer) {
    clearInterval(replayTimer)
    replayTimer = null
  }
  const btn = $('btnReplayPlay')
  if (btn) btn.textContent = '▶ Play Replay'
}

function applyReplayFrameIndex(idx) {
  const frames = revealData?.replayFrames || []
  if (!frames.length) return
  const clamped = Math.max(0, Math.min(frames.length - 1, Number(idx) || 0))
  replayIndex = clamped
  const frame = frames[clamped]
  blueprint.setReplayFrame(frame)

  const slider = $('replaySlider')
  if (slider) {
    slider.max = String(Math.max(0, frames.length - 1))
    slider.value = String(clamped)
  }

  const carrier = frame.carrierId
    ? frame.suspects.find((s) => s.id === frame.carrierId)?.name || frame.carrierId
    : null
  $('replayClockMeta').textContent =
    `${frame.time} (Beat ${frame.beat}/${state?.maxBeats || 24}) · Artifact: ${carrier ? `Carried by ${carrier}` : frame.hidingRoom}${frame.blackoutActive ? ' · ⚡ BLACKOUT' : ''}`

  const notable = []
  for (const ev of frame.events || []) {
    notable.push(`<div class="replay-ev highlight">${escapeHtml(ev)}</div>`)
  }
  for (const s of frame.suspects || []) {
    if (s.secretRole !== 'innocent' || s.usedPassageId || s.burnedClue || s.mutatedCode || s.sweptBugs) {
      const tags = []
      if (s.usedPassageId) tags.push('⚿ PASSAGE JUMP')
      if (s.burnedClue) tags.push('🔥 BURNED CLUE')
      if (s.mutatedCode) tags.push(`⚡ MUTATED → v${s.schemeVersion}`)
      if (s.sweptBugs) tags.push('📡 SWEPT BUGS')
      notable.push(
        `<div class="replay-ev ${s.secretRole}">
          <strong>${escapeHtml(s.name.split(' ').at(-1))}</strong>
          <span class="role-pill ${s.secretRole}">${escapeHtml(s.secretRole)}</span>
          <span>@${escapeHtml(s.room)}</span>
          ${tags.length ? `<code class="replay-tag">${escapeHtml(tags.join(' · '))}</code>` : ''}
          <span class="muted">— ${escapeHtml(s.actionDetail || s.actionKind)}</span>
        </div>`,
      )
    }
  }
  $('replayBeatLog').innerHTML = notable.length
    ? notable.join('')
    : `<div class="muted">Quiet beat at ${escapeHtml(frame.time)} — drag the scrubber or hit Play to trace every covert move.</div>`
}

function exitReplayMode() {
  stopReplayPlayback()
  replayIndex = null
  blueprint.setReplayFrame(null)
  if ($('replayClockMeta')) $('replayClockMeta').textContent = 'Live End State (Drag slider to scrub 00:00 → 04:00 AM)'
}

function renderCurtainReveal() {
  if (!revealData) return
  $('curtainSection').classList.remove('hidden')

  // Initialize Temporal Replay Scrubber slider bounds
  const frames = revealData.replayFrames || []
  const slider = $('replaySlider')
  if (slider) {
    slider.min = '0'
    slider.max = String(Math.max(0, frames.length - 1))
    if (replayIndex === null && frames.length > 0) {
      slider.value = String(frames.length - 1)
      $('replayClockMeta').textContent = `${frames.length} beat(s) recorded (00:00 AM → ${frames[frames.length - 1].time}) — scrub or press Play!`
      $('replayBeatLog').innerHTML =
        '<div class="muted">Press <strong>▶ Play Replay</strong> or drag the timeline slider to watch every suspect’s hidden movements, secret-passage jumps, clue burnings, and live scheme mutations directly on the Grand Hotel Blueprint!</div>'
    } else if (replayIndex !== null) {
      applyReplayFrameIndex(replayIndex)
    }
  }

  $('curtainTabs').innerHTML = revealData.suspects
    .map(
      (s) => `
      <button class="curtain-tab ${s.id === selectedCurtainSuspect ? 'active' : ''}" data-curtain="${s.id}">
        ${escapeHtml(s.name.split(' ').at(-1))}
        <span class="role-pill ${s.secretRole}">${escapeHtml(s.secretRole)}</span>
      </button>`,
    )
    .join('')

  $('curtainTabs').querySelectorAll('[data-curtain]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedCurtainSuspect = btn.dataset.curtain
      renderCurtainReveal()
    })
  })

  const s = revealData.suspects.find((x) => x.id === selectedCurtainSuspect) || revealData.suspects[0]
  const latestRev = s.history[s.history.length - 1]
  const diffHtml =
    latestRev?.diff?.length > 0
      ? `<div class="eyebrow" style="margin-top:8px">MID-NIGHT SCHEME MUTATION DIFF (v${latestRev.version}: ${escapeHtml(latestRev.note)})</div>
         <pre class="diff-view">${renderHighlightedDiff(latestRev.diff)}</pre>`
      : ''

  const bmSummary = revealData.blackmail
    ? `<p class="muted"><strong>Blackmail Red Herring:</strong> ${escapeHtml(revealData.blackmail.blackmailerName)} coerced ${escapeHtml(revealData.blackmail.victimName)} (${escapeHtml(revealData.blackmail.lever)})</p>`
    : ''

  $('curtainDetail').innerHTML = `
    <div style="margin-bottom:8px">
      <strong>${escapeHtml(s.name)}</strong> ·
      <span class="role-pill ${s.secretRole}">${escapeHtml(s.secretRole)}</span> ·
      <span class="muted">Revisions: ${s.history.length} · Adaptations: ${s.adaptationCount}</span>
      <p class="muted">${escapeHtml(s.motive)}</p>
      <p class="muted"><strong>True Stash Room:</strong> ${escapeHtml(revealData.truth.hidingRoom)} (initially ${escapeHtml(revealData.truth.initialHidingRoom)})</p>
      ${bmSummary}
    </div>
    <div class="eyebrow">ACTIVE SECRET TYPESCRIPT SCHEME (SYNTAX HIGHLIGHTED)</div>
    <pre class="code-view-block">${renderNumberedTsCode(s.currentCode)}</pre>
    ${diffHtml}
    <div class="eyebrow" style="margin-top:8px">TRUE PRIVATE TIMELINE (${s.memories.length} entries)</div>
    <div class="card-list" style="max-height:150px;overflow:auto;margin-top:4px">
      ${s.memories
        .slice(-10)
        .map((m) => `<div class="evidence-item"><span class="ev-meta">${escapeHtml(m.time)} · ${escapeHtml(m.room)}</span> ${escapeHtml(m.detail)}</div>`)
        .join('')}
    </div>`
}

// --- Interrogation Studio ---
function openInterrogation(suspectId) {
  activeInterrogationSuspectId = suspectId
  selectedEvidenceIds.clear()
  $('intContraFlash').classList.add('hidden')
  $('interrogateModal').classList.remove('hidden')
  pulseMonitor.active = true
  renderInterrogationModal()
}

function renderInterrogationModal(surge = false) {
  const s = state.suspects.find((x) => x.id === activeInterrogationSuspectId)
  if (!s) return
  $('intSuspectName').textContent = s.name
  $('intSuspectRole').textContent = `${s.roleTitle} · Currently in ${s.room} · ${s.trait}`
  $('intNerveFill').style.width = `${s.nervousness}%`
  $('intNerveVal').textContent = `${s.nervousness}%`
  pulseMonitor.setNervousness(s.nervousness, surge)

  const logs = state.interrogations.filter((i) => i.suspectId === s.id)
  $('intTranscript').innerHTML = logs.length
    ? logs
        .map(
          (l) => `
          <div class="int-bubble">
            <div class="q">[${escapeHtml(l.time)}] You: ${escapeHtml(l.question)}</div>
            <div>${escapeHtml(l.reply)}</div>
            ${l.tells?.length ? `<div class="tells">Tells: ${escapeHtml(l.tells.join(' · '))}</div>` : ''}
          </div>`,
        )
        .join('')
    : `<p class="muted">${escapeHtml(s.name)} watches you across the dim brass lamp. Watch their polygraph pulse as you present clues or probe their alibi.</p>`

  const collected = state.clues.filter((c) => c.inspected)
  $('intEvidenceChips').innerHTML = collected.length
    ? collected
        .map(
          (c) => `
          <button class="ev-chip ${selectedEvidenceIds.has(c.id) ? 'selected' : ''}" data-clue="${c.id}">
            ${escapeHtml(c.time)} ${escapeHtml(c.room)}: ${escapeHtml(c.summary.slice(0, 44))}…
          </button>`,
        )
        .join('')
    : '<span class="muted">Inspect rooms first to collect physical clues you can present here.</span>'

  $('intEvidenceChips').querySelectorAll('[data-clue]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.clue
      if (selectedEvidenceIds.has(id)) selectedEvidenceIds.delete(id)
      else selectedEvidenceIds.add(id)
      renderInterrogationModal()
    })
  })

  // Render Confrontation Proof controls (CSP Proof + Dual-Alibi Clash)
  const cspProofs = (state.csp?.alibiProofs || []).filter(
    (p) => p.suspectId === s.id && (p.status === 'IMPOSSIBLE' || p.status === 'PASSAGE-REQUIRED'),
  )
  const cspProbe = (state.csp?.reachabilityProbes || []).find(
    (p) => p.suspectId === s.id && (p.status === 'IMPOSSIBLE' || p.status === 'PASSAGE-REQUIRED'),
  )
  const hasContra = (state.contradictions || []).some((c) => c.suspectId === s.id)
  const bestProof = cspProofs[0] || cspProbe || null

  const cspBtn = $('btnConfrontCsp')
  const hasCspAmmo = Boolean(bestProof || hasContra)
  cspBtn.disabled = !hasCspAmmo
  cspBtn.textContent = bestProof
    ? `⚖️ Confront w/ ${bestProof.status}`
    : hasContra
      ? '⚖️ Confront w/ Contradiction'
      : '⚖️ Confront w/ CSP Proof (None yet)'

  const dualSel = $('confrontSecondSuspect')
  const prevChoice = dualSel.value
  dualSel.innerHTML = `<option value="">Self-Contradiction (${s.alibis.length} alibis)</option>`
  for (const other of state.suspects) {
    if (other.id === s.id) continue
    dualSel.add(new Option(`vs. ${other.name.split(' ').at(-1)} (${other.alibis.length} alibi)`, other.id))
  }
  if (prevChoice && [...dualSel.options].some((o) => o.value === prevChoice)) {
    dualSel.value = prevChoice
  }

  $('intConfrontHint').textContent = hasCspAmmo
    ? `Armed: ${bestProof ? `${bestProof.status} proof on ${bestProof.claimedRoom || bestProof.room}` : 'Verified contradiction'} — slam it on the table to force a breakdown or betrayal!`
    : 'Collect clues & record alibis (or select a second suspect for a Dual-Alibi Confrontation) to break their cover.'
}

async function handleInspect(searchPassage = false) {
  try {
    const res = await api('/api/inspect', 'POST', { searchPassage })
    if ((res.found?.length || 0) + (res.wiresChecked?.length || 0) + (res.discoveredPassages?.length || 0) > 0) {
      audio.playVibraphone()
      blueprint.triggerClueFlash(state?.detective?.room)
    } else {
      audio.playTypewriter()
    }
    applyState(res.state)
  } catch (err) {
    console.error(err)
  }
}

async function runForensics(payload) {
  $('forensicStatus').className = 'status-msg'
  $('forensicStatus').textContent = 'Running Forensic Lab analysis…'
  try {
    const res = await api('/api/forensics', 'POST', payload)
    audio.playVibraphone()
    $('forensicStatus').className = 'status-msg ok'
    $('forensicStatus').textContent = `✓ ${res.report?.summary || 'Analysis complete.'}`
    applyState(res.state)
  } catch (err) {
    $('forensicStatus').className = 'status-msg err'
    $('forensicStatus').textContent = err.message
  }
}

// --- Event Wiring ---
async function refreshCodingStream() {
  try {
    const data = await api('/api/coding-stream')
    if (data?.ok && state) {
      state.liveCoding = { ada: data.ada, suspects: data.suspects, stream: data.stream }
      if (data.csp) state.csp = data.csp
      renderCspObservatory()
      renderLiveCodingStream()
    }
  } catch {
    // ignore transient stream fetch errors
  }
}

document.querySelectorAll('.tab-btn').forEach((btn) => {
  btn.addEventListener('click', () => switchDrawerTab(btn.dataset.tab))
})

// Case Onboarding Banner Toggle & Session Persistence
function setGuideVisible(visible) {
  const banner = $('onboardingBanner')
  if (!banner) return
  banner.classList.toggle('hidden', !visible)
  try {
    sessionStorage.setItem('noir_guide_hidden', visible ? '0' : '1')
  } catch {
    // ignore storage errors
  }
}

try {
  if (sessionStorage.getItem('noir_guide_hidden') === '1') {
    $('onboardingBanner')?.classList.add('hidden')
  }
} catch {
  // ignore storage errors
}

$('btnDismissGuide')?.addEventListener('click', () => setGuideVisible(false))
$('btnToggleGuide')?.addEventListener('click', () => {
  const hidden = $('onboardingBanner')?.classList.contains('hidden')
  setGuideVisible(Boolean(hidden))
})

function closeAllModals() {
  let closed = false
  if (!$('interrogateModal').classList.contains('hidden')) {
    activeInterrogationSuspectId = null
    pulseMonitor.active = false
    $('interrogateModal').classList.add('hidden')
    closed = true
  }
  if (!$('commissionModal').classList.contains('hidden')) {
    $('commissionModal').classList.add('hidden')
    closed = true
  }
  return closed
}

// Click backdrop outside modal card to close
$('interrogateModal').addEventListener('click', (ev) => {
  if (ev.target === $('interrogateModal')) closeAllModals()
})
$('commissionModal').addEventListener('click', (ev) => {
  if (ev.target === $('commissionModal')) closeAllModals()
})

// Clean Global Keyboard Shortcuts (Space pause, 1/2/3 drawers, B bug, Esc close modals)
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (closeAllModals()) {
      ev.preventDefault()
    } else if (replayIndex !== null) {
      exitReplayMode()
      ev.preventDefault()
    }
    return
  }

  // Never intercept typing shortcuts while focused inside form controls or when a modal is open
  const tag = (document.activeElement?.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) {
    return
  }
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return
  if (!$('interrogateModal').classList.contains('hidden') || !$('commissionModal').classList.contains('hidden')) {
    return
  }

  if (ev.code === 'Space' || ev.key === ' ') {
    ev.preventDefault()
    $('btnPause')?.click()
  } else if (ev.key === '1') {
    switchDrawerTab('casebook')
  } else if (ev.key === '2') {
    switchDrawerTab('ada')
  } else if (ev.key === '3') {
    switchDrawerTab('accuse')
  } else if (ev.key === 'b' || ev.key === 'B') {
    if (state?.caseStatus === 'active') {
      ev.preventDefault()
      $('btnPlantBug')?.click()
    }
  }
})

$('btnPause').addEventListener('click', async () => {
  const res = await api('/api/pause', 'POST', {})
  applyState(res.state)
})

$('btnSpeed').addEventListener('click', async () => {
  const next = state?.speed === 2 ? 1 : 2
  const res = await api('/api/speed', 'POST', { speed: next })
  applyState(res.state)
})

$('btnStep').addEventListener('click', async () => {
  $('btnStep').disabled = true
  try {
    const res = await api('/api/step', 'POST', {})
    audio.playTypewriter()
    applyState(res.state)
  } finally {
    $('btnStep').disabled = false
  }
})

$('btnAudio').textContent = audio.enabled ? '♪ Noir Audio: On' : '♪ Noir Audio: Off'
const unlockAudioOnce = () => {
  audio.unlockOnGesture()
  window.removeEventListener('pointerdown', unlockAudioOnce)
  window.removeEventListener('keydown', unlockAudioOnce)
}
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true })
window.addEventListener('keydown', unlockAudioOnce, { passive: true })

$('btnAudio').addEventListener('click', () => {
  const on = audio.toggle()
  $('btnAudio').textContent = on ? '♪ Noir Audio: On' : '♪ Noir Audio: Off'
})

$('btnMidnightShowcase')?.addEventListener('click', async () => {
  const btn = $('btnMidnightShowcase')
  btn.disabled = true
  const prevLabel = btn.textContent
  btn.textContent = '⚡ Launching Midnight Cat-and-Mouse…'
  try {
    audio.unlockOnGesture()
    audio.playVibraphone()
    const res = await api('/api/showcase', 'POST', {})
    if (res.state) applyState(res.state)
    switchDrawerTab('ada')
    blueprint.triggerClueFlash(state?.detective?.room)
    $('codingStreamFeed')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    $('adaForgeStatus').className = 'status-msg ok'
    $('adaForgeStatus').textContent =
      '⚡ Live Midnight Showcase active! Storm Clock running, Ada CSP audit hot-swapped & encrypted syndicate counter-adaptation triggered.'
  } catch (err) {
    $('adaForgeStatus').className = 'status-msg err'
    $('adaForgeStatus').textContent = err.message
  } finally {
    btn.disabled = false
    btn.textContent = prevLabel
  }
})

$('btnNewCase').addEventListener('click', async () => {
  const val = $('caseSelect').value
  const payload =
    val === 'random' ? { caseId: Math.floor(Math.random() * 3), seed: Date.now() % 100000 } : { caseId: Number(val), seed: null }
  exitReplayMode()
  revealData = null
  const res = await api('/api/new', 'POST', payload)
  audio.playVibraphone()
  applyState(res.state)
})

// Commission Custom Case Modal
$('btnOpenCommission').addEventListener('click', () => {
  $('commissionStatus').textContent = ''
  $('commissionChecks').innerHTML = ''
  $('commissionModal').classList.remove('hidden')
})

$('btnCloseCommission').addEventListener('click', () => {
  $('commissionModal').classList.add('hidden')
})

document.querySelectorAll('.comm-preset').forEach((btn) => {
  btn.addEventListener('click', () => {
    $('commissionPremise').value = btn.dataset.premise
  })
})

$('btnForgeCustomCase').addEventListener('click', async () => {
  const premise = $('commissionPremise').value.trim()
  if (premise.length < 6) {
    $('commissionStatus').className = 'status-msg err'
    $('commissionStatus').textContent = 'Enter a premise of at least a few words (or pick a preset above).'
    return
  }
  $('btnForgeCustomCase').disabled = true
  $('btnForgeCustomCase').textContent = 'Tinker Architect Synthesizing Mystery…'
  $('commissionStatus').className = 'status-msg'
  $('commissionStatus').textContent = 'Crafting suspect motives, blackmail red herrings, forensic clues & verifying solvability…'
  try {
    const res = await api('/api/case/commission', 'POST', { premise })
    exitReplayMode()
    revealData = null
    audio.playVibraphone()
    const checks = res.validation?.solvabilityChecks || []
    $('commissionChecks').innerHTML = checks
      .map((c) => `<span class="r-badge ${c.ok ? 'pass' : 'fail'}">${c.ok ? '✓' : '✕'} ${escapeHtml(c.check)}</span>`)
      .join('')
    $('commissionStatus').className = 'status-msg ok'
    $('commissionStatus').textContent = `✓ Forged "${res.state.title}" (${res.validation?.forgedBy || 'tinker'}) — solvability verified!`
    applyState(res.state)
    setTimeout(() => $('commissionModal').classList.add('hidden'), 1100)
  } catch (err) {
    $('commissionStatus').className = 'status-msg err'
    $('commissionStatus').textContent = err.message
  } finally {
    $('btnForgeCustomCase').disabled = false
    $('btnForgeCustomCase').textContent = '✦ Forge & Launch Custom Mystery'
  }
})

$('btnInspect').addEventListener('click', () => handleInspect(false))
$('btnSearchPassage').addEventListener('click', () => handleInspect(true))

$('btnPlantBug').addEventListener('click', async () => {
  if (!state || state.caseStatus !== 'active') return
  const room = state.detective.room
  const hasBug = (state.bugs || []).some((b) => b.active && b.room === room)
  try {
    const res = await api('/api/bug', 'POST', { room, action: hasBug ? 'remove' : 'plant' })
    audio.playVibraphone()
    applyState(res.state)
  } catch (err) {
    console.error(err)
  }
})

$('btnStingBait').addEventListener('click', async () => {
  if (!state || state.caseStatus !== 'active') return
  try {
    const res = await api('/api/sting', 'POST', { kind: 'counterfeit_artifact', room: state.detective.room })
    audio.playBrassSting()
    applyState(res.state)
  } catch (err) {
    console.error(err)
  }
})

$('btnStingWire').addEventListener('click', async () => {
  if (!state || state.caseStatus !== 'active') return
  try {
    const res = await api('/api/sting', 'POST', { kind: 'telegraph_leak' })
    audio.playBrassSting()
    applyState(res.state)
  } catch (err) {
    console.error(err)
  }
})

async function runConfrontation(proofType) {
  if (!activeInterrogationSuspectId) return
  const btn = proofType === 'dual_alibi' ? $('btnConfrontDual') : $('btnConfrontCsp')
  btn.disabled = true
  try {
    const secondSuspectId = proofType === 'dual_alibi' ? $('confrontSecondSuspect').value || null : null
    const res = await api('/api/confront', 'POST', {
      suspectId: activeInterrogationSuspectId,
      proofType,
      secondSuspectId,
      question: $('intQuestionInput').value.trim(),
    })
    $('intQuestionInput').value = ''
    const conf = res.confrontation
    if (conf) {
      audio.playBrassSting()
      blueprint.triggerContradictionSlam(state?.detective?.room)
      document.body.classList.remove('contra-slam')
      void document.body.offsetWidth
      document.body.classList.add('contra-slam')
      setTimeout(() => document.body.classList.remove('contra-slam'), 520)
      const badge = String(conf.outcome || 'breakdown').toUpperCase().replace(/_/g, ' ')
      $('intContraFlash').textContent = `⚖️ ${badge}: ${conf.revealedIntel || conf.reply}`
      $('intContraFlash').classList.remove('hidden')
    }
    applyState(res.state)
    renderInterrogationModal(true)
  } catch (err) {
    $('intContraFlash').textContent = err.message
    $('intContraFlash').classList.remove('hidden')
  } finally {
    btn.disabled = false
  }
}

$('btnConfrontCsp').addEventListener('click', () => runConfrontation('csp_proof'))
$('btnConfrontDual').addEventListener('click', () => runConfrontation('dual_alibi'))

// Temporal Replay Scrubber Controls
$('replaySlider').addEventListener('input', (ev) => {
  stopReplayPlayback()
  applyReplayFrameIndex(Number(ev.target.value))
})

$('btnReplayPrev').addEventListener('click', () => {
  stopReplayPlayback()
  const cur = replayIndex === null ? (revealData?.replayFrames?.length || 1) - 1 : replayIndex
  applyReplayFrameIndex(Math.max(0, cur - 1))
})

$('btnReplayNext').addEventListener('click', () => {
  stopReplayPlayback()
  const maxIdx = Math.max(0, (revealData?.replayFrames?.length || 1) - 1)
  const cur = replayIndex === null ? 0 : replayIndex
  applyReplayFrameIndex(Math.min(maxIdx, cur + 1))
})

$('btnReplayPlay').addEventListener('click', () => {
  const frames = revealData?.replayFrames || []
  if (!frames.length) return
  if (replayPlaying) {
    stopReplayPlayback()
    return
  }
  replayPlaying = true
  $('btnReplayPlay').textContent = '❚❚ Pause'
  if (replayIndex === null || replayIndex >= frames.length - 1) {
    applyReplayFrameIndex(0)
  }
  replayTimer = setInterval(() => {
    const maxIdx = Math.max(0, (revealData?.replayFrames?.length || 1) - 1)
    if (replayIndex === null || replayIndex >= maxIdx) {
      stopReplayPlayback()
      return
    }
    applyReplayFrameIndex(replayIndex + 1)
  }, 1450)
})

$('btnReplayExit').addEventListener('click', () => exitReplayMode())

$('btnDecodeCipher').addEventListener('click', () => runForensics({ action: 'decode_cipher' }))
$('btnMatchSample').addEventListener('click', () => runForensics({ action: 'match_sample' }))
$('btnCrossLink').addEventListener('click', () =>
  runForensics({
    action: 'cross_link',
    suspectA: $('forensicSuspectA').value,
    suspectB: $('forensicSuspectB').value,
  }),
)

$('btnCloseModal').addEventListener('click', () => {
  activeInterrogationSuspectId = null
  pulseMonitor.active = false
  $('interrogateModal').classList.add('hidden')
})

document.querySelectorAll('.int-q').forEach((btn) => {
  btn.addEventListener('click', () => {
    $('intQuestionInput').value = btn.dataset.q
  })
})

$('btnAskSuspect').addEventListener('click', async () => {
  if (!activeInterrogationSuspectId) return
  const q = $('intQuestionInput').value.trim() || 'Where were you at midnight?'
  $('btnAskSuspect').disabled = true
  $('btnAskSuspect').textContent = 'Listening…'
  try {
    const res = await api('/api/interrogate', 'POST', {
      suspectId: activeInterrogationSuspectId,
      question: q,
      clueIds: [...selectedEvidenceIds],
    })
    $('intQuestionInput').value = ''
    if (res.record?.newContradictions?.length) {
      audio.playBrassSting()
      $('intContraFlash').textContent = `CONTRADICTION PROVEN: ${res.record.newContradictions[0].summary}`
      $('intContraFlash').classList.remove('hidden')
    } else {
      audio.playTypewriter()
    }
    applyState(res.state)
    renderInterrogationModal(true)
  } catch (err) {
    $('intContraFlash').textContent = err.message
    $('intContraFlash').classList.remove('hidden')
  } finally {
    $('btnAskSuspect').disabled = false
    $('btnAskSuspect').textContent = 'Question'
  }
})

// Inspector Ada Workshop Controls (Syntax-Highlighted Live Editor + 1-Click Quick Directives)
$('adaCodeEditor').addEventListener('input', () => {
  editorDirty = true
  syncAdaCodeHighlight()
})

$('adaCodeEditor').addEventListener('scroll', () => {
  const editor = $('adaCodeEditor')
  const hl = $('adaCodeHighlight')
  if (hl) {
    hl.scrollTop = editor.scrollTop
    hl.scrollLeft = editor.scrollLeft
  }
})

document.querySelectorAll('.preset-chip[data-order]').forEach((btn) => {
  btn.addEventListener('click', () => {
    $('adaDirectiveInput').value = btn.dataset.order
    $('adaDirectiveInput').focus()
  })
})

async function dispatchAdaDirective(rawDirective) {
  const directive = String(rawDirective || '').trim()
  if (!directive) return
  const quickBtns = [...document.querySelectorAll('.quick-directive-btn')]
  $('btnAdaOrder').disabled = true
  quickBtns.forEach((b) => (b.disabled = true))
  $('adaForgeStatus').className = 'status-msg'
  $('adaForgeStatus').textContent = `Tinker Architect forging "${directive}" & running 6 rehearsal checks…`
  try {
    const res = await api('/api/ada/order', 'POST', { directive })
    if (res.ok) {
      audio.playVibraphone()
      $('adaForgeStatus').className = 'status-msg ok'
      $('adaForgeStatus').textContent = `✓ Deployed Ada v${res.revision.version} (${res.verification.results.length} rehearsals passed)`
      $('adaDirectiveInput').value = ''
    } else {
      $('adaForgeStatus').className = 'status-msg err'
      $('adaForgeStatus').textContent = `✕ Rejected: ${(res.problems || []).join(' | ')}`
    }
    if (res.state) applyState(res.state)
  } catch (err) {
    $('adaForgeStatus').className = 'status-msg err'
    $('adaForgeStatus').textContent = err.message
  } finally {
    $('btnAdaOrder').disabled = false
    quickBtns.forEach((b) => (b.disabled = false))
  }
}

document.querySelectorAll('.quick-directive-btn[data-quick-order]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const order = btn.dataset.quickOrder
    $('adaDirectiveInput').value = order
    dispatchAdaDirective(order)
  })
})

$('adaDirectiveInput').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault()
    dispatchAdaDirective($('adaDirectiveInput').value)
  }
})

$('intQuestionInput').addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault()
    $('btnAskSuspect').click()
  }
})

$('btnAdaOrder').addEventListener('click', () => dispatchAdaDirective($('adaDirectiveInput').value))

$('btnAdaDeploy').addEventListener('click', async () => {
  const code = $('adaCodeEditor').value
  $('btnAdaDeploy').disabled = true
  try {
    const res = await api('/api/ada/code', 'POST', { code, note: 'Detective manual edit' })
    if (res.ok) {
      audio.playVibraphone()
      editorDirty = false
      $('adaForgeStatus').className = 'status-msg ok'
      $('adaForgeStatus').textContent = `✓ Verified & deployed v${res.revision.version}`
    } else {
      $('adaForgeStatus').className = 'status-msg err'
      $('adaForgeStatus').textContent = `✕ Failed verification: ${(res.problems || []).join(' | ')}`
    }
    if (res.state) applyState(res.state)
  } finally {
    $('btnAdaDeploy').disabled = false
  }
})

$('btnAdaRollback').addEventListener('click', async () => {
  try {
    const res = await api('/api/ada/rollback', 'POST', {})
    audio.playTypewriter()
    editorDirty = false
    $('adaForgeStatus').className = 'status-msg ok'
    $('adaForgeStatus').textContent = `↺ Rolled back to v${res.revision.version}`
    applyState(res.state)
  } catch (err) {
    $('adaForgeStatus').className = 'status-msg err'
    $('adaForgeStatus').textContent = err.message
  }
})

$('btnSubmitAccuse').addEventListener('click', async () => {
  $('btnSubmitAccuse').disabled = true
  $('btnSubmitAccuse').textContent = 'Convening Syndicate Tribunal…'
  try {
    const res = await api('/api/accuse', 'POST', {
      mastermind: $('accuseMastermind').value,
      accomplice: $('accuseAccomplice').value,
      hidingRoom: $('accuseRoom').value,
    })
    audio.playBrassSting()
    revealData = res.reveal
    selectedCurtainSuspect = res.reveal.truth.mastermind
    applyState(res.state)
    renderCurtainReveal()
  } catch (err) {
    alert(err.message)
  } finally {
    $('btnSubmitAccuse').textContent = '⚖ Submit Formal Accusation'
  }
})

// Boot, SSE Live Coding Stream & State Polling
let codingEventSource = null
function connectCodingStreamSse() {
  if (typeof EventSource === 'undefined') return
  try {
    codingEventSource?.close()
    codingEventSource = new EventSource('/api/coding-stream?sse=1')
    codingEventSource.addEventListener('coding', (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (data?.ok && state) {
          state.liveCoding = { ada: data.ada, suspects: data.suspects, stream: data.stream }
          if (data.csp) state.csp = data.csp
          if (data.knowledge) state.knowledge = data.knowledge
          renderCspObservatory()
          renderLiveCodingStream()
          renderKnowledgePlaybook()
        }
      } catch {
        // ignore malformed SSE chunk
      }
    })
  } catch {
    // fallback to polling
  }
}

async function poll() {
  try {
    const next = await api('/api/state')
    applyState(next)
  } catch {
    // ignore transient poll errors
  }
}

poll()
connectCodingStreamSse()
setInterval(poll, 2200)
