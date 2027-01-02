// Interactive Frontend Controller for Aether Syndicate: Living Clockwork Metropolis.
import { MetropolisRenderer, SteampunkAudio } from './city.js'

const $ = (id) => document.getElementById(id)

const audio = new SteampunkAudio()
let state = null
let selectedDistrict = 'exchange'
let selectedResource = 'clockwork'
let activeForgeGuild = 'meridian'
let activeParleyRival = 'ironwrights'
let editorDirty = false
let lastTickSeen = -1
let lastDaySeen = 1
let lastTickerSig = ''
let dismissedTakeoverId = null
let lastTakeoverChimeId = null

const renderer = new MetropolisRenderer($('cityCanvas'), {
  onSelectDistrict(id) {
    selectedDistrict = id
    const d = state?.districts?.find((x) => x.id === id)
    if (d?.specialty) selectedResource = d.specialty
    audio.playTick()
    renderDistrictInspector()
  },
  onHoverDistrict(d, pos) {
    const tip = $('canvasTooltip')
    if (!d || !pos) {
      tip.classList.add('hidden')
      return
    }
    tip.classList.remove('hidden')
    tip.style.left = `${Math.min(pos.x + 14, renderer.w - 190)}px`
    tip.style.top = `${Math.max(12, pos.y - 28)}px`
    tip.innerHTML = `<strong>${esc(d.name)}</strong><br/><span style="color:#98aeb0">Aether ${d.market.aether.buy}cr · Clockwork ${d.market.clockwork.sell}cr · Unrest ${d.unrest}%</span>`
  },
})

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Zero-dependency TypeScript Syntax Highlighter for Guild Doctrines & Diffs
const TS_TOKEN_RE =
  /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)|(`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")|(\bctx\.(?:market|factory|council|centralBank|me|decide|delegate|buy|sell|buildWorkshop|dispatchAirship|lobbyCouncil|smuggle|hireGuard|sabotage|bestSellDistrict)[A-Za-z0-9_.]*\b|\bctx\.[A-Za-z0-9_]+\b)|\b(const|let|var|if|else|for|of|in|while|do|return|async|await|function|try|catch|finally|throw|new|typeof|instanceof|true|false|null|undefined|switch|case|break|continue|default|export|import|from|interface|type|as)\b|\b(Promise|Record|Array|Map|Set|string|number|boolean|void|GuildAction|DistrictId|ResourceId)\b|\b(\d+(?:\.\d+)?)\b/g

function highlightTs(code) {
  const src = String(code ?? '')
  let out = ''
  let lastIndex = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > lastIndex) out += esc(src.slice(lastIndex, m.index))
    const raw = esc(m[0])
    if (m[1]) out += `<span class="tok-com">${raw}</span>`
    else if (m[2]) out += `<span class="tok-str">${raw}</span>`
    else if (m[3]) {
      const cls = m[3].startsWith('ctx.market.')
        ? 'tok-ctx-mkt'
        : m[3].startsWith('ctx.factory.')
          ? 'tok-ctx-fac'
          : m[3].startsWith('ctx.council.')
            ? 'tok-ctx-cnl'
            : 'tok-ctx-api'
      out += `<span class="${cls}">${raw}</span>`
    } else if (m[4]) out += `<span class="tok-kw">${raw}</span>`
    else if (m[5]) out += `<span class="tok-type">${raw}</span>`
    else if (m[6]) out += `<span class="tok-num">${raw}</span>`
    else out += raw
    lastIndex = TS_TOKEN_RE.lastIndex
  }
  if (lastIndex < src.length) out += esc(src.slice(lastIndex))
  return out
}

function syncForgeHighlight() {
  const ed = $('forgeCodeEditor')
  const hl = $('forgeCodeHighlight')
  if (!ed || !hl) return
  const val = ed.value || ''
  hl.innerHTML = highlightTs(val) + (val.endsWith('\n') ? ' ' : '')
  hl.scrollTop = ed.scrollTop
  hl.scrollLeft = ed.scrollLeft
}

let toastTimer = null
function showToast(msg, isError = false) {
  const el = $('toastBanner')
  if (!el) return
  el.textContent = String(msg || '')
  el.classList.remove('hidden', 'error')
  if (isError) el.classList.add('error')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el.classList.add('hidden'), isError ? 4600 : 3400)
}

async function api(path, opts = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...opts,
  })
  const data = await res.json().catch(() => ({ ok: false, error: 'Bad JSON response' }))
  if (!res.ok && !data.problems && !data.rehearsal) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return { status: res.status, data }
}

function renderHUD() {
  if (!state) return
  const player = state.guilds.find((g) => g.id === 'meridian')
  $('hudDay').textContent = `${Math.min(state.day, state.maxDays)} / ${state.maxDays}`
  $('hudShift').textContent = state.shiftName
  $('hudStanding').textContent = `${player.standing} / ${state.victoryStanding}`
  $('hudStandingBar').style.width = `${Math.min(100, (player.standing / state.victoryStanding) * 100)}%`
  $('hudCrowns').textContent = `${player.crowns} cr`
  const heatEl = $('hudHeat')
  heatEl.textContent = `Heat ${player.heat}`
  heatEl.classList.toggle('hot', player.heat >= 40)

  $('hudDecreeTitle').textContent = state.council.decreeTitle
  const freezeTag = state.council.monopolyFreezeDays > 0 ? ` · ❄FREEZE(${state.council.monopolyFreezeDays}d)` : ''
  $('hudTariff').textContent = `${Math.round(state.council.tariffRate * 100)}%${state.council.contrabandBan ? ' · BAN' : ''}${freezeTag}`

  // Grand Clockwork Bank Rate Indicator
  const bank = state.centralBank
  if (bank && $('hudBank')) {
    const pct = Math.round((bank.marginRate ?? 0.25) * 100)
    $('hudBankRate').textContent = `${pct}%`
    const shortRegime = bank.regime === 'tight_crunch' ? 'CRUNCH' : bank.regime === 'easy_credit' ? 'EASY' : 'BAL'
    const nextDay = bank.nextShiftDay || 4
    $('hudBankRegime').textContent = `${shortRegime} · D${Math.min(nextDay, state.maxDays)}`
    const bankEl = $('hudBank')
    bankEl.classList.remove('easy', 'crunch', 'neutral')
    bankEl.classList.add(bank.regime === 'tight_crunch' ? 'crunch' : bank.regime === 'easy_credit' ? 'easy' : 'neutral')
    bankEl.title = `${bank.name}: ${pct}% Futures Margin (${bank.regimeLabel}) · Carry ${Math.round((bank.interestRate || 0.06) * 100)}% · Margin-Call ${bank.marginCallMultiple || 1.45}× strike · Next review Day ${nextDay}`
  }

  // Glowing Gold Hostile Takeover Banner
  const latestTo = state.hostileTakeovers?.[0]
  const bannerEl = $('takeoverBanner')
  if (bannerEl) {
    if (latestTo && latestTo.id !== dismissedTakeoverId && state.day - (latestTo.day || 1) <= 2) {
      $('takeoverBannerTitle').textContent = `HOSTILE TAKEOVER · ${String(latestTo.acquirerName || latestTo.acquirerShort).toUpperCase()}`
      $('takeoverBannerSub').textContent = `Seized ${latestTo.targetShort}'s ${latestTo.workshopName} in ${latestTo.districtName} for ${latestTo.totalCost}cr (${latestTo.distressedReason})`
      bannerEl.classList.remove('hidden')
      if (lastTakeoverChimeId !== latestTo.id) {
        lastTakeoverChimeId = latestTo.id
        audio.playForgeClang()
      }
    } else {
      bannerEl.classList.add('hidden')
    }
  }

  $('btnPause').textContent = state.paused ? '▶ Resume' : '⏸ Pause'
  document.querySelectorAll('.speed-btn').forEach((b) => {
    b.classList.toggle('active', Number(b.dataset.speed) === Number(state.speed))
  })

  // Resources strip
  const resMeta = state.resources
  $('hudResources').innerHTML = Object.keys(resMeta)
    .map((id) => {
      const m = resMeta[id]
      return `<span class="res-chip" title="${esc(m.name)}" style="border-color:${m.color}44"><span style="color:${m.color}">${m.symbol}</span> ${m.short} <strong>${player.inventory[id] ?? 0}</strong></span>`
    })
    .join('')

  // Gazette ticker
  const g0 = state.gazettes?.[0]
  if (g0) {
    $('tickerHeadline').textContent = g0.headline
    $('tickerRumor').textContent = `“${g0.rumor}”`
  }

  // Seal leader
  const leader = state.guilds.find((g) => g.id === state.council.mayorLeader)
  $('sealLeaderTag').textContent = `Seal: ${leader ? leader.short : '—'}`

  // Tinker indicator
  const tinkerPill = $('hudTinker')
  const disabled = state.telemetry?.modelDisabled
  tinkerPill.classList.toggle('off', Boolean(disabled))
  const fastStats = state.telemetry?.fast
  const archStats = state.telemetry?.architect
  if (disabled) {
    $('hudTinkerText').textContent = 'Model: OFF'
  } else if (fastStats || archStats) {
    const calls = (fastStats?.calls || 0) + (archStats?.calls || 0)
    const avg = fastStats?.avgMs || archStats?.avgMs || 0
    $('hudTinkerText').textContent = `Tinker · ${calls} calls${avg ? ` (${avg}ms)` : ''}`
  } else {
    $('hudTinkerText').textContent = 'Tinker Ready'
  }
}

