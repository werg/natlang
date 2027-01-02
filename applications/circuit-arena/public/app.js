// Circuit Arena Frontend Controller:
// Polls /api/state, drives 60fps ArenaRenderer, manages Squad Decks, Live Coach Bar,
// Loadout Bay (4 programmatic mech modules), Generative Arena Forge, Live Kill Heatmap,
// Code Forge Inspector Drawer (+/- diffs, sparring tests, live edits & rollback),
// and the Between-Round Co-Evolution Modal showing Blue diffs + Crimson Captain Taunts.
import { ArenaRenderer, SoundEngine } from '/arena.js'

const $ = (id) => document.getElementById(id)

const sound = new SoundEngine()
const renderer = new ArenaRenderer($('arena-canvas'), {
  sound,
  onSelectBot: (botId) => openInspector(botId),
})

let latestState = null
let lastFxSeq = 0
let inspectedBotId = null
let codingDrawerOpen = false
let lastCodingSeq = -1
let modalShownForRound = 0
let modalDismissedForRound = 0
let roundEndDelayTimer = null
let pollInFlight = false
let lastArenaListSig = ''

// ---------------------------------------------------------------------------
// API Helpers
// ---------------------------------------------------------------------------

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok && !data.problems) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  return data
}

const BOT_HOTKEY_ORDER = [
  'blue-vanguard',
  'blue-striker',
  'blue-tactician',
  'red-vanguard',
  'red-striker',
  'red-tactician',
]

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Crisp single-pass TypeScript syntax highlighter for Bot Code Forge & +/- Diff Viewer
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\[\s\S]|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|\b(ctx\.(?:geom|squad|intel)(?:\.[A-Za-z_]\w*)*)\b|\b(ctx\.[A-Za-z_]\w*)\b|\b(const|let|var|if|else|for|of|in|while|return|await|async|function|new|null|undefined|true|false|break|continue|switch|case|default|type|interface|as|typeof|Math)\b|\b(\d+(?:\.\d+)?)\b|\b([A-Za-z_]\w*)(?=\s*\()/g

function highlightTs(source) {
  const src = String(source ?? '')
  let out = ''
  let last = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > last) out += escapeHtml(src.slice(last, m.index))
    const text = escapeHtml(m[0])
    if (m[1]) out += `<span class="ts-comment">${text}</span>`
    else if (m[2]) out += `<span class="ts-str">${text}</span>`
    else if (m[3]) out += `<span class="ts-api-geom">${text}</span>`
    else if (m[4]) out += `<span class="ts-api-ctx">${text}</span>`
    else if (m[5]) out += `<span class="ts-kw">${text}</span>`
    else if (m[6]) out += `<span class="ts-num">${text}</span>`
    else if (m[7]) out += `<span class="ts-fn">${text}</span>`
    else out += text
    last = m.index + m[0].length
  }
  if (last < src.length) out += escapeHtml(src.slice(last))
  return out
}

function syncCodeHighlight() {
  const editor = $('insp-editor')
  const codeEl = $('insp-code-highlight')
  const preEl = $('insp-code-pre')
  if (!editor || !codeEl || !preEl) return
  const val = editor.value || ''
  codeEl.innerHTML = highlightTs(val) + (val.endsWith('\n') ? '\n ' : '\n')
  preEl.scrollTop = editor.scrollTop
  preEl.scrollLeft = editor.scrollLeft
}

function renderDiffHtml(diff) {
  if (!Array.isArray(diff) || !diff.length) {
    return '<div class="evo-placeholder">Initial seed doctrine — no changes yet.</div>'
  }
  return diff
    .map((d) => {
      const sign = d.kind === 'add' ? '+' : d.kind === 'del' ? '-' : ' '
      return `<div class="diff-line ${d.kind}"><span class="diff-sign">${sign}</span><span class="diff-code">${highlightTs(d.line)}</span></div>`
    })
    .join('')
}

function renderRehearsalHtml(rehearsal) {
  if (!Array.isArray(rehearsal) || !rehearsal.length) {
    return '<div class="evo-placeholder">Seed doctrine verified at startup. Evolve or deploy code to view live sparring test receipts.</div>'
  }
  return rehearsal
    .map(
      (r) => `
      <div class="rehearsal-row ${r.ok ? 'ok' : 'fail'}">
        <div>
          <strong>${escapeHtml(r.label)}</strong>
          ${r.problem ? `<div style="color:#fda4af;font-size:11px;margin-top:2px;">${escapeHtml(r.problem)}</div>` : ''}
        </div>
        <span class="status-tag ${r.ok ? 'decide' : 'emp'}">${r.ok ? 'PASS ✓' : 'FAIL ✕'}</span>
      </div>`,
    )
    .join('')
}

// ---------------------------------------------------------------------------
// Polling & 60fps Render Loop
// ---------------------------------------------------------------------------

async function pollState() {
  if (pollInFlight) return
  pollInFlight = true
  try {
    const snap = await api(`/api/state?sinceFx=${lastFxSeq}`)
    latestState = snap
    if (snap.fxSeq > lastFxSeq) lastFxSeq = snap.fxSeq
    renderer.ingestSnapshot(snap)
    renderHud(snap)
  } catch {
    // Retry next interval
  } finally {
    pollInFlight = false
  }
}

let lastFrame = performance.now()
function frameLoop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000)
  lastFrame = now
  renderer.render(dt)
  requestAnimationFrame(frameLoop)
}
requestAnimationFrame(frameLoop)

// ---------------------------------------------------------------------------
// HUD Rendering
// ---------------------------------------------------------------------------

