// Frontend Controller for Eden Protocol: Living Biosphere & Civilization Sandbox.
import { PlanetRenderer, AmbientSoundscape } from './planet.js'

const TRIBE_ORDER = ['solari', 'tideborn', 'mosskin', 'ashwalkers']

const state = {
  world: null,
  selectedTribe: 'solari',
  activeTool: 'inspect',
  lens: 'culture',
  heatmap: 'off',
  subtab: 'code',
  editorDirty: false,
  lastRenderedVersion: null,
  busyWhisper: false,
}

const TRAIT_META = [
  { key: 'coldTolerance', label: 'Cold', full: 'Cold Tolerance', color: '#38bdf8' },
  { key: 'seafaring', label: 'Seafaring', full: 'Seafaring', color: '#2dd4bf' },
  { key: 'forageEfficiency', label: 'Forage', full: 'Forage Efficiency', color: '#4ade80' },
  { key: 'craftsmanship', label: 'Craft', full: 'Craftsmanship', color: '#f5c249' },
  { key: 'diplomacyAffinity', label: 'Diplomacy', full: 'Diplomacy Affinity', color: '#c084fc' },
]

const audio = new AmbientSoundscape()

// DOM elements
const canvas = document.getElementById('planet-canvas')
const tooltip = document.getElementById('tile-tooltip')
const toastEl = document.getElementById('toast')
const epochPill = document.getElementById('epoch-pill')
const seasonPill = document.getElementById('season-pill')
const crisisPill = document.getElementById('crisis-pill')
const tinkerPill = document.getElementById('tinker-pill')
const tinkerLabel = document.getElementById('tinker-label')
const btnPause = document.getElementById('btn-pause')
const btnStep = document.getElementById('btn-step')
const btnLens = document.getElementById('btn-lens')
const heatmapSelect = document.getElementById('heatmap-select')
const btnAudio = document.getElementById('btn-audio')
const btnDrawer = document.getElementById('btn-drawer')
const btnNew = document.getElementById('btn-new')
const btnCloseInspector = document.getElementById('btn-close-inspector')
const worldCycleBannerEl = document.getElementById('world-cycle-banner')
const cycleSigilEl = document.getElementById('cycle-sigil')
const cycleNameEl = document.getElementById('cycle-name')
const cycleCountdownEl = document.getElementById('cycle-countdown')
const cycleBarFillEl = document.getElementById('cycle-bar-fill')
const cycleBadgesEl = document.getElementById('cycle-badges')
const ecoSummaryEl = document.getElementById('eco-summary')
const tickerDot = document.getElementById('ticker-dot')
const tickerItemsEl = document.getElementById('ticker-items')
const sparkMetaEl = document.getElementById('spark-meta')
const sparkGridEl = document.getElementById('spark-grid')
const whisperTribe = document.getElementById('whisper-tribe')
const whisperInput = document.getElementById('whisper-input')
const btnWhisper = document.getElementById('btn-whisper')
const tribeTabsEl = document.getElementById('tribe-tabs')
const tribeSummaryEl = document.getElementById('tribe-summary')
const codeMetaEl = document.getElementById('code-meta')
const rehearsalBadgesEl = document.getElementById('rehearsal-badges')
const codeEditor = document.getElementById('code-editor')
const codeHighlightEl = document.getElementById('code-highlight')
const scenarioSelect = document.getElementById('scenario-select')
const ascensionPill = document.getElementById('ascension-pill')
const btnShowcase = document.getElementById('btn-showcase')
const knowledgePlaybookListEl = document.getElementById('knowledge-playbook-list')
const knowledgePlaybookMetaEl = document.getElementById('knowledge-playbook-meta')
const ascensionModalEl = document.getElementById('ascension-modal')
const ascensionSigilEl = document.getElementById('ascension-sigil')
const ascensionTitleEl = document.getElementById('ascension-title')
const ascensionSubtitleEl = document.getElementById('ascension-subtitle')
const ascensionStatsEl = document.getElementById('ascension-stats')
const ascensionMythsEl = document.getElementById('ascension-myths')
const btnKeepSandboxing = document.getElementById('btn-keep-sandboxing')
const btnAscensionNew = document.getElementById('btn-ascension-new')
const btnApplyCode = document.getElementById('btn-apply-code')
const btnRollback = document.getElementById('btn-rollback')
const codeStatusEl = document.getElementById('code-status')
const codeDiffEl = document.getElementById('code-diff')
const codeHistoryEl = document.getElementById('code-history')
const genomeRadarEl = document.getElementById('genome-radar')
const genomeBarsEl = document.getElementById('genome-bars')
const ecosystemPanelEl = document.getElementById('ecosystem-panel')
const tribeLexiconEl = document.getElementById('tribe-lexicon')
const tribeLawsEl = document.getElementById('tribe-laws')
const syncreticPactsEl = document.getElementById('syncretic-pacts')
const tribeMythsEl = document.getElementById('tribe-myths')
const tribeRelationsEl = document.getElementById('tribe-relations')
const worldChronicleEl = document.getElementById('world-chronicle')
const codingLoopsGridEl = document.getElementById('coding-loops-grid')
const codingStreamListEl = document.getElementById('coding-stream-list')
const latestInstinctEl = document.getElementById('latest-instinct')
const telemetryListEl = document.getElementById('telemetry-list')

let toastTimer = null
function showToast(msg, ms = 3200, isError = false) {
  toastEl.textContent = msg
  toastEl.classList.remove('hidden', 'toast-error')
  if (isError) toastEl.classList.add('toast-error')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => toastEl.classList.add('hidden'), ms)
}

async function api(path, opts = {}) {
  try {
    const res = await fetch(path, {
      headers: { 'Content-Type': 'application/json' },
      ...opts,
    })
    const data = await res.json().catch(() => ({}))
    return { ok: res.ok, status: res.status, data }
  } catch (err) {
    return { ok: false, status: 0, data: { error: err?.message || 'Network error' } }
  }
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Zero-dependency TypeScript Syntax Highlighter for Tribe Code Inspector & Diff Viewer
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\bctx\.(?:field|genetics|language|law|terraform|forage|farm|buildSettlement|craftBoat|explore|tradeWith|raid|buildMonument|invent|decide)[A-Za-z0-9_.]*\b|\bctx\.[A-Za-z0-9_]+\b)|\b(const|let|var|if|else|for|of|in|while|do|return|async|await|function|try|catch|finally|throw|new|typeof|instanceof|true|false|null|undefined|switch|case|break|continue|default|export|import|from|interface|type|as)\b|\b(Promise|Record|Array|Map|Set|string|number|boolean|void|TribeAction|BiomeId)\b|\b(\d+(?:\.\d+)?)\b/g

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
      const cls = m[3].startsWith('ctx.field.')
        ? 'tok-ctx-field'
        : m[3].startsWith('ctx.genetics.') || m[3].startsWith('ctx.language.')
          ? 'tok-ctx-bio'
          : m[3].startsWith('ctx.law.') || m[3].startsWith('ctx.terraform')
            ? 'tok-ctx-law'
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
  if (!codeEditor || !codeHighlightEl) return
  const val = codeEditor.value || ''
  codeHighlightEl.innerHTML = highlightTs(val) + (val.endsWith('\n') ? ' ' : '')
  codeHighlightEl.scrollTop = codeEditor.scrollTop
  codeHighlightEl.scrollLeft = codeEditor.scrollLeft
}

