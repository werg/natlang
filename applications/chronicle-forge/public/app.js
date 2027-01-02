// Chronicle Forge — Frontend Controller (Gambit Forge, Manual Override, DM Intel, Tinker Telemetry).
import { DungeonBoard, SoundEngine } from './board.js'

const $ = (id) => document.getElementById(id)

const sound = new SoundEngine()
let gameState = null
let selectedHeroId = 'seraphina'
let heroDetailCache = {}
let manualMode = false
let manualAction = null // { kind: 'move' | 'attack' | 'skill', name?: string }
let bannerDismissedFloor = 0
let editorDirty = false
let seenCalloutId = 0
let calloutHideTimer = null

const board = new DungeonBoard($('dungeonCanvas'), {
  sound,
  onHover: handleBoardHover,
  onClick: handleBoardClick,
})

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'content-type': 'application/json' },
    ...opts,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) throw Error(data.error || `HTTP ${res.status}`)
  return data
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

// Zero-dependency TypeScript Syntax Highlighter for Hero Gambits & DM Doctrines
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\bctx\.(?:sim|reactions|telegraphs|party|kegPreview|prismPreview|decide|skill|move|attack|guard|telegraph|placeTrap|pushHero|canUse|dist)[A-Za-z0-9_.]*\b|\bctx\.[A-Za-z0-9_]+\b)|\b(const|let|var|if|else|for|of|in|while|do|return|async|await|function|try|catch|finally|throw|new|typeof|instanceof|true|false|null|undefined|switch|case|break|continue|default|export|import|from|interface|type|as)\b|\b(Promise|Record|Array|Map|Set|string|number|boolean|void|HeroAction|EnemyAction)\b|\b(\d+(?:\.\d+)?)\b/g

function highlightTs(code) {
  const src = String(code ?? '')
  let out = ''
  let lastIndex = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > lastIndex) out += escapeHtml(src.slice(lastIndex, m.index))
    const raw = escapeHtml(m[0])
    if (m[1]) out += `<span class="tok-com">${raw}</span>`
    else if (m[2]) out += `<span class="tok-str">${raw}</span>`
    else if (m[3]) {
      const cls = m[3].startsWith('ctx.sim.')
        ? 'tok-ctx-sim'
        : m[3].startsWith('ctx.reactions.') || m[3].startsWith('ctx.telegraphs.')
          ? 'tok-ctx-rx'
          : m[3].startsWith('ctx.party.')
            ? 'tok-ctx-party'
            : 'tok-ctx-api'
      out += `<span class="${cls}">${raw}</span>`
    } else if (m[4]) out += `<span class="tok-kw">${raw}</span>`
    else if (m[5]) out += `<span class="tok-type">${raw}</span>`
    else if (m[6]) out += `<span class="tok-num">${raw}</span>`
    else out += raw
    lastIndex = TS_TOKEN_RE.lastIndex
  }
  if (lastIndex < src.length) out += escapeHtml(src.slice(lastIndex))
  return out
}

function syncCodeHighlight() {
  const ed = $('codeEditor')
  const hl = $('codeHighlight')
  if (!ed || !hl) return
  const val = ed.value || ''
  hl.innerHTML = highlightTs(val) + (val.endsWith('\n') ? ' ' : '')
  hl.scrollTop = ed.scrollTop
  hl.scrollLeft = ed.scrollLeft
}

// ============================================================================
// State Rendering
// ============================================================================

function computeManualHighlights() {
  if (!manualMode || !manualAction || !gameState || gameState.status !== 'playing') return []
  const hero = gameState.heroes.find((h) => h.id === gameState.activeActorId && h.alive)
  if (!hero) return []

  const highlights = []
  const occ = new Set([
    ...gameState.heroes.filter((u) => u.alive).map((u) => `${u.x},${u.y}`),
    ...gameState.enemies.filter((u) => u.alive).map((u) => `${u.x},${u.y}`),
  ])
  const manhattan = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y)

  if (manualAction.kind === 'move') {
    const maxR = hero.moveRange + (hero.relics.includes('obsidian_greaves') ? 1 : 0)
    for (const t of gameState.tiles) {
      if (t.kind === 'wall' || t.kind === 'pillar' || t.kind === 'keg' || t.kind === 'prism') continue
      if (occ.has(`${t.x},${t.y}`)) continue
      if (manhattan(hero, t) <= maxR) highlights.push({ x: t.x, y: t.y, kind: 'move' })
    }
  } else if (manualAction.kind === 'attack') {
    for (const e of gameState.enemies) {
      if (e.alive && manhattan(hero, e) <= hero.attackRange) highlights.push({ x: e.x, y: e.y, kind: 'target' })
    }
    for (const t of gameState.tiles) {
      if (t.kind === 'keg' && manhattan(hero, t) <= hero.attackRange) highlights.push({ x: t.x, y: t.y, kind: 'target' })
    }
  } else if (manualAction.kind === 'skill') {
    const def = gameState.skills?.[manualAction.name]
    if (!def) return []
    if (def.kind === 'enemy') {
      for (const e of gameState.enemies) {
        if (e.alive && manhattan(hero, e) <= def.range) highlights.push({ x: e.x, y: e.y, kind: 'target' })
      }
      if (manualAction.name === 'arcane_bolt' || manualAction.name === 'piercing_arrow') {
        for (const t of gameState.tiles) {
          if (t.kind === 'prism' && manhattan(hero, t) <= def.range) highlights.push({ x: t.x, y: t.y, kind: 'target' })
        }
      }
      if (manualAction.name === 'shield_bash' || manualAction.name === 'arcane_bolt' || manualAction.name === 'piercing_arrow') {
        for (const t of gameState.tiles) {
          if (t.kind === 'keg' && manhattan(hero, t) <= def.range) highlights.push({ x: t.x, y: t.y, kind: 'target' })
        }
      }
    } else if (def.kind === 'ally') {
      for (const a of gameState.heroes) {
        if (a.alive && manhattan(hero, a) <= def.range) highlights.push({ x: a.x, y: a.y, kind: 'target' })
      }
    } else if (def.kind === 'pos' || def.kind === 'pos_or_enemy' || def.kind === 'pos_or_self') {
      for (const t of gameState.tiles) {
        if (t.kind === 'wall' || t.kind === 'pillar') continue
        if (manhattan(hero, t) <= def.range) highlights.push({ x: t.x, y: t.y, kind: 'target' })
      }
    }
  }
  return highlights
}