function renderBotCard(b, modulesMap) {
  const hpPct = Math.max(0, Math.min(100, Math.round((b.hp / b.maxHp) * 100)))
  const forging = b.forgeStatus?.status === 'forging' || Boolean(b.liveLoop?.active)
  const mod = b.module && modulesMap?.[b.module] ? modulesMap[b.module] : null
  const pills = []
  if (b.liveLoop?.active) pills.push(`<span class="status-tag forging">⟨/⟩ ${escapeHtml((b.liveLoop.stage || 'coding').toUpperCase())}...</span>`)
  else if (b.forgeStatus?.status === 'forging') pills.push('<span class="status-tag forging">⚡ FORGING CODE...</span>')
  if (mod) {
    const mcd = b.moduleCd === 0 ? 'RDY' : `${Math.ceil(b.moduleCd / 20)}s`
    pills.push(`<span class="status-tag mod">${mod.icon} ${escapeHtml(mod.short)} ${mcd}</span>`)
  }
  if (b.cloaked > 0) pills.push('<span class="status-tag cloak">CLOAKED</span>')
  if (b.reflecting > 0) pills.push('<span class="status-tag reflect">REFLECT</span>')
  if (b.shielded > 0) pills.push('<span class="status-tag shield">SHIELD</span>')
  if (b.overcharged > 0) pills.push('<span class="status-tag over">+40% OVER</span>')
  if (b.empSlowed > 0) pills.push('<span class="status-tag emp">EMP SLOW</span>')
  if (b.stats?.leadShots > 0) pills.push(`<span class="status-tag mod">◎ LEAD ${b.stats.leadShots}</span>`)
  if (b.stats?.bankShotHits > 0) pills.push(`<span class="status-tag bank">★ BANK ${b.stats.bankShotHits}</span>`)
  if (b.stats?.crossfireHits > 0) pills.push(`<span class="status-tag xfire">⚡ XFIRE ${b.stats.crossfireHits}</span>`)
  if (b.lastDecide) pills.push(`<span class="status-tag decide">⚡ ${escapeHtml(b.lastDecide.value)}</span>`)

  const cdLabel =
    b.role === 'vanguard'
      ? `Shield ${b.abilityCd === 0 ? 'RDY' : Math.ceil(b.abilityCd / 20) + 's'}`
      : b.role === 'striker'
        ? `Blink ${b.abilityCd === 0 ? 'RDY' : Math.ceil(b.abilityCd / 20) + 's'}`
        : `Heal ${b.abilityCd === 0 ? 'RDY' : Math.ceil(b.abilityCd / 20) + 's'} · EMP ${b.secondaryCd === 0 ? 'RDY' : Math.ceil(b.secondaryCd / 20) + 's'}`

  const hotkeyIdx = BOT_HOTKEY_ORDER.indexOf(b.id)
  const hotkeyBadge = hotkeyIdx >= 0 ? `<span class="bot-hotkey" title="Press ${hotkeyIdx + 1} to inspect">${hotkeyIdx + 1}</span>` : ''

  return `
    <div class="bot-card ${b.team} ${b.alive ? '' : 'dead'} ${forging ? 'forging' : ''}" data-bot-id="${b.id}">
      <div class="bot-card-top">
        <div style="display:flex;align-items:center;gap:5px;">
          ${hotkeyBadge}
          <span class="bot-name">${escapeHtml(b.name)}</span>
          <span class="bot-role">${b.role}</span>
        </div>
        <span class="bot-ver">v${b.version}</span>
      </div>
      <div class="hp-row">
        <div class="hp-track"><div class="hp-fill ${b.team}" style="width:${hpPct}%"></div></div>
        <span class="hp-val">${Math.round(b.hp)}/${b.maxHp}</span>
      </div>
      <div class="bot-intent">${escapeHtml(b.alive ? b.intentText : 'ELIMINATED')}</div>
      <div class="bot-meta-row">
        <span>${cdLabel}</span>
        <span>DMG ${b.stats.damageDealt} · K ${b.stats.kills}</span>
      </div>
      ${pills.length ? `<div class="bot-pills">${pills.join('')}</div>` : ''}
    </div>`
}