const renderer = new PlanetRenderer(canvas, {
  onTileHover(cell, mx, my) {
    if (!cell || !state.world) {
      tooltip.classList.add('hidden')
      return
    }
    const tile = state.world.tiles[cell.y * state.world.width + cell.x]
    if (!tile) {
      tooltip.classList.add('hidden')
      return
    }
    const settlement = state.world.settlements.find((s) => s.x === cell.x && s.y === cell.y)
    const mono = state.world.monoliths.find((m) => m.x === cell.x && m.y === cell.y)
    const ownerName = tile.owner ? state.world.tribes[tile.owner]?.name : null

    const lines = [
      `<strong>${tile.biome.replace('_', ' ')}</strong> (${cell.x}, ${cell.y})`,
      `Elev ${(tile.elevation * 100).toFixed(0)}% · Fert ${((tile.fertility ?? 0) * 100).toFixed(0)}% · Moist ${(tile.moisture * 100).toFixed(0)}%`,
      `Temp ${((tile.temperature ?? 0.5) * 100).toFixed(0)}% · Fauna ${((tile.fauna ?? 0) * 100).toFixed(0)}% · Threat ${((tile.threat ?? 0) * 100).toFixed(0)}%`,
    ]
    if (ownerName) lines.push(`Territory: ${ownerName}`)
    if (tile.terraform) {
      const byName = tile.terraformBy ? state.world.tribes[tile.terraformBy]?.name || tile.terraformBy : ''
      const tfLabels = { terrace: 'Terraced Rice-Meadow', grove: 'Sacred Grove', canal: 'Irrigation Canal', shrine: 'Stone Shrine' }
      lines.push(`Terraform: <strong>${tfLabels[tile.terraform] || tile.terraform}</strong>${byName ? ` (${escapeHtml(byName)})` : ''}`)
    }
    if (tile.iceBridge) {
      lines.push(`<span style="color:#93c5fd">❄ <strong>Ice Drift Land Bridge</strong> (passable overland)</span>`)
    }
    if (tile.tectonicIslet) {
      lines.push(`<span style="color:#fda4af">▲ <strong>Emerging Volcanic Islet</strong></span>`)
    }
    if ((tile.deforestation || 0) > 0.15) {
      lines.push(`<span style="color:#fbbf24">Aridification Stress: ${Math.round(tile.deforestation * 100)}%</span>`)
    }
    if (settlement) lines.push(`Settlement: <strong>${escapeHtml(settlement.name)}</strong> (Pop ${settlement.pop})`)
    if (mono) lines.push(`Monolith: <strong>${escapeHtml(mono.name)}</strong> (${mono.rune})`)
    if (state.activeTool !== 'inspect') lines.push(`Click to cast: <em>${state.activeTool}</em>`)

    tooltip.innerHTML = lines.join('<br/>')
    tooltip.style.left = `${Math.min(window.innerWidth - 250, mx + 14)}px`
    tooltip.style.top = `${Math.min(window.innerHeight - 100, my + 14)}px`
    tooltip.classList.remove('hidden')
  },

  async onTileClick(cell) {
    if (!state.world) return
    if (state.activeTool === 'inspect') {
      const settlement = state.world.settlements.find((s) => s.x === cell.x && s.y === cell.y)
      const tile = state.world.tiles[cell.y * state.world.width + cell.x]
      const targetTribe = settlement?.tribeId || tile?.owner
      if (targetTribe && TRIBE_ORDER.includes(targetTribe)) {
        selectTribe(targetTribe)
        document.body.classList.remove('inspector-closed')
        renderer.refreshLayout()
      }
      return
    }

    const colorMap = {
      sculpt: '#f5c249',
      rain: '#38bdf8',
      lightning: '#fb923c',
      monolith: '#c084fc',
    }
    renderer.addRipple(state.activeTool, cell.x, cell.y, colorMap[state.activeTool] || '#f5c249')
    audio.playMiracle(state.activeTool)

    try {
      const { ok, data } = await api('/api/miracle', {
        method: 'POST',
        body: JSON.stringify({ type: state.activeTool, x: cell.x, y: cell.y }),
      })
      if (ok && data.state) {
        applyWorldState(data.state)
        showToast(data.summary || `Cast ${state.activeTool} miracle!`)
      } else {
        showToast(data.error || 'Could not cast miracle there.', 3800, true)
      }
    } catch (err) {
      showToast(`Miracle failed: ${err.message}`, 4000, true)
    }
  },
})

function selectTribe(tribeId) {
  state.selectedTribe = tribeId
  state.editorDirty = false
  state.lastRenderedVersion = null
  whisperTribe.value = tribeId
  renderer.setSelectedTribe(tribeId)
  renderInspector()
}

function applyWorldState(world) {
  state.world = world
  renderer.setState(world)

  epochPill.innerHTML = `Epoch <strong>${world.epoch}</strong>`
  seasonPill.textContent = `${world.season} · ${world.climate}`
  if (world.activeCrisis) {
    crisisPill.textContent = `⚠ ${world.activeCrisis}`
    crisisPill.classList.remove('hidden')
  } else {
    crisisPill.classList.add('hidden')
  }

  btnPause.textContent = world.paused ? 'Resume' : 'Pause'
  document.querySelectorAll('.speed-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.speed) === Number(world.speed))
  })

  renderWorldCycleBanner(world)
  renderAscensionHud(world)
  renderCodingTicker(world)
  renderBiosphereSparkline(world)
  renderInspector()
}

function renderAscensionHud(world) {
  const asc = world?.ascension
  if (!asc) return
  if (scenarioSelect && scenarioSelect.value !== asc.scenarioId) {
    scenarioSelect.value = asc.scenarioId
  }
  if (ascensionPill) {
    const objSummary = (asc.objectives || []).map((o) => `${o.label}: ${o.current}/${o.target}`).join(' · ')
    ascensionPill.textContent = asc.achieved ? `${asc.sigil} ASCENDED (Ep ${asc.achievedEpoch})` : `${asc.sigil} ${asc.progressPct}%`
    ascensionPill.title = `${asc.title}: ${asc.subtitle} (${objSummary})`
    ascensionPill.classList.toggle('achieved', Boolean(asc.achieved))
  }
  if (ascensionModalEl) {
    if (asc.achieved && !asc.dismissed) {
      const sum = asc.summary || {}
      ascensionSigilEl.textContent = asc.sigil || '☀'
      ascensionTitleEl.textContent = `${asc.title} — World Ascension!`
      ascensionSubtitleEl.textContent = `Achieved at Epoch ${sum.achievedEpoch || world.epoch}: ${asc.subtitle}`
      ascensionStatsEl.innerHTML = `
        <div class="asc-stat"><span>Total Souls</span><strong>${sum.totalPopulation ?? 0}</strong></div>
        <div class="asc-stat"><span>Monuments</span><strong>${sum.totalMonuments ?? 0}</strong></div>
        <div class="asc-stat"><span>Myths Formed</span><strong>${sum.totalMyths ?? 0}</strong></div>
        <div class="asc-stat"><span>Shared Words</span><strong>${sum.totalWords ?? 0} (${sum.totalLoanwords ?? 0} borrowed)</strong></div>
      `
      const myths = sum.featuredMyths || []
      ascensionMythsEl.innerHTML = myths.length
        ? myths
            .map(
              (m) => `<div class="info-card">
                <h4 style="color:${m.color || '#fef08a'}">${escapeHtml(m.tribe)} · ${escapeHtml(m.title)}</h4>
                <p>${escapeHtml(m.myth)}</p>
              </div>`,
            )
            .join('')
        : '<div class="info-card">The tribes recorded their triumph in the stars above the archipelago.</div>'
      ascensionModalEl.classList.remove('hidden')
    } else {
      ascensionModalEl.classList.add('hidden')
    }
  }
}