function renderAll() {
  if (!gameState) return
  const s = gameState

  // Topbar
  $('floorSubtitle').textContent = `Floor ${s.floor}/5 · ${s.floorName} — ${s.floorSubtitle}`
  const activeUnit = [...s.heroes, ...s.enemies].find((u) => u.id === s.activeActorId)
  if (s.status === 'playing') {
    $('turnText').textContent = `Round ${s.turn} · ${activeUnit ? activeUnit.name : 'Next'}'s Turn`
  } else if (s.status === 'floor_clear') {
    $('turnText').textContent = `Floor ${s.floor} Cleared · Campfire`
  } else if (s.status === 'victory') {
    $('turnText').textContent = `🏆 VICTORY · Dungeon Conquered`
  } else {
    $('turnText').textContent = `☠ Party Fallen on Floor ${s.floor}`
  }

  $('btnAuto').classList.toggle('active', Boolean(s.autoRunning))
  $('btnAuto').textContent = s.autoRunning ? '⏸ Pause Auto' : '⚡ Auto-Run'
  $('btnOverride').classList.toggle('btn-emerald', manualMode)
  $('btnCrossroads').classList.toggle('hidden', s.status !== 'floor_clear')
  $('btnNextFloor').classList.toggle('hidden', s.status !== 'floor_clear')
  $('btnStep').disabled = s.status !== 'playing' || s.stepping
  $('btnRound').disabled = s.status !== 'playing' || s.stepping
  $('chronoBanner').classList.toggle('hidden', !s.chronoShiftTriggered)

  // Encounter Banner
  const showBanner = (s.status === 'floor_clear' && bannerDismissedFloor !== s.floor) || s.status === 'victory' || s.status === 'defeat'
  $('encounterBanner').classList.toggle('hidden', !showBanner)
  if (showBanner) {
    if (s.status === 'floor_clear') {
      $('bannerTitle').textContent = `Floor ${s.floor} Cleared: ${s.floorName}!`
      $('bannerText').textContent =
        'Your heroes rest at the campfire (+35% HP, +60% Mana). Forge new Gambits now or descend to face the Evolving Dungeon Master\'s counter-adaptation!'
      $('btnBannerDescend').classList.remove('hidden')
      $('btnBannerDescend').textContent = `⬇ Descend to Floor ${s.floor + 1} (DM Adapts)`
      $('btnBannerDismiss').textContent = '🔥 Stay at Campfire'
    } else if (s.status === 'victory') {
      $('bannerTitle').textContent = '🏆 CHRONICLE FORGED — VICTORY!'
      $('bannerText').textContent = `Your autonomous party vanquished The Chronomancer with ${s.runStats.totalCombos} elemental combos and ${s.runStats.totalKnockbacks} hazard knockbacks!`
      $('btnBannerDescend').classList.add('hidden')
      $('btnBannerDismiss').textContent = 'Inspect Final Chronicle'
    } else {
      $('bannerTitle').textContent = '☠ THE PARTY HAS FALLEN'
      $('bannerText').textContent = `The Dungeon Master prevailed on Floor ${s.floor} (${s.floorName}). Tweak your Gambits or begin a fresh expedition!`
      $('btnBannerDescend').classList.add('hidden')
      $('btnBannerDismiss').textContent = 'Dismiss'
    }
  }

  renderComboCallout()
  renderOverrideBar()
  renderBondRibbon()
  renderPartyGrid()
  renderBranchModal()
  renderLiveCodingObservatory()
  renderFloorPlaybook()
  renderDmTab()
  renderChronicleTab()
  renderTelemetryPill()

  board.setState(s, { selectedHeroId, highlights: computeManualHighlights() })
}

function renderLiveCodingObservatory() {
  const s = gameState
  if (!s) return

  // 1. Live Coding Agent Pulse Bar
  const lc = s.liveCoding || { enabled: true, totalSwaps: 0, agents: {}, stream: [] }
  const toggleBtn = $('btnToggleAutoCode')
  if (toggleBtn) {
    toggleBtn.textContent = lc.enabled ? '⚡ Auto-Code: ON' : '⏸ Auto-Code: OFF'
    toggleBtn.classList.toggle('btn-emerald', Boolean(lc.enabled))
  }
  const pillsEl = $('codingAgentPills')
  if (pillsEl) {
    const order = ['seraphina', 'orin', 'kira', 'bram', 'dm']
    const shortNames = { seraphina: 'SER', orin: 'ORI', kira: 'KIR', bram: 'BRA', dm: 'DM' }
    pillsEl.innerHTML = order
      .map((id) => {
        const a = lc.agents?.[id] || { stage: 'idle', version: 1, active: false }
        const stClass = a.active || a.stage === 'coding' || a.stage === 'verifying' ? 'coding' : a.stage === 'swapped' ? 'swapped' : ''
        return `<span class="agent-pulse-pill ${stClass}" title="${escapeHtml(a.name || id)}: ${escapeHtml(a.stage)} (v${a.version})${a.lastReason ? ' — ' + escapeHtml(a.lastReason) : ''}">
          <span class="pulse-dot"></span>
          <span>${shortNames[id]}</span>
          <span class="ver">v${a.version}</span>
        </span>`
      })
      .join('')
  }

  // 2. Simulated Physics-Search Best-Chain Readout
  const tp = s.tacticalPreview
  const simBody = $('simPreviewBody')
  const simTag = $('simScoreTag')
  if (simBody && simTag) {
    if (!tp || !tp.bestPreview) {
      simTag.textContent = 'standby'
      simBody.innerHTML = '<span class="muted">Active hero physics lookahead appears during hero turns.</span>'
    } else {
      const p = tp.bestPreview
      const act = tp.bestAction
      const actLabel =
        act?.kind === 'skill'
          ? `${act.name}${act.targetId ? ` → ${act.targetId}` : act.x !== undefined ? ` @(${act.x},${act.y})` : ''}`
          : act?.kind === 'attack'
            ? `attack → ${act.targetId}`
            : act?.kind === 'move'
              ? `move (${act.x},${act.y})`
              : act?.kind || 'guard'
      const chips = []
      if (p.totalDamage > 0) chips.push(`<span class="badge danger">⚔ ${p.totalDamage} dmg</span>`)
      if (p.kills > 0) chips.push(`<span class="badge shield">☠ ${p.kills} kill</span>`)
      if (p.healingDone > 0) chips.push(`<span class="badge status">💚 +${p.healingDone} HP</span>`)
      if (p.friendlyFireHits > 0) chips.push(`<span class="badge shield">↪ ${p.friendlyFireHits} Friendly Fire</span>`)
      if (p.kegsDetonated > 0) chips.push(`<span class="badge danger">💥 ${p.kegsDetonated} Keg Domino</span>`)
      if (p.prismDeflections > 0) chips.push(`<span class="badge status">🔷 Prism 90°</span>`)
      if (p.coordinatedFinishers > 0) chips.push(`<span class="badge shield">⚡ 2-Ply +30%</span>`)
      if (p.telegraphsCancelled > 0) chips.push(`<span class="badge status">❄ ${p.telegraphsCancelled} Cancelled</span>`)
      for (const rx of p.reactionsTriggered || []) chips.push(`<span class="badge relic">✦ ${escapeHtml(rx)}</span>`)
      chips.push(`<span class="badge">🛡 Danger ${p.selfDangerAfter}</span>`)
      const activeClusters = (tp.clusters || []).length
      const shiftCount = (tp.shiftOpportunities || []).length
      simTag.textContent = `${s.heroMeta?.[tp.heroId]?.name || tp.heroId} · score ${tp.bestScore}`
      simBody.innerHTML = `
        <div class="sim-best-line">Best 1-Ply: <code>${escapeHtml(actLabel)}</code></div>
        <div class="hero-badges" style="margin-top:4px">${chips.join('')}</div>
        <div class="meta-line" style="margin-top:4px">${activeClusters} active elemental cluster${activeClusters === 1 ? '' : 's'} · ${shiftCount} telegraph-shift vector${shiftCount === 1 ? '' : 's'}</div>
      `
    }
  }

  // 3. Live Gambit Coding Stream Feed
  const countEl = $('codingStreamCount')
  if (countEl) countEl.textContent = `${lc.totalSwaps || 0} swap${lc.totalSwaps === 1 ? '' : 's'}`
  const listEl = $('codingStreamList')
  if (listEl) {
    const items = lc.stream || []
    if (!items.length) {
      listEl.innerHTML =
        '<div class="muted">Standing by — heroes &amp; DM autonomously synthesize &amp; rehearse search Gambits when telemetry triggers fire (or click ↻ Evolve).</div>'
    } else {
      listEl.innerHTML = items
        .slice(0, 14)
        .map((ev) => {
          const heroCol = s.heroMeta?.[ev.agentId]?.color || (ev.agentId === 'dm' ? '#f43f5e' : '#38bdf8')
          const stageBadge =
            ev.stage === 'swapped'
              ? `<span class="badge status">✓ v${ev.version} (+${ev.diffAdded || 0}/-${ev.diffRemoved || 0})</span>`
              : ev.stage === 'coding'
                ? `<span class="badge shield">⚡ Coding...</span>`
                : `<span class="badge danger">✗ Rejected</span>`
          const reh = ev.rehearsalTotal ? `<span class="meta-line">Arena ${ev.rehearsalPassed}/${ev.rehearsalTotal}</span>` : ''
          return `<div class="coding-event ${escapeHtml(ev.stage)}">
            <div class="coding-event-top">
              <strong style="color:${heroCol}">${escapeHtml(ev.agentName || ev.agentId)}</strong>
              ${stageBadge}
            </div>
            <div class="coding-event-reason">[R${ev.turn}·F${ev.floor}] ${escapeHtml(ev.reason || '')}</div>
            ${reh}
          </div>`
        })
        .join('')
    }
  }
}