function renderHud(snap) {
  const sb = Math.round(snap.score.blue)
  const sr = Math.round(snap.score.red)
  $('score-blue').textContent = sb
  $('score-red').textContent = sr
  $('bar-blue').style.width = `${Math.min(100, (sb / snap.score.goal) * 100)}%`
  $('bar-red').style.width = `${Math.min(100, (sr / snap.score.goal) * 100)}%`
  $('round-label').textContent = `ROUND ${snap.round} · TIER ${snap.tier}`
  $('tier-name').textContent = `${snap.arena.name} · ${snap.tierName}`
  $('arena-badge').textContent = `${snap.arena.custom ? '✦ ' : ''}${snap.arena.name.toUpperCase()}`

  // Storm banner
  const banner = $('beacon-banner')
  if (snap.hazards?.stormActive) {
    banner.classList.remove('hidden')
    banner.textContent = `⚠ OVERTIME STORM · RADIUS ${snap.hazards.stormRadius}u`
  } else {
    banner.classList.add('hidden')
  }

  const secsLeft = Math.max(0, Math.ceil((snap.maxTicks - snap.tick) / snap.arena.tickHz))
  const mm = String(Math.floor(secsLeft / 60)).padStart(2, '0')
  const ss = String(secsLeft % 60).padStart(2, '0')
  $('clock-label').textContent = `${mm}:${ss}`

  // Sync arena dropdown options when custom arenas are forged
  if (Array.isArray(snap.arenas)) {
    const sig = snap.arenas.map((a) => a.id).join('|')
    if (sig !== lastArenaListSig) {
      lastArenaListSig = sig
      $('arena-select').innerHTML = snap.arenas
        .map((a) => `<option value="${escapeHtml(a.id)}">${escapeHtml(a.name)}</option>`)
        .join('')
    }
    $('arena-select').value = snap.arena.id
  }

  $('tier-select').value = String(snap.tier)
  $('btn-mode').textContent = snap.mode === 'spectate' ? 'AI vs AI Spectate' : 'Commander'
  $('btn-mode').classList.toggle('active', snap.mode === 'spectate')
  const showcaseActive = snap.mode === 'spectate' && snap.liveCoding?.enabled !== false
  const showcaseBtn = $('btn-showcase')
  if (showcaseBtn && !showcaseBtn.dataset.busy) {
    showcaseBtn.classList.toggle('active', showcaseActive)
    showcaseBtn.textContent = showcaseActive ? '⚡ AI vs AI Live Co-Evolution · LIVE' : '⚡ AI vs AI Live Co-Evolution'
  }
  const drawerShowcaseBtn = $('btn-drawer-showcase')
  if (drawerShowcaseBtn) {
    drawerShowcaseBtn.classList.toggle('active', showcaseActive)
    drawerShowcaseBtn.textContent = showcaseActive ? '⚡ Showcase: LIVE' : '⚡ AI vs AI Showcase'
  }
  $('btn-pause').textContent = snap.phase === 'paused' ? 'Resume' : 'Pause'
  document.querySelectorAll('.speed-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.speed) === snap.speed)
  })

  // Tinker pill
  const t = snap.tinker || {}
  const totalCalls = (t.fast?.calls || 0) + (t.architect?.calls || 0)
  const avgMs = t.fast?.avgMs || t.architect?.avgMs || 0
  const pill = $('tinker-pill')
  pill.classList.toggle('offline', Boolean(t.offline))
  $('tinker-pill-text').textContent = t.offline
    ? 'Offline Sim'
    : totalCalls > 0
      ? `Tinker · ${totalCalls} (${avgMs}ms)`
      : 'Tinker Ready'

  if (snap.announcer?.length) {
    $('announcer-line').textContent = snap.announcer[0].line
  }

  // Squad Decks
  $('blue-deck').innerHTML = snap.bots.filter((b) => b.team === 'blue').map((b) => renderBotCard(b, snap.modules)).join('')
  $('red-deck').innerHTML = snap.bots.filter((b) => b.team === 'red').map((b) => renderBotCard(b, snap.modules)).join('')
  if (inspectedBotId) {
    renderInspectorIntelFromSnapshot(snap, inspectedBotId)
  }

  // Live Bot Coding Stream Badge
  const lc = snap.liveCoding || {}
  const loopList = Object.values(lc.loops || {})
  const activeCoding = loopList.filter((l) => l.active).length
  const totalSwaps = loopList.reduce((s, l) => s + (l.acceptedSyntheses || 0), 0)
  const codingBtn = $('btn-coding-stream')
  if (codingBtn) {
    codingBtn.classList.toggle('busy', activeCoding > 0)
    $('coding-stream-badge').textContent =
      activeCoding > 0
        ? `⟨/⟩ Coding (${activeCoding}) · ${totalSwaps}`
        : `⟨/⟩ Live Code · ${lc.seq || totalSwaps}`
  }
  if (codingDrawerOpen && (lc.seq !== lastCodingSeq || activeCoding > 0)) {
    lastCodingSeq = lc.seq ?? 0
    refreshCodingStream()
  }

  // Cortex Feed
  const events = t.recentEvents || []
  $('cortex-stats').textContent = `${totalCalls} calls · ${(t.pending || []).length} active · ${lc.seq || 0} code events`
  $('cortex-feed').innerHTML = events.length
    ? events
        .slice(0, 10)
        .map((ev) => {
          let msg = ''
          if (ev.type === 'tactic') {
            const p = Array.isArray(ev.probabilities)
              ? ev.probabilities.find((x) => x.value === ev.choice)
              : null
            msg = `<strong>${escapeHtml(ev.botName)}</strong> decide → <code>${escapeHtml(ev.choice)}</code>${p ? ` (${Math.round(p.probability * 100)}%)` : ''} · ${ev.ms}ms`
          } else if (ev.type === 'coach') {
            msg = `<strong>COACH</strong> "${escapeHtml(ev.callout)}" · ${ev.ms}ms`
          } else if (ev.type === 'forge') {
            msg = `<strong>FORGE ${escapeHtml(ev.botName)}</strong> ${ev.ok ? '✓' : '✕'} ${escapeHtml(ev.summary)} · ${ev.ms}ms`
          } else if (ev.type === 'rival') {
            msg = `<strong>RIVAL AI ${escapeHtml(ev.botId)}</strong> ${ev.ok ? '✓' : '✕'} ${escapeHtml(ev.counterSummary)} · ${ev.ms}ms`
          } else if (ev.type === 'arena_forge') {
            msg = `<strong>ARENA FORGE</strong> ${ev.ok ? '✓' : '✕'} ${escapeHtml(ev.arenaName)} · ${ev.ms}ms`
          } else if (ev.type === 'live_code_start') {
            msg = `<strong>⟨/⟩ LIVE CODE ${escapeHtml(ev.agentId)}</strong> synthesizing · ${escapeHtml(ev.reason)}`
          } else if (ev.type === 'live_code_swap') {
            msg = `<strong>⟨/⟩ HOT-SWAP ${escapeHtml(ev.agentId)}</strong> ✓ v${ev.version} · ${escapeHtml(ev.note)}`
          } else if (ev.type === 'live_code_reject') {
            msg = `<strong>⟨/⟩ REJECTED ${escapeHtml(ev.agentId)}</strong> ✕ ${escapeHtml(ev.problems?.[0] || ev.reason)}`
          } else {
            msg = `${escapeHtml(ev.type)}: ${escapeHtml(ev.line || '')}`
          }
          const clickBot = ev.botId || ev.agentId || ''
          const clickAttr = clickBot && BOT_HOTKEY_ORDER.includes(clickBot) ? `data-cortex-bot="${escapeHtml(clickBot)}" title="Click to inspect ${escapeHtml(clickBot)}"` : ''
          return `<div class="cortex-item ${ev.type} ${clickAttr ? 'clickable' : ''}" ${clickAttr}>${msg}</div>`
        })
        .join('')
    : '<div class="evo-placeholder">Waiting for live Tinker tactical calls...</div>'

  // Between-Round Co-Evolution Modal (let 0.35x final-kill slow-mo play briefly first!)
  if (snap.phase === 'ended') {
    if (modalShownForRound !== snap.round && modalDismissedForRound !== snap.round) {
      modalShownForRound = snap.round
      const waitMs = renderer.finalKillCam ? 1550 : 250
      clearTimeout(roundEndDelayTimer)
      roundEndDelayTimer = setTimeout(() => {
        if (latestState?.phase === 'ended' && modalDismissedForRound !== latestState.round) {
          sound.play('win')
          $('round-modal').classList.remove('hidden')
          renderRoundModal(latestState)
        }
      }, waitMs)
    }
    if (!$('round-modal').classList.contains('hidden')) {
      renderRoundModal(snap)
    }
  } else if (!$('round-modal').classList.contains('hidden')) {
    $('round-modal').classList.add('hidden')
  }
}