function renderGuilds() {
  if (!state) return
  const sorted = [...state.guilds].sort((a, b) => b.standing - a.standing)
  $('guildList').innerHTML = sorted
    .map((g) => {
      const pct = Math.min(100, (g.standing / state.victoryStanding) * 100)
      const isPlayer = g.id === 'meridian'
      const lastOp = g.lastActions?.[0]?.summary || `${g.operatives.broker} watching markets…`
      const pactBadge = !isPlayer
        ? `<span class="pact-tag ${g.pactWithPlayer}">${g.pactWithPlayer === 'none' ? 'NEUTRAL' : g.pactWithPlayer} (${g.relationWithPlayer >= 0 ? '+' : ''}${g.relationWithPlayer})</span>`
        : `<span class="pact-tag cartel">YOUR GUILD · v${g.doctrineVersion}</span>`
      const actionBtn = !isPlayer
        ? `<button class="btn brass-btn small-btn" data-parley="${g.id}">💬 Parley</button>`
        : `<button class="btn accent-btn small-btn" data-inspect="meridian">⚒ Forge</button>`
      return `
        <div class="guild-card ${isPlayer ? 'player' : ''}">
          <div class="guild-top">
            <div class="guild-name"><span class="guild-dot" style="background:${g.color}"></span>${esc(g.name)}</div>
            <strong style="color:${g.color};font-family:var(--font-mono);font-size:12px">${g.standing} St</strong>
          </div>
          <div class="standing-bar"><div class="standing-fill" style="width:${pct}%;background:${g.color}"></div></div>
          <div class="guild-stats">
            <span>${g.crowns}cr${g.marginLocked ? ` <em>(${g.marginLocked}m)</em>` : ''}</span>
            <span>⚙ ${g.workshopCount} ws</span>
            <span>🔥 Heat ${g.heat}</span>
            <span>v${g.doctrineVersion}</span>
          </div>
          <div class="guild-last-op" title="${esc(lastOp)}">${esc(lastOp)}</div>
          <div class="guild-actions-row">
            ${pactBadge}
            <div style="display:flex;gap:4px">
              ${!isPlayer ? `<button class="btn ghost-btn small-btn" data-inspect="${g.id}">Code</button>` : ''}
              ${actionBtn}
            </div>
          </div>
        </div>`
    })
    .join('')

  $('guildList').querySelectorAll('[data-parley]').forEach((btn) => {
    btn.addEventListener('click', () => openParley(btn.dataset.parley))
  })
  $('guildList').querySelectorAll('[data-inspect]').forEach((btn) => {
    btn.addEventListener('click', () => openForge(btn.dataset.inspect))
  })

  renderDecisionCard()
}

function renderProbBarsHtml(dec) {
  if (!dec) return `<p class="muted-sm">No Tinker decision scored yet.</p>`
  const rawProbs = dec.probabilities
  const probs = Array.isArray(rawProbs)
    ? Object.fromEntries(rawProbs.map((p) => [p.value, Number(p.probability || 0)]))
    : rawProbs || {}
  const entries = (dec.options || Object.keys(probs)).map((opt) => [opt, Number(probs[opt] ?? (opt === dec.value ? 1 : 0))])
  entries.sort((a, b) => b[1] - a[1])
  return `
    <div style="font-size:11.5px;color:#f5cc78;margin-bottom:4px"><strong>${esc(dec.guildName)}</strong> (${esc(dec.role)})</div>
    <div style="font-size:11.5px;color:#d8ecea;margin-bottom:6px">${esc(dec.question)}</div>
    ${entries
      .map(([opt, p]) => {
        const pct = Math.round(p * 100)
        const chosen = opt === dec.value
        return `
          <div class="prob-row">
            <div class="prob-label">
              <span style="color:${chosen ? '#38e8c6' : '#98aeb0'}">${chosen ? '▶ ' : ''}${esc(opt)}</span>
              <span>${pct}%</span>
            </div>
            <div class="prob-track"><div class="prob-fill" style="width:${Math.max(4, pct)}%"></div></div>
          </div>`
      })
      .join('')}`
}

function renderDecisionCard() {
  const dec = state?.lastDecision
  $('decisionMeta').textContent = dec ? `D${dec.day} ${dec.shift} · ${dec.source}` : '—'
  $('tinkerCard').innerHTML = renderProbBarsHtml(dec)
  $('forgeProbBars').innerHTML = renderProbBarsHtml(dec)
}

function renderSparklineSvg(history, color = '#38e8c6') {
  const pts = Array.isArray(history) && history.length >= 2 ? history.slice(-10) : [10, 10]
  const min = Math.min(...pts)
  const max = Math.max(...pts)
  const span = Math.max(0.5, max - min)
  const w = 52
  const h = 16
  const coords = pts
    .map((v, i) => {
      const x = (i / Math.max(1, pts.length - 1)) * (w - 2) + 1
      const y = h - 2 - ((v - min) / span) * (h - 4)
      return `${x.toFixed(1)},${y.toFixed(1)}`
    })
    .join(' ')
  return `<svg class="sparkline" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><polyline fill="none" stroke="${color}" stroke-width="1.6" points="${coords}" /></svg>`
}