function renderWorldCycleBanner(world) {
  if (!worldCycleBannerEl) return
  const wc = world.worldCycle || {
    id: 'temperate_equilibrium',
    name: 'Temperate Harmony',
    sigil: '☉',
    color: '#4ade80',
    duration: 8,
    epochsRemaining: 8,
    nextName: 'Monsoon Age',
    iceBridgesCount: 0,
    tectonicIsletsCount: 0,
  }
  const eco = world.ecosystemHealth || {
    biodiversityIndex: 0.7,
    deforestationDebt: 0,
    domesticatedStock: 0,
    carbonMoistureBalance: 0.1,
    status: 'balanced',
  }
  worldCycleBannerEl.style.setProperty('--cycle-color', wc.color || '#4ade80')
  worldCycleBannerEl.dataset.cycle = wc.id || 'temperate_equilibrium'
  if (cycleSigilEl) cycleSigilEl.textContent = wc.sigil || '☉'
  if (cycleNameEl) cycleNameEl.textContent = wc.name || 'Temperate Harmony'
  if (cycleCountdownEl) {
    cycleCountdownEl.textContent = `${wc.epochsRemaining} ep → ${wc.nextName || 'Next Age'}`
  }
  if (cycleBarFillEl) {
    const dur = Math.max(1, wc.duration || 8)
    const elapsed = Math.max(1, dur - (wc.epochsRemaining ?? dur))
    const pct = Math.min(100, Math.max(8, Math.round((elapsed / dur) * 100)))
    cycleBarFillEl.style.width = `${pct}%`
  }
  if (cycleBadgesEl) {
    const chips = []
    if (wc.iceBridgesCount > 0) {
      chips.push(`<span class="cycle-chip ice">❄ ${wc.iceBridgesCount} Ice Bridges</span>`)
    }
    if (wc.tectonicIsletsCount > 0) {
      chips.push(`<span class="cycle-chip volcano">▲ ${wc.tectonicIsletsCount} Tectonic Tiles</span>`)
    }
    const totalLaws = TRIBE_ORDER.reduce((sum, id) => sum + ((world.tribes?.[id]?.laws || []).length), 0)
    if (totalLaws > 0) {
      chips.push(`<span class="cycle-chip law">⚖ ${totalLaws} Tribal Laws</span>`)
    }
    cycleBadgesEl.innerHTML = chips.join('')
  }
  if (ecoSummaryEl) {
    const bioPct = Math.round((eco.biodiversityIndex || 0) * 100)
    const debtPct = Math.round((eco.deforestationDebt || 0) * 100)
    const cm = Number(eco.carbonMoistureBalance || 0)
    const cmSign = cm >= 0 ? '+' : ''
    ecoSummaryEl.innerHTML = `
      <span class="eco-pill eco-${escapeHtml(eco.status || 'balanced')}" title="Global Ecological Symbiosis &amp; Food-Web Status">
        Web: <strong>${escapeHtml(eco.status || 'balanced')}</strong>
      </span>
      <span class="eco-stat" title="Regional Biodiversity Index">Bio <strong>${bioPct}%</strong></span>
      <span class="eco-stat" title="Deforestation Debt">Debt <strong>${debtPct}%</strong></span>
      <span class="eco-stat" title="Carbon &amp; Moisture Balance">C/H₂O <strong>${cmSign}${cm.toFixed(2)}</strong></span>
    `
  }
}

function buildSparkSvg(values, color, fixedMin = null, fixedMax = null) {
  const w = 78
  const h = 20
  const ptsArr = values.length === 1 ? [values[0], values[0]] : values
  const lo = fixedMin !== null ? fixedMin : Math.min(...ptsArr)
  const hiRaw = fixedMax !== null ? fixedMax : Math.max(...ptsArr)
  const span = Math.max(1e-4, hiRaw - lo)
  const coords = ptsArr.map((v, i) => {
    const x = (i / Math.max(1, ptsArr.length - 1)) * (w - 4) + 2
    const y = h - 3 - ((v - lo) / span) * (h - 6)
    return [x, y]
  })
  const linePts = coords.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(' ')
  const areaPts = `2,${h - 1} ${linePts} ${(w - 2).toFixed(1)},${h - 1}`
  const last = coords[coords.length - 1] || [w - 2, h / 2]
  return `<svg viewBox="0 0 ${w} ${h}" class="spark-svg" aria-hidden="true">
    <polygon points="${areaPts}" fill="${color}26" />
    <polyline points="${linePts}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
    <circle cx="${last[0].toFixed(1)}" cy="${last[1].toFixed(1)}" r="2.2" fill="${color}" />
  </svg>`
}

function renderBiosphereSparkline(world) {
  if (!sparkGridEl) return
  const hist = Array.isArray(world.history) && world.history.length
    ? world.history
    : [{ epoch: world.epoch, globalBiomass: 50, climateTemp: 55, lexiconDiversity: 8, totalCodeRevisions: 4, terraformCount: 0, domesticatedHerds: 0 }]
  const latest = hist[hist.length - 1]
  if (sparkMetaEl) {
    sparkMetaEl.textContent = `${latest.terraformCount || 0} works · ${latest.domesticatedHerds || 0} tame herds`
  }

  const metrics = [
    {
      label: 'Biomass',
      value: `${latest.globalBiomass}%`,
      color: '#4ade80',
      series: hist.map((p) => Number(p.globalBiomass || 0)),
      min: 0,
      max: 100,
    },
    {
      label: 'Climate',
      value: `${latest.climateTemp}°`,
      color: '#f59e0b',
      series: hist.map((p) => Number(p.climateTemp || 50)),
      min: 20,
      max: 95,
    },
    {
      label: 'Lexicon',
      value: `${latest.lexiconDiversity}w`,
      color: '#c084fc',
      series: hist.map((p) => Number(p.lexiconDiversity || 0)),
      min: 0,
      max: null,
    },
    {
      label: 'Code Revs',
      value: `v${latest.totalCodeRevisions}`,
      color: '#2dd4bf',
      series: hist.map((p) => Number(p.totalCodeRevisions || 4)),
      min: 0,
      max: null,
    },
  ]

  sparkGridEl.innerHTML = metrics
    .map(
      (m) => `<div class="spark-item">
        <div class="spark-label-row">
          <span>${m.label}</span>
          <strong style="color:${m.color}">${m.value}</strong>
        </div>
        ${buildSparkSvg(m.series, m.color, m.min, m.max)}
      </div>`,
    )
    .join('')
}