function renderRoundModal(snap) {
  const winEl = $('modal-winner')
  winEl.className = `modal-winner ${snap.winner === 'blue' ? 'blue' : snap.winner === 'red' ? 'red' : ''}`
  winEl.textContent =
    snap.winner === 'blue'
      ? `ROUND ${snap.round} · BLUE SQUAD VICTORY!`
      : snap.winner === 'red'
        ? `ROUND ${snap.round} · CRIMSON SQUAD VICTORY`
        : `ROUND ${snap.round} · DRAW`
  $('modal-reason').textContent = `${snap.arena.name} · ${snap.endReason} — Final Score ${Math.round(snap.score.blue)} : ${Math.round(snap.score.red)}`

  $('modal-telemetry').innerHTML = snap.bots
    .map((b) => {
      const modMeta = b.module && snap.modules?.[b.module] ? `${snap.modules[b.module].icon} ${snap.modules[b.module].short}` : 'No Mod'
      const extra =
        b.stats.bankShotHits > 0
          ? `BANK: ${b.stats.bankShotHits} · XF: ${b.stats.crossfireHits || 0}`
          : b.stats.crossfireHits > 0
            ? `XFIRE: ${b.stats.crossfireHits}`
            : b.stats.shotsReflected > 0
              ? `REFL: ${b.stats.shotsReflected}`
              : b.stats.cloakCrits > 0
                ? `CRIT: ${b.stats.cloakCrits}`
                : b.stats.turretDamage > 0
                  ? `TURRET: ${b.stats.turretDamage}`
                  : b.stats.mineHits > 0
                    ? `MINES: ${b.stats.mineHits}`
                    : b.role === 'tactician'
                      ? `HEAL: ${b.stats.healingDone}`
                      : `MODS: ${b.stats.moduleUses}`
      return `
      <div class="telem-card ${b.team}">
        <div class="telem-name">${escapeHtml(b.name)} (v${b.version})</div>
        <div>${modMeta}</div>
        <div>DMG: ${b.stats.damageDealt} · K/D: ${b.stats.kills}/${b.stats.deaths}</div>
        <div>${extra}</div>
      </div>`
    })
    .join('')

  const nextTierBtn = $('modal-next-tier')
  if (snap.winner === 'blue' && snap.tier < 5) {
    nextTierBtn.classList.remove('hidden')
    nextTierBtn.textContent = `Advance to Tier ${snap.tier + 1} →`
  } else {
    nextTierBtn.classList.add('hidden')
  }

  const modalPb = $('modal-playbook')
  if (modalPb && snap.knowledge) {
    modalPb.innerHTML = `<div class="modal-pb-head"><span>CROSS-ROUND TACTICAL PLAYBOOK</span><span>${snap.knowledge.count || 0} lessons</span></div><div class="modal-pb-list">${renderPlaybookHtml(snap.knowledge, 4)}</div>`
  }

  const evo = snap.evolution || {}
  const blueList = evo.blue || []
  if (blueList.length) {
    $('modal-blue-evo').innerHTML = blueList
      .map(
        (item) => `
        <div style="margin-bottom:8px;">
          <div><strong style="color:#22d3ee">${escapeHtml(item.botName)} → v${item.version}</strong> · ${escapeHtml(item.summary)}</div>
          <div class="diff-view" style="margin-top:4px;max-height:140px;">${renderDiffHtml(item.diff)}</div>
        </div>`,
      )
      .join('')
  }

  const riv = evo.rival
  const badge = $('modal-rival-badge')
  const tauntEl = $('modal-rival-taunt')
  if (!riv || riv.status === 'evolving') {
    badge.textContent = 'Analyzing Telemetry...'
    tauntEl.classList.add('hidden')
    $('modal-rival-evo').innerHTML = '<div class="evo-placeholder">Crimson Rival Captain is inspecting your loadouts and forging a counter-script...</div>'
  } else if (riv.status === 'error') {
    badge.textContent = 'Error'
    tauntEl.classList.add('hidden')
    $('modal-rival-evo').innerHTML = `<div class="problems-box">${escapeHtml(riv.error)}</div>`
  } else {
    badge.textContent = riv.ok ? `v${riv.version} Verified ✓` : 'Draft Rejected'
    if (riv.taunt) {
      tauntEl.classList.remove('hidden')
      tauntEl.textContent = `CRIMSON CAPTAIN: "${riv.taunt}"`
    } else {
      tauntEl.classList.add('hidden')
    }
    $('modal-rival-evo').innerHTML = `
      <div><strong style="color:#fb3769">${escapeHtml(riv.botName)}</strong> · ${escapeHtml(riv.counterSummary)}</div>
      <div style="color:#94a3b8;font-size:11px;">Diagnosis: ${escapeHtml(riv.diagnosis)}</div>
      <div class="diff-view" style="max-height:155px;">${renderDiffHtml(riv.diff)}</div>`
  }
}

// ---------------------------------------------------------------------------
// Loadout Bay Modal
// ---------------------------------------------------------------------------

function openLoadoutBay() {
  renderLoadoutBay()
  $('loadout-modal').classList.remove('hidden')
}

function renderLoadoutBay() {
  if (!latestState) return
  const mods = Object.values(latestState.modules || {})
  const blueBots = latestState.bots.filter((b) => b.team === 'blue')
  $('loadout-grid').innerHTML = blueBots
    .map(
      (bot) => `
      <div class="loadout-bot-col">
        <div class="loadout-bot-head">
          <strong>${escapeHtml(bot.name)}</strong>
          <span class="bot-role">${bot.role}</span>
        </div>
        ${mods
          .map(
            (m) => `
          <button class="mod-option ${bot.module === m.id ? 'equipped' : ''}" data-loadout-bot="${bot.id}" data-loadout-mod="${m.id}">
            <div class="mod-opt-top">
              <span>${m.icon} ${escapeHtml(m.name)}</span>
              <span style="font-size:10px;color:${bot.module === m.id ? '#22d3ee' : '#94a3b8'}">${bot.module === m.id ? 'EQUIPPED' : Math.round(m.cd / 20) + 's CD'}</span>
            </div>
            <div class="mod-opt-code">${escapeHtml(m.helper)}</div>
            <div class="mod-opt-desc">${escapeHtml(m.summary)}</div>
          </button>`,
          )
          .join('')}
      </div>`,
    )
    .join('')
}

// ---------------------------------------------------------------------------
// Live Bot Coding Stream Observatory Drawer
// ---------------------------------------------------------------------------

async function openCodingDrawer() {
  codingDrawerOpen = true
  $('coding-backdrop').classList.remove('hidden')
  $('coding-drawer').classList.remove('hidden')
  await refreshCodingStream()
}

function closeCodingDrawer() {
  codingDrawerOpen = false
  $('coding-backdrop').classList.add('hidden')
  $('coding-drawer').classList.add('hidden')
}

function renderPlaybookHtml(knowledge, limit = 5) {
  const entries = knowledge?.entries || []
  if (!entries.length) {
    return '<div class="evo-placeholder">Cross-round lessons from combat swaps and round outcomes will accumulate here.</div>'
  }
  return entries
    .slice(0, limit)
    .map(
      (k) => `<div class="pb-item ${k.outcome === 'rejected' ? 'pitfall' : 'verified'}">
        <div class="pb-top">
          <span class="pb-cat">${escapeHtml(k.category)}</span>
          <span class="pb-author">${escapeHtml((k.authors || []).slice(0, 2).join(', ') || 'Squad')}</span>
          ${k.observations > 1 ? `<span class="pb-cnt">×${k.observations}</span>` : ''}
        </div>
        <div class="pb-rule">${escapeHtml(k.rule)}</div>
        ${k.evidence ? `<div class="pb-ev">${escapeHtml(k.evidence)}</div>` : ''}
      </div>`,
    )
    .join('')
}