function renderCodingStream() {
  if (!state) return
  const loops = state.codingLoops || {}
  const guildMap = Object.fromEntries((state.guilds || []).map((g) => [g.id, g]))
  const pillsEl = $('codingStatusPills')
  if (pillsEl) {
    pillsEl.innerHTML = Object.keys(loops)
      .map((id) => {
        const st = loops[id]
        const g = guildMap[id]
        const stage = st.active ? st.stage : st.acceptedSyntheses > 0 ? `v${st.version}` : 'idle'
        return `<button class="coding-pill ${st.active ? 'active' : ''}" data-open-forge="${id}" style="border-color:${g?.color || '#d9a44b'}55">
          <span class="guild-dot" style="background:${g?.color || '#f2b84b'}"></span>
          <span>${esc(g?.short || id)}</span>
          <strong>${esc(stage)}</strong>
        </button>`
      })
      .join('')
    pillsEl.querySelectorAll('[data-open-forge]').forEach((b) => {
      b.addEventListener('click', () => openForge(b.dataset.openForge))
    })
  }

  const feedEl = $('codingStreamFeed')
  if (!feedEl) return
  const stream = state.codingStream || []
  if (stream.length === 0) {
    feedEl.innerHTML = `<p class="muted-xs">Live coding loops armed — awaiting market spread spike, strike, ban, or Council shift…</p>`
    return
  }
  feedEl.innerHTML = stream
    .slice(0, 8)
    .map((ev) => {
      const badgeCls = ev.stage === 'swapped' ? 'ok' : ev.stage === 'rejected' ? 'strike' : ''
      const reasonTag = String(ev.reason || 'shift').replace(/_/g, ' ').toUpperCase().slice(0, 22)
      const diffStat = ev.addedLines !== undefined ? `+${ev.addedLines}/-${ev.removedLines}` : ''
      const rehStat = ev.rehearsalTotal ? `${ev.rehearsalPassed}/${ev.rehearsalTotal}✓` : ''
      return `<div class="coding-item" data-open-forge="${esc(ev.guildId)}" style="border-left-color:${ev.color || '#38e8c6'}">
        <div class="coding-item-top">
          <span><strong style="color:${ev.color || '#f5cc78'}">${esc(ev.guildName || ev.guildId)}</strong> · v${ev.version || 1}</span>
          <span class="badge ${badgeCls}">${esc(ev.stage || 'live')} ${esc(rehStat)}</span>
        </div>
        <div class="coding-item-reason">${esc(reasonTag)} ${diffStat ? `<span>${esc(diffStat)}</span>` : ''}</div>
        <div class="coding-item-note">${esc(ev.note || '')}</div>
      </div>`
    })
    .join('')
  feedEl.querySelectorAll('[data-open-forge]').forEach((el) => {
    el.addEventListener('click', () => openForge(el.dataset.openForge))
  })
}

function renderTickerTape() {
  if (!state) return
  const track = $('tickerTapeTrack')
  if (!track) return
  const items = []

  // 1. Live Exchange spot bid/ask quotes
  const exch = state.districts?.find((d) => d.id === 'exchange')
  const resMeta = state.resources || {}
  if (exch) {
    for (const r of Object.keys(resMeta)) {
      const m = exch.market?.[r]
      if (!m) continue
      const arrow = m.trend > 0 ? '▲' : m.trend < 0 ? '▼' : '·'
      items.push({
        kind: 'quote',
        text: `${resMeta[r].short} ${m.sell}/${m.buy}cr ${arrow}`,
      })
    }
  }

  // 2. Active congested sky-rail corridor warnings & Central Bank Rate badge
  if (state.centralBank) {
    const bpct = Math.round((state.centralBank.marginRate ?? 0.25) * 100)
    items.push({
      kind: 'central_bank',
      text: `🏦 BANK MARGIN ${bpct}% (${String(state.centralBank.regimeLabel || 'Balanced').toUpperCase()} · Call ${state.centralBank.marginCallMultiple || 1.45}×)`,
    })
  }
  for (const c of state.railCorridors || []) {
    if (c.status === 'congested') {
      items.push({
        kind: 'rail',
        text: `⚠ RAIL 3× DELAY: ${c.from.toUpperCase()}↔${c.to.toUpperCase()} (${String(c.cause).toUpperCase()} · ${c.shiftsLeft}sh)`,
      })
    }
  }

  // 3. Real-time fills, futures settlements, short squeezes & whistleblower leaks
  for (const ev of (state.tickerEvents || []).slice(0, 12)) {
    items.push({ kind: ev.kind || 'fill', text: ev.text })
  }

  const sig = items.map((x) => `${x.kind}:${x.text}`).join('|')
  if (sig === lastTickerSig) return
  lastTickerSig = sig

  const chipsHtml = items
    .map((it) => `<span class="ticker-chip ${esc(it.kind)}">${esc(it.text)}</span>`)
    .join('')
  // Duplicate once for seamless infinite scroll loop
  track.innerHTML = `<div class="ticker-seq">${chipsHtml}</div><div class="ticker-seq" aria-hidden="true">${chipsHtml}</div>`
}