function buildGenomeRadarSvg(genome, color) {
  const cx = 86
  const cy = 84
  const rMax = 56
  const n = TRAIT_META.length
  const pt = (idx, radius) => {
    const ang = -Math.PI / 2 + (idx * Math.PI * 2) / n
    return [cx + Math.cos(ang) * radius, cy + Math.sin(ang) * radius]
  }
  const rings = [0.25, 0.5, 0.75, 1.0]
    .map((f) => {
      const pts = TRAIT_META.map((_, i) => pt(i, rMax * f).map((v) => v.toFixed(1)).join(',')).join(' ')
      return `<polygon points="${pts}" fill="none" stroke="rgba(167,232,224,0.18)" stroke-width="1"/>`
    })
    .join('')
  const axes = TRAIT_META.map((m, i) => {
    const [x2, y2] = pt(i, rMax)
    const [lx, ly] = pt(i, rMax + 15)
    return `<line x1="${cx}" y1="${cy}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke="rgba(167,232,224,0.22)" stroke-width="1"/>
      <text x="${lx.toFixed(1)}" y="${(ly + 3).toFixed(1)}" text-anchor="middle" fill="#cbd5e1" font-size="9" font-weight="600">${m.label}</text>`
  }).join('')
  const polyPts = TRAIT_META.map((m, i) => {
    const v = Math.max(0.05, Math.min(1, Number(genome?.[m.key] ?? 0.5)))
    return pt(i, rMax * v).map((n2) => n2.toFixed(1)).join(',')
  }).join(' ')
  const dots = TRAIT_META.map((m, i) => {
    const v = Math.max(0.05, Math.min(1, Number(genome?.[m.key] ?? 0.5)))
    const [dx, dy] = pt(i, rMax * v)
    return `<circle cx="${dx.toFixed(1)}" cy="${dy.toFixed(1)}" r="3.2" fill="${m.color}" stroke="#071d2c" stroke-width="1"/>`
  }).join('')
  return `<svg viewBox="0 0 172 168" class="radar-svg" role="img" aria-label="Tribal genome radar">
    ${rings}
    ${axes}
    <polygon points="${polyPts}" fill="${color}38" stroke="${color}" stroke-width="2"/>
    ${dots}
  </svg>`
}

function renderCodingTicker(world) {
  const loops = world.codingLoops || {}
  const stream = world.codingStream || []
  const activeTribes = Object.values(loops).filter((l) => l && l.active)
  tickerDot.className = `ticker-dot ${activeTribes.length ? 'active' : ''}`

  if (!stream.length && !activeTribes.length) {
    tickerItemsEl.innerHTML =
      '<span class="ticker-empty">Continuous Live Coding armed — awaiting ecological shift, monolith, contact, or whisper…</span>'
    return
  }

  const pills = []
  for (const act of activeTribes) {
    const t = world.tribes?.[act.agentId]
    pills.push(
      `<button class="ticker-chip coding" data-tribe="${escapeHtml(act.agentId)}" style="--chip-color:${t?.color || '#2dd4bf'}">
        <span class="chip-pulse"></span>
        <strong>${escapeHtml(t?.name || act.agentId)}</strong> ${escapeHtml(act.stage)} (${escapeHtml(act.lastReason || 'adapting')})
      </button>`,
    )
  }
  for (const ev of stream.slice(0, 6)) {
    const diffBadge =
      ev.stage === 'swapped' && (ev.addedLines || ev.removedLines)
        ? ` <span class="chip-diff">+${ev.addedLines || 0}/-${ev.removedLines || 0}</span>`
        : ''
    const icon = ev.stage === 'swapped' ? '⚡' : ev.stage === 'rejected' ? '✕' : '◌'
    pills.push(
      `<button class="ticker-chip stage-${escapeHtml(ev.stage)}" data-tribe="${escapeHtml(ev.tribeId)}" style="--chip-color:${ev.color || '#2dd4bf'}" title="${escapeHtml(ev.note || ev.reason || '')}">
        <span>${icon}</span>
        <strong>${escapeHtml(ev.tribeName || ev.tribeId)}</strong> v${ev.version || 1}
        <span class="chip-reason">${escapeHtml(ev.reason || '')}</span>${diffBadge}
      </button>`,
    )
  }
  tickerItemsEl.innerHTML = pills.join('')
  tickerItemsEl.querySelectorAll('.ticker-chip').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectTribe(btn.dataset.tribe)
      state.subtab = 'code'
      document.body.classList.remove('inspector-closed')
      document.querySelectorAll('.sub-tab').forEach((t) => t.classList.toggle('active', t.dataset.subtab === 'code'))
      document.querySelectorAll('.subtab-pane').forEach((p) => p.classList.toggle('active', p.id === 'subtab-code'))
      renderer.refreshLayout()
    })
  })
}