function renderComboCallout() {
  const s = gameState
  const c = s?.lastComboCallout
  const banner = $('comboCalloutBanner')
  if (!banner || !c || c.id <= seenCalloutId) return
  seenCalloutId = c.id
  $('comboCalloutTitle').textContent = c.title
  $('comboCalloutSub').textContent = c.subtitle || ''
  banner.classList.remove('hidden', 'domino', 'prism', 'finisher')
  banner.classList.add(c.kind || 'domino')
  clearTimeout(calloutHideTimer)
  calloutHideTimer = setTimeout(() => {
    banner.classList.add('hidden')
  }, 3400)
}

function renderBondRibbon() {
  const s = gameState
  if (!s) return
  $('comboStreakBadge').textContent = `Combo Streak ×${s.comboCounter || 0}`
  const pillsEl = $('bondPills')
  const activeSetups = (s.partySetups || []).filter((st) => !st.consumedBy)
  const activeBonds = Object.values(s.bonds || {}).filter((b) => b.count > 0)
  if (!activeBonds.length && !activeSetups.length) {
    pillsEl.innerHTML =
      '<span class="muted">Trigger cross-hero combos (2-Ply Setups, Keg Dominoes, Prism 90°, Freeze→Shatter) to awaken Bond Perks!</span>'
    return
  }
  const setupHtml = activeSetups
    .map(
      (st) => `
      <span class="setup-pill" title="Active 2-Ply Party Setup — next hero to finish grants +30% dmg + Bond XP!">
        <span>📌 <strong>${escapeHtml(st.heroName)}</strong> → ${escapeHtml(String(st.kind).toUpperCase())} @(${st.tile.x},${st.tile.y})</span>
      </span>
    `,
    )
    .join('')
  const bondHtml = activeBonds
    .sort((a, b) => b.count - a.count)
    .map(
      (b) => `
      <span class="bond-pill lv${b.level}" title="${escapeHtml(b.perk)}">
        <span>✦ <strong>${escapeHtml(b.name)}</strong></span>
        <span class="bond-lv">Lv.${b.level} (${b.count}× · +${b.bonusDamage} dmg)</span>
      </span>
    `,
    )
    .join('')
  pillsEl.innerHTML = setupHtml + bondHtml
}

function renderBranchModal() {
  const s = gameState
  if (!s) return
  const forgeEl = $('forgePreviewGrid')
  const pf = s.pendingForge
  if (!pf) {
    forgeEl.innerHTML =
      '<div class="muted" style="grid-column:1/-1">Click <strong>"✨ Forge via Tinker"</strong> to inspect your party\'s Gambits and generate a bespoke Enchanted Relic + custom Miniboss Counter-Trait for the next floor!</div>'
  } else {
    const r = pf.relic
    const m = pf.minibossTrait
    forgeEl.innerHTML = `
      <div class="forge-box relic">
        <div class="forge-box-title">✦ ${escapeHtml(r.name)} <span class="badge relic">For ${escapeHtml(s.heroMeta?.[r.targetHero]?.name || r.targetHero)}</span></div>
        <div class="meta-line">${escapeHtml(r.effectText || r.effect)}</div>
        <div class="muted" style="font-style:italic">"${escapeHtml(r.flavor)}"</div>
      </div>
      <div class="forge-box trait">
        <div class="forge-box-title">💀 Miniboss Trait: ${escapeHtml(m.name)} <span class="badge danger">${escapeHtml(m.mechanic)}</span></div>
        <div class="meta-line">+${m.bonusHp} HP · +${m.bonusArmor} Armor · +${m.bonusAttack} Atk — ${escapeHtml(m.description)}</div>
        <div class="muted">Counters: ${escapeHtml(m.counterReason)}</div>
      </div>
      <div class="muted" style="grid-column:1/-1;font-style:italic">Forge Curator: "${escapeHtml(pf.curatorNote)}"</div>
    `
  }

  $('branchChosenStatus').textContent = s.chosenBranch
    ? `✓ Selected: ${s.chosenBranch.title} — ${s.chosenBranch.rewardSummary}`
    : 'Choose a branching chamber before descending (optional).'

  const cardsEl = $('branchCardsGrid')
  const choices = s.branchChoices?.length ? s.branchChoices : s.branchArchetypes || []
  cardsEl.innerHTML = ''
  for (const ch of choices) {
    const chosen = s.chosenBranch?.id === ch.id
    const btn = document.createElement('button')
    btn.className = `branch-card${chosen ? ' chosen' : ''}`
    btn.innerHTML = `
      <div class="branch-card-head">
        <span style="color:${ch.accent || '#fde047'}">${escapeHtml(ch.icon || '✦')} ${escapeHtml(ch.title)}</span>
        <span class="badge">${chosen ? '✓ CHOSEN' : 'Select'}</span>
      </div>
      <div class="branch-card-desc">${escapeHtml(ch.tagline)}</div>
    `
    btn.onclick = () => chooseBranchPath(ch.id)
    cardsEl.appendChild(btn)
  }
}