function renderCodingStreamData(data) {
  if (!data) return
  lastCodingSeq = data.seq ?? lastCodingSeq
  const toggleBtn = $('btn-toggle-autocode')
  if (toggleBtn && typeof data.autoLiveCoding === 'boolean') {
    toggleBtn.textContent = data.autoLiveCoding ? 'Auto-Code: ON' : 'Auto-Code: OFF'
    toggleBtn.className = `mini-btn ${data.autoLiveCoding ? 'green' : 'red'}`
  }

  const loops = Object.values(data.loops || {})
  const swaps = loops.reduce((s, l) => s + (l.acceptedSyntheses || 0), 0)
  if ($('coding-stream-total')) {
    $('coding-stream-total').textContent = `${data.stream?.length || 0} events · ${swaps} auto-swaps`
  }

  const pbEl = $('coding-playbook')
  if (pbEl && data.knowledge) {
    pbEl.innerHTML = renderPlaybookHtml(data.knowledge, 6)
  }

  const botNameMap = new Map((latestState?.bots || []).map((b) => [b.id, b.name]))
  if ($('coding-loops-grid')) {
    $('coding-loops-grid').innerHTML = loops
      .map((l) => {
        const team = l.agentId.startsWith('red-') ? 'red' : 'blue'
        const name = botNameMap.get(l.agentId) || l.agentId
        return `
        <div class="loop-chip ${team} ${l.active ? 'active' : ''}" data-loop-bot="${l.agentId}" title="Click to open Code Forge Inspector">
          <div class="loop-chip-top">
            <span>${escapeHtml(name)}</span>
            <span class="loop-chip-stage ${l.stage}">${escapeHtml(l.stage.toUpperCase())}</span>
          </div>
          <div class="loop-chip-meta">
            <span>v${l.version}</span>
            <span>✓${l.acceptedSyntheses} / ✕${l.rejectedSyntheses}</span>
          </div>
        </div>`
      })
      .join('')
  }

  const items = data.stream || []
  if ($('coding-stream-list')) {
    $('coding-stream-list').innerHTML = items.length
      ? items
          .map((item) => {
            const passed = (item.rehearsal || []).filter((r) => r.ok).length
            const total = (item.rehearsal || []).length
            const verdict =
              item.stage === 'swapped'
                ? `<span class="status-tag decide">SWAPPED v${item.version} · ${total ? `${passed}/${total} PASS ✓` : 'VERIFIED ✓'}</span>`
                : item.stage === 'rejected'
                  ? '<span class="status-tag emp">REJECTED ✕</span>'
                  : '<span class="status-tag forging">SYNTHESIZING...</span>'
            const hasDiff = Array.isArray(item.diff) && item.diff.some((d) => d.kind !== 'same')
            const diffChangedCount = hasDiff ? item.diff.filter((d) => d.kind !== 'same').length : 0
            return `
            <div class="stream-card ${item.team} ${item.stage}" data-stream-bot="${escapeHtml(item.botId)}" title="Click to inspect ${escapeHtml(item.botName)} in Bot Code Forge">
              <div class="stream-card-head">
                <div style="display:flex;align-items:center;gap:6px;">
                  <strong>${escapeHtml(item.botName)}</strong>
                  <span class="stream-trigger ${escapeHtml(item.trigger || 'autonomous')}">${escapeHtml(String(item.trigger || 'auto').replace(/_/g, ' '))}</span>
                </div>
                <div style="display:flex;align-items:center;gap:6px;">
                  ${verdict}
                  ${item.ms ? `<span class="cortex-meta">${item.ms}ms</span>` : ''}
                </div>
              </div>
              <div class="stream-reason">${escapeHtml(item.reason || item.summary)}</div>
              ${item.voiceLine ? `<div style="color:#94a3b8;font-size:10.5px;font-style:italic;">"${escapeHtml(item.voiceLine)}"</div>` : ''}
              ${item.problems?.length ? `<div class="problems-box" style="padding:5px 7px;font-size:10.5px;">${escapeHtml(item.problems[0])}</div>` : ''}
              <div class="stream-card-actions">
                <span class="stream-inspect-hint">Click card to inspect live code</span>
                <div style="display:flex;gap:5px;">
                  ${hasDiff ? `<button class="mini-btn" data-inspect-bot="${escapeHtml(item.botId)}" data-inspect-tab="diff">± Diff (${diffChangedCount})</button>` : ''}
                  <button class="mini-btn ${item.team === 'red' ? 'red' : 'blue'}" data-inspect-bot="${escapeHtml(item.botId)}" data-inspect-tab="code">Inspect Code →</button>
                </div>
              </div>
              ${
                hasDiff
                  ? `<details class="stream-diff-details">
                      <summary>Preview +/- TypeScript Diff (${diffChangedCount} changed lines)</summary>
                      <div class="diff-view">${renderDiffHtml(item.diff)}</div>
                    </details>`
                  : ''
              }
            </div>`
          })
          .join('')
      : '<div class="evo-placeholder">No syntheses yet — bots will automatically author &amp; spar-test geometric scripts as combat telemetry flags missed shots, incoming fire, or portal ambushes!</div>'
  }
}

let codingSse = null
function connectCodingStreamSse() {
  if (typeof EventSource === 'undefined' || codingSse) return
  try {
    const es = new EventSource('/api/coding-stream?stream=1')
    codingSse = es
    es.addEventListener('snapshot', (e) => {
      try {
        const data = JSON.parse(e.data)
        if (codingDrawerOpen) renderCodingStreamData(data)
      } catch {}
    })
    es.addEventListener('code', (e) => {
      try {
        const msg = JSON.parse(e.data)
        if (msg?.snapshot && codingDrawerOpen) renderCodingStreamData(msg.snapshot)
      } catch {}
    })
    es.onerror = () => {
      es.close()
      codingSse = null
    }
  } catch {}
}

async function refreshCodingStream() {
  connectCodingStreamSse()
  try {
    const data = await api('/api/coding-stream?limit=24')
    renderCodingStreamData(data)
  } catch {
    // Ignore transient poll failure
  }
}

// ---------------------------------------------------------------------------
// Slide-Over Code Forge Inspector Drawer
// ---------------------------------------------------------------------------

function setInspectorTab(tabName) {
  document.querySelectorAll('.tab-btn').forEach((b) => b.classList.toggle('active', b.dataset.tab === tabName))
  document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === `insp-tab-${tabName}`))
}

async function openInspector(botId, initialTab = null) {
  inspectedBotId = botId
  renderer.selectedBotId = botId
  $('inspector-backdrop').classList.remove('hidden')
  $('inspector-drawer').classList.remove('hidden')
  if (initialTab) setInspectorTab(initialTab)
  await refreshInspector()
}

function closeInspector() {
  inspectedBotId = null
  renderer.selectedBotId = null
  $('inspector-backdrop').classList.add('hidden')
  $('inspector-drawer').classList.add('hidden')
}

function renderIntelCards(patterns) {
  if (!Array.isArray(patterns) || !patterns.length) {
    return '<div class="evo-placeholder" style="padding:4px 0;">Sampling rival kinematics...</div>'
  }
  return patterns
    .map((p) => {
      const aggrPct = Math.round((p.aggressiveness ?? 0.5) * 100)
      const strafeTxt = p.strafeBias > 0.14 ? 'CW →' : p.strafeBias < -0.14 ? '← CCW' : 'BAL'
      const flags = []
      if (p.usesLeadShots) flags.push('<span class="intel-tag lead">LEAD</span>')
      if (p.prefersBeacon) flags.push('<span class="intel-tag beacon">BEACON</span>')
      if (p.moduleCadence > 0) flags.push(`<span class="intel-tag mod">MOD ${p.moduleCadence}/10s</span>`)
      return `
      <div class="intel-card ${p.alive === false ? 'dead' : ''}">
        <div class="intel-card-top">
          <strong>${escapeHtml(p.name)}</strong>
          <span class="intel-arch ${escapeHtml(p.archetype || 'balanced')}">${escapeHtml(String(p.archetype || 'balanced').toUpperCase())}</span>
        </div>
        <div class="intel-bar-row">
          <span>AGG ${aggrPct}%</span>
          <div class="intel-bar"><div class="intel-bar-fill" style="width:${aggrPct}%"></div></div>
        </div>
        <div class="intel-metrics">
          <span>RNG ${Math.round(p.avgRange || 0)}u</span>
          <span>STR ${strafeTxt}</span>
        </div>
        ${flags.length ? `<div class="intel-tags">${flags.join('')}</div>` : ''}
      </div>`
    })
    .join('')
}