function renderInspector() {
  const world = state.world
  if (!world) return
  const tribe = world.tribes[state.selectedTribe]
  if (!tribe) return

  // 1. Tribe selector tabs
  tribeTabsEl.innerHTML = TRIBE_ORDER.map((id) => {
    const t = world.tribes[id]
    const active = id === state.selectedTribe ? 'active' : ''
    return `<button class="tribe-tab ${active}" data-tribe="${id}" style="--tab-color:${t.color}">
      <span class="swatch" style="background:${t.color}"></span>
      <span>${escapeHtml(t.name)}</span>
    </button>`
  }).join('')
  tribeTabsEl.querySelectorAll('.tribe-tab').forEach((btn) => {
    btn.addEventListener('click', () => selectTribe(btn.dataset.tribe))
  })

  // 2. Tribe Summary & Tech Tree
  const techHtml = (world.techTree || [])
    .map((tech) => {
      const unlocked = tribe.inventions.includes(tech.name)
      return `<span class="tech-pill ${unlocked ? 'unlocked' : ''}" title="${escapeHtml(tech.summary)}">${unlocked ? '✓ ' : ''}${escapeHtml(tech.name)}</span>`
    })
    .join('')

  const loopStatus = tribe.codingLoop?.stage || 'idle'
  const wordCount = (tribe.lexicon || []).length
  const lawChipsHtml = (tribe.laws || []).length
    ? `<div class="law-chip-row">${tribe.laws
        .map(
          (l) =>
            `<span class="law-chip" style="border-color:${l.color}88;color:${l.color}" title="${escapeHtml(l.rule)} — ${escapeHtml(l.effect)}">${escapeHtml(l.sigil)} ${escapeHtml(l.label)}</span>`,
        )
        .join('')}</div>`
    : ''
  tribeSummaryEl.innerHTML = `
    <div class="tribe-title-row">
      <div>
        <h2 style="color:${tribe.color}">${escapeHtml(tribe.name)}</h2>
        <div class="tribe-epithet">${escapeHtml(tribe.epithet || '')}</div>
      </div>
      <div class="tribe-badges">
        <span class="age-badge">${escapeHtml(tribe.age)}</span>
        <span class="loop-pill stage-${escapeHtml(loopStatus)}" title="Autonomous live code-writing loop status">Gen ${tribe.genomeGeneration || 1} · ${wordCount}w · ${escapeHtml(loopStatus)}</span>
      </div>
    </div>
    <div class="stat-grid">
      <div class="stat-cell"><span>Pop</span><strong>${tribe.population}</strong></div>
      <div class="stat-cell"><span>Food</span><strong>${tribe.food}</strong></div>
      <div class="stat-cell"><span>Timber</span><strong>${tribe.timber}</strong></div>
      <div class="stat-cell"><span>Stone</span><strong>${tribe.stone}</strong></div>
      <div class="stat-cell"><span>Lore</span><strong>${tribe.lore}</strong></div>
    </div>
    <div class="tech-row">${techHtml}</div>
    ${lawChipsHtml}
    <div class="last-action-line" title="${escapeHtml(tribe.lastAction)}">▸ ${escapeHtml(tribe.lastAction)}</div>
  `

  // 3. Live Code & Diffs
  codeMetaEl.innerHTML = `
    <span>Codebase <strong>v${tribe.codeVersion}</strong> · by <em>${escapeHtml(tribe.codeAuthor)}</em></span>
    <span>${escapeHtml(tribe.codeNote || '')}</span>
  `

  const reh = tribe.rehearsal
  if (reh && Array.isArray(reh.results) && reh.results.length) {
    rehearsalBadgesEl.innerHTML = reh.results
      .map(
        (r) =>
          `<span class="badge ${r.ok ? 'badge-ok' : 'badge-fail'}" title="${escapeHtml(r.problem || 'Passed behavioral rehearsal')}">${r.ok ? '✓' : '✕'} ${escapeHtml(r.label)}</span>`,
      )
      .join('')
  } else {
    rehearsalBadgesEl.innerHTML = `<span class="badge badge-ok">✓ Type-checked Dawn Doctrine</span>`
  }

  const versionKey = `${tribe.id}:${tribe.codeVersion}`
  if (!state.editorDirty && state.lastRenderedVersion !== versionKey) {
    codeEditor.value = tribe.code || ''
    state.lastRenderedVersion = versionKey
    syncCodeHighlight()
  }

  // Syntax-highlighted Diff viewer
  const diff = tribe.diff || []
  if (diff.length) {
    const changed = diff.filter((d) => d.kind !== 'same')
    const display = changed.length ? diff.slice(0, 60) : []
    codeDiffEl.innerHTML = display.length
      ? display
          .map((d) => {
            const prefix = d.kind === 'add' ? '+ ' : d.kind === 'del' ? '- ' : '  '
            return `<span class="diff-${d.kind}"><span class="diff-prefix">${prefix}</span>${highlightTs(d.line)}</span>`
          })
          .join('')
      : '<span class="diff-same">Initial seed doctrine (whisper an inspiration or evolve to see live +/- diffs).</span>'
  } else {
    codeDiffEl.innerHTML =
      '<span class="diff-same">Initial seed doctrine (whisper an inspiration or discover a monolith to watch Tinker rewrite it!).</span>'
  }

  // Revision history with 1-click rollback
  const hist = [...(tribe.history || [])].reverse()
  codeHistoryEl.innerHTML = hist
    .map((h) => {
      const badge = h.accepted
        ? `<span class="badge badge-ok">v${h.version}</span>`
        : `<span class="badge badge-fail">v${h.version} rejected</span>`
      const rollbackBtn =
        h.accepted && h.version !== tribe.codeVersion
          ? `<button class="btn rollback-v-btn" data-version="${h.version}">Restore</button>`
          : ''
      return `<div class="history-item">
        <div>${badge} <strong>${escapeHtml(h.author)}</strong> — ${escapeHtml(h.note || '')}</div>
        ${rollbackBtn}
      </div>`
    })
    .join('')
  codeHistoryEl.querySelectorAll('.rollback-v-btn').forEach((btn) => {
    btn.addEventListener('click', () => rollbackTribe(Number(btn.dataset.version)))
  })

  // 3b. Genome Radar, Trait Bars & Symbolic Lexicon
  const genome = tribe.genome || {}
  const budget = tribe.genomeBudget || 2.5
  const totalSum = TRAIT_META.reduce((acc, m) => acc + Number(genome[m.key] || 0), 0)
  const lastMut = tribe.lastMutation
  genomeRadarEl.innerHTML = buildGenomeRadarSvg(genome, tribe.color || '#2dd4bf')
  genomeBarsEl.innerHTML = `
    <div class="budget-row">
      <span>Metabolic Budget · Gen <strong>${tribe.genomeGeneration || 1}</strong></span>
      <strong>${totalSum.toFixed(2)} / ${budget.toFixed(2)}</strong>
    </div>
    ${TRAIT_META.map((m) => {
      const val = Number(genome[m.key] || 0)
      const pct = Math.round(val * 100)
      const deltaTag =
        lastMut && lastMut.trait === m.key
          ? `<span class="delta-pill ${lastMut.delta >= 0 ? 'pos' : 'neg'}">${lastMut.delta >= 0 ? '+' : ''}${lastMut.delta.toFixed(2)}</span>`
          : ''
      return `<div class="trait-bar-row">
        <div class="trait-bar-head">
          <span>${m.full} ${deltaTag}</span>
          <strong>${val.toFixed(2)}</strong>
        </div>
        <div class="trait-bar-track"><div class="trait-bar-fill" style="width:${pct}%;background:${m.color}"></div></div>
      </div>`
    }).join('')}
  `

  if (ecosystemPanelEl) {
    const eco = world.ecosystemHealth || {}
    const bioPct = Math.round((eco.biodiversityIndex || 0) * 100)
    const debtPct = Math.round((eco.deforestationDebt || 0) * 100)
    const sancPct = Math.round((eco.sanctuaryCoverage || 0) * 100)
    const cm = Number(eco.carbonMoistureBalance || 0)
    const edges = (eco.symbiosisEdges || [])
      .map(
        (e) => `<div class="symbiosis-edge">
          <span>${escapeHtml(e.from)} ⇄ ${escapeHtml(e.to)}</span>
          <div class="trait-bar-track"><div class="trait-bar-fill" style="width:${Math.round((e.strength || 0) * 100)}%;background:#2dd4bf"></div></div>
          <strong>${Math.round((e.strength || 0) * 100)}%</strong>
        </div>`,
      )
      .join('')
    ecosystemPanelEl.innerHTML = `
      <div class="eco-metrics-row">
        <div><span>Biodiv</span><strong>${bioPct}%</strong></div>
        <div><span>Deforest</span><strong>${debtPct}%</strong></div>
        <div><span>Stock</span><strong>${eco.domesticatedStock || 0}</strong></div>
        <div><span>C/H₂O</span><strong>${cm >= 0 ? '+' : ''}${cm.toFixed(2)}</strong></div>
        <div><span>Sanctuary</span><strong>${sancPct}%</strong></div>
      </div>
      <div class="symbiosis-edges">${edges}</div>
    `
  }

  const lex = [...(tribe.lexicon || [])].reverse()
  tribeLexiconEl.innerHTML = lex.length
    ? lex
        .map((w) => {
          const loan = w.loanword
            ? `<span class="loan-badge">⇄ ${escapeHtml(world.tribes?.[w.borrowedFrom]?.name || w.borrowedFrom || 'foreign')}</span>`
            : `<span class="native-badge">native</span>`
          return `<div class="lexicon-card ${w.loanword ? 'is-loan' : ''}">
            <div class="lex-glyph">${escapeHtml(w.glyph)}</div>
            <div class="lex-body">
              <div class="lex-word"><strong>${escapeHtml(w.word)}</strong> · <em>${escapeHtml(w.concept)}</em></div>
              <div class="lex-meta">Epoch ${w.epoch || 1} ${loan}</div>
            </div>
          </div>`
        })
        .join('')
    : '<div class="info-card">No words coined yet.</div>'

  // 4. Compiled Tribal Laws, Syncretic Pacts, Myths & Chronicle
  if (tribeLawsEl) {
    const myLaws = tribe.laws || []
    tribeLawsEl.innerHTML = myLaws.length
      ? myLaws
          .map(
            (l) => `<div class="info-card law-card" style="border-color:${l.color}66">
              <h4><span style="color:${l.color}">${escapeHtml(l.sigil)}</span> ${escapeHtml(l.label)} <span class="law-kind-tag">${escapeHtml(l.kind)}</span></h4>
              <p>${escapeHtml(l.rule)}</p>
              <div class="meta">Compiled from myth “${escapeHtml(l.mythSource || 'Oral Tradition')}” · Epoch ${l.epoch} · ${escapeHtml(l.effect || '')}</div>
            </div>`,
          )
          .join('')
      : '<div class="info-card">No tribal laws enacted yet — tribes compile myths into enforceable laws via <code>ctx.law.enact()</code>!</div>'
  }

  const pacts = world.syncreticPacts || []
  if (syncreticPactsEl) {
    syncreticPactsEl.innerHTML = pacts.length
      ? pacts
          .map((p) => {
            const nameA = world.tribes?.[p.tribes[0]]?.name || p.tribes[0]
            const nameB = world.tribes?.[p.tribes[1]]?.name || p.tribes[1]
            const snips = (p.sharedSnippets || []).map((s) => `<code>${escapeHtml(s.fnName)}</code>`).join(', ')
            return `<div class="info-card syncretic-card">
              <h4>✦ ${escapeHtml(p.wonderName)} (${p.wonderComplete ? 'Complete!' : p.wonderProgress + '%'})</h4>
              <p>${escapeHtml(nameA)} &amp; ${escapeHtml(nameB)} · ${p.sharedLoanwords} shared loanwords</p>
              <div class="prob-bar-track" style="margin-top:5px"><div class="prob-bar-fill" style="width:${p.wonderProgress}%"></div></div>
              ${snips ? `<div class="meta">Cross-pollinated helpers: ${snips}</div>` : ''}
            </div>`
          })
          .join('')
      : '<div class="info-card">No Syncretic Pacts yet — share ≥3 loanwords &amp; high trust (≥40) to unlock Shared Wonders &amp; cross-pollinated code!</div>'
  }

  tribeMythsEl.innerHTML = (tribe.myths || [])
    .slice(0, 6)
    .map(
      (m) => `<div class="info-card">
        <h4>${escapeHtml(m.title)}</h4>
        <p>${escapeHtml(m.myth)}</p>
        <div class="meta">Epoch ${m.epoch} · ${escapeHtml(m.ageName || tribe.age)}</div>
      </div>`,
    )
    .join('')

  tribeRelationsEl.innerHTML = Object.entries(tribe.relations || {})
    .map(([otherId, rel]) => {
      const other = world.tribes[otherId]
      return `<div class="relation-row">
        <span style="color:${other?.color || '#fff'};font-weight:700">${escapeHtml(other?.name || otherId)}</span>
        <span>Trust ${rel.trust}</span>
        <span class="rel-badge rel-${rel.status}">${escapeHtml(rel.status)}</span>
      </div>`
    })
    .join('')

  worldChronicleEl.innerHTML = (world.chronicle || [])
    .slice(0, 12)
    .map(
      (c) => `<div class="info-card">
        <h4>${escapeHtml(c.title)}</h4>
        <p>${escapeHtml(c.text)}</p>
        <div class="meta">Epoch ${c.epoch} · ${escapeHtml(c.kind || 'world')}</div>
      </div>`,
    )
    .join('')

  // 5. Archipelago Myth & Survival Playbook (Shared Knowledge Ledger) + Autonomous Loops
  renderKnowledgePlaybook(world)
  const loops = world.codingLoops || {}
  codingLoopsGridEl.innerHTML = TRIBE_ORDER.map((id) => {
    const t = world.tribes[id]
    const l = loops[id] || { stage: 'idle', version: t?.codeVersion || 1, acceptedSyntheses: 0, rejectedSyntheses: 0 }
    return `<div class="loop-card" style="border-color:${t?.color || '#2dd4bf'}55">
      <div class="loop-card-head">
        <strong style="color:${t?.color || '#fff'}">${escapeHtml(t?.name || id)}</strong>
        <span class="loop-pill stage-${escapeHtml(l.stage)}">${escapeHtml(l.stage)}</span>
      </div>
      <div class="loop-card-meta">v${l.version} · ✓${l.acceptedSyntheses || 0} / ✕${l.rejectedSyntheses || 0}</div>
      <div class="loop-card-reason">${escapeHtml(l.lastReason || 'armed')}</div>
    </div>`
  }).join('')

  const cStream = world.codingStream || []
  codingStreamListEl.innerHTML = cStream.length
    ? cStream
        .slice(0, 10)
        .map(
          (ev) => `<div class="info-card">
            <h4><span style="color:${ev.color || '#2dd4bf'}">●</span> ${escapeHtml(ev.tribeName || ev.tribeId)} v${ev.version || 1} · ${escapeHtml(ev.stage)} (${escapeHtml(ev.reason || '')})</h4>
            <p>${escapeHtml(ev.note || (ev.problems || []).join('; ') || '')}</p>
            <div class="meta">Epoch ${ev.epoch || world.epoch}${ev.addedLines || ev.removedLines ? ` · +${ev.addedLines || 0}/-${ev.removedLines || 0} lines` : ''}${ev.mode ? ` · ${escapeHtml(ev.mode)}` : ''}</div>
          </div>`,
        )
        .join('')
    : '<div class="info-card">Waiting for the first autonomous code rewrite…</div>'

  const dec = tribe.lastDecision
  if (dec) {
    const probRows = dec.probabilities
      ? Object.entries(dec.probabilities)
          .sort((a, b) => b[1] - a[1])
          .map(
            ([opt, p]) => `<div class="prob-bar-row">
              <span style="min-width:110px">${escapeHtml(opt)}</span>
              <div class="prob-bar-track"><div class="prob-bar-fill" style="width:${Math.round(p * 100)}%"></div></div>
              <span>${Math.round(p * 100)}%</span>
            </div>`,
          )
          .join('')
      : ''
    latestInstinctEl.innerHTML = `
      <div><strong>${escapeHtml(dec.question)}</strong></div>
      <div style="margin-top:4px;color:#fef08a">Chosen: <strong>${escapeHtml(dec.chosen)}</strong> (Epoch ${dec.epoch})</div>
      ${probRows}
    `
  } else {
    latestInstinctEl.innerHTML = 'No scored instinct call recorded yet for this tribe. Advance an epoch!'
  }

  telemetryListEl.innerHTML = (world.telemetry || [])
    .slice(0, 14)
    .map(
      (ev) => `<div class="info-card">
        <h4>${escapeHtml(ev.type)} ${ev.tribeId ? '· ' + escapeHtml(ev.tribeId) : ''}</h4>
        <p>${escapeHtml(ev.chosen || ev.note || ev.title || ev.stance || ev.error || '')}</p>
        <div class="meta">${ev.ms ? ev.ms + ' ms' : ''} ${ev.model ? '· ' + escapeHtml(ev.model) : ''}</div>
      </div>`,
    )
    .join('')
}