function renderOrderBookAndQuant(d) {
  const resMeta = state.resources || {}
  const book = state.orderBooks?.[d.id]?.[selectedResource]
  const depthEl = $('orderBookDepth')
  if (book && depthEl) {
    const rName = resMeta[selectedResource]?.short || selectedResource.toUpperCase()
    $('depthTitle').textContent = `${d.name.split(' ')[0]} · ${rName}`
    const slopeSign = book.slope > 0 ? `+${book.slope}` : String(book.slope)
    $('depthMeta').textContent = `Sprd ${book.spreadBps}bps · Slope ${slopeSign}`
    const maxQty = Math.max(1, ...book.bids.map((b) => b.qty), ...book.asks.map((a) => a.qty))
    const asksHtml = [...book.asks]
      .slice(0, 3)
      .reverse()
      .map((lvl) => {
        const w = Math.min(100, Math.round((lvl.qty / maxQty) * 100))
        return `<div class="depth-row ask">
          <div class="depth-bar ask" style="width:${w}%"></div>
          <span>ASK ${lvl.price}cr</span>
          <span>${lvl.qty}${lvl.guildQty ? ` <em>(+${lvl.guildQty}G)</em>` : ''}</span>
        </div>`
      })
      .join('')
    const bidsHtml = book.bids
      .slice(0, 3)
      .map((lvl) => {
        const w = Math.min(100, Math.round((lvl.qty / maxQty) * 100))
        return `<div class="depth-row bid">
          <div class="depth-bar bid" style="width:${w}%"></div>
          <span>BID ${lvl.price}cr</span>
          <span>${lvl.qty}${lvl.guildQty ? ` <em>(+${lvl.guildQty}G)</em>` : ''}</span>
        </div>`
      })
      .join('')
    depthEl.innerHTML = `${asksHtml}<div class="depth-mid">MID ${book.midPrice}cr · VWAP6 ${book.vwap6}cr · IMB ${book.imbalance >= 0 ? '+' : ''}${book.imbalance}</div>${bidsHtml}`
  }

  // Quant Backtest & Margin Heatmap (6-shift replay across all 5 resources + Bank Margin bar + M&A targets)
  const hmEl = $('quantBacktestHeatmap')
  if (hmEl) {
    const bank = state.centralBank || { marginRate: 0.25, regime: 'neutral', regimeLabel: 'Balanced Reserve', marginCallMultiple: 1.45, nextShiftDay: 4 }
    const bankPct = Math.round((bank.marginRate ?? 0.25) * 100)
    if ($('backtestBankMeta')) {
      $('backtestBankMeta').textContent = `Bank ${bankPct}% · Call ${bank.marginCallMultiple || 1.45}×`
    }
    const btMap = state.backtestsByDistrict?.[d.id] || state.backtests || {}
    const marginPos = Math.max(0, Math.min(100, Math.round(((bank.marginRate - 0.15) / 0.2) * 100)))
    const regimeCls = bank.regime === 'tight_crunch' ? 'crunch' : bank.regime === 'easy_credit' ? 'easy' : 'neutral'
    const bankBarHtml = `
      <div class="bank-heat-row">
        <span class="bank-heat-label ${regimeCls}">🏦 ${esc(bank.regimeLabel)} (${bankPct}%)</span>
        <span class="muted-xs">Next D${Math.min(bank.nextShiftDay || 4, state.maxDays)}</span>
      </div>
      <div class="margin-scale-track">
        <div class="margin-scale-dot" style="left:${marginPos}%"></div>
      </div>
      <div class="margin-scale-ticks"><span>15% Easy</span><span>25% Bal</span><span>35% Crunch</span></div>`

    const rowsHtml = Object.keys(resMeta)
      .map((r) => {
        const bt = btMap[r]
        if (!bt) return ''
        const mrPct = Math.round((bt.meanReversionScore ?? 0.5) * 100)
        const shp = Number(bt.sharpeProxy ?? 0)
        const shpSign = shp >= 0 ? `+${shp.toFixed(2)}` : shp.toFixed(2)
        const heatAlpha = Math.max(0.06, Math.min(0.32, (bt.meanReversionScore || 0.4) * 0.34))
        const heatBg = shp >= 0.4 ? `rgba(56, 232, 198, ${heatAlpha.toFixed(2)})` : shp <= -0.3 ? `rgba(255, 107, 107, ${heatAlpha.toFixed(2)})` : `rgba(242, 184, 75, ${heatAlpha.toFixed(2)})`
        const sigCls = bt.signal === 'buy' ? 'sig-buy' : bt.signal === 'sell' ? 'sig-sell' : 'sig-hold'
        const isSel = r === selectedResource
        return `<div class="hm-row ${isSel ? 'selected' : ''}" data-hm-res="${r}" style="background:${heatBg}">
          <span class="hm-good"><span style="color:${resMeta[r].color}">${resMeta[r].symbol}</span> <strong>${resMeta[r].short}</strong></span>
          <span class="hm-metric" title="Mean-Reversion Score">MR ${mrPct}%</span>
          <span class="hm-metric ${shp >= 0 ? 'trend-down' : 'trend-up'}" title="6-Shift Backtest Sharpe Proxy">Shp ${shpSign}</span>
          <span class="hm-bands" title="Optimal Stat-Arb Buy–Sell Band">[${bt.optimalBuyBand}–${bt.optimalSellBand}]</span>
          <span class="hm-sig ${sigCls}">${esc(String(bt.signal || 'hold').toUpperCase())}</span>
        </div>`
      })
      .join('')

    const vulnTargets = (state.takeoverTargets || []).filter((t) => t.vulnerable)
    const cartels = state.cartelPacts || []
    const footerBits = []
    if (vulnTargets.length > 0) {
      const t0 = vulnTargets[0]
      footerBits.push(`👑 Raid Target: ${t0.rivalId.slice(0, 5).toUpperCase()} @ ${t0.districtId.slice(0, 6)} (~${t0.baseValuation + t0.recommendedPremium}cr)`)
    } else if (state.council?.monopolyFreezeDays > 0) {
      footerBits.push(`🏛 Monopoly Freeze Active (${state.council.monopolyFreezeDays}d)`)
    }
    if (cartels.length > 0) {
      footerBits.push(`🤝 ${cartels.length} Cartel${cartels.length === 1 ? '' : 's'} Active`)
    }
    const footerHtml = footerBits.length ? `<div class="hm-footer">${esc(footerBits.join(' · '))}</div>` : ''

    hmEl.innerHTML = `${bankBarHtml}<div class="hm-grid">${rowsHtml}</div>${footerHtml}`
    hmEl.querySelectorAll('[data-hm-res]').forEach((row) => {
      row.addEventListener('click', () => {
        selectedResource = row.dataset.hmRes
        audio.playTick()
        renderDistrictInspector()
      })
    })
  }

  // Active resting limit orders & recent fills
  const openOrders = state.limitOrders || []
  const fills = state.recentFills || []
  if ($('limitCount')) $('limitCount').textContent = `${openOrders.length} open · ${fills.length} fills`
  if ($('activeLimitOrders')) {
    const guildMap = Object.fromEntries((state.guilds || []).map((g) => [g.id, g]))
    $('activeLimitOrders').innerHTML =
      openOrders.length === 0
        ? `<div class="muted-xs">No resting limit orders open yet.</div>`
        : openOrders
            .slice(0, 4)
            .map((o) => {
              const g = guildMap[o.guildId]
              const sideCls = o.side === 'buy' ? 'trend-down' : 'trend-up'
              return `<div class="quant-row">
                <span><strong style="color:${g?.color || '#f5cc78'}">${esc(g?.short?.slice(0, 4) || o.guildId)}</strong> <span class="${sideCls}">${o.side.toUpperCase()}</span> ${o.remainingQty} ${esc(o.resource.slice(0, 3).toUpperCase())}</span>
                <span>@${o.limitPrice}cr · ${esc(o.districtId.slice(0, 5))}</span>
              </div>`
            })
            .join('')
  }

  // Top Arbitrage Routes
  if ($('quantArbList')) {
    const arbs = (state.arbitrageRoutes || []).slice(0, 3)
    $('quantArbList').innerHTML = arbs
      .map((r) => {
        const roi = Math.round(r.profitPerCrown * 100)
        const jamTag = r.corridorCongested ? ' <span class="trend-up">⚠3×</span>' : ''
        return `<div class="quant-row">
          <span><strong>${esc(r.resource.slice(0, 3).toUpperCase())}</strong> ${esc(r.fromDistrict.slice(0, 4))}→${esc(r.toDistrict.slice(0, 4))} <em>(${esc(r.mode)})</em>${jamTag}</span>
          <span class="${roi > 0 ? 'trend-down' : 'trend-up'}">${roi >= 0 ? '+' : ''}${roi}% · EV ${r.netProfit}cr</span>
        </div>`
      })
      .join('')
  }

  // Futures & Credit Ledger
  const futs = state.futures || []
  const squeezes = state.shortSqueezes || []
  const guildMap = Object.fromEntries((state.guilds || []).map((g) => [g.id, g]))
  const player = guildMap.meridian
  if ($('futuresMeta')) {
    $('futuresMeta').textContent = `${futs.length} open · ${squeezes.length} squeeze${squeezes.length === 1 ? '' : 's'}`
  }
  if ($('creditSummary') && player) {
    const pnl = player.futuresPnl || 0
    const pnlCls = pnl >= 0 ? 'trend-down' : 'trend-up'
    $('creditSummary').innerHTML = `
      <div class="quant-row">
        <span>Margin Locked: <strong>${player.marginLocked || 0}cr</strong></span>
        <span>Futures P&amp;L: <strong class="${pnlCls}">${pnl >= 0 ? '+' : ''}${pnl}cr</strong></span>
      </div>`
  }
  if ($('futuresLedger')) {
    const rows = []
    if (futs.length === 0) {
      rows.push(`<div class="muted-xs">No open exchange futures. Hedge output or hunt naked shorts!</div>`)
    } else {
      for (const f of futs.slice(0, 5)) {
        const wg = guildMap[f.writerGuildId]
        const riskBadge = !f.coveredByInventory && f.shortSqueezeRisk >= 0.45
          ? `<span class="squeeze-badge">SQUEEZE ${Math.round(f.shortSqueezeRisk * 100)}%</span>`
          : f.coveredByInventory
            ? `<span class="hedge-badge">HEDGED</span>`
            : `<span class="muted-xs">SHORT</span>`
        const pnlSign = f.unrealizedPnl >= 0 ? `+${f.unrealizedPnl}` : String(f.unrealizedPnl)
        rows.push(`<div class="quant-row future-row">
          <span><strong style="color:${wg?.color || '#f5cc78'}">${esc(wg?.short?.slice(0, 5) || f.writerGuildId)}</strong> ${f.qty} ${esc(f.resource.slice(0, 3).toUpperCase())}@${f.strikePrice} (D${f.dueDay})</span>
          <span>${riskBadge} <em class="${f.unrealizedPnl >= 0 ? 'trend-down' : 'trend-up'}">${pnlSign}cr</em></span>
        </div>`)
      }
    }
    if (squeezes.length > 0) {
      const sq = squeezes[0]
      const wg = guildMap[sq.writerGuildId]
      rows.push(`<div class="squeeze-alert-row">🔥 SQUEEZE D${sq.day}: ${esc(wg?.short || sq.writerGuildId)} short ${sq.shortfall} ${esc(sq.resource.slice(0, 3).toUpperCase())} @ ${sq.settlementPrice}cr (${sq.writerPnl}cr)</div>`)
    }
    $('futuresLedger').innerHTML = rows.join('')
  }

  // Sky-Rail Corridors & Insurance Status
  const rails = state.railCorridors || []
  const congested = rails.filter((c) => c.status === 'congested')
  const insured = rails.filter((c) => c.insured)
  if ($('railMeta')) {
    $('railMeta').textContent = congested.length > 0 ? `⚠ ${congested.length} congested · ${insured.length} insured` : `All clear · ${insured.length} insured`
  }
  if ($('railStatusStrip')) {
    if (congested.length === 0 && insured.length === 0) {
      $('railStatusStrip').innerHTML = `<div class="muted-xs">All 10 sky-rail corridors operating at 1× normal speed.</div>`
    } else {
      const shown = [...congested, ...insured.filter((c) => c.status !== 'congested')].slice(0, 4)
      $('railStatusStrip').innerHTML = shown
        .map((c) => {
          const isJam = c.status === 'congested'
          return `<div class="quant-row rail-row ${isJam ? 'congested' : 'insured'}">
            <span>${isJam ? '⚠' : '🛡'} <strong>${esc(c.from.slice(0, 5))}↔${esc(c.to.slice(0, 5))}</strong></span>
            <span>${isJam ? `3× ${esc(c.cause)} (${c.shiftsLeft}sh)` : 'Insured 1×'}</span>
          </div>`
        })
        .join('')
    }
  }

  // Top Factory DAG Margins
  if ($('quantDagList')) {
    const dags = (state.dagMargins || []).slice(0, 2)
    $('quantDagList').innerHTML = dags
      .map(
        (m) => `<div class="quant-row">
          <span><strong>${esc(m.name)}</strong> @ ${esc(m.bestDistrictId.slice(0, 6))}</span>
          <span class="trend-down">+${m.netMarginPerTick}cr/t · +${m.standingPerTick}St</span>
        </div>`,
      )
      .join('')
  }

  // Council Bill Forecast
  const bf = state.billForecast
  if (bf && $('councilForecastBox')) {
    if ($('forecastDays')) $('forecastDays').textContent = `Vote in ${bf.daysUntilVote}d`
    const yesPct = Math.round((bf.yesVotes / Math.max(1, bf.totalSeats)) * 100)
    $('councilForecastBox').innerHTML = `
      <div class="quant-row">
        <span><strong>${esc(bf.billTitle)}</strong></span>
        <span class="${bf.likelyToPass ? 'trend-up' : 'trend-down'}">${bf.yesVotes}Y-${bf.noVotes}N</span>
      </div>
      <div class="forecast-track"><div class="forecast-fill" style="width:${yesPct}%"></div></div>
      <div class="muted-xs" style="margin-top:3px">Min swing lobby: <strong>${bf.minLobbySpendToSwing}cr</strong> (${esc(bf.recommendedProposal)})</div>`
  }
}