function renderInspectorIntelFromSnapshot(snap, botId) {
  const grid = $('insp-intel-grid')
  if (!grid || !snap?.bots) return
  const me = snap.bots.find((b) => b.id === botId)
  if (!me) return
  const rivals = snap.bots
    .filter((b) => b.team !== me.team)
    .map((b) => ({ ...(b.pattern || { botId: b.id, name: b.name, role: b.role, aggressiveness: 0.5, avgRange: 250, strafeBias: 0, archetype: 'balanced' }), alive: b.alive }))
  grid.innerHTML = renderIntelCards(rivals)
}

async function refreshInspector() {
  if (!inspectedBotId) return
  const data = await api(`/api/bot/${inspectedBotId}`)
  $('insp-name').textContent = data.profile.name
  $('insp-role').textContent = data.profile.role.toUpperCase()
  $('insp-version').textContent = `v${data.version}`
  $('insp-kit').textContent = data.profile.kit
  $('insp-team-dot').className = `team-dot ${data.profile.team}`
  $('insp-note').textContent = `${data.author} · ${data.note}`
  $('insp-editor').value = data.code
  syncCodeHighlight()
  $('insp-problems').classList.add('hidden')
  if (Array.isArray(data.live?.rivalPatterns)) {
    $('insp-intel-grid').innerHTML = renderIntelCards(data.live.rivalPatterns)
  }

  $('insp-diff-view').innerHTML = renderDiffHtml(data.diff)
  $('insp-rehearsal-view').innerHTML = renderRehearsalHtml(data.rehearsal)
  $('insp-history-view').innerHTML = (data.history || [])
    .slice()
    .reverse()
    .map(
      (h) => `
      <div class="history-row ${h.accepted ? '' : 'rejected'}">
        <div>
          <strong>v${h.version}</strong> · ${escapeHtml(h.author)} · ${escapeHtml(h.note)}
          ${!h.accepted && h.problems?.length ? `<div style="color:#fda4af;font-size:10.5px;">${escapeHtml(h.problems[0])}</div>` : ''}
        </div>
        ${
          h.accepted && h.version !== data.version
            ? `<button class="mini-btn blue rollback-btn" data-ver="${h.version}">Rollback</button>`
            : h.version === data.version
              ? '<span class="status-tag decide">ACTIVE</span>'
              : '<span class="status-tag emp">REJECTED</span>'
        }
      </div>`,
    )
    .join('')
}

// ---------------------------------------------------------------------------
// Event Wiring
// ---------------------------------------------------------------------------

document.addEventListener('click', async (e) => {
  const modBtn = e.target.closest('.mod-option')
  if (modBtn?.dataset.loadoutBot) {
    const botId = modBtn.dataset.loadoutBot
    const moduleId = modBtn.dataset.loadoutMod
    const autoForge = $('loadout-autoforge').checked
    modBtn.disabled = true
    try {
      await api('/api/loadout', { method: 'POST', body: JSON.stringify({ botId, module: moduleId, autoForge }) })
      await pollState()
      renderLoadoutBay()
      if (inspectedBotId === botId) await refreshInspector()
    } finally {
      modBtn.disabled = false
    }
    return
  }

  const arenaChip = e.target.closest('.arena-chip')
  if (arenaChip?.dataset.concept) {
    $('arena-forge-input').value = arenaChip.dataset.concept
    $('arena-forge-form').requestSubmit()
    return
  }

  const inspectBtn = e.target.closest('[data-inspect-bot]')
  if (inspectBtn?.dataset.inspectBot) {
    e.stopPropagation()
    closeCodingDrawer()
    openInspector(inspectBtn.dataset.inspectBot, inspectBtn.dataset.inspectTab || 'code')
    return
  }

  const streamCard = e.target.closest('.stream-card[data-stream-bot]')
  if (streamCard?.dataset.streamBot) {
    if (e.target.closest('details') || e.target.closest('summary')) return
    closeCodingDrawer()
    openInspector(streamCard.dataset.streamBot, 'code')
    return
  }

  const cortexItem = e.target.closest('.cortex-item[data-cortex-bot]')
  if (cortexItem?.dataset.cortexBot) {
    openInspector(cortexItem.dataset.cortexBot, 'code')
    return
  }

  const loopChip = e.target.closest('.loop-chip')
  if (loopChip?.dataset.loopBot) {
    closeCodingDrawer()
    openInspector(loopChip.dataset.loopBot)
    return
  }

  const card = e.target.closest('.bot-card')
  if (card?.dataset.botId) {
    openInspector(card.dataset.botId)
    return
  }

  const chip = e.target.closest('.chip')
  if (chip?.dataset.order) {
    $('coach-input').value = chip.dataset.order
    $('coach-form').requestSubmit()
    return
  }

  const speedBtn = e.target.closest('.speed-btn')
  if (speedBtn?.dataset.speed) {
    await api('/api/speed', { method: 'POST', body: JSON.stringify({ speed: Number(speedBtn.dataset.speed) }) })
    pollState()
    return
  }

  const tabBtn = e.target.closest('.tab-btn')
  if (tabBtn?.dataset.tab) {
    setInspectorTab(tabBtn.dataset.tab)
    return
  }

  const rb = e.target.closest('.rollback-btn')
  if (rb?.dataset.ver && inspectedBotId) {
    await api(`/api/bot/${inspectedBotId}/rollback`, { method: 'POST', body: JSON.stringify({ version: Number(rb.dataset.ver) }) })
    await refreshInspector()
    pollState()
  }
})

$('arena-select').addEventListener('change', async (e) => {
  await api('/api/arena/select', { method: 'POST', body: JSON.stringify({ arenaId: e.target.value, restart: true }) })
  lastFxSeq = 0
  modalShownForRound = 0
  modalDismissedForRound = 0
  pollState()
})

$('btn-arena-forge').addEventListener('click', () => {
  $('arena-forge-modal').classList.remove('hidden')
  $('arena-forge-input').focus()
})
$('arena-forge-close').addEventListener('click', () => $('arena-forge-modal').classList.add('hidden'))

$('arena-forge-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const concept = $('arena-forge-input').value.trim()
  if (!concept) return
  const btn = $('arena-forge-submit')
  const status = $('arena-forge-status')
  btn.disabled = true
  btn.textContent = 'Synthesizing...'
  status.textContent = 'Tinker Arena Architect is designing pillars, portals, conduits, and laser hazards...'
  try {
    const res = await api('/api/arena/forge', { method: 'POST', body: JSON.stringify({ concept }) })
    if (!res.ok) {
      status.innerHTML = `<div class="problems-box">${(res.problems || ['Validation failed']).map(escapeHtml).join('<br/>')}</div>`
    } else {
      status.innerHTML = `<strong style="color:#6ee7b7">✓ Forged "${escapeHtml(res.arena.name)}" in ${res.ms}ms!</strong> — ${escapeHtml(res.arena.description)}`
      lastFxSeq = 0
      modalShownForRound = 0
      modalDismissedForRound = 0
      await pollState()
      setTimeout(() => $('arena-forge-modal').classList.add('hidden'), 650)
    }
  } catch (err) {
    status.innerHTML = `<div class="problems-box">${escapeHtml(err.message)}</div>`
  } finally {
    btn.disabled = false
    btn.textContent = '✦ Synthesize Arena'
  }
})