function renderKnowledgePlaybook(world) {
  if (!knowledgePlaybookListEl || !knowledgePlaybookMetaEl) return
  const kb = world?.knowledge
  if (!kb || !kb.entries?.length) {
    knowledgePlaybookMetaEl.textContent = '(0 lessons)'
    knowledgePlaybookListEl.innerHTML =
      '<div class="info-card">Verified tribal myths, survival breakthroughs &amp; live code lessons accumulate here across epochs.</div>'
    return
  }
  knowledgePlaybookMetaEl.textContent = `(${kb.verifiedCount || 0} verified · ${kb.count} total)`
  knowledgePlaybookListEl.innerHTML = kb.entries
    .slice(0, 10)
    .map((e) => {
      const t = world?.tribes?.[e.author]
      const col = e.outcome === 'rejected' ? '#fb923c' : t?.color || '#2dd4bf'
      const who = t?.name || e.author || 'Archipelago'
      return `<div class="info-card" style="border-left:3px solid ${col}">
        <h4><span style="color:${col}">●</span> ${escapeHtml(who)} · [${escapeHtml(e.category || 'myth')}] ×${e.observations || 1}</h4>
        <p>${escapeHtml(e.rule)}</p>
        ${e.evidence ? `<div class="meta">${escapeHtml(e.evidence)}</div>` : ''}
      </div>`
    })
    .join('')
}