function renderDistrictInspector() {
  if (!state) return
  const d = state.districts.find((x) => x.id === selectedDistrict) || state.districts[0]
  if (!d) return
  $('distTitle').textContent = d.name
  $('distTagline').textContent = d.tagline
  const badge = $('distBadge')
  badge.textContent = d.strike ? 'STRIKE' : d.unrest >= 50 ? 'Restless' : 'Prosperous'
  badge.className = `badge ${d.strike ? 'strike' : d.unrest < 40 ? 'ok' : ''}`
  $('distUnrest').textContent = `${d.unrest}%`
  $('distWatch').textContent = String(d.watchmen)
  $('distProsperity').textContent = String(d.prosperity)

  const resMeta = state.resources
  $('distMarketBody').innerHTML = Object.keys(resMeta)
    .map((r) => {
      const m = d.market[r]
      const arrow = m.trend > 0 ? `<span class="trend-up">▲</span>` : m.trend < 0 ? `<span class="trend-down">▼</span>` : ''
      const spark = renderSparklineSvg(m.history, resMeta[r].color)
      const isSel = r === selectedResource
      return `<tr class="market-row ${isSel ? 'selected' : ''}" data-res="${r}">
        <td><span style="color:${resMeta[r].color}">${resMeta[r].symbol}</span> ${resMeta[r].short}</td>
        <td>${m.sell}/${m.buy}${arrow}</td>
        <td>${m.vwap6 ?? m.buy}</td>
        <td>${spark}</td>
      </tr>`
    })
    .join('')

  $('distMarketBody').querySelectorAll('[data-res]').forEach((tr) => {
    tr.addEventListener('click', () => {
      selectedResource = tr.dataset.res
      audio.playTick()
      renderDistrictInspector()
    })
  })

  renderOrderBookAndQuant(d)

  $('distWsCount').textContent = String(d.workshops.length)
  const guildMap = Object.fromEntries(state.guilds.map((g) => [g.id, g]))
  $('distWorkshops').innerHTML =
    d.workshops.length === 0
      ? `<p class="muted-xs">No workshops built in ${esc(d.name)} yet.</p>`
      : d.workshops
          .map((w) => {
            const g = guildMap[w.guildId]
            const spec = state.workshopSpecs[w.kind]
            return `<div class="ws-item" style="border-left-color:${g?.color || '#f2b84b'}">
              <span><strong>${esc(spec?.name || w.kind)}</strong> · ${esc(g?.short || w.guildId)}</span>
              <span class="muted-xs">${w.active ? 'Active' : 'Halted'}</span>
            </div>`
          })
          .join('')

  // Tailored quick standing-order chips for this district
  const suggestions = [
    { label: `Buy ${d.specialty} here`, order: `Buy ${d.specialty} in ${d.name} whenever cheap and sell at the highest-paying district` },
    { label: `Stabilize ${d.name.split(' ')[0]}`, order: `Hire guards in ${d.name} whenever unrest exceeds 50% or a strike begins` },
    { label: `Hedge & Whistleblow`, order: `Write clockwork futures contracts when holding stock and whistleblow on any rival with heat above 25` },
  ]
  $('distQuickChips').innerHTML = suggestions
    .map((s) => `<button class="chip" data-quick-order="${esc(s.order)}">${esc(s.label)}</button>`)
    .join('')
  $('distQuickChips').querySelectorAll('[data-quick-order]').forEach((b) => {
    b.addEventListener('click', () => {
      $('quickOrderInput').value = b.dataset.quickOrder
      $('quickOrderInput').focus()
    })
  })

  // Dispatch log
  $('activityFeed').innerHTML = (state.activityLog || [])
    .slice(0, 20)
    .map(
      (l) =>
        `<div class="log-item ${esc(l.kind)}"><span class="log-meta">D${l.day} ${esc(l.shift.slice(0, 4))}</span>${esc(l.text)}</div>`,
    )
    .join('')
}