function renderOverrideBar() {
  const bar = $('overrideBar')
  const hero = gameState.heroes.find((h) => h.id === gameState.activeActorId && h.alive)
  if (!manualMode || gameState.status !== 'playing' || !hero) {
    bar.classList.add('hidden')
    return
  }
  bar.classList.remove('hidden')
  $('overrideLabel').textContent = `Manual Command: ${hero.name} (${hero.hp}/${hero.maxHp} HP · ${hero.mana} Mana)`

  const btns = []
  btns.push({ label: '👣 Move', action: { kind: 'move' } })
  btns.push({ label: '⚔ Attack', action: { kind: 'attack' } })

  for (const [name, def] of Object.entries(gameState.skills || {})) {
    if (def.hero !== hero.id) continue
    if (def.unlockable && !(hero.unlockedSkills || []).includes(name)) continue
    const cd = hero.cooldowns?.[name] || 0
    const disabled = cd > 0 || hero.mana < def.mana
    const suffix = cd > 0 ? ` (cd ${cd})` : ` (${def.mana}m)`
    const star = (hero.upgradedSkills || []).includes(name) ? '★ ' : ''
    btns.push({
      label: `✦ ${star}${def.label}${suffix}`,
      action: { kind: 'skill', name },
      immediate: def.kind === 'self',
      disabled,
    })
  }
  btns.push({ label: '📦 Chest', action: { kind: 'open_chest' }, immediate: true })
  btns.push({ label: '💧 Shrine', action: { kind: 'use_shrine' }, immediate: true })
  btns.push({ label: '🛡 Guard', action: { kind: 'guard' }, immediate: true })

  const container = $('overrideButtons')
  container.innerHTML = ''
  for (const b of btns) {
    const el = document.createElement('button')
    el.className = 'btn btn-small'
    const isSel =
      manualAction && manualAction.kind === b.action.kind && (manualAction.name || null) === (b.action.name || null)
    if (isSel) el.classList.add('selected')
    el.disabled = Boolean(b.disabled)
    el.textContent = b.label
    el.onclick = async () => {
      if (b.immediate) {
        await submitManualOverride(hero.id, b.action)
      } else {
        manualAction = b.action
        renderAll()
      }
    }
    container.appendChild(el)
  }
}

function renderPartyGrid() {
  const grid = $('partyGrid')
  grid.innerHTML = ''
  for (const h of gameState.heroes) {
    const gInfo = gameState.gambits?.[h.id] || { version: 1 }
    const hpPct = Math.round((h.hp / Math.max(1, h.maxHp)) * 100)
    const manaPct = Math.round((h.mana / Math.max(1, h.maxMana)) * 100)
    const card = document.createElement('div')
    card.className = `hero-card${selectedHeroId === h.id ? ' selected' : ''}${gameState.activeActorId === h.id ? ' active-turn' : ''}${!h.alive ? ' dead' : ''}`
    card.onclick = () => selectHero(h.id)

    const badges = []
    if (h.statuses?.shield) badges.push(`<span class="badge shield">🛡 ${h.statuses.shield}</span>`)
    if (h.statuses?.taunt) badges.push(`<span class="badge shield">Taunt</span>`)
    if (h.statuses?.smoke) badges.push(`<span class="badge status">Smoke</span>`)
    if (h.statuses?.burn) badges.push(`<span class="badge danger">Burn</span>`)
    if (h.statuses?.acid) badges.push(`<span class="badge danger">Acid</span>`)
    for (const r of h.relics || []) {
      const def = gameState.relicDefs?.find((x) => x.id === r)
      badges.push(`<span class="badge relic">✦ ${escapeHtml(def ? def.name : r)}</span>`)
    }
    for (const sk of h.unlockedSkills || []) {
      const sDef = gameState.skills?.[sk]
      badges.push(`<span class="badge status">📖 ${escapeHtml(sDef ? sDef.label : sk)}</span>`)
    }
    for (const sk of h.upgradedSkills || []) {
      const sDef = gameState.skills?.[sk]
      badges.push(`<span class="badge shield">★ ${escapeHtml(sDef ? sDef.label : sk)}+</span>`)
    }

    card.innerHTML = `
      <div class="hero-card-top">
        <span class="hero-name" style="color:${h.color}">${escapeHtml(h.name)}</span>
        <span class="hero-ver">v${gInfo.version}</span>
      </div>
      <div class="bar-row">
        <span>HP</span>
        <div class="bar-track"><div class="bar-fill hp${hpPct < 38 ? ' low' : ''}" style="width:${hpPct}%"></div></div>
        <span>${h.hp}/${h.maxHp}</span>
      </div>
      <div class="bar-row">
        <span>MP</span>
        <div class="bar-track"><div class="bar-fill mana" style="width:${manaPct}%"></div></div>
        <span>${h.mana}/${h.maxMana}</span>
      </div>
      <div class="hero-badges">${badges.join('')}</div>
      <div class="hero-last" title="${escapeHtml(h.lastActionSummary)}">${escapeHtml(h.lastActionSummary)}</div>
    `
    grid.appendChild(card)
  }
}

function renderFloorPlaybook() {
  const kb = gameState?.knowledge || gameState?.liveCoding?.knowledge
  const metaEl = $('playbookMeta')
  const partyEl = $('playbookPartyList')
  const dmEl = $('playbookDmList')
  if (!metaEl || !partyEl || !dmEl) return
  const entries = kb?.entries || []
  if (!entries.length) {
    metaEl.textContent = '0 lessons'
    partyEl.innerHTML = '<div class="muted">Verified hero tactics &amp; combo lessons appear here across floors.</div>'
    dmEl.innerHTML = '<div class="muted">Dungeon Master counter-doctrines appear here as it adapts.</div>'
    return
  }
  metaEl.textContent = `${kb.verifiedCount || 0} verified · ${kb.count || entries.length} total`
  const dmEntries = entries.filter((e) => e.author === 'dm' || e.category === 'dm_counter')
  const partyEntries = entries.filter((e) => e.author !== 'dm' && e.category !== 'dm_counter')

  const renderList = (list, emptyMsg) =>
    list.length
      ? list
          .slice(0, 6)
          .map((e) => {
            const heroCol = gameState?.heroMeta?.[e.author]?.color || (e.author === 'dm' ? '#f43f5e' : '#38bdf8')
            const authorLabel = e.author === 'dm' ? 'Dungeon Master' : gameState?.heroMeta?.[e.author]?.name || e.author
            return `<div class="playbook-entry ${e.outcome === 'rejected' ? 'pitfall' : ''}" style="border-left-color:${heroCol}">
              <div class="playbook-entry-top">
                <strong style="color:${heroCol}">${escapeHtml(authorLabel)}</strong>
                <span class="meta-line">×${e.observations || 1}</span>
              </div>
              <div class="playbook-rule">${escapeHtml(e.rule)}</div>
              ${e.evidence ? `<div class="meta-line">${escapeHtml(e.evidence)}</div>` : ''}
            </div>`
          })
          .join('')
      : `<div class="muted">${emptyMsg}</div>`

  partyEl.innerHTML = renderList(partyEntries, 'No party lessons recorded yet — step combat or click Watch Auto-Dungeon Showcase.')
  dmEl.innerHTML = renderList(dmEntries, 'No DM counter-adaptations yet — descend a floor or trigger combos.')
}