function setSubtab(name) {
  state.subtab = name
  document.querySelectorAll('.sub-tab').forEach((t) => t.classList.toggle('active', t.dataset.subtab === name))
  document.querySelectorAll('.subtab-pane').forEach((p) => p.classList.toggle('active', p.id === `subtab-${name}`))
}

async function rollbackTribe(version) {
  try {
    const { ok, data } = await api(`/api/tribe/${state.selectedTribe}/rollback`, {
      method: 'POST',
      body: JSON.stringify(version !== undefined ? { version } : {}),
    })
    if (ok && data.state) {
      state.editorDirty = false
      state.lastRenderedVersion = null
      applyWorldState(data.state)
      showToast(`Rolled back ${state.selectedTribe} to v${data.revision?.version}.`)
    } else {
      showToast(data.error || 'Rollback unavailable.', 3600, true)
    }
  } catch (err) {
    showToast(`Rollback failed: ${err.message}`, 4000, true)
  }
}

async function submitWhisper() {
  if (state.busyWhisper) return
  const tribeId = whisperTribe.value
  const inspiration = whisperInput.value.trim()
  if (!inspiration) {
    showToast('Type an inspiration to whisper into the tribe’s mind.')
    return
  }
  state.busyWhisper = true
  btnWhisper.textContent = 'Evolving...'
  btnWhisper.disabled = true
  audio.playMiracle('whisper')
  try {
    const { ok, data } = await api('/api/whisper', {
      method: 'POST',
      body: JSON.stringify({ tribeId, inspiration }),
    })
    if (data.state) {
      state.selectedTribe = tribeId
      state.editorDirty = false
      state.lastRenderedVersion = null
      applyWorldState(data.state)
    }
    if (ok) {
      whisperInput.value = ''
      showToast(`✦ ${tribeId} evolved to v${data.evolution?.revision?.version} — ${data.evolution?.revision?.note || 'Verified!'}`)
    } else {
      showToast(`Whisper draft needed repair: ${(data.evolution?.problems || [data.error])[0] || 'Check Code tab'}`, 4200, true)
    }
  } catch (err) {
    showToast(`Whisper error: ${err.message}`, 4200, true)
  } finally {
    state.busyWhisper = false
    btnWhisper.textContent = 'Whisper'
    btnWhisper.disabled = false
  }
}

// Default Audio ON + auto-unlock on first user gesture
btnAudio.textContent = audio.enabled ? 'Audio: On' : 'Audio: Off'
btnAudio.classList.toggle('btn-accent', audio.enabled)
const unlockAudioOnce = () => {
  audio.unlockOnGesture()
  window.removeEventListener('pointerdown', unlockAudioOnce)
  window.removeEventListener('keydown', unlockAudioOnce)
}
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true })
window.addEventListener('keydown', unlockAudioOnce, { passive: true })

// 1-Click Live Genesis Showcase CTA
btnShowcase?.addEventListener('click', async () => {
  btnShowcase.disabled = true
  const prev = btnShowcase.textContent
  btnShowcase.textContent = '✦ Awakening Archipelago…'
  try {
    audio.unlockOnGesture()
    audio.playMiracle('monolith')
    const { ok, data } = await api('/api/showcase', { method: 'POST', body: '{}' })
    if (ok && data.state) {
      state.selectedTribe = 'tideborn'
      state.editorDirty = false
      state.lastRenderedVersion = null
      whisperTribe.value = 'tideborn'
      renderer.setSelectedTribe('tideborn')
      applyWorldState(data.state)
      document.body.classList.remove('inspector-closed')
      renderer.refreshLayout()
      setSubtab('code')
      showToast('✦ Live Genesis Showcase! Monolith dropped, Monsoon summoned & Tideborn inspired — inspect their live diff & myth log!')
    } else {
      showToast(data.error || 'Showcase failed.', 4000, true)
    }
  } catch (err) {
    showToast(`Genesis Showcase error: ${err.message}`, 4000, true)
  } finally {
    btnShowcase.disabled = false
    btnShowcase.textContent = prev
  }
})

// Ascension Scenario Selector & Celebratory Summary Modal controls
scenarioSelect?.addEventListener('change', async () => {
  try {
    const { ok, data } = await api('/api/scenario', {
      method: 'POST',
      body: JSON.stringify({ scenarioId: scenarioSelect.value, reset: false }),
    })
    if (ok && data.state) {
      applyWorldState(data.state)
      showToast(`Ascension Goal set: ${data.ascension?.title} — ${data.ascension?.subtitle}`)
    } else {
      showToast(data.error || 'Could not switch scenario.', 3600, true)
    }
  } catch (err) {
    showToast(`Scenario change error: ${err.message}`, 4000, true)
  }
})

btnKeepSandboxing?.addEventListener('click', async () => {
  try {
    const { ok, data } = await api('/api/ascension/dismiss', { method: 'POST', body: '{}' })
    if (ok && data.state) applyWorldState(data.state)
    ascensionModalEl?.classList.add('hidden')
    showToast('Continuing in open Archipelago Sandbox mode!')
  } catch (err) {
    showToast(`Error: ${err.message}`, 3600, true)
  }
})

btnAscensionNew?.addEventListener('click', () => {
  ascensionModalEl?.classList.add('hidden')
  btnNew.click()
})

// Wire controls (all api() calls wrapped in try/catch with error toasts)
btnPause.addEventListener('click', async () => {
  try {
    const { ok, data } = await api('/api/pause', { method: 'POST', body: JSON.stringify({}) })
    if (ok && data.state) applyWorldState(data.state)
    else if (!ok) showToast(data.error || 'Pause failed.', 3600, true)
  } catch (err) {
    showToast(`Pause error: ${err.message}`, 3600, true)
  }
})

btnStep.addEventListener('click', async () => {
  btnStep.disabled = true
  try {
    const { ok, data } = await api('/api/step', { method: 'POST', body: '{}' })
    if (ok && data.state) applyWorldState(data.state)
    else if (!ok) showToast(data.error || 'Epoch step busy.', 3200, true)
  } catch (err) {
    showToast(`Step error: ${err.message}`, 3600, true)
  } finally {
    btnStep.disabled = false
  }
})

document.querySelectorAll('.speed-btn').forEach((btn) => {
  btn.addEventListener('click', async () => {
    try {
      const { ok, data } = await api('/api/speed', {
        method: 'POST',
        body: JSON.stringify({ speed: Number(btn.dataset.speed) }),
      })
      if (ok && data.state) applyWorldState(data.state)
      else if (!ok) showToast(data.error || 'Speed change failed.', 3200, true)
    } catch (err) {
      showToast(`Speed error: ${err.message}`, 3200, true)
    }
  })
})

btnLens.addEventListener('click', () => {
  state.lens = state.lens === 'culture' ? 'biosphere' : 'culture'
  renderer.setLens(state.lens)
  btnLens.textContent = state.lens === 'culture' ? 'Lens: Culture' : 'Lens: Biosphere'
  btnLens.classList.toggle('active', state.lens === 'culture')
})
btnLens.classList.add('active')