function renderForgeDrawer() {
  if (!state || $('forgeDrawer').classList.contains('hidden')) return
  const cb = state.codebases?.[activeForgeGuild]
  if (!cb) return
  const isPlayer = activeForgeGuild === 'meridian'

  document.querySelectorAll('#forgeGuildTabs .tab-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.guild === activeForgeGuild)
  })
  $('forgePlayerControls').classList.toggle('hidden', !isPlayer)
  $('btnSaveCode').classList.toggle('hidden', !isPlayer)
  $('btnRollback').classList.toggle('hidden', !isPlayer)

  const prop = isPlayer ? state.pendingProposal : null
  $('btnEnactProposal').classList.toggle('hidden', !prop)
  $('forgeVersionBadge').textContent = prop ? `Preview (from v${cb.current.version})` : `v${cb.current.version}`

  const editor = $('forgeCodeEditor')
  editor.readOnly = !isPlayer
  if (!editorDirty) {
    editor.value = prop ? prop.code : cb.current.code
    syncForgeHighlight()
  }

  // Syntax-highlighted Diff view
  const diffLines = prop ? prop.diff : cb.current.diff || []
  $('forgeDiffNote').textContent = prop ? `Preview: ${prop.note}` : cb.current.note || 'Seed doctrine'
  $('forgeDiffView').innerHTML =
    diffLines.length === 0
      ? `<span class="diff-same">// Initial seed doctrine (no diff yet). Issue a Standing Order above!</span>`
      : diffLines
          .map((d) => {
            const cls = d.kind === 'add' ? 'diff-add' : d.kind === 'del' ? 'diff-del' : 'diff-same'
            const pfx = d.kind === 'add' ? '+ ' : d.kind === 'del' ? '- ' : '  '
            return `<span class="${cls}"><span class="diff-prefix">${pfx}</span>${highlightTs(d.line)}</span>`
          })
          .join('')

  // Rehearsal badges
  const reh = prop ? prop.rehearsal : cb.current.rehearsal
  if (reh && reh.results?.length) {
    const passed = reh.results.filter((r) => r.ok).length
    $('forgeRehearsalSummary').textContent = `${passed}/${reh.results.length} passed`
    $('forgeRehearsals').innerHTML = reh.results
      .map(
        (r) =>
          `<span class="reh-badge ${r.ok ? '' : 'fail'}" title="${esc(r.problem || 'Passed')}">${r.ok ? '✓' : '✗'} ${esc(r.label)}</span>`,
      )
      .join('')
  } else {
    $('forgeRehearsalSummary').textContent = 'Seed verified'
    $('forgeRehearsals').innerHTML = `<span class="reh-badge">✓ Seed doctrine verified across 5 urban rehearsals</span>`
  }

  // Revision history
  $('forgeHistory').innerHTML = [...(cb.history || [])]
    .reverse()
    .map(
      (r) => `<div class="hist-item">
        <span><strong>v${r.version}</strong> ${r.accepted ? '✓' : '✗'} ${esc(r.note)} <em class="muted-xs">(${esc(r.author)})</em></span>
        ${isPlayer && r.accepted && r.version !== cb.current.version ? `<button class="btn ghost-btn small-btn" data-rb="${r.version}">Restore</button>` : ''}
      </div>`,
    )
    .join('')
  $('forgeHistory').querySelectorAll('[data-rb]').forEach((b) => {
    b.addEventListener('click', () => doRollback(Number(b.dataset.rb)))
  })
}

function renderParleyModal() {
  if (!state || $('parleyModal').classList.contains('hidden')) return
  const g = state.guilds.find((x) => x.id === activeParleyRival)
  if (!g) return
  $('parleyTitle').textContent = `${g.leader} — ${g.name}`
  $('parleySubtitle').textContent = g.title
  const pb = $('parleyPactBadge')
  pb.textContent = g.pactWithPlayer === 'none' ? 'No Pact' : g.pactWithPlayer.toUpperCase()
  $('parleyRelation').textContent = `Relation: ${g.relationWithPlayer >= 0 ? '+' : ''}${g.relationWithPlayer}`
  $('parleyStats').textContent = `${g.standing} Standing · ${g.crowns}cr · ${g.workshopCount} ws`

  const log = g.parleyLog || []
  $('parleyTranscript').innerHTML =
    log.length === 0
      ? `<div class="parley-msg"><em>${esc(g.leader)} pours steaming tea beside a brass telegraph. "Speak your terms, Meridian."</em></div>`
      : log
          .map((line) => {
            const isYou = line.startsWith('You:')
            return `<div class="parley-msg ${isYou ? 'you' : ''}">${esc(line)}</div>`
          })
          .join('')
  $('parleyTranscript').scrollTop = $('parleyTranscript').scrollHeight
}

function renderGazetteModal() {
  if (!state || $('gazetteModal').classList.contains('hidden')) return
  $('gazetteArchive').innerHTML = (state.gazettes || [])
    .map(
      (g) => `<article class="gazette-issue">
        <div class="muted-xs">DAY ${g.day} · FOCUS: ${esc(String(g.focusDistrict || '').toUpperCase())} · EVENT: ${esc(g.eventKind)}</div>
        <h3>${esc(g.headline)}</h3>
        <p>${esc(g.subline)}</p>
        <div class="rumor">Whispered in the streets: “${esc(g.rumor)}”</div>
      </article>`,
    )
    .join('')
}

function renderVictory() {
  if (!state?.winner) {
    $('victoryBanner').classList.add('hidden')
    return
  }
  $('victoryBanner').classList.remove('hidden')
  const winGuild = state.guilds.find((g) => g.id === state.winner)
  $('victoryTitle').textContent = `${winGuild?.name || state.winner} Claims the Lord Mayor’s Seal!`
  $('victoryReason').textContent = state.winReason || ''
  const sorted = [...state.guilds].sort((a, b) => b.standing - a.standing)
  $('victoryStandings').innerHTML = sorted
    .map(
      (g, i) => `<div class="hist-item">
        <span><strong>#${i + 1} ${esc(g.name)}</strong></span>
        <span>${g.standing} Standing · ${g.crowns}cr · ${g.workshopCount} workshops</span>
      </div>`,
    )
    .join('')
}

function renderKnowledgePlaybook() {
  const listEl = $('knowledgePlaybookList')
  const metaEl = $('playbookMeta')
  if (!listEl || !metaEl) return
  const kb = state?.knowledge
  if (!kb || !kb.entries?.length) {
    metaEl.textContent = '0 lessons'
    listEl.innerHTML = '<p class="muted-xs">Verified arbitrage edges, hostile-raid lessons &amp; cartel shifts accumulate across shifts.</p>'
    return
  }
  const guildMap = Object.fromEntries((state.guilds || []).map((g) => [g.id, g]))
  metaEl.textContent = `${kb.verifiedCount || 0} verified · ${kb.count} total`
  listEl.innerHTML = kb.entries
    .slice(0, 8)
    .map((e) => {
      const g = guildMap[e.author]
      const col = e.outcome === 'rejected' ? '#ff7b47' : g?.color || '#38e8c6'
      const who = g?.short || e.author || 'Guild'
      return `<div class="kb-row" style="border-left-color:${col}">
        <div class="kb-row-top">
          <strong style="color:${col}">${esc(who)}</strong>
          <span class="muted-xs">[${esc(e.category || 'market')}] ×${e.observations || 1}</span>
        </div>
        <div class="kb-row-rule">${esc(e.rule)}</div>
        ${e.evidence ? `<div class="muted-xs">${esc(e.evidence)}</div>` : ''}
      </div>`
    })
    .join('')
}