function renderDiff(container, diffLines) {
  if (!diffLines || !diffLines.length) {
    container.innerHTML = '<div class="diff-line same">No revisions yet — starter Gambit active.</div>'
    return
  }
  const changed = diffLines.filter((d) => d.kind !== 'same')
  if (!changed.length) {
    container.innerHTML = '<div class="diff-line same">Identical to prior revision.</div>'
    return
  }
  container.innerHTML = diffLines
    .slice(0, 90)
    .map((d) => {
      const prefix = d.kind === 'add' ? '+ ' : d.kind === 'del' ? '- ' : '  '
      return `<div class="diff-line ${d.kind}"><span class="diff-prefix">${prefix}</span>${highlightTs(d.line)}</div>`
    })
    .join('')
}

function renderHeroInspector() {
  const detail = heroDetailCache[selectedHeroId]
  if (!detail) return
  const { hero, meta, gambit } = detail

  $('inspectHeroName').textContent = `${meta.name} · ${meta.title}`
  $('inspectHeroMeta').textContent = `Gambit v${gambit.version} · ${gambit.author} · ${gambit.note}`
  $('codeVersionTag').textContent = `v${gambit.version}`

  if (!editorDirty) {
    $('codeEditor').value = gambit.code
    syncCodeHighlight()
  }

  // Rehearsal badges
  const badgesEl = $('rehearsalBadges')
  const results = Array.isArray(gambit.rehearsal) ? gambit.rehearsal : gambit.rehearsal?.results || []
  if (!results.length) {
    badgesEl.innerHTML = '<span class="rehearsal-badge">✓ 5/5 Baseline Training Dummies Ready</span>'
  } else {
    badgesEl.innerHTML = results
      .map(
        (r) =>
          `<span class="rehearsal-badge${r.ok ? '' : ' fail'}" title="${escapeHtml(r.problem || 'Passed')}">${r.ok ? '✓' : '✗'} ${escapeHtml(r.label)}</span>`,
      )
      .join('')
  }

  // Live Tinker Decision probabilities
  const dec = hero?.lastDecision
  const decBody = $('decisionBody')
  if (!dec) {
    decBody.innerHTML = '<div class="muted">No `ctx.decide()` branch triggered yet for this hero. Step combat to see live Tinker logprobs.</div>'
  } else {
    const probMap = {}
    if (Array.isArray(dec.probabilities)) {
      for (const entry of dec.probabilities) {
        if (entry && typeof entry.value === 'string') probMap[entry.value] = Number(entry.probability) || 0
      }
    } else if (dec.probabilities && typeof dec.probabilities === 'object') {
      Object.assign(probMap, dec.probabilities)
    }
    const rows = (dec.options || []).map((opt) => {
      const p = typeof probMap[opt] === 'number' ? probMap[opt] : opt === dec.chosen ? 1 : 0
      const pct = Math.round(p * 100)
      const chosen = opt === dec.chosen
      return `
        <div class="prob-row">
          <div class="prob-label${chosen ? ' chosen' : ''}">${chosen ? '▸ ' : ''}${escapeHtml(opt)}</div>
          <div class="prob-track"><div class="prob-fill${chosen ? ' chosen' : ''}" style="width:${pct}%"></div></div>
          <div class="prob-pct">${pct}%</div>
        </div>
      `
    })
    decBody.innerHTML = `
      <div class="prob-question">${escapeHtml(dec.question)} <span class="muted">(Round ${dec.turn} · ${escapeHtml(dec.source)})</span></div>
      ${rows.join('')}
    `
  }

  renderDiff($('heroDiffView'), gambit.diff)
}

function renderDmTab() {
  const dm = gameState.dm
  if (!dm) return
  $('dmDoctrineTitle').textContent = `Floor ${dm.floor || gameState.floor}: ${dm.doctrineTitle || 'Chamber Guard'}`
  $('dmTaunt').textContent = `"${dm.taunt || 'Show me your gambits.'}"`
  $('dmDiagnosis').textContent = `Diagnosis: ${dm.diagnosis || 'Analyzing party.'}`
  $('dmVersionTag').textContent = `v${dm.version || 1}`
  $('dmCodeView').innerHTML = highlightTs(dm.code || '')
  renderDiff($('dmDiffView'), dm.diff)

  const list = $('enemyList')
  const living = gameState.enemies.filter((e) => e.alive)
  if (!living.length) {
    list.innerHTML = '<div class="muted">All monsters in this chamber have been vanquished!</div>'
  } else {
    list.innerHTML = living
      .map(
        (e) => `
      <div class="enemy-row${e.boss ? ' boss' : ''}">
        <div>
          <strong style="color:${e.color}">${escapeHtml(e.name)}</strong>
          <div class="meta-line">HP ${e.hp}/${e.maxHp} · Armor ${e.armor} · Range ${e.attackRange}</div>
        </div>
        <div class="meta-line" style="text-align:right">
          ${e.statuses?.frozen ? '❄ FROZEN' : e.intent ? `☠ ${e.intent.skill} (${e.intent.damage})` : 'Planning'}
        </div>
      </div>
    `,
      )
      .join('')
  }
}

function renderChronicleTab() {
  const banterEl = $('banterList')
  if (!gameState.banter?.length) {
    banterEl.innerHTML = '<div class="muted">Hero combat banter appears here on elemental combos, knockbacks, relics, and Gambit forges.</div>'
  } else {
    banterEl.innerHTML = gameState.banter
      .map((b) => {
        const meta = gameState.heroMeta?.[b.heroId]
        return `<div class="banter-item" style="border-left-color:${meta?.color || '#e5b84b'}">
          <strong style="color:${meta?.color || '#e5b84b'}">${escapeHtml(meta?.name || b.heroId)}:</strong> ${escapeHtml(b.line)}
        </div>`
      })
      .join('')
  }

  const fs = gameState.floorStats || {}
  const rs = gameState.runStats || {}
  $('floorStatsGrid').innerHTML = `
    <div class="stat-box"><div class="stat-val">${fs.hazardKnockbacks || 0} <span class="muted">(run ${rs.totalKnockbacks || 0})</span></div><div class="stat-lbl">Lava / Pillar / Ice Push</div></div>
    <div class="stat-box"><div class="stat-val">${(fs.chainElectroshocks || 0) + (fs.ragingInfernos || 0) + (fs.iceSkids || 0) + (fs.brittleCrystals || 0)}</div><div class="stat-lbl">Terrain Reactions (⚡🔥❄💎)</div></div>
    <div class="stat-box"><div class="stat-val">${fs.bondCombos || 0} <span class="muted">(×${gameState.comboCounter || 0})</span></div><div class="stat-lbl">Party Synergy Bonds</div></div>
    <div class="stat-box"><div class="stat-val">${rs.totalDamage || 0} / ${rs.totalHealing || 0}</div><div class="stat-lbl">Run Damage / Healing</div></div>
  `

  $('combatLogList').innerHTML = (gameState.log || [])
    .slice(0, 32)
    .map((entry) => `<div class="log-item ${entry.kind}">[R${entry.turn}] ${escapeHtml(entry.text)}</div>`)
    .join('')
}

function renderTelemetryPill() {
  const t = gameState.telemetry
  const fast = t?.fast
  const arch = t?.architect
  const live = t?.mode === 'tinker'
  $('tinkerDot').classList.toggle('live', live)
  if (!live) {
    $('tinkerStatus').textContent = 'Offline Mode'
    return
  }
  const calls = (fast?.calls || 0) + (arch?.calls || 0)
  const avg = fast?.avgMs || arch?.avgMs || 0
  $('tinkerStatus').textContent = calls > 0 ? `Tinker Live · ${calls} calls (${avg}ms)` : 'Tinker API Ready'
}