$('btn-loadout-bay').addEventListener('click', openLoadoutBay)
$('btn-open-loadouts').addEventListener('click', openLoadoutBay)
$('modal-open-loadouts').addEventListener('click', openLoadoutBay)
$('loadout-close').addEventListener('click', () => $('loadout-modal').classList.add('hidden'))
$('loadout-done').addEventListener('click', () => $('loadout-modal').classList.add('hidden'))

$('tier-select').addEventListener('change', async (e) => {
  await api('/api/start', { method: 'POST', body: JSON.stringify({ tier: Number(e.target.value) }) })
  lastFxSeq = 0
  pollState()
})

async function toggleLiveShowcase() {
  const btn = $('btn-showcase')
  const isLive = latestState?.mode === 'spectate' && latestState?.liveCoding?.enabled !== false && latestState?.phase === 'running'
  btn.dataset.busy = '1'
  btn.disabled = true
  try {
    if (isLive) {
      btn.textContent = 'Switching to Commander...'
      await api('/api/mode', { method: 'POST', body: JSON.stringify({ mode: 'player' }) })
    } else {
      btn.textContent = '⚡ Launching Co-Evolution...'
      await api('/api/mode', { method: 'POST', body: JSON.stringify({ mode: 'spectate' }) })
      await api('/api/coding-stream/toggle', { method: 'POST', body: JSON.stringify({ enabled: true }) })
      if (latestState?.phase === 'paused') {
        await api('/api/pause', { method: 'POST', body: JSON.stringify({ paused: false }) })
      } else if (latestState?.phase === 'ended') {
        $('round-modal').classList.add('hidden')
        await api('/api/next-round', { method: 'POST', body: JSON.stringify({}) })
        lastFxSeq = 0
      }
      // Fire immediate live ballistic/ricochet co-evolution across both squads!
      Promise.allSettled([
        api('/api/coding-stream/trigger', {
          method: 'POST',
          body: JSON.stringify({
            botId: 'blue-tactician',
            trigger: 'missed_shots',
            reason: 'AI vs AI Live Showcase: bank-shot ricochets + ballistic lead aiming',
            directive:
              'Upgrade Oracle with ctx.geom.bankShot(target.id) ricochets (+25% dmg around cover), quadratic ctx.geom.leadPoint + ctx.fireAtPoint, and ctx.squad.focusTarget() focus fire.',
          }),
        }),
        api('/api/coding-stream/trigger', {
          method: 'POST',
          body: JSON.stringify({
            botId: 'red-striker',
            trigger: 'incoming_hits',
            reason: 'AI vs AI Live Showcase: crossfire pinch flank + dodge vectors',
            directive:
              'Upgrade Razor to read ctx.squad.crossfireAngle(target.id).flankPoint for >75° Crossfire Breaks, dodge incoming fire via ctx.geom.incomingThreats(), and lead shots with ctx.geom.leadPoint.',
          }),
        }),
      ]).then(() => {
        if (codingDrawerOpen) refreshCodingStream()
        pollState()
      })
    }
    await pollState()
    if (codingDrawerOpen) await refreshCodingStream()
  } finally {
    delete btn.dataset.busy
    btn.disabled = false
    if (latestState) renderHud(latestState)
  }
}

$('btn-showcase').addEventListener('click', toggleLiveShowcase)
$('btn-drawer-showcase').addEventListener('click', toggleLiveShowcase)

$('btn-mode').addEventListener('click', async () => {
  const next = latestState?.mode === 'spectate' ? 'player' : 'spectate'
  await api('/api/mode', { method: 'POST', body: JSON.stringify({ mode: next }) })
  pollState()
})

$('btn-pause').addEventListener('click', async () => {
  await api('/api/pause', { method: 'POST', body: '{}' })
  pollState()
})

$('btn-restart').addEventListener('click', async () => {
  await api('/api/start', { method: 'POST', body: JSON.stringify({ resetCodes: false }) })
  lastFxSeq = 0
  modalShownForRound = 0
  modalDismissedForRound = 0
  pollState()
})

$('btn-overlay').addEventListener('click', () => {
  renderer.showOverlay = !renderer.showOverlay
  $('btn-overlay').classList.toggle('active', renderer.showOverlay)
})

$('btn-heatmap').addEventListener('click', () => {
  renderer.showHeatmap = !renderer.showHeatmap
  $('btn-heatmap').classList.toggle('active', renderer.showHeatmap)
})

$('btn-coding-stream').addEventListener('click', openCodingDrawer)
$('btn-open-stream-inline').addEventListener('click', openCodingDrawer)
$('coding-close').addEventListener('click', closeCodingDrawer)
$('coding-backdrop').addEventListener('click', closeCodingDrawer)

$('btn-toggle-autocode').addEventListener('click', async () => {
  const next = !(latestState?.liveCoding?.enabled ?? true)
  await api('/api/coding-stream/toggle', { method: 'POST', body: JSON.stringify({ enabled: next }) })
  await pollState()
  await refreshCodingStream()
})

$('btn-spark-blue').addEventListener('click', async () => {
  const btn = $('btn-spark-blue')
  btn.disabled = true
  btn.textContent = 'Synthesizing...'
  try {
    await api('/api/coding-stream/trigger', {
      method: 'POST',
      body: JSON.stringify({
        botId: 'blue-striker',
        trigger: 'missed_shots',
        reason: 'Manual geometry synthesis: ballistic lead + dodge vectors',
      }),
    })
    await refreshCodingStream()
    pollState()
  } finally {
    btn.disabled = false
    btn.textContent = '⚡ Spark Blue Geom'
  }
})

$('btn-spark-red').addEventListener('click', async () => {
  const btn = $('btn-spark-red')
  btn.disabled = true
  btn.textContent = 'Synthesizing...'
  try {
    await api('/api/coding-stream/trigger', {
      method: 'POST',
      body: JSON.stringify({
        botId: 'red-tactician',
        trigger: 'incoming_hits',
        reason: 'Manual Crimson geometry counter-synthesis',
      }),
    })
    await refreshCodingStream()
    pollState()
  } finally {
    btn.disabled = false
    btn.textContent = '🧬 Spark Crimson Geom'
  }
})

$('btn-audio').textContent = sound.enabled ? 'SFX: On' : 'SFX: Off'
$('btn-audio').classList.toggle('active', sound.enabled)
$('btn-audio').addEventListener('click', () => {
  const on = sound.toggle()
  $('btn-audio').textContent = on ? 'SFX: On' : 'SFX: Off'
  $('btn-audio').classList.toggle('active', on)
})