function renderAll() {
  if (!state) return
  renderer.setState(state, selectedDistrict)
  renderHUD()
  renderTickerTape()
  renderGuilds()
  renderCodingStream()
  renderKnowledgePlaybook()
  renderDistrictInspector()
  renderForgeDrawer()
  renderParleyModal()
  renderGazetteModal()
  renderVictory()
}

function openForge(guildId = 'meridian') {
  activeForgeGuild = guildId
  editorDirty = false
  $('forgeDrawer').classList.remove('hidden')
  renderForgeDrawer()
}

function openParley(rivalId) {
  activeParleyRival = rivalId
  $('parleyModal').classList.remove('hidden')
  renderParleyModal()
  $('parleyInput').focus()
}

function showForgeStatus(msg, isError = false) {
  const el = $('forgeStatus')
  el.textContent = msg
  el.classList.remove('hidden', 'error')
  if (isError) el.classList.add('error')
}

async function submitOrder(orderText, apply = true) {
  const clean = String(orderText || '').trim()
  if (!clean) return
  openForge('meridian')
  showForgeStatus('⚒ Consulting Tinker Architect + running 5+1 urban behavioral rehearsals…')
  $('btnForgeApply').disabled = true
  $('btnForgePreview').disabled = true
  $('quickOrderBtn').disabled = true
  try {
    const { data } = await api('/api/order', { method: 'POST', body: JSON.stringify({ order: clean, apply }) })
    if (data.state) state = data.state
    editorDirty = false
    if (data.ok) {
      audio.playForgeClang()
      const count = data.rehearsal?.results?.length || 6
      showForgeStatus(
        apply
          ? `✓ Hot-swapped House Meridian v${data.revision?.version} (${data.source}) — ${count}/${count} rehearsals passed: ${data.note}`
          : `✓ Preview ready (${data.source}) — ${count}/${count} rehearsals passed. Review diff & click Enact Preview.`,
      )
      $('quickOrderInput').value = ''
      $('forgeOrderInput').value = ''
    } else {
      const probs = (data.rehearsal?.problems || [data.error || 'Verification failed']).join(' | ')
      showForgeStatus(`✗ Rejected: ${probs}`, true)
    }
    renderAll()
  } catch (err) {
    showForgeStatus(`✗ ${err.message}`, true)
    showToast(`Standing Order error: ${err.message}`, true)
  } finally {
    $('btnForgeApply').disabled = false
    $('btnForgePreview').disabled = false
    $('quickOrderBtn').disabled = false
  }
}

async function doRollback(version) {
  try {
    const { data } = await api('/api/rollback', { method: 'POST', body: JSON.stringify(version ? { version } : {}) })
    if (data.state) state = data.state
    editorDirty = false
    if (data.ok) {
      audio.playTick()
      showForgeStatus(`↶ Rolled back to House Meridian v${data.revision.version}.`)
      showToast(`Rolled back to v${data.revision.version}`)
    } else {
      showForgeStatus(data.error || 'Rollback unavailable.', true)
      showToast(data.error || 'Rollback unavailable.', true)
    }
    renderAll()
  } catch (err) {
    showToast(`Rollback failed: ${err.message}`, true)
  }
}

async function pollState() {
  try {
    const { data } = await api('/api/state')
    if (data && data.districts) {
      if (lastTickSeen !== -1 && data.tick > lastTickSeen) {
        if (data.day > lastDaySeen) audio.playGazetteHorn()
        else audio.playSteamShift()
      }
      lastTickSeen = data.tick
      lastDaySeen = data.day
      state = data
      renderAll()
    }
  } catch {
    // quiet background poll retry
  }
}

// Default Steampunk Audio ON + auto-unlock on first gesture
$('btnAudio').textContent = audio.muted ? '🔇' : '🔊'
const unlockAudioOnce = () => {
  audio.unlockOnGesture()
  window.removeEventListener('pointerdown', unlockAudioOnce)
  window.removeEventListener('keydown', unlockAudioOnce)
}
window.addEventListener('pointerdown', unlockAudioOnce, { passive: true })
window.addEventListener('keydown', unlockAudioOnce, { passive: true })

// 1-Click Live Metropolis Showcase CTA
$('btnShowcase')?.addEventListener('click', async () => {
  const btn = $('btnShowcase')
  btn.disabled = true
  const prev = btn.textContent
  btn.textContent = '⚡ Launching…'
  try {
    audio.unlockOnGesture()
    audio.playGazetteHorn()
    const { data } = await api('/api/showcase', { method: 'POST', body: '{}' })
    if (data.state) {
      state = data.state
      lastTickSeen = state.tick
      lastDaySeen = state.day
      renderAll()
      renderer.triggerMarketBurst('exchange', 'takeover')
      showToast('⚡ Live Metropolis Showcase launched! Guild doctrines synthesized & sky-rails active.')
    }
  } catch (err) {
    showToast(`Showcase failed: ${err.message}`, true)
  } finally {
    btn.disabled = false
    btn.textContent = prev
  }
})

// Quick Guide modal
const toggleGuide = (show) => {
  const m = $('guideModal')
  if (!m) return
  m.classList.toggle('hidden', show !== undefined ? !show : !m.classList.contains('hidden'))
}
$('btnGuide')?.addEventListener('click', () => toggleGuide())
$('btnCloseGuide')?.addEventListener('click', () => toggleGuide(false))
$('guideBackdrop')?.addEventListener('click', () => toggleGuide(false))

// Quick Standing Order Preset Chips directly on bottom bar
document.querySelectorAll('#bottomPresetChips [data-quick-order]').forEach((chip) => {
  chip.addEventListener('click', () => {
    const text = chip.dataset.quickOrder
    if (!text) return
    $('quickOrderInput').value = text
    submitOrder(text, true)
  })
})

// Wire controls (all api() calls wrapped in try/catch with non-blocking error toasts)
$('btnPause').addEventListener('click', async () => {
  try {
    const { data } = await api('/api/pause', { method: 'POST', body: JSON.stringify({}) })
    if (data.state) state = data.state
    audio.playTick()
    renderAll()
  } catch (err) {
    showToast(`Pause toggle failed: ${err.message}`, true)
  }
})

$('btnStep').addEventListener('click', async () => {
  $('btnStep').disabled = true
  try {
    const { data } = await api('/api/step', { method: 'POST', body: JSON.stringify({}) })
    if (data.state) {
      if (data.newDay) audio.playGazetteHorn()
      else audio.playSteamShift()
      lastTickSeen = data.state.tick
      lastDaySeen = data.state.day
      state = data.state
      renderAll()
    }
  } catch (err) {
    showToast(`Shift step failed: ${err.message}`, true)
  } finally {
    $('btnStep').disabled = false
  }
})

document.querySelectorAll('.speed-btn').forEach((b) => {
  b.addEventListener('click', async () => {
    try {
      const { data } = await api('/api/speed', { method: 'POST', body: JSON.stringify({ speed: Number(b.dataset.speed) }) })
      if (data.state) state = data.state
      audio.playTick()
      renderAll()
    } catch (err) {
      showToast(`Speed change failed: ${err.message}`, true)
    }
  })
})

$('btnNew').addEventListener('click', async () => {
  try {
    const { data } = await api('/api/new', { method: 'POST', body: JSON.stringify({}) })
    if (data.state) {
      state = data.state
      lastTickSeen = state.tick
      lastDaySeen = state.day
      editorDirty = false
      audio.playGazetteHorn()
      renderAll()
      showToast('Fresh Clockwork Metropolis initialized!')
    }
  } catch (err) {
    showToast(`Reset failed: ${err.message}`, true)
  }
})