// ============================================================================
// Interactions
// ============================================================================

async function refreshState() {
  gameState = await api('/api/state')
  renderAll()
  await refreshHeroDetail(selectedHeroId)
}

async function refreshHeroDetail(heroId) {
  const detail = await api(`/api/hero/${heroId}`)
  heroDetailCache[heroId] = detail
  if (heroId === selectedHeroId) renderHeroInspector()
}

async function selectHero(heroId) {
  selectedHeroId = heroId
  editorDirty = false
  $('codeErrors').classList.add('hidden')
  renderAll()
  await refreshHeroDetail(heroId)
}

function handleBoardHover(t) {
  const tip = $('tileTooltip')
  if (!t || !gameState) {
    tip.classList.add('hidden')
    return
  }
  const tile = gameState.tiles[t.y * 11 + t.x]
  const unit = [...gameState.heroes, ...gameState.enemies].find((u) => u.alive && u.x === t.x && u.y === t.y)
  const lines = [`<strong>(${t.x}, ${t.y}) · ${escapeHtml((tile?.kind || 'floor').toUpperCase())}</strong>`]
  if (tile?.kind === 'lava') lines.push('🔥 Lava Hazard: 16 dmg + Burn when knocked in!')
  if (tile?.kind === 'acid') lines.push('☣ Acid Pool: 12 dmg + Armor Shred! + Frost → Brittle Crystal (+50% crit)!')
  if (tile?.kind === 'water') lines.push('💧 Water Pool: + Arcane/Lightning → Chain Electroshock across all connected wet tiles! + Frost → Ice!')
  if (tile?.kind === 'oil') lines.push('🛢 Oil Slick: + Fire/Lava → Raging Inferno igniting the entire connected oil slick!')
  if (tile?.kind === 'ice') lines.push('🧊 Frictionless Ice: + Knockback → Skid all the way until wall/pillar/unit for 2× impact!')
  if (tile?.kind === 'keg') {
    const kp = (gameState.tacticalPreview?.kegPreviews || []).find((k) => k.x === t.x && k.y === t.y)
    lines.push(`💥 Alchemical Keg: Push or strike to detonate a 3×3 oil+fire blast & push adjacent units 1 tile outward (${kp ? kp.enemiesInBlast.length : 0} foe(s) in blast)!`)
  }
  if (tile?.kind === 'prism') {
    const pp = (gameState.tacticalPreview?.prismPreviews || []).find((p) => p.prism.x === t.x && p.prism.y === t.y)
    lines.push(`🔷 Arcane Reflector Prism: Shoot Arcane Bolt or Piercing Arrow to split 90° around pillars (${pp ? pp.enemiesHit.length : 0} foe(s) in 90° ray)!`)
  }
  if (tile?.kind === 'temporal_snare') lines.push('⏳ DM Temporal Snare Rune: Deals 12 dmg, roots heroes 2 turns, and drains 8 Mana! Monsters pass freely.')
  if (tile?.kind === 'time_rift') lines.push('⏳ Time Rift (Phase II): 10 temporal dmg & -8 Mana to heroes; empowers Chronomancer!')
  if (tile?.kind === 'pillar') lines.push(`🪨 Stone Pillar (HP ${tile.hp}): Knockback deals +10 collision dmg (2× on Ice Skid)!`)
  if (tile?.kind === 'shrine') lines.push(`💧 Healing Shrine (${tile.charges} charges left)`)
  if (tile?.kind === 'chest') lines.push(tile.opened ? '📦 Opened Chest' : '📦 Treasure Chest — grants a passive Relic!')
  if (unit) {
    lines.push(`<hr style="border:none;border-top:1px solid #2a3a48;margin:4px 0">`)
    lines.push(`<strong style="color:${unit.color}">${escapeHtml(unit.name)}</strong> — HP ${unit.hp}/${unit.maxHp}, Armor ${unit.armor}`)
    if (unit.trait) lines.push(`💀 Trait [${escapeHtml(unit.trait.name)}]: ${escapeHtml(unit.trait.description)}`)
    if (unit.intent) lines.push(`☠ Telegraph: ${escapeHtml(unit.intent.skill)} (${unit.intent.damage} dmg)`)
  }
  tip.innerHTML = lines.join('<br>')
  tip.style.left = `${Math.min(t.clientX + 14, 580)}px`
  tip.style.top = `${Math.max(8, t.clientY - 12)}px`
  tip.classList.remove('hidden')
}

async function handleBoardClick(t) {
  if (!gameState) return
  if (manualMode && manualAction && gameState.status === 'playing') {
    const activeHero = gameState.heroes.find((h) => h.id === gameState.activeActorId && h.alive)
    if (activeHero) {
      const clickedEnemy = gameState.enemies.find((e) => e.alive && e.x === t.x && e.y === t.y)
      const clickedAlly = gameState.heroes.find((h) => h.alive && h.x === t.x && h.y === t.y)
      const clickedTile = gameState.tiles[t.y * 11 + t.x]
      let payload = null
      if (manualAction.kind === 'move') payload = { kind: 'move', x: t.x, y: t.y }
      else if (manualAction.kind === 'attack' && (clickedEnemy || clickedTile?.kind === 'keg')) {
        payload = clickedEnemy ? { kind: 'attack', targetId: clickedEnemy.id } : { kind: 'attack', x: t.x, y: t.y }
      } else if (manualAction.kind === 'skill') {
        const def = gameState.skills?.[manualAction.name]
        if (def?.kind === 'enemy' && (clickedTile?.kind === 'keg' || clickedTile?.kind === 'prism')) {
          payload = { kind: 'skill', name: manualAction.name, x: t.x, y: t.y }
        } else if (def?.kind === 'enemy' && clickedEnemy) payload = { kind: 'skill', name: manualAction.name, targetId: clickedEnemy.id }
        else if (def?.kind === 'ally' && clickedAlly) payload = { kind: 'skill', name: manualAction.name, targetId: clickedAlly.id }
        else payload = { kind: 'skill', name: manualAction.name, x: t.x, y: t.y, ...(clickedEnemy ? { targetId: clickedEnemy.id } : {}) }
      }
      if (payload) {
        await submitManualOverride(activeHero.id, payload)
        return
      }
    }
  }
  const clickedHero = gameState.heroes.find((h) => h.alive && h.x === t.x && h.y === t.y)
  if (clickedHero) await selectHero(clickedHero.id)
}

async function submitManualOverride(heroId, action) {
  try {
    const res = await api('/api/override', { method: 'POST', body: JSON.stringify({ heroId, action }) })
    manualAction = null
    gameState = res.state
    renderAll()
    await refreshHeroDetail(selectedHeroId)
  } catch (err) {
    showOrderFeedback(err.message, true)
  }
}

function showOrderFeedback(msg, isErr = false) {
  const el = $('orderFeedback')
  el.textContent = msg
  el.classList.toggle('error', isErr)
  el.classList.remove('hidden')
}

