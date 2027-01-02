// Bridge Console Controller, Expressive Reactive SVG Officer Portraits,
// Interactive Star Chart Navigation Modal & Procedural Web Audio for Starwright: ISV Meridian.
(function () {
  const AUDIO_PREF_KEY = 'starwright:audio'

  class BridgeAudio {
    constructor() {
      this.enabled = true
      try {
        const saved = localStorage.getItem(AUDIO_PREF_KEY)
        if (saved !== null) this.enabled = saved !== '0' && saved !== 'false'
      } catch {}
      this.ctx = null
      this.hum = null
      const unlock = () => {
        if (this.enabled) this.ensure()
      }
      window.addEventListener('pointerdown', unlock, { passive: true })
      window.addEventListener('keydown', unlock, { passive: true })
    }
    toggle() {
      this.enabled = !this.enabled
      try {
        localStorage.setItem(AUDIO_PREF_KEY, this.enabled ? '1' : '0')
      } catch {}
      if (this.enabled) this.ensure()
      else if (this.hum) {
        try {
          this.hum.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.1)
        } catch {}
      }
      return this.enabled
    }
    ensure() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext
        if (!AC) return
        this.ctx = new AC()
        const osc = this.ctx.createOscillator()
        const filter = this.ctx.createBiquadFilter()
        const gain = this.ctx.createGain()
        osc.type = 'sawtooth'
        osc.frequency.value = 54
        filter.type = 'lowpass'
        filter.frequency.value = 140
        gain.gain.value = 0.018
        osc.connect(filter).connect(gain).connect(this.ctx.destination)
        osc.start()
        this.hum = gain
      }
      if (this.ctx.state === 'suspended') this.ctx.resume()
      if (this.hum) this.hum.gain.setTargetAtTime(0.018, this.ctx.currentTime, 0.15)
    }
    tone(freqStart, freqEnd, dur, type = 'sine', vol = 0.07) {
      if (!this.enabled || !this.ctx) return
      const now = this.ctx.currentTime
      const osc = this.ctx.createOscillator()
      const gain = this.ctx.createGain()
      osc.type = type
      osc.frequency.setValueAtTime(freqStart, now)
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + dur)
      gain.gain.setValueAtTime(vol, now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
      osc.connect(gain).connect(this.ctx.destination)
      osc.start(now)
      osc.stop(now + dur + 0.02)
    }
    play(kind) {
      if (!this.enabled) return
      this.ensure()
      if (kind === 'laser') this.tone(920, 210, 0.16, 'sawtooth', 0.06)
      else if (kind === 'missile') this.tone(180, 540, 0.28, 'triangle', 0.07)
      else if (kind === 'shield') this.tone(240, 110, 0.22, 'sine', 0.08)
      else if (kind === 'alert') this.tone(660, 440, 0.18, 'square', 0.04)
      else if (kind === 'jump') this.tone(120, 980, 0.55, 'sawtooth', 0.08)
      else if (kind === 'comms') this.tone(520, 780, 0.12, 'sine', 0.05)
      else if (kind === 'ewar') this.tone(1100, 320, 0.22, 'square', 0.05)
      else if (kind === 'decoy') this.tone(720, 1180, 0.16, 'triangle', 0.05)
    }
  }

  const audio = new BridgeAudio()
  const renderer = new window.StarwrightRenderer(document.getElementById('bridgeCanvas'))

  let state = null
  let selectedOfficer = 'kael'
  let editorDirty = false
  let lastEditorVersion = null
  let seenFxIds = new Set()
  let selectedChartNodeId = null
  let autoOpenedChartForNode = null

  const $ = (id) => document.getElementById(id)

  let lastToastAt = 0
  function showToast(message, tone = 'error', durationMs = 4500) {
    const tray = $('toastTray')
    if (!tray || !message) return
    const now = Date.now()
    if (tone === 'error' && now - lastToastAt < 650) return
    lastToastAt = now
    const el = document.createElement('div')
    el.className = `bridge-toast ${tone}`
    el.innerHTML = `<span>${esc(message)}</span><button type="button" class="toast-x" aria-label="Dismiss">✕</button>`
    const dismiss = () => el.remove()
    el.querySelector('.toast-x').onclick = dismiss
    tray.prepend(el)
    if (tray.children.length > 4) tray.lastElementChild?.remove()
    if (durationMs > 0) setTimeout(dismiss, durationMs)
  }

  async function api(path, method = 'GET', body = null, { silent = false } = {}) {
    let res
    try {
      res = await fetch(path, {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      })
    } catch (err) {
      const msg = 'Bridge link interrupted — retrying…'
      if (!silent) showToast(msg, 'error')
      throw new Error(msg)
    }
    let data = null
    try {
      data = await res.json()
    } catch {
      data = null
    }
    if (!res.ok) {
      const msg = data?.error || data?.problems?.[0] || `Bridge command failed (HTTP ${res.status})`
      if (!silent) showToast(msg, 'error')
      const err = new Error(msg)
      err.data = data
      err.status = res.status
      throw err
    }
    return data
  }

  function esc(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
  }

  const TS_TOKEN_RE =
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|\b(ctx\.(?:telemetry|bus|circuits|ew|blackBox|sim)(?:\.[a-zA-Z0-9_]+)*)\b|\b(ctx\.[a-zA-Z0-9_]+)\b|\b(const|let|var|if|else|return|for|of|in|while|async|await|try|catch|throw|new|typeof|true|false|null|undefined)\b|\b(\d+(?:\.\d+)?)\b/g

  function highlightTs(code) {
    const src = String(code ?? '')
    let out = ''
    let idx = 0
    for (const m of src.matchAll(TS_TOKEN_RE)) {
      if (m.index > idx) out += esc(src.slice(idx, m.index))
      const [full, comment, str, sysApi, ctxApi, kw, num] = m
      if (comment) out += `<span class="ts-com">${esc(full)}</span>`
      else if (str) out += `<span class="ts-str">${esc(full)}</span>`
      else if (sysApi) out += `<span class="ts-sys">${esc(full)}</span>`
      else if (ctxApi) out += `<span class="ts-ctx">${esc(full)}</span>`
      else if (kw) out += `<span class="ts-kw">${esc(full)}</span>`
      else if (num) out += `<span class="ts-num">${esc(full)}</span>`
      else out += esc(full)
      idx = m.index + full.length
    }
    if (idx < src.length) out += esc(src.slice(idx))
    return out + (src.endsWith('\n') ? ' ' : '')
  }

  function syncDoctrineHighlight() {
    const ed = $('doctrineEditor')
    const codeEl = $('doctrineHighlightCode')
    if (ed && codeEl) codeEl.innerHTML = highlightTs(ed.value)
  }

  /** Expressive reactive inline SVG officer portraits that respond to Red Alert & stress/mood! */
  function officerPortraitSvg(id, crew = {}, redAlert = false) {
    const stress = Number(crew?.stress ?? 20)
    const mood = crew?.mood || 'focused'
    const alarmed = redAlert || mood === 'alarmed' || stress >= 60
    const tense = !alarmed && (mood === 'tense' || mood === 'strained' || stress >= 35)
    const confident = !alarmed && !tense && mood === 'confident'

    const palettes = {
      kael: { bg: '#261708', rim: '#f59e0b', suit: '#78350f', skin: '#d8a47f', hair: '#291d16', gear: '#fbbf24' },
      voss: { bg: '#240b10', rim: '#ef4444', suit: '#7f1d1d', skin: '#e2b89b', hair: '#1e293b', gear: '#f87171' },
      nora: { bg: '#071f2a', rim: '#22d3ee', suit: '#0e4a5c', skin: '#bae6fd', hair: '#0891b2', gear: '#67e8f9' },
      lyra: { bg: '#19102e', rim: '#a78bfa', suit: '#4c1d95', skin: '#e5b899', hair: '#3b0764', gear: '#c4b5fd' },
    }
    const p = palettes[id] || palettes.kael
    const rim = alarmed ? '#ef4444' : tense ? '#f59e0b' : p.rim

    // Dynamic facial geometry reacting to stress / Red Alert
    const browL = alarmed ? 'M21,23 L29,26' : tense ? 'M21,24 L29,25.5' : 'M21,25 L29,24.5'
    const browR = alarmed ? 'M43,23 L35,26' : tense ? 'M43,24 L35,25.5' : 'M43,25 L35,24.5'
    const mouth = alarmed
      ? 'M26,42 Q32,38 38,42'
      : tense
        ? 'M26,41 L38,41'
        : confident
          ? 'M25,40 Q32,45 39,40'
          : 'M26,41 Q32,43 38,41'
    const eyeR = alarmed ? 2.6 : 2.1

    let accessory = ''
    if (id === 'kael') {
      // Welding visor on forehead
      accessory = `<rect x="18" y="15" width="28" height="6" rx="3" fill="${p.gear}" opacity="0.9"/>
        <line x1="22" y1="18" x2="42" y2="18" stroke="#451a03" stroke-width="1.5"/>`
    } else if (id === 'voss') {
      // Tactical targeting monocle over right eye
      accessory = `<circle cx="38" cy="29" r="5.5" fill="rgba(239,68,68,0.22)" stroke="${p.gear}" stroke-width="1.5"/>
        <line x1="38" y1="22" x2="38" y2="25" stroke="${p.gear}" stroke-width="1"/>
        <line x1="44" y1="29" x2="47" y2="29" stroke="${p.gear}" stroke-width="1"/>`
    } else if (id === 'nora') {
      // Synthetic AI glowing optic visor + neural halo
      accessory = `<circle cx="32" cy="30" r="21" fill="none" stroke="${rim}" stroke-width="1.2" stroke-dasharray="5 3" opacity="0.7"/>
        <rect x="20" y="26" width="24" height="6.5" rx="3" fill="#042f2e" stroke="${p.gear}" stroke-width="1.2"/>
        <circle cx="26.5" cy="29.2" r="${eyeR}" fill="${alarmed ? '#fca5a5' : '#22d3ee'}"/>
        <circle cx="37.5" cy="29.2" r="${eyeR}" fill="${alarmed ? '#fca5a5' : '#22d3ee'}"/>`
    } else if (id === 'lyra') {
      // Flight comms headset + glowing boom mic
      accessory = `<path d="M16,28 C16,15 48,15 48,28" fill="none" stroke="${p.gear}" stroke-width="2.2"/>
        <rect x="14" y="25" width="4" height="8" rx="2" fill="${p.gear}"/>
        <path d="M16,32 Q20,40 27,40" fill="none" stroke="${p.gear}" stroke-width="1.4"/>`
    }

    const eyes =
      id === 'nora'
        ? ''
        : `<circle cx="26" cy="29" r="${eyeR}" fill="#0f172a"/>
           <circle cx="38" cy="29" r="${eyeR}" fill="#0f172a"/>
           <circle cx="26.7" cy="28.3" r="0.8" fill="#fff"/>
           <circle cx="38.7" cy="28.3" r="0.8" fill="#fff"/>`

    const alertGlyph = alarmed
      ? `<circle cx="53" cy="11" r="4.5" fill="#ef4444"/><text x="53" y="14" text-anchor="middle" fill="#fff" font-size="7" font-weight="900">!</text>`
      : tense
        ? `<path d="M51,12 Q53,7 55,12 Q53,16 51,12Z" fill="#38bdf8" opacity="0.85"/>`
        : ''

    return `<svg viewBox="0 0 64 64" width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
      <rect width="64" height="64" rx="8" fill="${alarmed ? '#2b090e' : p.bg}"/>
      <rect x="1.5" y="1.5" width="61" height="61" rx="7" fill="none" stroke="${rim}" stroke-width="${alarmed ? 2.5 : 1.6}"/>
      <path d="M12,64 C14,49 22,46 32,46 C42,46 50,49 52,64 Z" fill="${p.suit}"/>
      <path d="M25,47 L32,56 L39,47" fill="none" stroke="${p.gear}" stroke-width="1.8"/>
      <ellipse cx="32" cy="30" rx="13.5" ry="15" fill="${p.skin}"/>
      <path d="M18,27 C18,14 46,14 46,27 C42,20 22,20 18,27 Z" fill="${p.hair}"/>
      <path d="${browL}" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>
      <path d="${browR}" stroke="#0f172a" stroke-width="1.8" stroke-linecap="round"/>
      ${eyes}
      <path d="${mouth}" fill="none" stroke="${id === 'nora' ? '#0e7490' : '#451a03'}" stroke-width="1.8" stroke-linecap="round"/>
      ${accessory}
      ${alertGlyph}
    </svg>`
  }

  // --- Render UI from live bridge state ---
  function renderState(s) {
    state = s
    renderer.setState(s)

    for (const f of s.fx || []) {
      if (seenFxIds.has(f.id)) continue
      seenFxIds.add(f.id)
      if (f.type === 'laser_player' || f.type === 'laser_enemy') audio.play('laser')
      else if (f.type === 'missile_player' || f.type === 'missile_enemy') audio.play('missile')
      else if (f.type === 'shield_hit') audio.play('shield')
      else if (f.type === 'jump_flash') audio.play('jump')
      else if (f.type === 'solar_flare' || f.type === 'breaker_trip' || f.type === 'enemy_ewar_jam') audio.play('alert')
      else if (f.type === 'ewar_hack' || f.type === 'ewar_counterjam') audio.play('ewar')
      else if (f.type === 'decoy_flare' || f.type === 'missile_decoyed') audio.play('decoy')
      else if (f.type === 'auto_code_flash' || f.type === 'breaker_reset' || f.type === 'circuit_bypass') audio.play('comms')
    }
    if (seenFxIds.size > 200) seenFxIds = new Set((s.fx || []).map((f) => f.id))

    // Top 6-column progress track
    $('sectorTrack').innerHTML = Array.from({ length: s.sectorCount || 6 }, (_, idx) => {
      const cls = idx < s.sectorIndex ? 'done' : idx === s.sectorIndex ? 'active' : ''
      return `<div class="sector-node ${cls}" title="Star Chart Column ${idx + 1}/${s.sectorCount}"></div>`
    }).join('')

    // Gauges
    const hullPct = Math.max(0, Math.min(100, (s.ship.hull / s.ship.maxHull) * 100))
    const shdPct = s.ship.maxShields > 0 ? Math.max(0, Math.min(100, (s.ship.shields / s.ship.maxShields) * 100)) : 0
    const jmpPct = Math.max(0, Math.min(100, s.ship.jumpCharge))
    $('hullVal').textContent = `${Math.round(s.ship.hull)}/${s.ship.maxHull}`
    $('hullBar').style.width = `${hullPct}%`
    $('shieldVal').textContent = `${Math.round(s.ship.shields)}/${s.ship.maxShields}`
    $('shieldBar').style.width = `${shdPct}%`
    const coreTemp = Math.round(s.ship.reactorTemp ?? 42)
    const tempPct = Math.max(0, Math.min(100, ((coreTemp - 20) / 100) * 100))
    $('tempVal').textContent = `${coreTemp}°C`
    const tempBar = $('tempBar')
    tempBar.style.width = `${tempPct}%`
    tempBar.classList.toggle('danger', coreTemp > 88)
    tempBar.classList.toggle('warn', coreTemp >= 72 && coreTemp <= 88)
    $('jumpVal').textContent = `${Math.round(jmpPct)}%`
    $('jumpBar').style.width = `${jmpPct}%`
    $('fuelVal').textContent = s.ship.fuel
    $('scrapVal').textContent = s.ship.scrap
    $('missileVal').textContent = s.ship.missiles
    $('decoyVal').textContent = s.ship.decoys

    const jumpBtn = $('jumpBtn')
    const canJump = s.status === 'active' && s.ship.jumpCharge >= 100 && (s.ship.fuel >= 1 || s.sectorIndex === s.sectorCount - 1)
    jumpBtn.disabled = !canJump
    jumpBtn.classList.toggle('ready', canJump)
    jumpBtn.textContent = s.sectorIndex === s.sectorCount - 1 ? 'HYPERGATE!' : 'JUMP →'

    // Automatically open the Star Chart Modal once per sector when Jump Drive hits 100%!
    if (canJump && s.sectorIndex < s.sectorCount - 1 && autoOpenedChartForNode !== s.starChart?.currentNodeId) {
      autoOpenedChartForNode = s.starChart?.currentNodeId
      if ($('commsModal').classList.contains('hidden')) {
        openStarChart()
      }
    }

    $('pauseBtn').textContent = s.paused ? '▶' : '⏸'
    document.querySelectorAll('.btn-speed').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.speed) === s.speed)
    })

    // Sector HUD
    $('sectorNum').textContent = `COL ${s.sectorIndex + 1}/${s.sectorCount}`
    $('sectorIcon').textContent = s.sector.icon || '✦'
    $('sectorName').textContent = s.sector.name
    $('hazardTag').textContent = s.sector.hazardLabel
    $('sectorDesc').textContent = s.sector.description
    $('sectorIntel').textContent = s.sector.anomalyNarrative || ''

    // Enemy HUD
    const enemyHud = $('enemyHud')
    if (s.enemy?.alive) {
      enemyHud.classList.remove('hidden')
      $('enemyVessel').textContent = s.enemy.vessel
      const disp = $('enemyDisp')
      disp.textContent = s.enemy.ceaseFire ? `${s.enemy.disposition} · hold` : s.enemy.disposition
      disp.className = `disp-pill ${s.enemy.disposition}`
      const hackBanner = $('enemyHackBanner')
      if (s.enemy.hackTicks > 0 && s.enemy.hackedSystem) {
        hackBanner.classList.remove('hidden')
        hackBanner.textContent = `⚡ E-WAR HACKED: ${s.enemy.hackedSystem.toUpperCase()} (${s.enemy.hackTicks}t)`
      } else {
        hackBanner.classList.add('hidden')
      }
      $('enemyShieldVal').textContent = Math.round(s.enemy.shields)
      $('enemyShieldBar').style.width = `${(s.enemy.shields / Math.max(1, s.enemy.maxShields)) * 100}%`
      $('enemyHullVal').textContent = Math.round(s.enemy.hull)
      $('enemyHullBar').style.width = `${(s.enemy.hull / Math.max(1, s.enemy.maxHull)) * 100}%`
      $('enemyWeapons').innerHTML = (s.enemy.weapons || [])
        .map(
          (w) => `<div><div class="ew-row"><span>${esc(w.name)}</span><span>${Math.round(w.charge)}%</span></div><div class="ew-bar"><div class="ew-fill" style="width:${w.charge}%"></div></div></div>`,
        )
        .join('')
      $('hailOpenBtn').disabled = false
    } else {
      enemyHud.classList.add('hidden')
      $('hailOpenBtn').disabled = true
    }

    // Tactical quick-action buttons
    const scrubBtn = $('scrubBtn')
    if (scrubBtn) {
      const ew = s.ewar || {}
      scrubBtn.disabled = !ew.counterJamReady
      scrubBtn.classList.toggle('jam-alert', Boolean(ew.jammed || (ew.lockedRooms && ew.lockedRooms.length)))
      scrubBtn.textContent = ew.jammed ? `🛡 SCRUB (${ew.jamTicks}t)` : ew.counterJamCooldown > 0 ? `🛡 SCRUB (${ew.counterJamCooldown})` : '🛡 SCRUB'
    }

    const decoyBtn = $('decoyBtn')
    decoyBtn.disabled = s.ship.decoys <= 0 || s.ship.decoyActive || s.ship.decoyCooldown > 0
    decoyBtn.classList.toggle('active-pulse', Boolean(s.ship.decoyActive))
    decoyBtn.textContent = s.ship.decoyActive ? `✨ ACTIVE (${s.ship.decoyTicks})` : `✨ DECOY (${s.ship.decoys})`

    const hackBtn = $('hackBtn')
    hackBtn.disabled = !s.enemy?.alive || s.ship.hackCooldown > 0
    hackBtn.classList.toggle('active-pulse', Boolean(s.enemy?.hackTicks > 0))
    hackBtn.textContent = s.ship.hackCooldown > 0 ? `⚡ E-WAR (${s.ship.hackCooldown})` : '⚡ E-WAR'

    const awayBtn = $('awayBtn')
    const boardable = Boolean(
      s.enemy?.alive &&
        (s.enemy.shipClass === 'derelict' ||
          s.enemy.ceaseFire ||
          s.enemy.hull <= s.enemy.maxHull * 0.6 ||
          s.sector.archetype === 'derelict_hulk' ||
          s.sector.archetype === 'ancient_anomaly'),
    )
    awayBtn.disabled = !boardable || s.ship.awayTeam?.active || s.ship.awayTeamCooldown > 0
    awayBtn.classList.toggle('active-pulse', Boolean(s.ship.awayTeam?.active))
    awayBtn.textContent = s.ship.awayTeam?.active ? `🛸 ${s.ship.awayTeam.phase.toUpperCase()}` : '🛸 AWAY'

    // Bridge Debate Banner
    renderDebateBanner(s)

    // Power Grid HUD & Rare Tech badges
    const alloc = s.power.allocation
    const used = Object.values(alloc).reduce((a, b) => a + b, 0)
    $('powerTotal').textContent = `${used}/${s.power.available} MW`
    const sysLabels = [
      ['shields', 'SHIELDS'],
      ['weapons', 'WEAPONS'],
      ['engines', 'ENGINES'],
      ['lifeSupport', 'O2 / MED'],
      ['drones', 'DRONES'],
    ]
    const breakers = s.circuits?.breakers || {}
    $('powerRows').innerHTML = sysLabels
      .map(([k, label]) => {
        const cap = s.power.caps[k] || 4
        const val = alloc[k] || 0
        const br = breakers[k] || {}
        const pips = Array.from({ length: cap }, (_, i) => {
          const cls = br.tripped ? (br.bypassedBy && i < (br.effectivePower || 0) ? 'bypass' : 'tripped') : i < val ? 'on' : ''
          return `<span class="pip ${cls}"></span>`
        }).join('')
        return `<div class="power-row"><span>${label}</span><div class="power-pips">${pips}</div><span>${br.tripped ? (br.bypassedBy ? `⚡${br.effectivePower}` : 'OFF') : `${val}/${cap}`}</span></div>`
      })
      .join('')
    const shortLabels = [
      ['shields', 'SHD'],
      ['weapons', 'WPN'],
      ['engines', 'ENG'],
      ['lifeSupport', 'O2'],
      ['drones', 'DRN'],
    ]
    const bStrip = $('breakerStrip')
    if (bStrip) {
      bStrip.innerHTML = shortLabels
        .map(([k, abbr]) => {
          const br = breakers[k] || {}
          const cls = br.tripped ? (br.bypassedBy ? 'bypass' : 'tripped') : 'ok'
          const title = br.tripped
            ? br.bypassedBy
              ? `${k}: bypassed from ${br.bypassedBy} (click to reset breaker)`
              : `${k}: CIRCUIT BREAKER TRIPPED (${br.cause || 'fault'}) — click to reset`
            : `${k}: breaker closed (nominal)`
          const tag = br.tripped ? (br.bypassedBy ? `⚡${abbr}←` : `⚡${abbr}`) : abbr
          return `<button type="button" class="brk-led ${cls}" data-brk="${k}" title="${esc(title)}">${tag}</button>`
        })
        .join('')
      bStrip.querySelectorAll('button[data-brk]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          const sys = btn.dataset.brk
          if (!state?.circuits?.breakers?.[sys]?.tripped) return
          btn.disabled = true
          audio.play('comms')
          try {
            const res = await api('/api/tactical', 'POST', { action: 'resetBreaker', system: sys })
            if (res.state) renderState(res.state)
          } catch {
            // error surfaced via toast
          } finally {
            btn.disabled = false
          }
        })
      })
    }
    $('rareTechStrip').innerHTML = (s.ship.rareTech || [])
      .map((t) => `<span class="tech-badge" title="${esc(t.bonus)}">✦ ${esc(t.name)}</span>`)
      .join('')

    // Live CAN-Bus & Auto-Coding Stream Observatory
    renderObservatory(s)

    // Bridge Event Log
    $('bridgeLog').innerHTML = (s.events || [])
      .slice(0, 18)
      .map((ev) => `<div class="log-line ${esc(ev.kind)}"><span class="log-tick">T${String(ev.tick).padStart(4, '0')}</span><span class="log-msg">${esc(ev.text)}</span></div>`)
      .join('')

    renderOfficerDrawer(s)
    renderShipyardTab(s)

    if (!$('commsModal').classList.contains('hidden')) renderCommsModal(s)
    if (!$('starChartModal').classList.contains('hidden')) renderStarChart(s)

    // End Modal
    if (s.status === 'victory' || s.status === 'defeat') {
      $('endModal').classList.remove('hidden')
      $('endKicker').textContent = s.status === 'victory' ? 'HYPERGATE TRANSIT COMPLETE' : 'HULL INTEGRITY LOST'
      $('endTitle').textContent = s.status === 'victory' ? 'ISV MERIDIAN REACHED HOME!' : 'SIGNAL LOST IN DEEP SPACE'
      $('endReason').textContent = s.statusReason
      $('endStats').innerHTML = [
        ['Columns', `${s.sectorIndex + 1}/${s.sectorCount}`],
        ['Doctrines', s.stats.doctrinesRewritten],
        ['Hails Sent', s.stats.hailsSent],
        ['Decoyed', s.stats.missilesDecoyed || 0],
        ['E-War Hacks', s.stats.systemsHacked || 0],
        ['Away Pods', s.stats.awayMissions || 0],
      ]
        .map(([k, v]) => `<div class="stat-box"><b>${v}</b><span>${k}</span></div>`)
        .join('')
    } else {
      $('endModal').classList.add('hidden')
    }
  }

  function renderObservatory(s) {
    const d = s.derivatives || {}
    const fmtRate = (v) => `${v > 0 ? '+' : ''}${Number(v || 0).toFixed(1)}`
    const shdCls = d.dShieldsPerTick < -0.2 ? 'neg' : d.dShieldsPerTick > 0.2 ? 'pos' : ''
    const hullCls = d.dHullPerTick < -0.1 ? 'neg' : ''
    const temp = Math.round(s.ship?.reactorTemp ?? 42)
    const tempCls = temp >= 80 || d.dReactorTemp > 2 ? 'warn' : ''
    const eta = d.enemyMissileTimeToFire !== null && d.enemyMissileTimeToFire !== undefined
      ? `MSL:${d.enemyMissileTimeToFire}t`
      : d.enemyTimeToFire !== null && d.enemyTimeToFire !== undefined
        ? `ETA:${d.enemyTimeToFire}t`
        : 'ETA:—'
    const etaCls = (d.enemyMissileTimeToFire !== null && d.enemyMissileTimeToFire <= 4) || (d.enemyTimeToFire !== null && d.enemyTimeToFire <= 3) ? 'neg' : ''

    $('derivPills').innerHTML = `
      <span class="deriv-pill ${shdCls}" title="dShields/dt">dShd ${fmtRate(d.dShieldsPerTick)}</span>
      <span class="deriv-pill ${hullCls}" title="dHull/dt">dHul ${fmtRate(d.dHullPerTick)}</span>
      <span class="deriv-pill ${tempCls}" title="Reactor Core Temp & dTemp/dt">${temp}°C (${fmtRate(d.dReactorTemp)})</span>
      <span class="deriv-pill ${etaCls}" title="Nearest Hostile Weapon Time-To-Fire">${eta}</span>
    `

    const offColors = { kael: '#f59e0b', voss: '#ef4444', nora: '#22d3ee', lyra: '#a78bfa', bridge: '#94a3b8', ewar_spoof: '#f43f5e' }
    const jammed = Boolean(s.ewar?.jammed)
    const canPane = $('canPane')
    if (canPane) canPane.classList.toggle('ewar-jammed', jammed)
    const jamBadge = $('ewarJamBadge')
    if (jamBadge) {
      jamBadge.classList.toggle('hidden', !jammed)
      if (jammed) jamBadge.textContent = `⚠ SPOOFED (${s.ewar.jamTicks}t)`
    }

    const busHist = s.canBus?.history || []
    $('canBusFeed').innerHTML = busHist.length
      ? busHist
          .slice(0, 10)
          .map((m) => {
            const payloadStr = typeof m.payload === 'object' && m.payload !== null ? JSON.stringify(m.payload) : String(m.payload ?? '')
            const spoofCls = m.spoofed ? 'spoofed' : ''
            return `<div class="can-pkt ${spoofCls}">
              <span class="log-tick">T${String(m.tick).padStart(3, '0')}</span>
              <span class="can-from" style="color:${offColors[m.from] || '#cbd5e1'}">${esc(m.spoofed ? '⚠SPOOF' : String(m.from || '').toUpperCase())}</span>
              <span class="can-topic">${esc(m.topic)}</span>
              <span class="can-payload">${esc(payloadStr)}</span>
            </div>`
          })
          .join('')
      : `<div class="muted" style="font-size:10px">CAN-Bus standing by — officers broadcast threat ETA, damage &amp; power grid telemetry live.</div>`

    const bbBanner = $('blackBoxBanner')
    const lastInc = s.blackBox?.lastIncident
    if (bbBanner) {
      if (lastInc) {
        bbBanner.classList.remove('hidden')
        bbBanner.textContent = `◼ BLACK-BOX [T${lastInc.tick}]: ${lastInc.summary}`
      } else {
        bbBanner.classList.add('hidden')
      }
    }

    const pbEl = $('blackBoxPlaybook')
    if (pbEl) {
      const entries = s.knowledge?.entries || []
      pbEl.innerHTML = entries.length
        ? entries
            .slice(0, 3)
            .map(
              (k) => `<div class="bb-pb-row ${k.outcome === 'rejected' ? 'pitfall' : ''}" title="${esc(k.evidence || '')}">
                <span class="bb-pb-cat">${esc(k.category)}</span>
                <span class="bb-pb-rule">${esc(k.rule)}</span>
                ${k.observations > 1 ? `<span class="bb-pb-cnt">×${k.observations}</span>` : ''}
              </div>`,
            )
            .join('')
        : ''
    }

    const liveOffs = s.liveCoding?.officers || {}
    $('autoCodeBadges').innerHTML = ['kael', 'voss', 'nora', 'lyra']
      .map((id) => {
        const st = liveOffs[id] || { stage: 'idle', version: s.officers?.[id]?.version || 1, active: false }
        const cls = st.active ? 'coding' : st.stage === 'swapped' ? 'swapped' : st.stage === 'rejected' ? 'rejected' : ''
        const label = st.active ? `${id.slice(0, 1).toUpperCase()} ⟳` : `${id.slice(0, 1).toUpperCase()} v${st.version}`
        return `<span class="auto-badge ${cls}" title="${esc(id)}: ${esc(st.stage)} (${st.acceptedSyntheses || 0} auto-swaps)">${label}</span>`
      })
      .join('')

    const stream = s.liveCoding?.stream || []
    const streamEl = $('codingStreamFeed')
    streamEl.innerHTML = stream.length
      ? stream
          .slice(0, 10)
          .map((ev) => {
            const badge = ev.kind === 'coding' ? '⟳ SYNTH' : ev.kind === 'swapped' ? `✓ v${ev.version}` : '✕ REJ'
            const meta = ev.kind === 'swapped' ? ` [${ev.checksPassed}/${ev.checksTotal} · ±${ev.diffCount}L]` : ''
            return `<div class="code-item ${esc(ev.kind)}" data-off="${esc(ev.officerId)}" title="${esc(ev.reason || ev.note || '')}">
              <span class="code-tag">${badge}</span>
              <strong style="color:${ev.accent || '#fff'}">${esc(ev.officerName || ev.officerId)}</strong>
              <span>${esc(ev.note || ev.reason || '')}${esc(meta)}</span>
            </div>`
          })
          .join('')
      : `<div class="muted" style="font-size:10px">Autonomous live-coding armed — triggers on hull spikes (&gt;15/4t), fire spread, shield penetration, or new forged sectors.</div>`

    streamEl.querySelectorAll('.code-item[data-off]').forEach((el) => {
      el.addEventListener('click', () => {
        selectedOfficer = el.dataset.off
        editorDirty = false
        lastEditorVersion = null
        $('viewDiffBtn').click()
        renderOfficerDrawer(state)
      })
    })
  }

  function renderDebateBanner(s) {
    const el = $('debateBanner')
    const d = s.activeDebate
    if (!d) {
      el.classList.add('hidden')
      return
    }
    el.classList.remove('hidden')
    const offA = s.officers?.[d.optionA.officerId]
    const offB = s.officers?.[d.optionB.officerId]
    const crewA = s.crew?.[d.optionA.officerId]
    const crewB = s.crew?.[d.optionB.officerId]

    el.innerHTML = `
      <div class="debate-top">
        <span class="debate-kicker">⚡ BRIDGE DEBATE // ${esc(d.title)}</span>
        <button class="btn btn-icon" data-debate="dismiss" title="Dismiss">✕</button>
      </div>
      <div class="debate-cols">
        <div class="debate-side">
          <div class="debate-who">
            <div class="off-avatar-sm">${officerPortraitSvg(d.optionA.officerId, crewA, s.ship.redAlert)}</div>
            <strong style="color:${offA?.accent || '#fff'}">${esc(offA?.name || d.optionA.officerId)}</strong>
          </div>
          <div class="debate-pitch">“${esc(d.optionA.pitch)}”</div>
          <div class="debate-actions">
            <button class="btn btn-amber" data-debate="a">${esc(d.optionA.label)}</button>
            <button class="btn btn-ghost" data-rewrite="${esc(d.optionA.orderHint)}" data-target="${d.optionA.officerId}">✎</button>
          </div>
        </div>
        <div class="debate-side">
          <div class="debate-who">
            <div class="off-avatar-sm">${officerPortraitSvg(d.optionB.officerId, crewB, s.ship.redAlert)}</div>
            <strong style="color:${offB?.accent || '#fff'}">${esc(offB?.name || d.optionB.officerId)}</strong>
          </div>
          <div class="debate-pitch">“${esc(d.optionB.pitch)}”</div>
          <div class="debate-actions">
            <button class="btn btn-cyan" data-debate="b">${esc(d.optionB.label)}</button>
            <button class="btn btn-ghost" data-rewrite="${esc(d.optionB.orderHint)}" data-target="${d.optionB.officerId}">✎</button>
          </div>
        </div>
      </div>
    `

    el.querySelectorAll('button[data-debate]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true
        audio.play('comms')
        try {
          const res = await api('/api/debate/resolve', 'POST', { choice: btn.dataset.debate })
          if (res.state) renderState(res.state)
        } catch {
          // error surfaced via toast
        } finally {
          btn.disabled = false
        }
      })
    })
    el.querySelectorAll('button[data-rewrite]').forEach((btn) => {
      btn.addEventListener('click', () => {
        $('orderTarget').value = btn.dataset.target || ''
        $('orderInput').value = btn.dataset.rewrite || ''
        $('orderInput').focus()
      })
    })
  }

  function renderOfficerDrawer(s) {
    const officers = s.officers || {}
    const ids = ['kael', 'voss', 'nora', 'lyra']
    $('officerStrip').innerHTML = ids
      .map((id) => {
        const o = officers[id]
        if (!o) return ''
        const c = o.crew || s.crew?.[id] || { morale: 78, stress: 18, mood: 'focused' }
        const liveSt = s.liveCoding?.officers?.[id]
        const isCoding = Boolean(o.rewriting || liveSt?.active)
        const act = isCoding ? '⟳ AUTO-CODE' : o.lastAction?.do || 'standby'
        return `<button class="off-pill ${id === selectedOfficer ? 'active' : ''} ${isCoding ? 'coding' : ''}" data-off="${id}">
          <div class="off-pill-head">
            <div class="off-avatar-sm">${officerPortraitSvg(id, c, s.ship.redAlert)}</div>
            <div class="off-pill-top">
              <span style="color:${o.accent}">${esc(o.name)}</span>
              <span class="off-pill-ver">v${o.version} · ${esc(c.mood)}</span>
            </div>
          </div>
          <div class="off-pill-act">${esc(act)}</div>
          <div class="off-mini-bars" title="Morale ${Math.round(c.morale)} / Stress ${Math.round(c.stress)}">
            <div class="mbar"><div class="mbar-m" style="width:${c.morale}%"></div></div>
            <div class="mbar"><div class="mbar-s" style="width:${c.stress}%"></div></div>
          </div>
        </button>`
      })
      .join('')

    $('officerStrip').querySelectorAll('.off-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedOfficer = btn.dataset.off
        editorDirty = false
        lastEditorVersion = null
        renderOfficerDrawer(state)
      })
    })

    const off = officers[selectedOfficer]
    if (!off) return
    const c = off.crew || s.crew?.[selectedOfficer] || { morale: 78, stress: 18, trust: 76, mood: 'focused', respect: {} }
    const respectHtml = Object.entries(c.respect || {})
      .map(([other, val]) => `<span class="respect-chip">🤝 ${other.toUpperCase()} ${Math.round(val)}</span>`)
      .join('')

    $('officerHeader').innerHTML = `
      <div class="officer-card-top">
        <div class="off-avatar-lg">${officerPortraitSvg(off.id, c, s.ship.redAlert)}</div>
        <div style="flex:1;min-width:0">
          <h3><span style="color:${off.accent}">${esc(off.name)} · ${esc(off.role)}</span><span class="muted">${esc(c.mood)}</span></h3>
          <p>${esc(off.temperament)}</p>
        </div>
      </div>
      ${off.lastSay ? `<div class="officer-say">“${esc(off.lastSay)}”</div>` : ''}
      <div class="crew-psych">
        <div class="psych-stat">
          <div class="psych-label"><span>MORALE</span><span>${Math.round(c.morale)}</span></div>
          <div class="psych-bar"><div class="psych-fill morale" style="width:${c.morale}%"></div></div>
        </div>
        <div class="psych-stat">
          <div class="psych-label"><span>STRESS</span><span>${Math.round(c.stress)}</span></div>
          <div class="psych-bar"><div class="psych-fill stress" style="width:${c.stress}%"></div></div>
        </div>
        <div class="psych-stat">
          <div class="psych-label"><span>TRUST</span><span>${Math.round(c.trust)}</span></div>
          <div class="psych-bar"><div class="psych-fill trust" style="width:${c.trust}%"></div></div>
        </div>
      </div>
      ${respectHtml ? `<div class="respect-row">${respectHtml}</div>` : ''}
    `
    $('officerVersion').textContent = `v${off.version} · ${off.author}`

    $('officerOrders').innerHTML = off.orders?.length
      ? off.orders.map((ord) => `<li>${esc(ord)}</li>`).join('')
      : `<li class="empty">No custom standing orders yet — issue one in the Bridge Command Bar below.</li>`

    const dec = off.lastDecision
    if (dec) {
      $('decisionLatency').textContent = dec.ms ? `${dec.ms} ms` : 'scored'
      let entries = []
      if (Array.isArray(dec.probabilities)) {
        entries = dec.probabilities.map((item) => [item.value, Number(item.probability) || 0])
      } else if (dec.probabilities && typeof dec.probabilities === 'object') {
        entries = Object.entries(dec.probabilities).map(([k, v]) => [k, Number(v) || 0])
      } else {
        entries = (dec.options || []).map((opt) => [opt, opt === dec.value ? 1 : 0])
      }
      const rows = entries
        .sort((a, b) => b[1] - a[1])
        .map(([opt, p]) => {
          const pct = Math.round(p * 100)
          return `<div class="prob-row ${opt === dec.value ? 'winner' : ''}">
            <span>${esc(opt)}</span>
            <div class="prob-bar"><div class="prob-fill" style="width:${pct}%"></div></div>
            <span>${pct}%</span>
          </div>`
        })
        .join('')
      $('decisionPanel').innerHTML = `<div class="dec-q">${esc(dec.question)}</div>${rows}`
    } else if (off.pendingDecision) {
      $('decisionPanel').innerHTML = `<div class="dec-q">⟳ Querying Tinker fast tier: ${esc(off.pendingDecision.question)}</div>`
    } else {
      $('decisionPanel').innerHTML = `<div class="muted">Waiting for next tactical ctx.decide() call...</div>`
    }

    const reh = off.rehearsal
    if (reh && Array.isArray(reh.results)) {
      const passed = reh.results.filter((r) => r.ok).length
      const sum = $('holodeckSummary')
      sum.textContent = `${passed}/${reh.results.length} ${reh.ok ? 'PASS' : 'FAIL'}`
      sum.className = `badge ${reh.ok ? 'pass' : 'fail'}`
      $('holodeckBadges').innerHTML = reh.results
        .map((r) => `<span class="h-badge ${r.ok ? 'pass' : 'fail'}" title="${esc(r.problem || 'Passed')}">${r.ok ? '✓' : '✕'} ${esc(r.label)}</span>`)
        .join('')
    } else {
      $('holodeckBadges').innerHTML = `<span class="muted">Holodeck ready.</span>`
    }

    const editor = $('doctrineEditor')
    const verKey = `${off.id}:v${off.version}`
    if (!editorDirty && lastEditorVersion !== verKey) {
      editor.value = off.code
      lastEditorVersion = verKey
      syncDoctrineHighlight()
    }

    const diff = off.diff || []
    $('doctrineDiff').innerHTML = diff.length
      ? diff
          .map((d) => {
            const pfx = d.kind === 'add' ? '+ ' : d.kind === 'del' ? '- ' : '  '
            return `<span class="diff-${d.kind}">${esc(pfx)}${highlightTs(d.line)}</span>`
          })
          .join('')
      : `<span class="diff-same">// Initial seed doctrine (v1) — issue an order or click Holodeck Evolve to see live diffs.</span>`

    $('evolveBtn').disabled = off.rewriting
    $('evolveBtn').textContent = off.rewriting ? '⟳ Evolving...' : '✦ Holodeck Evolve'
  }

  function renderShipyardTab(s) {
    $('intelArchetype').textContent = s.sector.archetypeLabel || s.sector.archetype
    $('sectorIntelPanel').innerHTML = `
      <div class="intel-row"><b>Anomaly:</b> ${esc(s.sector.anomalyNarrative || 'None logged.')}</div>
      <div class="intel-row"><b>Black-Box:</b> ${esc(s.sector.derelictLog || 'No signal fragments.')}</div>
      <div class="intel-row"><b>Bargain:</b> ${esc(s.sector.tradeBargain || 'None.')}</div>
      <div class="intel-row"><b>Rare Tech:</b> ${esc(s.sector.techRewardName || 'Unknown')}</div>
    `

    $('upgradeScrap').textContent = s.ship.scrap
    $('upgradeList').innerHTML = (s.upgradeCatalog || [])
      .map(
        (u) => `<div class="upg-row">
          <div>
            <div class="upg-name">${esc(u.label)}</div>
            <div class="upg-meta">${u.maxLevel < 10 ? `Level ${u.level}/${u.maxLevel}` : 'Consumable'} · Cost ${u.cost} scrap</div>
          </div>
          <button class="btn btn-amber" data-upg="${u.id}" ${u.canAfford ? '' : 'disabled'}>${u.cost} ⚙</button>
        </div>`,
      )
      .join('')

    $('upgradeList').querySelectorAll('button[data-upg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true
        try {
          const res = await api('/api/upgrade', 'POST', { kind: btn.dataset.upg })
          if (res.state) renderState(res.state)
        } catch {
          // error surfaced via toast
        } finally {
          btn.disabled = false
        }
      })
    })

    $('logbookList').innerHTML = (s.logbook || []).length
      ? s.logbook
          .map(
            (l) => `<div class="logbook-card">
              <h4>${esc(l.title)}</h4>
              <p>${esc(l.entry)}</p>
              <div class="lesson">Lesson: ${esc(l.lesson)}</div>
            </div>`,
          )
          .join('')
      : `<div class="muted">Complete Column 1 to record your first Tinker-authored Captain's Log debrief.</div>`

    const tel = s.telemetry || {}
    $('telemetryMeta').textContent = tel.offline ? 'offline mock' : `${tel.fast?.calls || 0} fast · ${tel.architect?.calls || 0} arch`
    $('telemetryList').innerHTML = (tel.events || [])
      .slice(0, 12)
      .map((ev) => {
        const desc = ev.officer ? `${ev.officer}: ${ev.value || ev.note || ev.order || ''}` : ev.title || ev.summary || ev.command || ev.to || ev.sidedWith || ''
        return `<div class="tel-item"><span class="tel-type">${esc(ev.type)}</span>${esc(desc)}</div>`
      })
      .join('')
  }

  /** Interactive Constellation Star Chart Modal renderer. */
  function openStarChart() {
    if (!state?.starChart) return
    const reachable = state.starChart.reachableNodeIds || []
    if (!selectedChartNodeId || !state.starChart.nodes[selectedChartNodeId]) {
      selectedChartNodeId = reachable[0] || state.starChart.currentNodeId
    }
    $('starChartModal').classList.remove('hidden')
    renderStarChart(state)
  }

  function renderStarChart(s) {
    const chart = s.starChart
    if (!chart) return
    const W = 760
    const H = 320
    const nodes = chart.nodes
    const reachable = new Set(chart.reachableNodeIds || [])
    const visited = new Set(chart.visitedNodeIds || [])
    if (!selectedChartNodeId || !nodes[selectedChartNodeId]) {
      selectedChartNodeId = chart.reachableNodeIds?.[0] || chart.currentNodeId
    }

    const archColor = {
      trade_outpost: '#f59e0b',
      ion_nebula: '#a78bfa',
      derelict_hulk: '#38bdf8',
      pirate_ambush: '#ef4444',
      ancient_anomaly: '#fbbf24',
      distress_beacon: '#34d399',
      hypergate_dreadnought: '#22d3ee',
    }

    let svg = `<defs>
      <filter id="glow"><feGaussianBlur stdDeviation="3" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
    </defs>`

    // Subtle column guides
    for (let c = 0; c < 6; c++) {
      const cx = (0.08 + (c / 5) * 0.84) * W
      svg += `<line x1="${cx}" y1="24" x2="${cx}" y2="${H - 22}" stroke="rgba(56,189,248,0.08)" stroke-dasharray="3 4"/>`
      svg += `<text x="${cx}" y="16" text-anchor="middle" fill="#64748b" font-size="9" font-weight="700" font-family="monospace">${c === 5 ? 'HYPERGATE' : `COL ${c + 1}`}</text>`
    }

    // Draw constellation jump lanes
    for (const n of Object.values(nodes)) {
      const x1 = n.x * W
      const y1 = n.y * H
      for (const tid of n.edges || []) {
        const t = nodes[tid]
        if (!t) continue
        const x2 = t.x * W
        const y2 = t.y * H
        const isCurrentOut = n.id === chart.currentNodeId && reachable.has(tid)
        const isVisitedEdge = visited.has(n.id) && visited.has(tid)
        const stroke = isCurrentOut ? '#fbbf24' : isVisitedEdge ? '#34d399' : '#1e3a5f'
        const width = isCurrentOut ? 2.8 : isVisitedEdge ? 2.4 : 1.4
        const dash = isCurrentOut ? 'stroke-dasharray="7 4"' : ''
        const mx = (x1 + x2) * 0.5
        svg += `<path d="M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}" fill="none" stroke="${stroke}" stroke-width="${width}" ${dash} opacity="${isCurrentOut || isVisitedEdge ? 0.95 : 0.55}"/>`
      }
    }

    // Draw star nodes
    for (const n of Object.values(nodes)) {
      const cx = n.x * W
      const cy = n.y * H
      const isCur = n.id === chart.currentNodeId
      const isReach = reachable.has(n.id)
      const isSel = n.id === selectedChartNodeId
      const col = archColor[n.archetype] || '#22d3ee'
      const r = isCur ? 19 : n.column === 5 ? 20 : 16
      const threatStr = '▲'.repeat(Math.max(1, Math.min(3, n.threat || 1)))

      svg += `<g class="chart-node ${isReach || isCur || n.visited ? '' : 'locked'}" data-node="${n.id}">`
      if (isCur || isSel) {
        svg += `<circle cx="${cx}" cy="${cy}" r="${r + 7}" fill="none" stroke="${isSel ? '#fde047' : '#22d3ee'}" stroke-width="2" stroke-dasharray="4 3" filter="url(#glow)"/>`
      } else if (isReach) {
        svg += `<circle cx="${cx}" cy="${cy}" r="${r + 5}" fill="none" stroke="rgba(251,191,36,0.55)" stroke-width="1.5"/>`
      }
      svg += `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${isCur ? '#0f2d4a' : n.visited ? '#0c2720' : '#081426'}" stroke="${col}" stroke-width="${isSel ? 3 : 2}"/>`
      svg += `<text x="${cx}" y="${cy + 5}" text-anchor="middle" font-size="14" fill="#fff">${n.icon || '✦'}</text>`
      svg += `<text x="${cx}" y="${cy + r + 13}" text-anchor="middle" fill="${isReach || isCur ? '#f8fafc' : '#94a3b8'}" font-size="10" font-weight="700">${esc(n.name)}</text>`
      svg += `<text x="${cx}" y="${cy + r + 24}" text-anchor="middle" fill="${col}" font-size="8.5" font-family="monospace">${esc(n.factionIcon || '')} ${threatStr}</text>`
      svg += `</g>`
    }

    const svgEl = $('starChartSvg')
    svgEl.innerHTML = svg
    svgEl.querySelectorAll('.chart-node').forEach((g) => {
      g.addEventListener('click', () => {
        selectedChartNodeId = g.dataset.node
        renderStarChart(state)
      })
    })

    // Render selected node recon footer
    const sel = nodes[selectedChartNodeId] || nodes[chart.currentNodeId]
    const isReachable = reachable.has(sel.id)
    const canJumpHere = s.status === 'active' && s.ship.jumpCharge >= 100 && s.ship.fuel >= 1 && isReachable

    $('chartNodeInfo').innerHTML = `
      <div><strong>${sel.icon} ${esc(sel.name)}</strong> — <span style="color:var(--cyan)">${esc(sel.archetypeLabel)}</span> (${esc(sel.hazardLabel)})</div>
      <div class="chart-node-meta">Faction: ${esc(sel.factionHint)} · Threat ${'▲'.repeat(sel.threat || 1)} · ${sel.generated ? 'Charted' : 'Unexplored (Tinker Sector Forge on Jump)'}</div>
      <div>${esc(sel.description)}</div>
    `
    const btn = $('chartJumpBtn')
    btn.disabled = !canJumpHere
    btn.classList.toggle('ready', canJumpHere)
    if (sel.id === chart.currentNodeId) {
      btn.textContent = 'CURRENT SECTOR'
    } else if (!isReachable) {
      btn.textContent = 'NOT LINKED'
    } else if (s.ship.jumpCharge < 100) {
      btn.textContent = `JUMP DRIVE ${Math.round(s.ship.jumpCharge)}%`
    } else {
      btn.textContent = `✦ JUMP TO ${sel.name.toUpperCase()} →`
    }
  }

  function renderCommsModal(s) {
    const e = s.enemy
    if (!e || !e.alive) {
      $('commsModal').classList.add('hidden')
      return
    }
    $('commsTitle').textContent = `${e.vessel} — ${e.name} (${e.faction})`
    $('commsMeta').innerHTML = `<strong>Disposition:</strong> ${esc(e.disposition.toUpperCase())}${e.ceaseFire ? ' (Cease-Fire)' : ''} &nbsp;|&nbsp; <strong>Intel:</strong> ${esc(e.bio)}<br/><strong>Bargain / Wants:</strong> ${esc(e.wants)}`
    const box = $('commsTranscript')
    box.innerHTML = (e.hailHistory || [])
      .map((m) => {
        const us = m.from.startsWith('Captain')
        return `<div class="msg ${us ? 'us' : 'them'}"><div class="msg-who">${esc(m.from)}</div>${esc(m.text)}</div>`
      })
      .join('')
    box.scrollTop = box.scrollHeight
  }

  // --- Event Listeners ---
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.tab-btn').forEach((b) => b.classList.remove('active'))
      document.querySelectorAll('.tab-pane').forEach((p) => p.classList.remove('active'))
      btn.classList.add('active')
      $(`tab-${btn.dataset.tab}`).classList.add('active')
    })
  })

  $('viewCodeBtn').addEventListener('click', () => {
    $('viewCodeBtn').classList.add('active')
    $('viewDiffBtn').classList.remove('active')
    $('doctrineEditorWrap').classList.remove('hidden')
    $('doctrineDiff').classList.add('hidden')
  })

  $('viewDiffBtn').addEventListener('click', () => {
    $('viewDiffBtn').classList.add('active')
    $('viewCodeBtn').classList.remove('active')
    $('doctrineDiff').classList.remove('hidden')
    $('doctrineEditorWrap').classList.add('hidden')
  })

  $('doctrineEditor').addEventListener('input', () => {
    editorDirty = true
    syncDoctrineHighlight()
  })
  $('doctrineEditor').addEventListener('scroll', () => {
    const pre = $('doctrineHighlight')
    const ed = $('doctrineEditor')
    if (pre && ed) {
      pre.scrollTop = ed.scrollTop
      pre.scrollLeft = ed.scrollLeft
    }
  })

  $('evolveBtn').addEventListener('click', async () => {
    const btn = $('evolveBtn')
    $('doctrineProblems').classList.add('hidden')
    btn.disabled = true
    btn.textContent = '⟳ Holodeck...'
    try {
      const res = await api(`/api/officer/${selectedOfficer}/code`, 'POST', { evolve: true })
      editorDirty = false
      lastEditorVersion = null
      if (!res.ok && res.problems?.length) {
        $('doctrineProblems').textContent = 'Holodeck rejected draft: ' + res.problems.join(' | ')
        $('doctrineProblems').classList.remove('hidden')
      } else {
        showToast(`${selectedOfficer.toUpperCase()} doctrine evolved & verified in Holodeck`, 'ok')
      }
      if (res.state) renderState(res.state)
    } catch (err) {
      const probs = err.data?.problems
      if (probs?.length) {
        $('doctrineProblems').textContent = 'Holodeck rejected draft: ' + probs.join(' | ')
        $('doctrineProblems').classList.remove('hidden')
      }
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
      btn.textContent = '✦ Holodeck Evolve'
    }
  })

  $('applyCodeBtn').addEventListener('click', async () => {
    const btn = $('applyCodeBtn')
    $('doctrineProblems').classList.add('hidden')
    btn.disabled = true
    const prevTxt = btn.textContent
    btn.textContent = '⟳ Verifying...'
    try {
      const code = $('doctrineEditor').value
      const res = await api(`/api/officer/${selectedOfficer}/code`, 'POST', { code, note: 'Captain manual edit' })
      editorDirty = false
      lastEditorVersion = null
      showToast(`${selectedOfficer.toUpperCase()} doctrine verified & hot-swapped`, 'ok')
      if (res.state) renderState(res.state)
    } catch (err) {
      const probs = err.data?.problems || [err.message]
      $('doctrineProblems').textContent = probs.join(' | ')
      $('doctrineProblems').classList.remove('hidden')
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
      btn.textContent = prevTxt
    }
  })

  $('rollbackBtn').addEventListener('click', async () => {
    const btn = $('rollbackBtn')
    $('doctrineProblems').classList.add('hidden')
    btn.disabled = true
    try {
      const res = await api(`/api/officer/${selectedOfficer}/rollback`, 'POST', {})
      editorDirty = false
      lastEditorVersion = null
      showToast(`Rolled ${selectedOfficer.toUpperCase()} doctrine back`, 'ok')
      if (res.state) renderState(res.state)
    } catch (err) {
      $('doctrineProblems').textContent = err.message || 'Cannot roll back further.'
      $('doctrineProblems').classList.remove('hidden')
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
    }
  })

  // Captain Standing Order Form
  document.querySelectorAll('.command-bar .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('orderInput').value = chip.dataset.order
      $('orderInput').focus()
    })
  })

  $('orderForm').addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const command = $('orderInput').value.trim()
    if (!command) return
    const officerId = $('orderTarget').value || null
    const btn = $('orderSendBtn')
    btn.disabled = true
    btn.textContent = 'TRANSMITTING...'
    audio.play('comms')
    try {
      const res = await api('/api/order', 'POST', { command, officerId })
      $('orderInput').value = ''
      if (res.parsed?.targets?.[0]) {
        selectedOfficer = res.parsed.targets[0]
        editorDirty = false
        lastEditorVersion = null
      }
      showToast('Standing order transmitted to bridge officers', 'ok', 2800)
      if (res.state) renderState(res.state)
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
      btn.textContent = 'TRANSMIT ORDER'
    }
  })

  // Quick Tactical Override Buttons
  async function runTacticalBtn(btn, payload, sfxKind) {
    if (!btn) return
    btn.disabled = true
    audio.play(sfxKind)
    try {
      const res = await api('/api/tactical', 'POST', payload)
      if (res.state) renderState(res.state)
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
    }
  }
  $('scrubBtn')?.addEventListener('click', () => runTacticalBtn($('scrubBtn'), { action: 'counterJam' }, 'ewar'))
  $('decoyBtn').addEventListener('click', () => runTacticalBtn($('decoyBtn'), { action: 'deployDecoy' }, 'decoy'))
  $('hackBtn').addEventListener('click', () => runTacticalBtn($('hackBtn'), { action: 'hackEnemy', system: 'weapons' }, 'ewar'))
  $('awayBtn').addEventListener('click', () => runTacticalBtn($('awayBtn'), { action: 'launchAwayTeam' }, 'comms'))

  // Star Chart Modal Controls
  $('chartBtn').addEventListener('click', () => {
    audio.play('comms')
    openStarChart()
  })
  $('chartCloseBtn').addEventListener('click', () => $('starChartModal').classList.add('hidden'))
  $('chartJumpBtn').addEventListener('click', async () => {
    if (!selectedChartNodeId) return
    const btn = $('chartJumpBtn')
    btn.disabled = true
    btn.textContent = '⟳ FORGING SECTOR...'
    audio.play('jump')
    try {
      const res = await api('/api/jump', 'POST', { nodeId: selectedChartNodeId })
      if (res.ok) {
        $('starChartModal').classList.add('hidden')
        selectedChartNodeId = null
      }
      if (res.state) renderState(res.state)
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
    }
  })

  // Top Bar Jump Button
  $('jumpBtn').addEventListener('click', async () => {
    if (!state) return
    if (state.sectorIndex < state.sectorCount - 1) {
      audio.play('comms')
      openStarChart()
      return
    }
    const btn = $('jumpBtn')
    btn.disabled = true
    audio.play('jump')
    try {
      const res = await api('/api/jump', 'POST', {})
      if (res.state) renderState(res.state)
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
    }
  })

  // Comms Modal
  $('hailOpenBtn').addEventListener('click', () => {
    if (!state?.enemy?.alive) {
      showToast('No active vessel in comms range.', 'info', 2500)
      return
    }
    audio.play('comms')
    $('commsModal').classList.remove('hidden')
    renderCommsModal(state)
    $('hailInput').focus()
  })
  $('commsCloseBtn').addEventListener('click', () => $('commsModal').classList.add('hidden'))
  document.querySelectorAll('.comms-presets .chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      $('hailInput').value = chip.dataset.hail
      $('hailInput').focus()
    })
  })
  $('hailForm').addEventListener('submit', async (ev) => {
    ev.preventDefault()
    const message = $('hailInput').value.trim()
    if (!message) return
    const btn = $('hailSendBtn')
    btn.disabled = true
    btn.textContent = 'SENDING...'
    audio.play('comms')
    try {
      const res = await api('/api/hail', 'POST', { message })
      $('hailInput').value = ''
      if (res.state) {
        renderState(res.state)
        renderCommsModal(res.state)
      }
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
      btn.textContent = 'TRANSMIT'
    }
  })

  // Top Bar Controls + Crisis Bridge Showcase CTA + Captain Guide Banner
  const GUIDE_KEY = 'starwright:guideDismissed'
  try {
    if (localStorage.getItem(GUIDE_KEY) === '1') $('captainGuide')?.classList.add('hidden')
  } catch {}
  $('guideDismiss')?.addEventListener('click', () => {
    $('captainGuide')?.classList.add('hidden')
    try {
      localStorage.setItem(GUIDE_KEY, '1')
    } catch {}
  })

  $('showcaseBtn')?.addEventListener('click', async () => {
    const btn = $('showcaseBtn')
    btn.disabled = true
    const prevTxt = btn.textContent
    btn.textContent = '⚡ STAGING CRISIS...'
    audio.play('alert')
    try {
      editorDirty = false
      lastEditorVersion = null
      selectedChartNodeId = null
      autoOpenedChartForNode = null
      $('starChartModal').classList.add('hidden')
      $('commsModal').classList.add('hidden')
      const res = await api('/api/showcase', 'POST', {})
      showToast('Crisis Bridge Showcase live — Corsair ambush & Holodeck auto-coding engaged!', 'ok', 4200)
      if (res.state) renderState(res.state)
    } catch (err) {
      if (err.data?.state) renderState(err.data.state)
    } finally {
      btn.disabled = false
      btn.textContent = prevTxt
    }
  })

  async function togglePause() {
    const btn = $('pauseBtn')
    btn.disabled = true
    try {
      const res = await api('/api/pause', 'POST', {})
      if (res.state) renderState(res.state)
    } catch {
      // surfaced via toast
    } finally {
      btn.disabled = false
    }
  }
  $('pauseBtn').addEventListener('click', togglePause)

  document.querySelectorAll('.btn-speed').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true
      try {
        const res = await api('/api/speed', 'POST', { speed: Number(btn.dataset.speed) })
        if (res.state) renderState(res.state)
      } catch {
        // surfaced via toast
      } finally {
        btn.disabled = false
      }
    })
  })

  function syncAudioBtn() {
    $('audioBtn').textContent = audio.enabled ? '🔊' : '🔇'
    $('audioBtn').title = audio.enabled ? 'Bridge audio ON (M to mute)' : 'Bridge audio muted (M to unmute)'
  }
  syncAudioBtn()
  $('audioBtn').addEventListener('click', () => {
    const on = audio.toggle()
    syncAudioBtn()
    if (on) audio.play('comms')
  })

  const startNew = async (ev) => {
    const btn = ev?.currentTarget
    if (btn) btn.disabled = true
    try {
      editorDirty = false
      lastEditorVersion = null
      selectedChartNodeId = null
      autoOpenedChartForNode = null
      $('starChartModal').classList.add('hidden')
      const res = await api('/api/new', 'POST', {})
      if (res.state) renderState(res.state)
    } catch {
      // surfaced via toast
    } finally {
      if (btn) btn.disabled = false
    }
  }
  $('newBtn').addEventListener('click', startNew)
  $('endNewBtn').addEventListener('click', startNew)

  // Keyboard shortcuts: Space pause, 1-4 officers, J jump, H hail, C star chart, M mute, Esc close
  const OFFICER_HOTKEYS = ['kael', 'voss', 'nora', 'lyra']
  window.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const tag = (e.target?.tagName || '').toLowerCase()
    const typing = tag === 'input' || tag === 'textarea' || tag === 'select'
    if (e.key === 'Escape') {
      if (typing) {
        e.target.blur()
        return
      }
      $('starChartModal').classList.add('hidden')
      $('commsModal').classList.add('hidden')
      return
    }
    if (typing) return
    if (e.code === 'Space') {
      e.preventDefault()
      void togglePause()
    } else if (e.key >= '1' && e.key <= '4') {
      const id = OFFICER_HOTKEYS[Number(e.key) - 1]
      if (id && state) {
        selectedOfficer = id
        editorDirty = false
        lastEditorVersion = null
        renderOfficerDrawer(state)
      }
    } else if (e.key === 'j' || e.key === 'J') {
      if (!$('jumpBtn').disabled) $('jumpBtn').click()
    } else if (e.key === 'h' || e.key === 'H') {
      $('hailOpenBtn').click()
    } else if (e.key === 'c' || e.key === 'C') {
      if ($('starChartModal').classList.contains('hidden')) $('chartBtn').click()
      else $('starChartModal').classList.add('hidden')
    } else if (e.key === 'm' || e.key === 'M') {
      $('audioBtn').click()
    }
  })

  async function refreshHealth() {
    try {
      const h = await api('/api/health', 'GET', null, { silent: true })
      const badge = $('tinkerBadge')
      if (h.offline) {
        badge.classList.add('offline')
        $('tinkerText').textContent = 'OFFLINE SIM'
      } else if (h.tinker?.ok) {
        badge.classList.remove('offline')
        const lat = h.tinker.fast?.latencyMs ? `${h.tinker.fast.latencyMs}ms` : h.tinker.mode
        $('tinkerText').textContent = `TINKER LIVE · ${lat}`
      } else {
        badge.classList.add('offline')
        $('tinkerText').textContent = 'TINKER DEGRADED'
      }
    } catch {}
  }

  async function pollState() {
    try {
      const s = await api('/api/state', 'GET', null, { silent: true })
      renderState(s)
    } catch {}
  }

  refreshHealth()
  pollState()
  setInterval(pollState, 320)
  setInterval(refreshHealth, 8000)
})()