// Live TypeScript Editor syntax highlight sync + Tab indentation
$('insp-editor').addEventListener('input', syncCodeHighlight)
$('insp-editor').addEventListener('scroll', () => {
  const ed = $('insp-editor')
  const pre = $('insp-code-pre')
  if (pre) {
    pre.scrollTop = ed.scrollTop
    pre.scrollLeft = ed.scrollLeft
  }
})
$('insp-editor').addEventListener('keydown', (e) => {
  if (e.key === 'Tab') {
    e.preventDefault()
    const ed = e.target
    const start = ed.selectionStart
    const end = ed.selectionEnd
    ed.value = ed.value.slice(0, start) + '  ' + ed.value.slice(end)
    ed.selectionStart = ed.selectionEnd = start + 2
    syncCodeHighlight()
  }
})

document.addEventListener('keydown', async (e) => {
  if (e.metaKey || e.ctrlKey || e.altKey) return
  const tag = e.target?.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

  if (e.code === 'Space') {
    e.preventDefault()
    if (tag === 'BUTTON') e.target.blur()
    await api('/api/pause', { method: 'POST', body: '{}' })
    pollState()
    return
  }

  if (e.key === 't' || e.key === 'T') {
    renderer.showOverlay = !renderer.showOverlay
    $('btn-overlay').classList.toggle('active', renderer.showOverlay)
  } else if (e.key === 'h' || e.key === 'H') {
    renderer.showHeatmap = !renderer.showHeatmap
    $('btn-heatmap').classList.toggle('active', renderer.showHeatmap)
  } else if (e.key === 'c' || e.key === 'C') {
    if (codingDrawerOpen) closeCodingDrawer()
    else openCodingDrawer()
  } else if (e.key >= '1' && e.key <= '6') {
    const botId = BOT_HOTKEY_ORDER[Number(e.key) - 1]
    if (!botId) return
    if (inspectedBotId === botId) {
      closeInspector()
    } else {
      if (codingDrawerOpen) closeCodingDrawer()
      openInspector(botId)
    }
  } else if (e.key === 'Escape') {
    closeInspector()
    closeCodingDrawer()
    $('loadout-modal').classList.add('hidden')
    $('arena-forge-modal').classList.add('hidden')
    if (!$('round-modal').classList.contains('hidden')) {
      modalDismissedForRound = latestState?.round || 0
      $('round-modal').classList.add('hidden')
    }
  }
})

// Live Coach Form
$('coach-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const order = $('coach-input').value.trim()
  if (!order) return
  const botId = $('coach-target').value || null
  const btn = $('coach-submit')
  btn.disabled = true
  btn.textContent = 'Forging...'
  try {
    await api('/api/coach', { method: 'POST', body: JSON.stringify({ order, botId }) })
    $('coach-input').value = ''
    if (inspectedBotId) await refreshInspector()
  } catch (err) {
    $('announcer-line').textContent = `Coach error: ${err.message}`
  } finally {
    btn.disabled = false
    btn.textContent = 'Forge & Hot-Swap'
    pollState()
  }
})

// Quick Auto-Evolve buttons
$('btn-quick-evolve').addEventListener('click', async () => {
  const btn = $('btn-quick-evolve')
  btn.disabled = true
  btn.textContent = 'Forging...'
  try {
    await api('/api/evolve', { method: 'POST', body: JSON.stringify({ team: 'blue' }) })
    if (inspectedBotId) await refreshInspector()
  } finally {
    btn.disabled = false
    btn.textContent = '⚡ Evolve'
    pollState()
  }
})

$('btn-rival-evolve').addEventListener('click', async () => {
  const btn = $('btn-rival-evolve')
  btn.disabled = true
  btn.textContent = 'Adapting...'
  try {
    await api('/api/evolve', { method: 'POST', body: JSON.stringify({ team: 'red' }) })
    if (inspectedBotId) await refreshInspector()
  } finally {
    btn.disabled = false
    btn.textContent = '🧬 Rival Adapt'
    pollState()
  }
})

// Inspector Actions
$('insp-close').addEventListener('click', closeInspector)
$('inspector-backdrop').addEventListener('click', closeInspector)

$('insp-deploy-btn').addEventListener('click', async () => {
  if (!inspectedBotId) return
  const code = $('insp-editor').value
  const res = await api(`/api/bot/${inspectedBotId}/code`, {
    method: 'POST',
    body: JSON.stringify({ code, note: 'Manual Forge Hot-Swap' }),
  })
  if (!res.ok) {
    const box = $('insp-problems')
    box.classList.remove('hidden')
    box.innerHTML = (res.problems || ['Verification failed']).map((p) => `<div>✕ ${escapeHtml(p)}</div>`).join('')
    $('insp-rehearsal-view').innerHTML = renderRehearsalHtml(res.rehearsal)
  } else {
    await refreshInspector()
    pollState()
  }
})

$('insp-evolve-btn').addEventListener('click', async () => {
  if (!inspectedBotId) return
  const btn = $('insp-evolve-btn')
  btn.disabled = true
  btn.textContent = 'Forging...'
  try {
    const team = inspectedBotId.startsWith('red-') ? 'red' : 'blue'
    await api('/api/evolve', { method: 'POST', body: JSON.stringify({ botId: inspectedBotId, team }) })
    await refreshInspector()
    pollState()
  } finally {
    btn.disabled = false
    btn.textContent = '⚡ Tinker Evolve'
  }
})

// Between-Round Modal Actions
$('modal-close').addEventListener('click', () => {
  modalDismissedForRound = latestState?.round || 0
  $('round-modal').classList.add('hidden')
})

$('modal-evolve-blue').addEventListener('click', async () => {
  const btn = $('modal-evolve-blue')
  btn.disabled = true
  btn.textContent = 'Forging...'
  try {
    await api('/api/evolve', { method: 'POST', body: JSON.stringify({ team: 'blue' }) })
    pollState()
  } finally {
    btn.disabled = false
    btn.textContent = '⚡ Auto-Evolve Weakest'
  }
})

$('modal-coach-form').addEventListener('submit', async (e) => {
  e.preventDefault()
  const order = $('modal-coach-input').value.trim()
  if (!order) return
  $('modal-coach-input').value = ''
  await api('/api/coach', { method: 'POST', body: JSON.stringify({ order }) })
  pollState()
})

$('modal-next-same').addEventListener('click', async () => {
  $('round-modal').classList.add('hidden')
  await api('/api/next-round', { method: 'POST', body: JSON.stringify({}) })
  lastFxSeq = 0
  pollState()
})

$('modal-next-tier').addEventListener('click', async () => {
  $('round-modal').classList.add('hidden')
  const nextTier = Math.min(5, (latestState?.tier || 1) + 1)
  await api('/api/next-round', { method: 'POST', body: JSON.stringify({ tier: nextTier }) })
  lastFxSeq = 0
  pollState()
})

// Kick off live polling (10 Hz UI sync, 60fps interpolated render)
pollState()
setInterval(pollState, 100)