// Button bindings
$('btnStep').onclick = async () => {
  const res = await api('/api/step', { method: 'POST', body: JSON.stringify({ count: 1 }) })
  if (res.state) {
    gameState = res.state
    renderAll()
    await refreshHeroDetail(selectedHeroId)
  }
}

$('btnRound').onclick = async () => {
  const res = await api('/api/step', { method: 'POST', body: JSON.stringify({ round: true }) })
  if (res.state) {
    gameState = res.state
    renderAll()
    await refreshHeroDetail(selectedHeroId)
  }
}

$('btnAuto').onclick = async () => {
  const next = !gameState?.autoRunning
  const delayMs = Number($('speedSelect').value || 750)
  const res = await api('/api/auto', { method: 'POST', body: JSON.stringify({ running: next, delayMs }) })
  gameState = res.state
  renderAll()
}

$('speedSelect').onchange = async () => {
  if (!gameState?.autoRunning) return
  const delayMs = Number($('speedSelect').value || 750)
  const res = await api('/api/auto', { method: 'POST', body: JSON.stringify({ running: true, delayMs }) })
  gameState = res.state
  renderAll()
}

$('btnOverride').onclick = () => {
  manualMode = !manualMode
  manualAction = manualMode ? { kind: 'move' } : null
  renderAll()
}

async function openBranchModal() {
  $('branchModal').classList.remove('hidden')
  renderBranchModal()
  if (gameState && !gameState.pendingForge && gameState.floor < 5) {
    await runEncounterForge()
  }
}

function closeBranchModal() {
  $('branchModal').classList.add('hidden')
}

async function runEncounterForge() {
  const btn = $('btnRunEncounterForge')
  btn.disabled = true
  btn.textContent = '✨ Forging via Tinker...'
  try {
    const res = await api('/api/relic/forge', { method: 'POST', body: '{}' })
    if (res.state) {
      gameState = res.state
      renderAll()
    }
  } catch (err) {
    showOrderFeedback(`Encounter Forge error: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = '✨ Forge via Tinker'
  }
}

async function chooseBranchPath(branchId) {
  const heroId = $('branchHeroSelect').value
  try {
    const res = await api('/api/branch/choose', {
      method: 'POST',
      body: JSON.stringify({ branchId, heroId }),
    })
    gameState = res.state
    renderAll()
    await refreshHeroDetail(selectedHeroId)
    showOrderFeedback(`🗺 Chamber chosen: ${res.rewardSummary}`, false)
  } catch (err) {
    showOrderFeedback(`Branch selection failed: ${err.message}`, true)
  }
}

async function doNextFloor() {
  $('btnNextFloor').disabled = true
  $('btnBannerDescend').disabled = true
  $('btnBranchDescend').disabled = true
  $('btnBannerDescend').textContent = '👁 Dungeon Master Adapting via Tinker...'
  $('btnBranchDescend').textContent = '👁 Dungeon Master Adapting via Tinker...'
  try {
    const res = await api('/api/next-floor', { method: 'POST', body: JSON.stringify({ adapt: true }) })
    bannerDismissedFloor = 0
    closeBranchModal()
    gameState = res.state
    renderAll()
    await refreshHeroDetail(selectedHeroId)
    // Open DM Intel tab briefly so the player sees the DM's new counter-doctrine & taunt!
    switchTab('dm')
  } catch (err) {
    showOrderFeedback(`Descend failed: ${err.message}`, true)
  } finally {
    $('btnNextFloor').disabled = false
    $('btnBannerDescend').disabled = false
    $('btnBranchDescend').disabled = false
    $('btnBranchDescend').textContent = '⬇ Descend to Next Floor (DM Adapts)'
  }
}

$('btnCrossroads').onclick = openBranchModal
$('btnBannerCrossroads').onclick = openBranchModal
$('btnCloseBranchModal').onclick = closeBranchModal
$('btnBranchStay').onclick = closeBranchModal
$('btnRunEncounterForge').onclick = runEncounterForge
$('btnBranchDescend').onclick = doNextFloor
$('btnNextFloor').onclick = doNextFloor
$('btnBannerDescend').onclick = doNextFloor
$('btnBannerDismiss').onclick = () => {
  if (gameState) bannerDismissedFloor = gameState.floor
  $('encounterBanner').classList.add('hidden')
}

$('btnNew').onclick = async () => {
  bannerDismissedFloor = 0
  editorDirty = false
  const res = await api('/api/new', { method: 'POST', body: JSON.stringify({ floor: 1 }) })
  gameState = res.state
  renderAll()
  await refreshHeroDetail(selectedHeroId)
}

// Audio default ON + auto-unlock on first user gesture
$('btnMute').textContent = sound.muted ? '🔇' : '🔊'
const unlockAudioOnce = () => {
  sound.unlockOnGesture()
  window.removeEventListener('pointerdown', unlockAudioOnce)
  window.removeEventListener('keydown', unlockAudioOnce)
}
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true })
window.addEventListener('keydown', unlockAudioOnce, { passive: true })

$('btnMute').onclick = () => {
  const muted = sound.toggleMute()
  $('btnMute').textContent = muted ? '🔇' : '🔊'
}

// 1-Click Auto-Dungeon Showcase CTA
$('btnShowcase')?.addEventListener('click', async () => {
  const btn = $('btnShowcase')
  btn.disabled = true
  const prev = btn.textContent
  btn.textContent = '⚡ Launching Showcase...'
  try {
    sound.unlockOnGesture()
    const res = await api('/api/showcase', { method: 'POST', body: '{}' })
    if (res.state) {
      gameState = res.state
      editorDirty = false
      renderAll()
      await refreshHeroDetail(selectedHeroId)
      switchTab('gambit')
      showOrderFeedback('⚡ Auto-Dungeon Showcase live! Seraphina rewrote her Gambit & party auto-battle engaged.', false)
    }
  } catch (err) {
    showOrderFeedback(`Showcase error: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = prev
  }
})

// Global Keyboard Shortcuts (Space Step/Pause Auto, R Full Round, A Auto-Run, M Manual Override, 1-4 Select Hero, Esc Cancel/Close)
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (!$('branchModal').classList.contains('hidden')) {
      closeBranchModal()
      ev.preventDefault()
      return
    }
    if (!$('encounterBanner').classList.contains('hidden')) {
      if (gameState) bannerDismissedFloor = gameState.floor
      $('encounterBanner').classList.add('hidden')
      ev.preventDefault()
      return
    }
    if (manualMode) {
      manualMode = false
      manualAction = null
      renderAll()
      ev.preventDefault()
    }
    return
  }

  const tag = (document.activeElement?.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return
  if (!$('branchModal').classList.contains('hidden')) return

  if (ev.code === 'Space' || ev.key === ' ') {
    ev.preventDefault()
    if (gameState?.autoRunning) {
      $('btnAuto')?.click()
    } else {
      $('btnStep')?.click()
    }
  } else if (ev.key === 'r' || ev.key === 'R') {
    ev.preventDefault()
    $('btnRound')?.click()
  } else if (ev.key === 'a' || ev.key === 'A') {
    ev.preventDefault()
    $('btnAuto')?.click()
  } else if (ev.key === 'm' || ev.key === 'M') {
    ev.preventDefault()
    $('btnOverride')?.click()
  } else if (['1', '2', '3', '4'].includes(ev.key)) {
    const heroIds = ['seraphina', 'orin', 'kira', 'bram']
    const id = heroIds[Number(ev.key) - 1]
    if (id) {
      ev.preventDefault()
      selectHero(id)
    }
  }
})