$('btnVictoryNew').addEventListener('click', () => $('btnNew').click())

$('btnAudio').addEventListener('click', () => {
  const muted = audio.toggleMute()
  $('btnAudio').textContent = muted ? '🔇' : '🔊'
})

$('btnForge').addEventListener('click', () => openForge('meridian'))
$('btnCloseForge').addEventListener('click', () => $('forgeDrawer').classList.add('hidden'))
$('forgeBackdrop').addEventListener('click', () => $('forgeDrawer').classList.add('hidden'))

$('btnGazette').addEventListener('click', () => {
  $('gazetteModal').classList.remove('hidden')
  renderGazetteModal()
})
$('gazetteStrip').addEventListener('click', () => {
  $('gazetteModal').classList.remove('hidden')
  renderGazetteModal()
})
$('btnCloseGazette').addEventListener('click', () => $('gazetteModal').classList.add('hidden'))
$('gazetteBackdrop').addEventListener('click', () => $('gazetteModal').classList.add('hidden'))

$('btnCloseParley').addEventListener('click', () => $('parleyModal').classList.add('hidden'))
$('parleyBackdrop').addEventListener('click', () => $('parleyModal').classList.add('hidden'))
$('btnDismissTakeover')?.addEventListener('click', () => {
  dismissedTakeoverId = state?.hostileTakeovers?.[0]?.id || null
  $('takeoverBanner')?.classList.add('hidden')
})

document.querySelectorAll('#forgeGuildTabs .tab-btn').forEach((b) => {
  b.addEventListener('click', () => {
    activeForgeGuild = b.dataset.guild
    editorDirty = false
    renderForgeDrawer()
  })
})

$('forgeCodeEditor').addEventListener('input', () => {
  editorDirty = true
  syncForgeHighlight()
})
$('forgeCodeEditor').addEventListener('scroll', () => {
  const ed = $('forgeCodeEditor')
  const hl = $('forgeCodeHighlight')
  if (hl) {
    hl.scrollTop = ed.scrollTop
    hl.scrollLeft = ed.scrollLeft
  }
})

$('quickOrderForm').addEventListener('submit', (e) => {
  e.preventDefault()
  submitOrder($('quickOrderInput').value, true)
})

$('btnForgeApply').addEventListener('click', () => submitOrder($('forgeOrderInput').value, true))
$('btnForgePreview').addEventListener('click', () => submitOrder($('forgeOrderInput').value, false))

document.querySelectorAll('.preset-orders .chip').forEach((c) => {
  c.addEventListener('click', () => {
    $('forgeOrderInput').value = c.dataset.order
    $('forgeOrderInput').focus()
  })
})

$('btnEnactProposal').addEventListener('click', async () => {
  try {
    const { data } = await api('/api/code', { method: 'POST', body: JSON.stringify({ enactProposal: true }) })
    if (data.state) state = data.state
    editorDirty = false
    if (data.ok) {
      audio.playForgeClang()
      showForgeStatus(`✓ Enacted House Meridian v${data.revision.version}.`)
      showToast(`Enacted House Meridian v${data.revision.version}!`)
    } else {
      showForgeStatus(`✗ ${(data.problems || [data.error]).join(' | ')}`, true)
    }
    renderAll()
  } catch (err) {
    showToast(`Enact failed: ${err.message}`, true)
  }
})

$('btnSaveCode').addEventListener('click', async () => {
  const code = $('forgeCodeEditor').value
  showForgeStatus('Verifying TypeScript doctrine across 5 urban rehearsals…')
  try {
    const { data } = await api('/api/code', { method: 'POST', body: JSON.stringify({ code, note: 'Manual Syndicate Forge edit' }) })
    if (data.state) state = data.state
    editorDirty = false
    if (data.ok) {
      audio.playForgeClang()
      showForgeStatus(`✓ Verified & deployed House Meridian v${data.revision.version}!`)
      showToast(`Deployed House Meridian v${data.revision.version}!`)
    } else {
      showForgeStatus(`✗ ${(data.problems || [data.error]).join(' | ')}`, true)
    }
    renderAll()
  } catch (err) {
    showToast(`Deploy failed: ${err.message}`, true)
  }
})

$('btnRollback').addEventListener('click', () => doRollback())

document.querySelectorAll('#parleyPresets .chip').forEach((c) => {
  c.addEventListener('click', () => {
    $('parleyInput').value = c.dataset.msg
    $('parleyInput').focus()
  })
})

$('parleyForm').addEventListener('submit', async (e) => {
  e.preventDefault()
  const message = $('parleyInput').value.trim()
  if (!message) return
  $('parleySendBtn').disabled = true
  try {
    const { data } = await api('/api/parley', { method: 'POST', body: JSON.stringify({ rivalId: activeParleyRival, message }) })
    if (data.state) state = data.state
    $('parleyInput').value = ''
    audio.playTick()
    renderAll()
  } catch (err) {
    showToast(`Parley failed: ${err.message}`, true)
  } finally {
    $('parleySendBtn').disabled = false
  }
})

// Keyboard shortcuts when not typing in an input
window.addEventListener('keydown', (e) => {
  if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
  if (e.code === 'Space') {
    e.preventDefault()
    $('btnPause').click()
  } else if (e.key === 's' || e.key === 'S') {
    $('btnStep').click()
  } else if (e.key === 'f' || e.key === 'F') {
    openForge('meridian')
  } else if (e.key === '?' || (e.key === '/' && e.shiftKey)) {
    e.preventDefault()
    toggleGuide()
  } else if (e.key === 'Escape') {
    $('forgeDrawer').classList.add('hidden')
    $('parleyModal').classList.add('hidden')
    $('gazetteModal').classList.add('hidden')
    $('guideModal')?.classList.add('hidden')
  }
})

// Initial load, live SSE coding stream, and state polling
if ($('btnTriggerQuant')) {
  $('btnTriggerQuant').addEventListener('click', async () => {
    $('btnTriggerQuant').disabled = true
    try {
      const { data } = await api('/api/coding-trigger', {
        method: 'POST',
        body: JSON.stringify({ guildId: 'meridian', reason: 'arbitrage_spread_spike' }),
      })
      if (data.state) {
        state = data.state
        audio.playForgeClang()
        renderAll()
        showToast('⚡ Synthesized fresh quant doctrine for House Meridian!')
      }
    } catch (err) {
      showToast(`Live quant synthesis failed: ${err.message}`, true)
    } finally {
      $('btnTriggerQuant').disabled = false
    }
  })
}

try {
  const es = new EventSource('/api/coding-stream?sse=1')
  es.addEventListener('snapshot', (e) => {
    try {
      const snap = JSON.parse(e.data)
      if (state && snap.knowledge) {
        state.knowledge = snap.knowledge
        renderKnowledgePlaybook()
      }
    } catch {
      // ignore parse error
    }
  })
  es.addEventListener('coding', (e) => {
    try {
      const ev = JSON.parse(e.data)
      if (state) {
        state.codingStream = [ev, ...(state.codingStream || []).filter((x) => x.id !== ev.id)].slice(0, 24)
        if (ev.knowledge) state.knowledge = ev.knowledge
        renderCodingStream()
        renderKnowledgePlaybook()
      }
    } catch {
      // ignore parse error
    }
  })
} catch {
  // polling fallback covers environments without EventSource
}

pollState()
setInterval(pollState, 1600)