heatmapSelect.addEventListener('change', () => {
  state.heatmap = heatmapSelect.value
  renderer.setHeatmap(state.heatmap)
  heatmapSelect.classList.toggle('active', state.heatmap !== 'off')
})

btnAudio.addEventListener('click', () => {
  const on = audio.toggle()
  btnAudio.textContent = on ? 'Audio: On' : 'Audio: Off'
  btnAudio.classList.toggle('btn-accent', on)
})

btnDrawer.addEventListener('click', () => {
  document.body.classList.toggle('inspector-closed')
  renderer.refreshLayout()
})

btnCloseInspector.addEventListener('click', () => {
  document.body.classList.add('inspector-closed')
  renderer.refreshLayout()
})

btnNew.addEventListener('click', async () => {
  try {
    const { ok, data } = await api('/api/new', {
      method: 'POST',
      body: JSON.stringify({ scenarioId: scenarioSelect?.value || 'age_of_wonders' }),
    })
    if (ok && data.state) {
      state.editorDirty = false
      state.lastRenderedVersion = null
      applyWorldState(data.state)
      showToast(`Generated new archipelago planet (seed ${data.seed}).`)
    } else {
      showToast(data.error || 'Could not generate planet.', 3600, true)
    }
  } catch (err) {
    showToast(`Planet generation error: ${err.message}`, 4000, true)
  }
})

function selectGodTool(toolName) {
  state.activeTool = toolName
  renderer.setActiveTool(toolName)
  document.querySelectorAll('.tool-btn').forEach((b) => b.classList.toggle('active', b.dataset.tool === toolName))
}

document.querySelectorAll('.tool-btn').forEach((btn) => {
  btn.addEventListener('click', () => selectGodTool(btn.dataset.tool))
})

document.querySelectorAll('.preset-chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    whisperInput.value = chip.dataset.preset
    whisperInput.focus()
  })
})

btnWhisper.addEventListener('click', submitWhisper)
whisperInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') submitWhisper()
})
whisperTribe.addEventListener('change', () => selectTribe(whisperTribe.value))

document.querySelectorAll('.sub-tab').forEach((tab) => {
  tab.addEventListener('click', () => setSubtab(tab.dataset.subtab))
})

codeEditor.addEventListener('input', () => {
  state.editorDirty = true
  codeStatusEl.textContent = 'Unsaved edits'
  syncCodeHighlight()
})
codeEditor.addEventListener('scroll', () => {
  if (codeHighlightEl) {
    codeHighlightEl.scrollTop = codeEditor.scrollTop
    codeHighlightEl.scrollLeft = codeEditor.scrollLeft
  }
})

btnApplyCode.addEventListener('click', async () => {
  codeStatusEl.textContent = 'Rehearsing...'
  try {
    const { ok, data } = await api(`/api/tribe/${state.selectedTribe}/code`, {
      method: 'POST',
      body: JSON.stringify({ code: codeEditor.value, note: 'Gardener custom code edit' }),
    })
    if (data.state) {
      state.editorDirty = !ok
      state.lastRenderedVersion = null
      applyWorldState(data.state)
    }
    if (ok) {
      codeStatusEl.textContent = `Committed v${data.revision?.version}`
      showToast(`Verified & committed ${state.selectedTribe} codebase v${data.revision?.version}!`)
    } else {
      codeStatusEl.textContent = (data.problems || [data.error])[0] || 'Failed verification'
      showToast(`Rejected: ${codeStatusEl.textContent}`, 4200, true)
    }
  } catch (err) {
    codeStatusEl.textContent = err.message
    showToast(`Deploy failed: ${err.message}`, 4200, true)
  }
})

btnRollback.addEventListener('click', () => rollbackTribe())

// Global Keyboard Shortcuts (Space pause, 1-5 god tools, L lens, T tribes drawer, Esc close)
document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape') {
    if (ascensionModalEl && !ascensionModalEl.classList.contains('hidden')) {
      btnKeepSandboxing?.click()
      ev.preventDefault()
      return
    }
    if (!document.body.classList.contains('inspector-closed')) {
      document.body.classList.add('inspector-closed')
      renderer.refreshLayout()
      ev.preventDefault()
      return
    }
    if (state.activeTool !== 'inspect') {
      selectGodTool('inspect')
      ev.preventDefault()
    }
    return
  }

  const tag = (document.activeElement?.tagName || '').toUpperCase()
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || document.activeElement?.isContentEditable) return
  if (ev.metaKey || ev.ctrlKey || ev.altKey) return

  if (ev.code === 'Space' || ev.key === ' ') {
    ev.preventDefault()
    btnPause.click()
  } else if (['1', '2', '3', '4', '5'].includes(ev.key)) {
    const tools = ['inspect', 'sculpt', 'rain', 'lightning', 'monolith']
    selectGodTool(tools[Number(ev.key) - 1])
    ev.preventDefault()
  } else if (ev.key === 'l' || ev.key === 'L') {
    ev.preventDefault()
    btnLens.click()
  } else if (ev.key === 't' || ev.key === 'T') {
    ev.preventDefault()
    btnDrawer.click()
  }
})

async function pollHealth() {
  try {
    const { ok, data } = await api('/api/health')
    if (!ok) return
    if (data.modelDisabled) {
      tinkerPill.className = 'pill tinker-pill offline'
      tinkerLabel.textContent = 'Model: Offline Fallback'
    } else if (data.tinker?.ok) {
      tinkerPill.className = 'pill tinker-pill live'
      const lat = data.tinker.fast?.latencyMs ? ` · ${data.tinker.fast.latencyMs}ms` : ''
      tinkerLabel.textContent = `Tinker API (${data.tinker.mode})${lat}`
    } else {
      tinkerPill.className = 'pill tinker-pill offline'
      tinkerLabel.textContent = 'Tinker API: Fallback'
    }
  } catch {
    // ignore transient health check failure
  }
}

async function pollState() {
  try {
    const { ok, data } = await api('/api/state')
    if (ok && data?.tiles) applyWorldState(data)
  } catch {
    // ignore transient poll failure
  }
}

// SSE Live Autonomous Coding & Playbook Stream
let codingEventSource = null
function connectCodingStreamSse() {
  if (typeof EventSource === 'undefined') return
  try {
    codingEventSource?.close()
    codingEventSource = new EventSource('/api/coding-stream?sse=1')
    codingEventSource.addEventListener('snapshot', (ev) => {
      try {
        const data = JSON.parse(ev.data)
        if (!state.world) return
        if (data.loops) state.world.codingLoops = data.loops
        if (data.stream) state.world.codingStream = data.stream
        if (data.knowledge) state.world.knowledge = data.knowledge
        renderCodingTicker(state.world)
        renderKnowledgePlaybook(state.world)
      } catch {
        // ignore parse error
      }
    })
    codingEventSource.addEventListener('coding', (ev) => {
      try {
        const item = JSON.parse(ev.data)
        if (!state.world) return
        state.world.codingStream = [item, ...(state.world.codingStream || []).filter((x) => x.id !== item.id)].slice(0, 24)
        if (item.knowledge) state.world.knowledge = item.knowledge
        renderCodingTicker(state.world)
        renderKnowledgePlaybook(state.world)
      } catch {
        // ignore parse error
      }
    })
  } catch {
    // polling fallback covers environments without EventSource
  }
}

// Initial boot
pollHealth()
pollState()
connectCodingStreamSse()
setInterval(pollState, 1800)
setInterval(pollHealth, 15000)