// Campfire Tactical Order
async function submitOrder() {
  const order = $('orderInput').value.trim()
  if (!order) return
  const heroId = $('orderHeroSelect').value
  $('btnForgeOrder').disabled = true
  $('btnForgeOrder').textContent = '⚒ Forging & Rehearsing...'
  showOrderFeedback('Tinker Architect is rewriting TypeScript Gambits and running Training Arena rehearsals...', false)
  try {
    const res = await api('/api/order', { method: 'POST', body: JSON.stringify({ heroId, order }) })
    gameState = res.state
    const first = res.results?.[0]
    if (first?.heroId) selectedHeroId = first.heroId
    editorDirty = false
    renderAll()
    await refreshHeroDetail(selectedHeroId)
    switchTab('gambit')
    if (res.anyOk) {
      const okNames = res.results.filter((r) => r.ok).map((r) => `${gameState.heroMeta[r.heroId].name} (v${r.revision.version})`).join(', ')
      showOrderFeedback(`✓ Forged & verified in Training Arena: ${okNames}!`, false)
      $('orderInput').value = ''
    } else {
      showOrderFeedback(`✗ Draft rejected by Training Arena: ${first?.problems?.[0] || 'Check Gambit Forge tab'}`, true)
    }
  } catch (err) {
    showOrderFeedback(`Order failed: ${err.message}`, true)
  } finally {
    $('btnForgeOrder').disabled = false
    $('btnForgeOrder').textContent = '⚒ Forge Gambit'
  }
}

$('btnForgeOrder').onclick = submitOrder
$('orderInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitOrder()
})

for (const chip of document.querySelectorAll('.chip')) {
  chip.onclick = () => {
    $('orderHeroSelect').value = chip.dataset.hero || 'auto'
    $('orderInput').value = chip.dataset.order || ''
    submitOrder()
  }
}

// Code editor Save & Rollback (with live synced TS syntax highlight overlay)
$('codeEditor').addEventListener('input', () => {
  editorDirty = true
  syncCodeHighlight()
})
$('codeEditor').addEventListener('scroll', () => {
  const ed = $('codeEditor')
  const hl = $('codeHighlight')
  if (hl) {
    hl.scrollTop = ed.scrollTop
    hl.scrollLeft = ed.scrollLeft
  }
})

$('btnSaveCode').onclick = async () => {
  const code = $('codeEditor').value
  $('btnSaveCode').disabled = true
  $('codeErrors').classList.add('hidden')
  try {
    const res = await api(`/api/hero/${selectedHeroId}/code`, {
      method: 'POST',
      body: JSON.stringify({ code, note: 'Manual Gambit Forge edit' }),
    })
    heroDetailCache[selectedHeroId] = res.hero
    if (!res.ok) {
      $('codeErrors').innerHTML = `<strong>Training Arena Rejected Draft:</strong><br>${(res.problems || []).map(escapeHtml).join('<br>')}`
      $('codeErrors').classList.remove('hidden')
      renderHeroInspector()
    } else {
      editorDirty = false
      gameState = res.state
      renderAll()
      renderHeroInspector()
      showOrderFeedback(`✓ ${gameState.heroMeta[selectedHeroId].name}'s Gambit hot-swapped to v${res.revision.version}!`, false)
    }
  } catch (err) {
    $('codeErrors').textContent = err.message
    $('codeErrors').classList.remove('hidden')
  } finally {
    $('btnSaveCode').disabled = false
  }
}

$('btnRollback').onclick = async () => {
  const res = await api(`/api/hero/${selectedHeroId}/rollback`, { method: 'POST', body: '{}' })
  if (!res.ok) {
    showOrderFeedback(res.error || 'No earlier revision to roll back to.', true)
    return
  }
  editorDirty = false
  heroDetailCache[selectedHeroId] = res.hero
  gameState = res.state
  renderAll()
  renderHeroInspector()
  showOrderFeedback(`↶ Rolled back ${gameState.heroMeta[selectedHeroId].name} to v${res.revision.version}.`, false)
}

// Tabs
function switchTab(name) {
  for (const b of document.querySelectorAll('.tab')) b.classList.toggle('active', b.dataset.tab === name)
  for (const p of document.querySelectorAll('.tab-panel')) p.classList.toggle('active', p.id === `tab-${name}`)
}
for (const b of document.querySelectorAll('.tab')) {
  b.onclick = () => switchTab(b.dataset.tab)
}

// Live Coding Observatory Controls
$('btnToggleAutoCode').onclick = async () => {
  const res = await api('/api/coding-stream/toggle', { method: 'POST', body: '{}' })
  if (gameState && res.liveCoding) {
    gameState.liveCoding = res.liveCoding
    renderLiveCodingObservatory()
  }
}

$('btnTriggerLiveCode').onclick = async () => {
  const btn = $('btnTriggerLiveCode')
  btn.disabled = true
  btn.textContent = '⚡ Coding...'
  try {
    const res = await api('/api/coding-stream/trigger', {
      method: 'POST',
      body: JSON.stringify({
        agentId: selectedHeroId,
        reason: `Optimize ${gameState?.heroMeta?.[selectedHeroId]?.name || selectedHeroId}'s Gambit with ctx.sim.previewAction(), ctx.reactions.clusters(), and ctx.telegraphs.shiftOpportunities()`,
        triggerKind: 'manual',
        force: true,
      }),
    })
    if (res.state) {
      gameState = res.state
      editorDirty = false
      renderAll()
      await refreshHeroDetail(selectedHeroId)
    }
  } catch (err) {
    showOrderFeedback(`Live evolve failed: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = '↻ Evolve'
  }
}

// SSE Live Coding & Floor Playbook Stream
let codingSse = null
function connectCodingSse() {
  if (typeof EventSource === 'undefined') return
  try {
    codingSse?.close()
    codingSse = new EventSource('/api/coding-stream?sse=1')
    const handle = (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (!gameState) return
        if (data.agents) gameState.liveCoding = { enabled: data.enabled, totalSyntheses: data.totalSyntheses, totalSwaps: data.totalSwaps, agents: data.agents, stream: data.stream }
        if (data.knowledge) gameState.knowledge = data.knowledge
        renderLiveCodingObservatory()
        renderFloorPlaybook()
      } catch {
        // ignore malformed chunk
      }
    }
    codingSse.addEventListener('snapshot', handle)
    codingSse.addEventListener('coding', handle)
  } catch {
    // degrade cleanly to polling
  }
}

// Polling loop when Auto-Run is active, banter arrives, or autonomous coding is active
setInterval(async () => {
  if (!gameState) return
  const anyCoding = Object.values(gameState.liveCoding?.agents || {}).some((a) => a.active)
  if (gameState.autoRunning || gameState.busyOrder || anyCoding) {
    try {
      gameState = await api('/api/state')
      renderAll()
      await refreshHeroDetail(selectedHeroId)
    } catch {
      // ignore transient poll error
    }
  }
}, 550)

// Boot
refreshState()
  .then(() => connectCodingSse())
  .catch((err) => console.error('Boot error:', err))
