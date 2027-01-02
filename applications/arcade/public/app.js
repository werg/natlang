const $ = (id) => document.getElementById(id)

let state = null
let contractsById = null
let activeFilter = 'all'
const launching = new Set()

const CATEGORY_MAP = {
  emberdeep: ['3d', 'strategy'],
  'tiny-machines': ['3d', 'tactical'],
  greyvale: ['3d', 'mystery'],
  'circuit-arena': ['tactical'],
  starwright: ['tactical', 'strategy'],
  'noir-ledger': ['mystery'],
  'verdant-crown': ['strategy'],
  'chronicle-forge': ['tactical'],
  'aether-syndicate': ['strategy'],
  'eden-protocol': ['mystery', 'strategy'],
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function gameUrl(game) {
  const host = window.location.hostname || '127.0.0.1'
  const proto = window.location.protocol === 'https:' ? 'https:' : 'http:'
  return `${proto}//${host}:${game.port}`
}

function showToast({ title, body, actionLabel = null, actionHref = null, tone = 'info', durationMs = 9000 }) {
  const tray = $('toast-tray')
  if (!tray) return
  const el = document.createElement('div')
  el.className = `toast toast-${tone}`
  el.innerHTML = `
    <div class="toast-copy">
      <strong>${esc(title)}</strong>
      ${body ? `<div class="toast-body">${esc(body)}</div>` : ''}
    </div>
    <div class="toast-actions">
      ${actionHref ? `<a class="toast-link" href="${esc(actionHref)}" target="_blank" rel="noopener">${esc(actionLabel || 'Open Game ↗')}</a>` : ''}
      <button class="toast-close" aria-label="Dismiss">✕</button>
    </div>`
  const dismiss = () => el.remove()
  el.querySelector('.toast-close').onclick = dismiss
  tray.prepend(el)
  if (durationMs > 0) setTimeout(dismiss, durationMs)
}

// Bespoke atmospheric SVG cover art per game (zero external dependencies)
function artwork(id, c1, c2) {
  switch (id) {
    case 'emberdeep':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="ed-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#19110d"/><stop offset="100%" stop-color="#2e170e"/></linearGradient>
          <radialGradient id="ed-glow" cx="50%" cy="68%" r="55%"><stop offset="0%" stop-color="${c1}" stop-opacity="0.55"/><stop offset="100%" stop-color="${c2}" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="420" height="160" fill="url(#ed-bg)"/>
        <rect width="420" height="160" fill="url(#ed-glow)"/>
        <path d="M0 115 L55 78 L112 104 L182 54 L250 96 L325 48 L385 88 L420 72 L420 160 L0 160 Z" fill="#140c0a"/>
        <path d="M162 128 L210 92 L258 128 Z" fill="#3a2419" stroke="${c1}" stroke-width="1.5"/>
        <polygon points="78,125 90,94 102,125" fill="#9b6dff" opacity="0.85"/>
        <polygon points="96,128 106,105 116,128" fill="#c7a4ff" opacity="0.9"/>
        <polygon points="322,122 336,88 350,122" fill="#46e6b8" opacity="0.85"/>
        <circle cx="210" cy="118" r="14" fill="${c1}" opacity="0.85"/>
        <circle cx="210" cy="118" r="28" fill="${c1}" opacity="0.22"/>
        <g fill="#ffd894" opacity="0.8"><circle cx="195" cy="84" r="2"/><circle cx="222" cy="74" r="1.8"/><circle cx="208" cy="62" r="1.4"/><circle cx="235" cy="92" r="1.6"/></g>
      </svg>`
    case 'tiny-machines':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="cl-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#184e77"/><stop offset="65%" stop-color="#38a3c7"/><stop offset="100%" stop-color="#ffd4a3"/></linearGradient>
        </defs>
        <rect width="420" height="160" fill="url(#cl-bg)"/>
        <circle cx="348" cy="40" r="24" fill="#fff0b8" opacity="0.85"/>
        <path d="M0 132 Q60 112 120 128 T240 124 T360 128 T420 120 L420 160 L0 160 Z" fill="#ffffff" opacity="0.35"/>
        <ellipse cx="104" cy="108" rx="44" ry="12" fill="#6cc551"/>
        <polygon points="62,110 146,110 122,146 84,146" fill="#7a4c42"/>
        <ellipse cx="305" cy="96" rx="48" ry="13" fill="#ffbe4f"/>
        <polygon points="260,98 350,98 326,138 286,138" fill="#6b4452"/>
        <path d="M110 92 Q205 26 300 80" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-dasharray="6 6" opacity="0.85"/>
        <g transform="translate(194,54)"><ellipse cx="0" cy="-10" rx="18" ry="2.5" fill="#17324d"/><rect x="-13" y="-6" width="26" height="16" rx="8" fill="${c2}"/><rect x="-8" y="-2" width="16" height="8" rx="4" fill="#17324d"/><circle cx="-3" cy="2" r="1.8" fill="#9ff"/><circle cx="3" cy="2" r="1.8" fill="#9ff"/></g>
        <g transform="translate(260,72)"><ellipse cx="0" cy="-10" rx="20" ry="2.5" fill="#17324d"/><rect x="-15" y="-6" width="30" height="17" rx="8" fill="${c1}"/><rect x="-9" y="-2" width="18" height="8" rx="4" fill="#17324d"/><circle cx="-4" cy="2" r="1.8" fill="#9ff"/><circle cx="4" cy="2" r="1.8" fill="#9ff"/></g>
      </svg>`
    case 'greyvale':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="gv-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#142338"/><stop offset="60%" stop-color="#2c4b5c"/><stop offset="100%" stop-color="#5d6e52"/></linearGradient>
        </defs>
        <rect width="420" height="160" fill="url(#gv-bg)"/>
        <path d="M0 95 L70 46 L142 88 L220 38 L295 84 L368 44 L420 76 L420 160 L0 160 Z" fill="#1e3140"/>
        <path d="M0 118 Q130 98 210 114 T420 108 L420 160 L0 160 Z" fill="#2d4739"/>
        <path d="M135 160 Q195 128 242 118 T335 160 Z" fill="#3a8ba6" opacity="0.8"/>
        <path d="M168 124 Q212 104 256 124" fill="none" stroke="#c8b38c" stroke-width="6"/>
        <rect x="64" y="68" width="34" height="44" fill="#5e6873"/>
        <polygon points="58,68 81,46 104,68" fill="#9e4334"/>
        <polygon points="210,74 220,90 210,106 200,90" fill="#8df9ff" opacity="0.95"/>
        <circle cx="210" cy="90" r="24" fill="#8df9ff" opacity="0.22"/>
      </svg>`
    case 'circuit-arena':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id="ca-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#07101f"/><stop offset="100%" stop-color="#19081b"/></linearGradient>
        </defs>
        <rect width="420" height="160" fill="url(#ca-bg)"/>
        <g stroke="rgba(0,240,255,0.12)" fill="none"><polygon points="210,40 245,60 245,100 210,120 175,100 175,60"/><polygon points="140,40 175,60 175,100 140,120 105,100 105,60"/><polygon points="280,40 315,60 315,100 280,120 245,100 245,60"/></g>
        <circle cx="210" cy="80" r="22" fill="none" stroke="${c1}" stroke-width="2" stroke-dasharray="8 4"/>
        <line x1="108" y1="74" x2="306" y2="88" stroke="${c1}" stroke-width="3" opacity="0.9"/>
        <line x1="308" y1="62" x2="128" y2="108" stroke="${c2}" stroke-width="2.5" opacity="0.9"/>
        <circle cx="106" cy="74" r="14" fill="#0d2a42" stroke="${c1}" stroke-width="2.5"/>
        <circle cx="126" cy="110" r="11" fill="#0d2a42" stroke="${c1}" stroke-width="2"/>
        <circle cx="310" cy="88" r="14" fill="#3a0d22" stroke="${c2}" stroke-width="2.5"/>
        <circle cx="308" cy="60" r="11" fill="#3a0d22" stroke="${c2}" stroke-width="2"/>
      </svg>`
    case 'starwright':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs>
          <radialGradient id="sw-neb" cx="72%" cy="42%" r="55%"><stop offset="0%" stop-color="#3c6eff" stop-opacity="0.4"/><stop offset="60%" stop-color="#8b2cf5" stop-opacity="0.18"/><stop offset="100%" stop-color="#050811" stop-opacity="0"/></radialGradient>
        </defs>
        <rect width="420" height="160" fill="#050812"/>
        <rect width="420" height="160" fill="url(#sw-neb)"/>
        <g fill="#fff" opacity="0.7"><circle cx="42" cy="28" r="1.4"/><circle cx="120" cy="18" r="1"/><circle cx="290" cy="30" r="1.6"/><circle cx="370" cy="120" r="1.2"/><circle cx="80" cy="134" r="1.2"/><circle cx="240" cy="138" r="1.5"/></g>
        <ellipse cx="176" cy="82" rx="108" ry="48" fill="none" stroke="${c1}" stroke-width="1.6" opacity="0.45"/>
        <path d="M96 82 L144 52 L228 58 L256 82 L228 106 L144 112 Z" fill="#182438" stroke="${c1}" stroke-width="2"/>
        <rect x="150" y="68" width="26" height="28" rx="4" fill="#233754" stroke="${c2}" stroke-width="1.5"/>
        <circle cx="163" cy="82" r="7" fill="${c2}"/>
        <line x1="256" y1="74" x2="364" y2="60" stroke="${c2}" stroke-width="2.6"/>
        <path d="M342 62 L374 44 L392 62 L374 80 Z" fill="#3a1928" stroke="#ff5c7c" stroke-width="2"/>
      </svg>`
    default:
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <rect width="420" height="160" fill="#120e0c"/>
        <rect x="20" y="18" width="380" height="124" fill="none" stroke="${c1}" stroke-width="1.4" opacity="0.55"/>
        <rect x="28" y="26" width="364" height="108" fill="none" stroke="${c1}" stroke-width="0.7" opacity="0.35"/>
        <g stroke="${c1}" stroke-width="1" opacity="0.28"><line x1="150" y1="26" x2="150" y2="134"/><line x1="270" y1="26" x2="270" y2="134"/><line x1="28" y1="80" x2="392" y2="80"/></g>
        <line x1="92" y1="54" x2="210" y2="104" stroke="${c2}" stroke-width="2.2"/>
        <line x1="210" y1="104" x2="328" y2="52" stroke="${c2}" stroke-width="2.2"/>
        <line x1="92" y1="54" x2="328" y2="52" stroke="${c2}" stroke-width="1.5" stroke-dasharray="5 4"/>
        <circle cx="92" cy="54" r="10" fill="#241b14" stroke="${c1}" stroke-width="2"/>
        <circle cx="210" cy="104" r="12" fill="#241b14" stroke="${c2}" stroke-width="2.2"/>
        <circle cx="328" cy="52" r="10" fill="#241b14" stroke="${c1}" stroke-width="2"/>
        <circle cx="210" cy="104" r="32" fill="${c1}" opacity="0.1"/>
      </svg>`
    case 'verdant-crown':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id="vc-bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0b241c"/><stop offset="100%" stop-color="#1d2f18"/></linearGradient></defs>
        <rect width="420" height="160" fill="url(#vc-bg)"/>
        <g stroke="${c1}" stroke-width="1.3" opacity="0.45" fill="rgba(70,230,156,0.08)">
          <polygon points="120,42 152,60 152,96 120,114 88,96 88,60"/>
          <polygon points="184,42 216,60 216,96 184,114 152,96 152,60" fill="rgba(232,185,72,0.16)" stroke="${c2}"/>
          <polygon points="248,42 280,60 280,96 248,114 216,96 216,60"/>
          <polygon points="312,42 344,60 344,96 312,114 280,96 280,60" fill="rgba(76,144,255,0.14)"/>
        </g>
        <path d="M120 78 Q184 36 248 78" fill="none" stroke="${c2}" stroke-width="2" stroke-dasharray="5 4"/>
        <path d="M168 88 L174 68 L184 78 L194 64 L200 88 Z" fill="${c2}"/>
      </svg>`
    case 'chronicle-forge':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs><radialGradient id="cf-bg" cx="50%" cy="50%" r="60%"><stop offset="0%" stop-color="#2c1440"/><stop offset="100%" stop-color="#0b0912"/></radialGradient></defs>
        <rect width="420" height="160" fill="url(#cf-bg)"/>
        <g stroke="rgba(192,126,255,0.16)" fill="none"><rect x="70" y="24" width="280" height="112" rx="6"/><line x1="140" y1="24" x2="140" y2="136"/><line x1="210" y1="24" x2="210" y2="136"/><line x1="280" y1="24" x2="280" y2="136"/><line x1="70" y1="80" x2="350" y2="80"/></g>
        <circle cx="175" cy="108" r="14" fill="#ff7043" opacity="0.35"/>
        <polygon points="105,52 118,38 131,52 118,66" fill="#5ce1e6"/>
        <circle cx="245" cy="52" r="13" fill="${c1}" opacity="0.85"/>
        <path d="M118 52 Q184 22 245 52" fill="none" stroke="${c1}" stroke-width="2.4"/>
        <polygon points="315,108 302,90 328,90" fill="${c2}"/>
      </svg>`
    case 'aether-syndicate':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id="as-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#17121c"/><stop offset="100%" stop-color="#2c1d18"/></linearGradient></defs>
        <rect width="420" height="160" fill="url(#as-bg)"/>
        <rect x="46" y="72" width="44" height="88" fill="#1e1722" stroke="${c1}" stroke-width="1.2"/>
        <rect x="112" y="50" width="54" height="110" fill="#231a24" stroke="${c1}" stroke-width="1.4"/>
        <rect x="242" y="58" width="58" height="102" fill="#1e1722" stroke="${c2}" stroke-width="1.4"/>
        <rect x="322" y="78" width="50" height="82" fill="#231a24" stroke="${c1}" stroke-width="1.2"/>
        <path d="M0 98 Q210 66 420 98" fill="none" stroke="${c1}" stroke-width="2.4" stroke-dasharray="7 5"/>
        <ellipse cx="206" cy="46" rx="34" ry="13" fill="#32232c" stroke="${c1}" stroke-width="2"/>
        <rect x="194" y="58" width="24" height="8" rx="3" fill="${c2}"/>
        <circle cx="138" cy="76" r="14" fill="none" stroke="${c2}" stroke-width="2" stroke-dasharray="4 3"/>
      </svg>`
    case 'eden-protocol':
      return `<svg viewBox="0 0 420 160" preserveAspectRatio="xMidYMid slice">
        <defs><linearGradient id="ep-bg" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#0a253b"/><stop offset="100%" stop-color="#114d5c"/></linearGradient></defs>
        <rect width="420" height="160" fill="url(#ep-bg)"/>
        <ellipse cx="136" cy="96" rx="74" ry="34" fill="#2c8f68"/>
        <ellipse cx="136" cy="90" rx="54" ry="22" fill="${c1}" opacity="0.65"/>
        <ellipse cx="304" cy="86" rx="64" ry="30" fill="#3c9a6e"/>
        <polygon points="128,84 140,56 152,84" fill="#d9e8ff" opacity="0.9"/>
        <rect x="298" y="54" width="12" height="30" rx="2" fill="#9cf" stroke="#fff" stroke-width="1.2"/>
        <circle cx="304" cy="60" r="18" fill="${c2}" opacity="0.25"/>
        <path d="M196 96 Q240 74 260 92" fill="none" stroke="#fff7d6" stroke-width="2" stroke-dasharray="5 5"/>
      </svg>`
  }
}

function renderTinker(tinker) {
  const strip = $('tinker-strip')
  const txt = $('tinker-text')
  if (!tinker) return
  strip.className = 'tinker-strip ' + (tinker.ok ? 'ok' : 'bad')
  if (tinker.mode === 'proxy') {
    const fastMs = tinker.fast?.latencyMs != null ? ` · ${tinker.fast.latencyMs}ms` : ''
    const archOk = tinker.architect?.ok ? ' + Architect' : ''
    txt.textContent = `Tinker API Live (${tinker.fast?.model || 'inkling'}${archOk}${fastMs})`
  } else if (tinker.mode === 'direct') {
    txt.textContent = `Tinker API Direct (${tinker.directModel})`
  } else {
    txt.textContent = 'Tinker API Unreachable (check proxy or TINKER_API_KEY)'
  }
}

function matchesFilter(g) {
  if (activeFilter === 'all') return true
  if (activeFilter === 'running') return g.running
  const cats = CATEGORY_MAP[g.id] || []
  return cats.includes(activeFilter)
}

function formatHealthTelemetry(g) {
  if (!g.running) return ''
  const h = g.health || {}
  const bits = []
  if (h.tick != null) bits.push(`tick ${h.tick}`)
  if (h.turn != null) bits.push(`turn ${h.turn}`)
  if (h.day != null) bits.push(`day ${h.day}`)
  if (h.round != null) bits.push(`R${h.round}`)
  if (h.sector != null) bits.push(`sector ${h.sector}`)
  if (h.paused === true) bits.push('paused')
  else if (h.paused === false) bits.push('active')
  return bits.length ? bits.join(' · ') : 'online'
}

function renderGames() {
  if (!state) return
  const runningCount = state.games.filter((g) => g.running).length
  const strictCount = state.games.filter((g) => g.contract?.strictTyped && g.contract?.anyCount === 0).length
  const runningChip = $('filter-running')
  if (runningChip) runningChip.textContent = `Running (${runningCount})`
  const summary = $('live-summary')
  if (summary) summary.textContent = `${runningCount} running · ${strictCount}/${state.games.length} strict typed (0 any)`

  const grid = $('game-grid')
  const list = state.games.filter(matchesFilter)
  if (!list.length) {
    grid.innerHTML = `<div style="grid-column:1/-1;padding:36px;text-align:center;color:var(--muted)">No games match this filter right now.</div>`
    return
  }
  grid.innerHTML = list
    .map((g) => {
      const isLaunching = launching.has(g.id)
      const statusLabel = isLaunching ? 'starting…' : g.running ? `live · ${formatHealthTelemetry(g)}` : g.status
      const pillClass = g.tag === 'Brand New' ? 'new' : 'reworked'
      const playLabel = !g.installed
        ? 'Building…'
        : isLaunching
          ? 'Launching server…'
          : g.running
            ? 'Open Game ↗'
            : 'Launch & Play ▶'
      const c = g.contract
      const contractBadge = c
        ? `<button class="contract-pill ${c.strictTyped && c.anyCount === 0 ? 'ok' : ''}" data-contract="${g.id}" title="Inspect strictly typed TypeScript agent contract">
            <span>TS Strict · ${c.anyCount} any · ${c.methodCount} APIs</span>
            <b>Inspect</b>
          </button>`
        : ''
      return `<article class="card" style="--accent:${g.accent};--accent2:${g.accent2}">
        <div class="card-art">
          ${artwork(g.id, g.accent, g.accent2)}
          <div class="card-badges">
            <span class="pill ${pillClass}">${g.tag} · ${g.badge}</span>
            <span class="status-pill ${g.running ? 'running' : isLaunching ? 'starting' : ''}"><i></i>${esc(statusLabel)}</span>
          </div>
        </div>
        <div class="card-body">
          <div class="card-title-row">
            <h3>${esc(g.title)}</h3>
            <span class="card-port">:${g.port}</span>
          </div>
          <div class="card-sub">${esc(g.subtitle)} · ${esc(g.genre)}</div>
          ${contractBadge}
          <p class="card-pitch">${esc(g.pitch)}</p>
          <ul class="highlights">${g.highlights.map((h) => `<li>${esc(h)}</li>`).join('')}</ul>
          <div class="card-actions">
            <button class="play-btn" data-play="${g.id}" ${!g.installed || isLaunching ? 'disabled' : ''}>${playLabel}</button>
            ${g.running && g.managed ? `<button class="small-btn" data-stop="${g.id}" title="Stop server">Stop</button>` : ''}
            ${g.logs?.length ? `<button class="small-btn" data-logs="${g.id}" title="View logs">Logs</button>` : ''}
          </div>
        </div>
      </article>`
    })
    .join('')

  grid.querySelectorAll('[data-play]').forEach((btn) => {
    btn.onclick = () => onPlay(btn.dataset.play)
  })
  grid.querySelectorAll('[data-stop]').forEach((btn) => {
    btn.onclick = () => onStop(btn.dataset.stop)
  })
  grid.querySelectorAll('[data-logs]').forEach((btn) => {
    btn.onclick = () => showLogs(btn.dataset.logs)
  })
  grid.querySelectorAll('[data-contract]').forEach((btn) => {
    btn.onclick = () => showContract(btn.dataset.contract)
  })
}

async function onPlay(id) {
  const game = state?.games.find((g) => g.id === id)
  if (!game) return
  const targetUrl = gameUrl(game)
  if (game.running) {
    const win = window.open(targetUrl, '_blank', 'noopener')
    if (!win) {
      showToast({
        title: `${game.title} is ready`,
        body: 'Your browser blocked the automatic tab. Click below to open it directly.',
        actionLabel: `Open ${game.title} ↗`,
        actionHref: targetUrl,
      })
    }
    return
  }

  // Open a placeholder window synchronously inside the user click gesture so popup blockers allow navigation.
  const placeholder = window.open('', '_blank')
  if (placeholder) {
    try {
      placeholder.document.title = `Launching ${game.title}…`
      placeholder.document.body.innerHTML = `<div style="margin:0;min-height:100vh;display:grid;place-items:center;background:#080b12;color:#eef4ff;font:600 16px/1.5 system-ui,sans-serif;text-align:center">
        <div>
          <div style="font-size:22px;margin-bottom:8px">Launching ${esc(game.title)}…</div>
          <div style="color:#93a4c3;font-size:13px">Starting local NatLang server on ${esc(targetUrl)}</div>
        </div>
      </div>`
    } catch {
      // Cross-origin or restricted window; navigate after launch
    }
  }

  launching.add(id)
  renderGames()
  try {
    const res = await fetch('/api/launch/' + encodeURIComponent(id), { method: 'POST' })
    const data = await res.json()
    await refresh()
    if (data.ok) {
      if (placeholder && !placeholder.closed) {
        placeholder.location.href = targetUrl
      } else {
        showToast({
          title: `${game.title} is live on :${game.port}`,
          body: 'Popup was blocked — open the live game directly below.',
          actionLabel: `Open ${game.title} ↗`,
          actionHref: targetUrl,
          tone: 'ok',
        })
      }
    } else {
      if (placeholder && !placeholder.closed) placeholder.close()
      showToast({
        title: `${game.title} failed to start`,
        body: data.error || 'Check server logs for details.',
        tone: 'bad',
      })
      showLogs(id)
    }
  } catch (err) {
    if (placeholder && !placeholder.closed) placeholder.close()
    showToast({ title: `Launch error (${game.title})`, body: String(err?.message || err), tone: 'bad' })
  } finally {
    launching.delete(id)
    renderGames()
  }
}

async function onStop(id) {
  await fetch('/api/stop/' + encodeURIComponent(id), { method: 'POST' })
  await refresh()
}

function showLogs(id) {
  const game = state?.games.find((g) => g.id === id)
  if (!game) return
  $('log-title').textContent = `${game.title} · Server Logs (:${game.port})`
  $('log-body').textContent =
    (game.logs || []).map((l) => `[${new Date(l.at).toLocaleTimeString()}] ${l.text}`).join('\n') || '(No logs yet)'
  $('log-modal').classList.remove('hidden')
}

async function showContract(id) {
  const game = state?.games.find((g) => g.id === id)
  if (!game) return
  $('contract-title').textContent = `${game.title} · Typed Agent Contract`
  $('contract-meta').textContent = 'Loading contract inventory…'
  $('contract-body').innerHTML = '<div class="contract-loading">Inspecting TypeScript declarations…</div>'
  $('contract-modal').classList.remove('hidden')
  try {
    if (!contractsById) {
      const res = await fetch('/api/contracts')
      const data = await res.json()
      contractsById = new Map((data.games || []).map((c) => [c.id, c]))
    }
    const info = contractsById.get(id)
    if (!info) {
      $('contract-meta').textContent = 'No contract declarations found.'
      $('contract-body').innerHTML = ''
      return
    }
    $('contract-meta').innerHTML = `
      <span class="c-badge ${info.strictTyped ? 'ok' : 'bad'}">${info.strictTyped ? 'strictTyped: true' : 'non-strict'}</span>
      <span class="c-badge ${info.anyCount === 0 ? 'ok' : 'bad'}">${info.anyCount} any</span>
      <span class="c-badge">${info.methodCount} typed methods</span>
      <span class="c-badge">${info.files.length} file${info.files.length === 1 ? '' : 's'}</span>`
    $('contract-body').innerHTML = info.files
      .map(
        (f) => `<section class="contract-file">
          <div class="contract-file-head">
            <strong>${esc(f.file)}</strong>
            <span>${f.methodCount || 0} methods · ${f.anyCount || 0} any</span>
          </div>
          ${f.ctxInterfaces?.length ? `<div class="contract-tags"><b>Context:</b> ${f.ctxInterfaces.map((n) => `<code>${esc(n)}</code>`).join(' ')}</div>` : ''}
          ${f.actionTypes?.length ? `<div class="contract-tags"><b>Actions:</b> ${f.actionTypes.map((n) => `<code>${esc(n)}</code>`).join(' ')}</div>` : ''}
          ${f.apiInterfaces?.length ? `<div class="contract-tags"><b>APIs:</b> ${f.apiInterfaces.map((n) => `<code>${esc(n)}</code>`).join(' ')}</div>` : ''}
          <pre class="contract-code">${esc(f.text || '(empty)')}</pre>
        </section>`,
      )
      .join('')
  } catch (err) {
    $('contract-meta').textContent = 'Failed to load contract.'
    $('contract-body').textContent = String(err?.message || err)
  }
}

async function refresh() {
  try {
    const res = await fetch('/api/status')
    state = await res.json()
    renderTinker(state.tinker)
    renderGames()
  } catch (err) {
    console.error(err)
  }
}

$('filters').querySelectorAll('.chip').forEach((chip) => {
  chip.onclick = () => {
    activeFilter = chip.dataset.filter
    $('filters').querySelectorAll('.chip').forEach((c) => c.classList.toggle('active', c === chip))
    renderGames()
  }
})
$('refresh-btn').onclick = () => refresh()
$('stop-all-btn').onclick = async () => {
  await fetch('/api/stop-all', { method: 'POST' })
  await refresh()
}
$('log-close').onclick = () => $('log-modal').classList.add('hidden')
$('log-modal').onclick = (e) => {
  if (e.target === $('log-modal')) $('log-modal').classList.add('hidden')
}
$('contract-close').onclick = () => $('contract-modal').classList.add('hidden')
$('contract-modal').onclick = (e) => {
  if (e.target === $('contract-modal')) $('contract-modal').classList.add('hidden')
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    $('log-modal').classList.add('hidden')
    $('contract-modal').classList.add('hidden')
  }
})

refresh()
setInterval(refresh, 4000)
