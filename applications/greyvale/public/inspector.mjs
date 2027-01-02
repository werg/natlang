// Live Program & Belief Inspector drawer for Greyvale residents.
// Fetches `/api/mind/:id` and supports interactive yard rehearsal & Tinker Architect evolution via `/api/mind/:id/evolve`.

const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')

const TS_TOKEN_RE =
  /\/\*[\s\S]*?\*\/|\/\/[^\n]*|`(?:\\.|[^`\\])*`|'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|\bctx\.epistemic(?:\.[A-Za-z_$][\w$]*)?|\bctx\.contracts(?:\.[A-Za-z_$][\w$]*)?|\bctx(?:\.(?:state|memory|place|person|self))?|\b(?:async|await|const|let|var|if|else|for|of|in|while|return|function|try|catch|throw|new|switch|case|break|continue|default|typeof|instanceof|type|interface|export|import|from|as)\b|\b(?:true|false|null|undefined|this)\b|\b\d+(?:\.\d+)?\b|\b(?:decide|believe|recall|remember|travelTo|follow|circuit|say|command|claim|load|drill|rest|give|write|bind|wait|practice|study|query|credibility|contradictions|corroborate|publishEdition|assertBelief|active|verify)\b/g

const TS_KEYWORDS = new Set([
  'async',
  'await',
  'const',
  'let',
  'var',
  'if',
  'else',
  'for',
  'of',
  'in',
  'while',
  'return',
  'function',
  'try',
  'catch',
  'throw',
  'new',
  'switch',
  'case',
  'break',
  'continue',
  'default',
  'typeof',
  'instanceof',
  'type',
  'interface',
  'export',
  'import',
  'from',
  'as',
])
const TS_LITERALS = new Set(['true', 'false', 'null', 'undefined', 'this'])

export function highlightTS(code) {
  const src = String(code || '// (no routine body)')
  let out = ''
  let lastIdx = 0
  TS_TOKEN_RE.lastIndex = 0
  let m
  while ((m = TS_TOKEN_RE.exec(src)) !== null) {
    if (m.index > lastIdx) out += esc(src.slice(lastIdx, m.index))
    const tok = m[0]
    let cls = 'tok-fn'
    if (tok.startsWith('//') || tok.startsWith('/*')) {
      cls = 'tok-com'
    } else if (tok.startsWith("'") || tok.startsWith('"') || tok.startsWith('`')) {
      cls = 'tok-str'
    } else if (tok.startsWith('ctx.epistemic')) {
      cls = 'tok-api-ep'
    } else if (tok.startsWith('ctx.contracts')) {
      cls = 'tok-api-ct'
    } else if (tok === 'ctx' || tok.startsWith('ctx.')) {
      cls = 'tok-ctx'
    } else if (TS_KEYWORDS.has(tok)) {
      cls = 'tok-kw'
    } else if (TS_LITERALS.has(tok) || /^\d/.test(tok)) {
      cls = 'tok-num'
    }
    out += `<span class="${cls}">${esc(tok)}</span>`
    lastIdx = m.index + tok.length
  }
  if (lastIdx < src.length) out += esc(src.slice(lastIdx))
  return out
}

function renderThought(h) {
  return `<article class="mi-thought">
    <div class="mi-thought-head">
      <span class="mi-pill">Hour ${esc(h.hour)}</span>
      <span class="mi-chosen-tag">✓ ${esc(h.chosen)}</span>
    </div>
    <p class="mi-question">${esc(h.question)}</p>
    <ul class="mi-bars">
      ${(h.options ?? [])
        .map((o) => {
          const hasP = typeof o.p === 'number'
          const pct = hasP ? Math.round(o.p * 100) : null
          const isChosen = o.value === h.chosen
          return `<li class="${isChosen ? 'chosen' : ''}">
            <span class="mi-opt-label">${isChosen ? '▸ ' : ''}${esc(o.value)}</span>
            <div class="mi-bar-track"><div class="mi-bar-fill" style="width:${hasP ? Math.max(3, pct) : isChosen ? 100 : 12}%"></div></div>
            <em class="mi-opt-pct">${hasP ? pct + '%' : isChosen ? 'gen' : '—'}</em>
          </li>`
        })
        .join('')}
    </ul>
  </article>`
}

export function renderDiff(diff = []) {
  if (!diff.length) return '<p class="mi-muted">No line changes.</p>'
  return `<pre class="mi-diff">${diff
    .map((d) => {
      const cls = d.kind === 'add' ? 'diff-add' : d.kind === 'del' ? 'diff-del' : 'diff-same'
      const prefix = d.kind === 'add' ? '+' : d.kind === 'del' ? '−' : ' '
      const codeHtml = d.line ? highlightTS(d.line) : ''
      return `<span class="${cls}"><i class="diff-sign">${prefix}</i>${codeHtml}</span>`
    })
    .join('\n')}</pre>`
}

export function createInspector(
  drawerEl,
  { onTalk, onOrder, onFocus, onClearFocus, onNotify, onApplied, onRumorsUpdated } = {},
) {
  let currentId = null
  let data = null
  let rumorData = null
  let streamData = null
  let activeTab = 'mind'
  let edgeFilter = 'all'
  let epFilterTopic = ''
  let epFilterWitnessed = false
  let epFilterMinConf = 'all'
  let busy = false
  let evolveOutput = null
  let draftProposal = null
  let refreshTimer = null

  function isOpen() {
    return !drawerEl.hidden
  }

  function close() {
    drawerEl.hidden = true
    currentId = null
    if (refreshTimer) {
      clearInterval(refreshTimer)
      refreshTimer = null
    }
    onClearFocus?.()
  }

  async function loadRumors({ silent = false } = {}) {
    try {
      const res = await fetch('/api/rumors')
      if (!res.ok) throw Error('Could not load valley rumors.')
      rumorData = await res.json()
      onRumorsUpdated?.(rumorData)
      if (isOpen()) render()
    } catch (e) {
      if (!silent && activeTab === 'chronicle') {
        drawerEl.innerHTML = `<div class="mi-shell"><div class="mi-top"><div><small>VALLEY CHRONICLE</small><h2>Unavailable</h2></div><button class="mi-close" data-mi="close" aria-label="Close">×</button></div><p>${esc(e.message)}</p></div>`
      }
    }
  }

  async function load(id, { silent = false, focusCamera = false } = {}) {
    if (!id) return
    currentId = id
    drawerEl.hidden = false
    if (!silent) {
      evolveOutput = null
      draftProposal = null
      drawerEl.innerHTML = `<div class="mi-shell"><div class="mi-top"><div><small>MIND INSPECTOR</small><h2>Loading…</h2></div><button class="mi-close" data-mi="close" aria-label="Close">×</button></div><p class="mi-muted">Reading live program, beliefs, and Tinker decisions…</p></div>`
    }
    try {
      const res = await fetch('/api/mind/' + encodeURIComponent(id))
      if (!res.ok) throw Error('Could not inspect resident.')
      data = await res.json()
      if (focusCamera) {
        onFocus?.({
          id: data.id,
          name: data.name,
          x: data.x,
          z: data.z,
          at: data.at,
          placeName: data.placeName,
        })
      }
      render()
    } catch (e) {
      if (!silent) {
        drawerEl.innerHTML = `<div class="mi-shell"><div class="mi-top"><div><small>MIND INSPECTOR</small><h2>Unavailable</h2></div><button class="mi-close" data-mi="close" aria-label="Close">×</button></div><p>${esc(e.message)}</p></div>`
      }
    }
  }

  async function loadStream({ silent = false } = {}) {
    try {
      const res = await fetch('/api/coding-stream')
      if (!res.ok) throw Error('Could not load live coding stream.')
      streamData = await res.json()
      if (isOpen()) render()
    } catch (e) {
      if (!silent && activeTab === 'stream') {
        drawerEl.innerHTML = `<div class="mi-shell"><div class="mi-top"><div><small>LIVE EPISTEMIC CODE STREAM</small><h2>Unavailable</h2></div><button class="mi-close" data-mi="close" aria-label="Close">×</button></div><p>${esc(e.message)}</p></div>`
      }
    }
  }

  async function triggerLiveRewrite(agentId = null) {
    if (busy) return
    busy = true
    render()
    try {
      const res = await fetch('/api/coding-stream/trigger', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(agentId ? { id: agentId } : {}),
      })
      const out = await res.json()
      if (out.stream) streamData = out.stream
      if (!res.ok || !out.ok) {
        const msg = out.error || out.result?.problems?.[0] || out.result?.reason || 'Live rewrite skipped.'
        onNotify?.(msg)
      } else {
        const swapped = out.stream?.events?.[0]
        onNotify?.(
          swapped
            ? swapped.name + ' rewrote epistemic code v' + swapped.version + ' · ' + (swapped.note || 'verified')
            : 'Autonomous epistemic rewrite hot-swapped.',
        )
        onApplied?.(swapped)
        if (currentId && agentId === currentId) await load(currentId, { silent: true })
      }
    } catch (e) {
      onNotify?.(e.message)
    } finally {
      busy = false
      render()
    }
  }

  function startRefreshLoop() {
    if (refreshTimer) clearInterval(refreshTimer)
    refreshTimer = setInterval(() => {
      if (!isOpen() || busy) return
      if (activeTab === 'chronicle') loadRumors({ silent: true })
      else if (activeTab === 'stream') loadStream({ silent: true })
      else if (currentId && activeTab === 'mind') {
        const activeEl = document.activeElement
        if (activeEl && drawerEl.contains(activeEl) && ['INPUT', 'SELECT', 'TEXTAREA'].includes(activeEl.tagName)) return
        load(currentId, { silent: true })
      }
    }, 3200)
  }

  function open(id, tab = 'mind', { focusCamera = true } = {}) {
    activeTab = tab
    load(id, { focusCamera })
    if (tab === 'chronicle' || !rumorData) loadRumors({ silent: true })
    if (tab === 'stream' || !streamData) loadStream({ silent: true })
    startRefreshLoop()
  }

  function openChronicle() {
    activeTab = 'chronicle'
    drawerEl.hidden = false
    if (!currentId) currentId = 'mira'
    if (!data) load(currentId, { silent: true })
    loadRumors({ silent: false })
    startRefreshLoop()
  }

  function openCodingStream() {
    activeTab = 'stream'
    drawerEl.hidden = false
    if (!currentId) currentId = 'mira'
    if (!data) load(currentId, { silent: true })
    loadStream({ silent: false })
    startRefreshLoop()
  }

  async function publishLivingBook(agentId) {
    const id = agentId || currentId || 'mira'
    if (busy) return
    busy = true
    render()
    try {
      const res = await fetch('/api/mind/' + encodeURIComponent(id) + '/publish-book', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ circulate: true }),
      })
      const out = await res.json()
      if (!res.ok || !out.ok) throw Error(out.error || 'Could not publish Living Script.')
      if (out.mind && id === currentId) data = out.mind
      if (out.stream) streamData = out.stream
      if (out.rumors) {
        rumorData = out.rumors
        onRumorsUpdated?.(rumorData)
      }
      const adopted = out.adoptions?.length ?? 0
      const rejected = out.rejections?.length ?? 0
      onNotify?.(
        `Published “${out.edition.title}” (G${out.edition.generation}) · ${adopted} adopted, ${rejected} declined on credibility`,
      )
      onApplied?.(out.edition)
    } catch (e) {
      onNotify?.(e.message)
    } finally {
      busy = false
      render()
    }
  }

  async function conveneOathTribunal(payload = {}) {
    if (busy) return
    busy = true
    render()
    try {
      const res = await fetch('/api/tribunal/convene', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const out = await res.json()
      if (!res.ok || !out.ok) throw Error(out.error || 'Could not convene Oath-Tribunal.')
      if (out.rumors) {
        rumorData = out.rumors
        onRumorsUpdated?.(rumorData)
      }
      if (out.liveCoding) streamData = out.liveCoding
      const tr = out.tribunal
      onNotify?.(
        `Crown Bridge Oath-Tribunal: ${tr.accused.name} censured · ${tr.allegianceSwings.length} villagers lean ${tr.favoredHouseName}`,
      )
      if (currentId) await load(currentId, { silent: true })
    } catch (e) {
      onNotify?.(e.message)
    } finally {
      busy = false
      render()
    }
  }

  async function triggerValleyAction(endpoint, label) {
    if (busy) return
    busy = true
    render()
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      })
      const out = await res.json()
      if (!res.ok || !out.ok) throw Error(out.error || label + ' failed.')
      if (out.rumors) {
        rumorData = out.rumors
        onRumorsUpdated?.(rumorData)
      }
      if (out.incident) onNotify?.('Incident: ' + out.incident.title + ' (' + out.incident.siteName + ')')
      else if (out.move) onNotify?.('Marshal Vey tasked ' + out.move.orderTargetName + ' -> ' + out.move.destinationName)
    } catch (e) {
      onNotify?.(e.message)
    } finally {
      busy = false
      render()
    }
  }

  async function runEvolve(payload) {
    if (!currentId || busy) return
    busy = true
    render()
    try {
      const res = await fetch('/api/mind/' + encodeURIComponent(currentId) + '/evolve', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const out = await res.json()
      if (!res.ok || !out.ok) throw Error(out.error || 'Evolution failed.')
      if (payload.mode === 'rehearse') {
        evolveOutput = { kind: 'rehearse', ...out }
      } else if (payload.mode === 'draft') {
        draftProposal = out
        evolveOutput = { kind: 'draft', ...out }
      } else if (payload.mode === 'apply') {
        draftProposal = null
        evolveOutput = { kind: 'apply', ...out }
        if (out.mind) data = out.mind
        onNotify?.(data.name + ' hot-swapped to routine v' + out.version + '.')
        onApplied?.(data)
      }
    } catch (e) {
      evolveOutput = { kind: 'error', error: e.message }
    } finally {
      busy = false
      render()
    }
  }

  function renderEpistemicSection(m) {
    const ep = m.epistemic
    if (!ep) return ''
    const sum = ep.summary ?? {}
    const creds = ep.credibility ?? []
    const conflicts = ep.contradictions ?? []
    const contracts = ep.contracts ?? []
    const minScore = epFilterMinConf === 'certain' ? 0.9 : epFilterMinConf === 'likely' ? 0.65 : epFilterMinConf === 'doubtful' ? 0.3 : 0
    const topicLower = epFilterTopic.trim().toLowerCase()
    const filteredRecords = (ep.records ?? []).filter((r) => {
      if (epFilterWitnessed && !r.witnessed) return false
      if ((r.confidenceScore ?? 0) < minScore) return false
      if (topicLower) {
        const hay = [r.topic, r.claim, r.person, r.source, r.at].filter(Boolean).join(' ').toLowerCase()
        if (!hay.includes(topicLower)) return false
      }
      return true
    })
    const queryPreview = `ctx.epistemic.query({${[
      topicLower ? ` topic: "${epFilterTopic.trim()}"` : '',
      epFilterWitnessed ? ' witnessedOnly: true' : '',
      epFilterMinConf !== 'all' ? ` minConfidence: "${epFilterMinConf}"` : '',
    ]
      .filter(Boolean)
      .join(',')} })`

    const lineage = ep.codeLineage ?? m.codeLineage ?? null
    const adoptedCount = sum.adoptedCount ?? 0
    const canTribunal = Boolean(ep.canConveneTribunal || conflicts.length > 0 || (sum.breachedContractsCount ?? 0) > 0)

    return `
      <section class="mi-block mi-epistemic-box">
        <div class="mi-code-head">
          <h3>Epistemic Database &amp; Credibility</h3>
          ${
            m.liveCoding
              ? `<span class="mi-pill mi-stage-${esc(m.liveCoding.stage || 'idle')}">⌘ ${esc(m.liveCoding.active ? 'coding…' : m.liveCoding.stage || 'idle')}</span>`
              : ''
          }
        </div>
        ${
          lineage || adoptedCount > 0
            ? `<div class="mi-lineage-banner">
                <span class="mi-pill mi-pill-cyan">📖 ${lineage?.authored ? 'Author' : 'Lineage'} · G${esc(lineage?.generation ?? 1)}</span>
                <span class="mi-tiny"><strong>${esc(lineage?.title || m.name + '’s Canon')}</strong>${lineage && !lineage.authored ? ' from ' + esc(lineage.authorName) : ''}${adoptedCount > 0 ? ' · <b>Spread ×' + esc(adoptedCount) + '</b>' : ''}</span>
              </div>`
            : ''
        }
        <div class="mi-ep-stats">
          <span><b>${esc(sum.firsthandCount ?? 0)}</b> firsthand</span>
          <span><b>${esc(sum.hearsayCount ?? 0)}</b> hearsay</span>
          <span class="${(sum.contradictionsCount ?? 0) > 0 ? 'ep-warn' : ''}"><b>${esc(sum.contradictionsCount ?? 0)}</b> conflicts</span>
          <span><b>${esc(sum.activeContractsCount ?? 0)}</b> compacts</span>
        </div>
        <div class="mi-btn-row">
          <button class="mi-cyan-btn" data-mi="publish-book:${esc(m.id)}" ${busy ? 'disabled' : ''}>📖 Publish Living Script</button>
          ${
            canTribunal
              ? `<button class="mi-tribunal-btn" data-mi="convene-tribunal:${esc(conflicts[0]?.topic || '')}" ${busy ? 'disabled' : ''}>⚖ Convene Oath-Tribunal</button>`
              : ''
          }
        </div>

        <div class="mi-subhead">Bayesian Witness Credibility</div>
        ${
          creds.length
            ? `<div class="mi-cred-list">${creds
                .slice(0, 6)
                .map((c) => {
                  const pct = Math.round((c.score ?? 0.5) * 100)
                  return `<div class="mi-cred-row">
                    <div class="mi-cred-top">
                      <span><button class="mi-link" data-mi="inspect:${esc(c.personId)}">${esc(c.name)}</button></span>
                      <span class="mi-cred-badge cred-${esc(c.label)}">${esc(c.label)} · ${pct}%</span>
                    </div>
                    <div class="mi-bar-track"><div class="mi-bar-fill cred-fill-${esc(c.label)}" style="width:${Math.max(4, pct)}%"></div></div>
                    <small class="mi-muted mi-tiny">Kept ${esc(c.keptLoans)} · Broken ${esc(c.brokenLoans)} · Firsthand ${esc(c.firsthandCount)} · Hearsay ${esc(c.hearsayCount)}${c.contradictionsCount ? ' · Conflicts ' + esc(c.contradictionsCount) : ''}</small>
                  </div>`
                })
                .join('')}</div>`
            : '<p class="mi-muted mi-tiny">No witnesses scored yet.</p>'
        }

        ${
          conflicts.length
            ? `<div class="mi-subhead">Detected Contradictions (${conflicts.length})</div>
               <div class="mi-list">${conflicts
                 .slice(0, 4)
                 .map(
                   (cf) => `<article class="mi-conflict-card">
                     <div class="mi-card-head">
                       <strong>${esc(cf.topic)}</strong>
                       <span class="mi-pill mi-pill-red">${esc(cf.kind)} · ${esc(cf.severity)}</span>
                     </div>
                     <p class="mi-tiny">${esc(cf.summary)}</p>
                     <div class="mi-conflict-pair">
                       <small>A (${esc(cf.claimA.source)} · H${esc(cf.claimA.hour)}): “${esc(cf.claimA.text)}”</small>
                       <small>B (${esc(cf.claimB.source)} · H${esc(cf.claimB.hour)}): “${esc(cf.claimB.text)}”</small>
                     </div>
                   </article>`,
                 )
                 .join('')}</div>`
            : ''
        }

        <div class="mi-subhead">Social Contracts &amp; Compacts (${contracts.length})</div>
        ${
          contracts.length
            ? `<div class="mi-list">${contracts
                .slice(0, 5)
                .map(
                  (ct) => `<article class="mi-contract-card risk-${esc(ct.breachRisk)}">
                    <div class="mi-card-head">
                      <strong>${esc(ct.title)}</strong>
                      <span class="mi-pill ${['breached', 'high'].includes(ct.breachRisk) ? 'mi-pill-red' : ct.status === 'kept' ? 'mi-pill-tinker' : 'mi-pill-gold'}">${esc(ct.status)} · risk ${esc(ct.breachRisk)}</span>
                    </div>
                    <p class="mi-tiny">${esc(ct.summary)}</p>
                    <small class="mi-muted mi-tiny">Due H${esc(ct.due)} · Witnesses (${esc(ct.witnessCount)}): ${(ct.witnesses ?? []).map((w) => esc(w.name)).join(', ')}</small>
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted mi-tiny">No witnessed compacts or promises on record yet.</p>'
        }

        <div class="mi-subhead">Epistemic Query Console</div>
        <div class="mi-ep-query">
          <input type="text" id="mi-ep-topic" value="${esc(epFilterTopic)}" placeholder="Filter topic, place, or witness…" />
          <div class="mi-ep-controls">
            <label><input type="checkbox" id="mi-ep-witnessed" ${epFilterWitnessed ? 'checked' : ''} /> Witnessed only</label>
            <select id="mi-ep-conf">
              <option value="all" ${epFilterMinConf === 'all' ? 'selected' : ''}>Any confidence</option>
              <option value="doubtful" ${epFilterMinConf === 'doubtful' ? 'selected' : ''}>≥ doubtful</option>
              <option value="likely" ${epFilterMinConf === 'likely' ? 'selected' : ''}>≥ likely</option>
              <option value="certain" ${epFilterMinConf === 'certain' ? 'selected' : ''}>certain only</option>
            </select>
          </div>
          <code class="mi-query-preview">${esc(queryPreview)} → ${filteredRecords.length} rows</code>
        </div>
        ${
          filteredRecords.length
            ? `<div class="mi-list">${filteredRecords
                .slice(0, 6)
                .map(
                  (r) => `<div class="mi-mem">
                    <span>H${esc(r.hour)} · ${esc(r.source)} · ${r.witnessed ? 'firsthand' : 'hearsay'} · ${esc(r.confidence)}</span>
                    <p>${esc(r.claim)}</p>
                  </div>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted mi-tiny">No private records match this epistemic query.</p>'
        }
      </section>
    `
  }

  function renderMindTab(m) {
    const thoughts = m.thoughts ?? []
    const beliefs = m.beliefs ?? []
    const promises = m.promises ?? []
    const memories = m.memories ?? []
    return `
      <section class="mi-block">
        <div class="mi-kv-row">
          <div><small>ALLEGIANCE</small><strong class="mi-side-${esc(m.allegiance?.side || 'vale')}">${esc(m.allegiance?.label || 'Undecided')}</strong></div>
          <div><small>GOAL</small><span>${esc(m.goal || 'At ease')}</span></div>
        </div>
        ${m.allegiance?.basis ? `<p class="mi-muted mi-tiny">${esc(m.allegiance.basis)}</p>` : ''}
        <div class="mi-oath"><small>OATH</small><p>${esc(m.oath || 'No sworn oath.')}</p></div>
        ${m.order ? `<div class="mi-order"><small>STANDING ORDER</small><p>⚑ ${esc(m.order)}</p></div>` : ''}
        ${m.thinking ? `<div class="mi-thinking-banner"><span class="mi-pulse"></span>Tinker deciding: “${esc(m.thinking.question)}”</div>` : ''}
        ${m.fault ? `<div class="mi-fault">⚠ Program fault: ${esc(m.fault)}</div>` : ''}
      </section>

      ${renderEpistemicSection(m)}

      <section class="mi-block">
        <h3>Scored Decisions <span class="mi-count">${thoughts.length}</span></h3>
        ${
          thoughts.length
            ? thoughts.map(renderThought).join('')
            : '<p class="mi-muted">No weighed decisions yet. Run the clock or speak with them to trigger live Tinker logprob scoring.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Beliefs <span class="mi-count">${beliefs.length}</span></h3>
        ${
          beliefs.length
            ? `<div class="mi-list">${beliefs
                .map(
                  (b) =>
                    `<div class="mi-card"><div class="mi-card-head"><strong>${esc(b.topic)}</strong><span class="mi-pill">${esc(b.confidence || 'held')}</span></div><p>${esc(b.claim)}</p>${b.reason ? `<small class="mi-muted">${esc(b.reason)}</small>` : ''}</div>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No revised beliefs recorded yet.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Promises &amp; Memories <span class="mi-count">${promises.length + memories.length}</span></h3>
        ${
          promises.length
            ? `<div class="mi-subhead">Promises</div><div class="mi-list">${promises
                .map((p) => `<div class="mi-mem"><span>Hour ${esc(p.hour)} · ${esc(p.person || 'Witnessed')}</span><p>${esc(p.text)}</p></div>`)
                .join('')}</div>`
            : ''
        }
        ${
          memories.length
            ? `<div class="mi-subhead">Recent Memory Log</div><div class="mi-list">${memories
                .slice(0, 8)
                .map(
                  (r) =>
                    `<div class="mi-mem"><span>Hour ${esc(r.hour)} · ${esc(r.source)}${r.person ? ' · ' + esc(r.person) : ''}</span><p>${esc(r.text)}</p></div>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No recorded memories yet.</p>'
        }
      </section>
    `
  }

  let streamEs = null
  function ensureStreamSse() {
    if (typeof EventSource === 'undefined' || streamEs) return
    try {
      const es = new EventSource('/api/coding-stream?stream=1')
      streamEs = es
      es.addEventListener('snapshot', (e) => {
        try {
          streamData = JSON.parse(e.data)
          if (isOpen() && activeTab === 'stream') render()
        } catch {}
      })
      es.addEventListener('code', (e) => {
        try {
          const msg = JSON.parse(e.data)
          if (msg?.snapshot) streamData = msg.snapshot
          if (isOpen() && activeTab === 'stream') render()
        } catch {}
      })
      es.onerror = () => {
        es.close()
        streamEs = null
      }
    } catch {
      // fallback polling
    }
  }

  async function rollbackMind(id, version = undefined) {
    if (!id || id === 'commander') return
    busy = true
    render()
    try {
      const res = await fetch('/api/mind/' + encodeURIComponent(id) + '/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(version !== undefined ? { version } : {}),
      })
      const out = await res.json()
      if (!res.ok || !out.ok) {
        evolveOutput = { kind: 'error', error: out.error || 'Rollback failed.' }
      } else {
        if (out.mind) data = out.mind
        if (out.stream) streamData = out.stream
        evolveOutput = { kind: 'apply', version: out.version, diff: [] }
        onUpdate?.()
      }
    } catch (err) {
      evolveOutput = { kind: 'error', error: err.message }
    } finally {
      busy = false
      render()
    }
  }

  function renderCodeTab(m) {
    const methods = Object.entries(m.methods ?? {})
    const learned = m.learned ?? []
    const canRollback = m.id !== 'commander' && ((m.stats?.version ?? 1) > 1 || (m.revisions?.length ?? 0) > 0)
    return `
      <section class="mi-block">
        <div class="mi-code-head">
          <h3>routine.ts</h3>
          <div style="display:flex;gap:6px;align-items:center">
            <span class="mi-pill">v${esc(m.stats?.version ?? 1)} · ${m.status?.running ? 'Actor live' : 'Standby'}</span>
            ${canRollback ? `<button class="mi-mini-btn" data-mi="rollback:" ${busy ? 'disabled' : ''} title="Roll back to previous accepted routine">⟲ Rollback</button>` : ''}
          </div>
        </div>
        <pre class="mi-code">${highlightTS(m.routine)}</pre>
      </section>

      <section class="mi-block">
        <h3>Event Listeners <span class="mi-count">${methods.length}</span></h3>
        <div class="mi-listeners">
          ${methods
            .map(
              ([name, body]) =>
                `<details class="mi-listener"><summary><span>${esc(name)}</span><small>async (event)</small></summary><pre class="mi-code">${highlightTS(body)}</pre></details>`,
            )
            .join('')}
        </div>
      </section>

      ${
        learned.length
          ? `<section class="mi-block"><h3>Learned Living Books <span class="mi-count">${learned.length}</span></h3>${learned
              .map(
                (b) =>
                  `<details class="mi-listener"><summary><span>${esc(b.title)}</span><small>${esc(b.hook || 'routine')}</small></summary><p class="mi-muted">${esc(b.verse)}</p>${b.body ? `<pre class="mi-code">${highlightTS(b.body)}</pre>` : ''}</details>`,
              )
              .join('')}</section>`
          : ''
      }

      <section class="mi-block">
        <h3>Live Actor State (ctx.state)</h3>
        <pre class="mi-code mi-json">${esc(JSON.stringify(m.state ?? {}, null, 2))}</pre>
      </section>
    `
  }

  function renderEvolveTab(m) {
    const canEvolve = m.id !== 'commander'
    return `
      <section class="mi-block">
        <h3>Yard Rehearsal</h3>
        <p class="mi-muted">Test ${esc(m.name)}'s live TypeScript routine in an isolated fictional yard before committing changes.</p>
        <div class="mi-btn-row">
          <button data-mi="rehearse:quiet" ${busy ? 'disabled' : ''}>▶ Quiet Yard</button>
          <button data-mi="rehearse:hungry" ${busy ? 'disabled' : ''}>▶ Hungry Allies</button>
          <button data-mi="rehearse:rumour" ${busy ? 'disabled' : ''}>▶ Road Rumour</button>
        </div>
      </section>

      ${
        canEvolve
          ? `<section class="mi-block">
        <h3>Evolve with Tinker Architect</h3>
        <p class="mi-muted">Describe a behavioral change in plain English. Tinker drafts TypeScript, compiles it, rehearses it in the yard, and shows the diff.</p>
        <textarea id="mi-evolve-prompt" rows="3" placeholder="e.g. Share spare loaves with hungry allies at the bridge, and hold position if a red scout shouts a rumour."></textarea>
        <div class="mi-btn-row">
          <button class="mi-accent-btn" data-mi="draft" ${busy ? 'disabled' : ''}>${busy ? 'Tinker thinking…' : '✧ Draft with Tinker'}</button>
        </div>
      </section>`
          : ''
      }

      ${
        evolveOutput
          ? `<section class="mi-block mi-result">
        ${
          evolveOutput.kind === 'error'
            ? `<div class="mi-fault">⚠ ${esc(evolveOutput.error)}</div>`
            : evolveOutput.kind === 'rehearse'
              ? `<h3>Rehearsal Receipt · ${esc(evolveOutput.scenario)}</h3>
                 <p class="mi-muted">Simulated ${esc(evolveOutput.result.seconds)} s in fictional yard (${esc(evolveOutput.result.did?.length ?? 0)} actions).</p>
                 <pre class="mi-code mi-json">${esc(JSON.stringify(evolveOutput.result, null, 2))}</pre>`
              : evolveOutput.kind === 'draft'
                ? `<h3>Tinker Draft Ready</h3>
                   <p>${esc(evolveOutput.note)}</p>
                   <div class="mi-subhead">Proposed Diff</div>
                   ${renderDiff(evolveOutput.diff)}
                   <div class="mi-subhead">Yard Rehearsal Passed (${esc(evolveOutput.rehearsal?.did?.length ?? 0)} actions)</div>
                   <div class="mi-btn-row">
                     <button class="mi-accent-btn" data-mi="apply" ${busy ? 'disabled' : ''}>✓ Hot-Swap Live Routine</button>
                     <button data-mi="discard-draft" ${busy ? 'disabled' : ''}>Discard</button>
                   </div>`
                : `<h3>Live Routine Updated (v${esc(evolveOutput.version)})</h3>
                   <p class="mi-muted">Hot-swapped into the running sandbox actor.</p>
                   ${renderDiff(evolveOutput.diff)}`
        }
      </section>`
          : ''
      }

      ${
        m.revisions?.length
          ? `<section class="mi-block"><h3>Revision History</h3>${m.revisions
              .map(
                (r) =>
                  `<details class="mi-listener"><summary><span>v${esc(r.version)} · ${esc(r.note)}</span><span style="display:inline-flex;gap:6px;align-items:center"><small>${new Date(r.at).toLocaleTimeString()}</small>${m.id !== 'commander' ? `<button type="button" class="mi-mini-btn" data-mi="rollback:${esc(r.version)}" ${busy ? 'disabled' : ''}>⟲ Restore</button>` : ''}</span></summary>${renderDiff(r.diff)}</details>`,
              )
              .join('')}</section>`
          : ''
      }
    `
  }

  function renderChronicleTab() {
    const r = rumorData
    if (!r) return '<p class="mi-muted">Gathering valley dispatches, rumors, and Redhaven movements…</p>'
    const veyMoves = r.veyMoves ?? []
    const latestVey = veyMoves[0] ?? null
    const tribunals = r.tribunals ?? []
    const pendingCases = (r.pendingTribunalCases ?? []).filter((c) => !c.adjudicated)
    const incidents = r.incidents ?? []
    const rumors = r.rumors ?? []
    const edges = (r.edges ?? []).filter((e) => edgeFilter === 'all' || e.kind === edgeFilter)
    const trustCount = (r.edges ?? []).filter((e) => e.kind === 'trust').length
    const rivalCount = (r.edges ?? []).filter((e) => e.kind === 'rivalry').length
    const gossipCount = (r.edges ?? []).filter((e) => e.kind === 'gossip').length
    const lineageCount = (r.edges ?? []).filter((e) => e.kind === 'lineage').length
    const tribunalArcCount = (r.edges ?? []).filter((e) => e.kind === 'tribunal').length

    return `
      <section class="mi-block">
        <div class="mi-btn-row">
          <button class="mi-accent-btn" data-mi="trigger-incident" ${busy ? 'disabled' : ''}>${busy ? 'Tinker weaving…' : '✧ Spark Valley Incident'}</button>
          <button class="mi-red-btn" data-mi="trigger-vey" ${busy ? 'disabled' : ''}>⚑ Marshal Vey Move</button>
          <button class="mi-tribunal-btn" data-mi="convene-tribunal:" ${busy ? 'disabled' : ''}>⚖ Convene Oath-Tribunal</button>
        </div>
      </section>

      <section class="mi-block">
        <h3>Crown Bridge Oath-Tribunals <span class="mi-count">${tribunals.length}</span></h3>
        ${
          pendingCases.length
            ? `<div class="mi-pending-case">
                <small class="mi-tiny">⚖ Ready for public proof: <strong>${esc(pendingCases[0].topic)}</strong> (${esc(pendingCases[0].witnessCount)} witness${pendingCases[0].witnessCount === 1 ? '' : 'es'})</small>
                <button class="mi-mini-btn mi-tribunal-btn" data-mi="convene-tribunal:${esc(pendingCases[0].topic)}" ${busy ? 'disabled' : ''}>Convene</button>
              </div>`
            : ''
        }
        ${
          tribunals.length
            ? `<div class="mi-list">${tribunals
                .slice(0, 4)
                .map(
                  (tr) => `<article class="mi-tribunal-card">
                    <div class="mi-card-head">
                      <strong>⚖ ${esc(tr.topic)} · H${esc(tr.hour)}</strong>
                      <span class="mi-pill mi-pill-gold">${esc(tr.favoredHouseName)} · ${tr.auto ? 'auto' : 'convened'}</span>
                    </div>
                    <p class="mi-tiny">${esc(tr.verdict)}</p>
                    <div class="mi-badges">
                      <span class="mi-pill mi-pill-red">Censured: ${tr.accused?.id ? `<button class="mi-link" data-mi="inspect:${esc(tr.accused.id)}">${esc(tr.accused.name)}</button>` : esc(tr.accused?.name)} (${tr.avgAccusedDelta >= 0 ? '+' : ''}${Math.round((tr.avgAccusedDelta ?? 0) * 100)}%)</span>
                      <span class="mi-pill mi-pill-cyan">Vindicated: ${tr.vindicated?.id ? `<button class="mi-link" data-mi="inspect:${esc(tr.vindicated.id)}">${esc(tr.vindicated.name)}</button>` : esc(tr.vindicated?.name)} (${tr.avgVindicatedDelta >= 0 ? '+' : ''}${Math.round((tr.avgVindicatedDelta ?? 0) * 100)}%)</span>
                      <span class="mi-pill">${esc(tr.allegianceSwings?.length ?? 0)} villagers swung</span>
                    </div>
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No Crown Bridge Oath-Tribunals convened yet. Tribunals convene automatically when a major contradiction or broken compact hits ≥ 2 witnesses, or via Convene Oath-Tribunal.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Marshal Vey’s Counter-Campaign <span class="mi-count">${veyMoves.length}</span></h3>
        ${
          latestVey
            ? `<article class="mi-vey-card">
                <div class="mi-card-head">
                  <strong>Hour ${esc(latestVey.hour)} · Redhaven Directive</strong>
                  <span class="mi-pill mi-pill-red">${esc(latestVey.source || 'tinker')}</span>
                </div>
                <p class="mi-vey-quote">“${esc(latestVey.assessment)}”</p>
                <div class="mi-vey-row">
                  <span>⚑ Ordered <button class="mi-link" data-mi="inspect:${esc(latestVey.orderTarget)}">${esc(latestVey.orderTargetName)}</button> → <b>${esc(latestVey.destinationName)}</b></span>
                  <small>${esc(latestVey.orderText)}</small>
                </div>
                <div class="mi-vey-row">
                  <span>✦ ${latestVey.disinfo?.lieutenantName ? esc(latestVey.disinfo.lieutenantName) + ' laundered disinfo' : 'Planted whisper'} at <b>${esc(latestVey.propagandaSiteName)}</b></span>
                  <small>“${esc(latestVey.propagandaRumor)}”</small>
                </div>
                ${
                  latestVey.disinfo?.trueAnchor
                    ? `<div class="mi-disinfo-box">
                        <small><b>True anchor:</b> ${esc(latestVey.disinfo.trueAnchor)}</small>
                        <small><b>Injected falsehood:</b> ${esc(latestVey.disinfo.fabricatedClaim)}</small>
                      </div>`
                    : ''
                }
              </article>
              ${
                veyMoves.length > 1
                  ? `<details class="mi-listener"><summary><span>Earlier Redhaven Schemes</span><small>${veyMoves.length - 1} prior</small></summary><div class="mi-list">${veyMoves
                      .slice(1, 6)
                      .map(
                        (v) =>
                          `<div class="mi-mem"><span>Hour ${esc(v.hour)} · ${esc(v.orderTargetName)} → ${esc(v.destinationName)}</span><p>${esc(v.propagandaRumor)}</p></div>`,
                      )
                      .join('')}</div></details>`
                  : ''
              }`
            : '<p class="mi-muted">Marshal Vey watches Crown Bridge from Redhaven. Run the clock to the next hour (or press Marshal Vey Move) to witness his adaptive counter-strategy.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Living Rumor Mutations <span class="mi-count">${rumors.length}</span></h3>
        ${
          rumors.length
            ? `<div class="mi-list">${rumors
                .slice(0, 6)
                .map(
                  (rm) => `<article class="mi-rumor-card mi-rumor-${esc(rm.kind || 'gossip')}">
                    <div class="mi-card-head">
                      <strong>${esc(rm.originSiteName || rm.originSite)} · ${esc(rm.originator)}</strong>
                      <span class="mi-pill ${rm.kind === 'propaganda' ? 'mi-pill-red' : 'mi-pill-violet'}">${esc(rm.kind)} · ${(rm.carriers ?? []).length} heard</span>
                    </div>
                    <div class="mi-hop-origin"><small>ORIGIN (H${esc(rm.originHour)})</small><p>“${esc(rm.originalText)}”</p></div>
                    ${
                      (rm.hops ?? []).length
                        ? `<ol class="mi-hops">${rm.hops
                            .map(
                              (h) => `<li>
                                <div class="mi-hop-head">
                                  <span>${h.fromId ? `<button class="mi-link" data-mi="inspect:${esc(h.fromId)}">${esc(h.from)}</button>` : esc(h.from)} → ${h.toId ? `<button class="mi-link" data-mi="inspect:${esc(h.toId)}">${esc(h.to)}</button>` : esc(h.to)}</span>
                                  <em class="mi-mut-tag">${esc(h.mutation || 'retold')}</em>
                                </div>
                                <p>“${esc(h.text)}”</p>
                              </li>`,
                            )
                            .join('')}</ol>`
                        : '<p class="mi-muted mi-tiny">Spreading locally — run the clock to watch it mutate down the road.</p>'
                    }
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">The valley roads are quiet for now.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Emergent Valley Incidents <span class="mi-count">${incidents.length}</span></h3>
        ${
          incidents.length
            ? `<div class="mi-list">${incidents
                .slice(0, 6)
                .map(
                  (inc) => `<article class="mi-inc-card">
                    <div class="mi-card-head">
                      <strong>${esc(inc.title)}</strong>
                      <span class="mi-pill">H${esc(inc.hour)} · ${esc(inc.siteName)}</span>
                    </div>
                    <p>${esc(inc.summary)}</p>
                    <div class="mi-badges">
                      ${inc.stockDelta ? `<span class="mi-pill ${inc.stockDelta < 0 ? 'mi-pill-red' : 'mi-pill-gold'}">Stores ${inc.stockDelta > 0 ? '+' : ''}${esc(inc.stockDelta)}</span>` : ''}
                      ${inc.moraleDelta ? `<span class="mi-pill">Morale ${inc.moraleDelta > 0 ? '+' : ''}${esc(inc.moraleDelta)}</span>` : ''}
                      ${inc.scriptTitle ? `<span class="mi-pill mi-pill-tinker">✦ Living Script: ${esc(inc.scriptTitle)}</span>` : ''}
                    </div>
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No major valley incidents recorded yet. Incidents fire automatically every two hours or via Spark Valley Incident.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Social Web Arcs <span class="mi-count">${(r.edges ?? []).length}</span></h3>
        <div class="mi-arc-legend">
          <button class="${edgeFilter === 'all' ? 'selected' : ''}" data-mi="edge:all">All (${(r.edges ?? []).length})</button>
          <button class="arc-trust ${edgeFilter === 'trust' ? 'selected' : ''}" data-mi="edge:trust">● Trust (${trustCount})</button>
          <button class="arc-rivalry ${edgeFilter === 'rivalry' ? 'selected' : ''}" data-mi="edge:rivalry">● Rivalry (${rivalCount})</button>
          <button class="arc-gossip ${edgeFilter === 'gossip' ? 'selected' : ''}" data-mi="edge:gossip">● Gossip (${gossipCount})</button>
          <button class="arc-lineage ${edgeFilter === 'lineage' ? 'selected' : ''}" data-mi="edge:lineage">● Lineage (${lineageCount})</button>
          <button class="arc-tribunal ${edgeFilter === 'tribunal' ? 'selected' : ''}" data-mi="edge:tribunal">● Tribunal (${tribunalArcCount})</button>
        </div>
        <p class="mi-muted mi-tiny">Toggle <strong>Mind Lens (V)</strong> to see glowing 3D aerial arcs overhead in the valley.</p>
        <div class="mi-list">
          ${edges
            .slice(0, 14)
            .map(
              (e) => `<div class="mi-edge-row mi-edge-${esc(e.kind)}">
                <span><button class="mi-link" data-mi="inspect:${esc(e.from)}">${esc(e.fromName)}</button> → <button class="mi-link" data-mi="inspect:${esc(e.to)}">${esc(e.toName)}</button></span>
                <small>${esc(e.label)}</small>
              </div>`,
            )
            .join('')}
        </div>
      </section>
    `
  }

  function renderStreamTab() {
    ensureStreamSse()
    const st = streamData
    if (!st) return '<p class="mi-muted">Listening to Greyvale’s autonomous epistemic coders…</p>'
    const agents = st.agents ?? []
    const events = st.events ?? []
    const lineage = st.codeLineage ?? { totalEditions: 0, totalAdoptions: 0, totalRejections: 0, editions: [] }
    const editions = lineage.editions ?? []
    const knowledge = st.knowledge ?? { count: 0, entries: [] }
    return `
      <section class="mi-block">
        <div class="mi-ep-stats">
          <span><b>${esc(st.activeCount ?? 0)}</b> coding now</span>
          <span><b>${esc(st.totalSwaps ?? 0)}</b> hot-swaps</span>
          <span><b>${esc(lineage.totalEditions ?? 0)}</b> editions</span>
          <span><b>${esc(knowledge.count ?? 0)}</b> lessons</span>
        </div>
        <div class="mi-btn-row">
          <button class="mi-accent-btn" data-mi="trigger-code:" ${busy ? 'disabled' : ''}>${busy ? 'Synthesizing &amp; rehearsing…' : '⌘ Trigger Epistemic Rewrite'}</button>
          <button class="mi-cyan-btn" data-mi="publish-book:${esc(currentId || 'mira')}" ${busy ? 'disabled' : ''}>📖 Publish Living Script</button>
          <button data-mi="refresh" ${busy ? 'disabled' : ''}>↻ Refresh</button>
        </div>
      </section>

      <section class="mi-block">
        <h3>Valley Epistemic Playbook <span class="mi-count">${knowledge.count ?? 0}</span></h3>
        ${
          knowledge.entries?.length
            ? `<div class="mi-list">${knowledge.entries
                .slice(0, 6)
                .map(
                  (k) => `<article class="mi-stream-card ${k.outcome === 'rejected' ? 'mi-stream-rejected' : 'mi-stream-swapped'}">
                    <div class="mi-card-head">
                      <span class="mi-pill ${k.outcome === 'rejected' ? 'mi-pill-red' : 'mi-pill-tinker'}">${esc(k.category)}</span>
                      <small class="mi-muted">${esc((k.authors || []).slice(0, 2).join(', ') || 'Valley')}${k.observations > 1 ? ` · ×${k.observations}` : ''}</small>
                    </div>
                    <p class="mi-tiny">${esc(k.rule)}</p>
                    ${k.evidence ? `<small class="mi-muted mi-tiny">${esc(k.evidence)}</small>` : ''}
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">Verified epistemic audits, Living Scripts, and tribunal lessons accumulate here across the valley.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Viral Living Books &amp; Code Lineage <span class="mi-count">${editions.length}</span></h3>
        ${
          editions.length
            ? `<div class="mi-list">${editions
                .slice(0, 6)
                .map(
                  (ed) => `<article class="mi-book-card">
                    <div class="mi-card-head">
                      <strong>📖 ${esc(ed.title)}</strong>
                      <span class="mi-pill mi-pill-cyan">G${esc(ed.generation)} · spread ×${esc(ed.spreadCount)}</span>
                    </div>
                    <p class="mi-tiny">${esc(ed.ruleSummary)}</p>
                    <small class="mi-muted mi-tiny">Author: <button class="mi-link" data-mi="inspect:${esc(ed.authorId)}">${esc(ed.authorName)}</button>${ed.rootAuthorId && ed.rootAuthorId !== ed.authorId ? ` · Lineage root: <button class="mi-link" data-mi="inspect:${esc(ed.rootAuthorId)}">${esc(ed.rootAuthorName)}</button>` : ''} · H${esc(ed.publishedHour)} (${esc(ed.siteName)})</small>
                    ${
                      ed.adopters?.length
                        ? `<div class="mi-badges">${ed.adopters
                            .map(
                              (ad) =>
                                `<button class="mi-pill mi-pill-tinker mi-pill-btn" data-mi="inspect:${esc(ad.readerId)}" title="Focus camera &amp; inspect ${esc(ad.name)}">✓ ${esc(ad.name)} (${Math.round((ad.credibilityScore ?? 0.6) * 100)}%)</button>`,
                            )
                            .join('')}</div>`
                        : ''
                    }
                    ${
                      ed.rejections?.length
                        ? `<div class="mi-badges">${ed.rejections
                            .map(
                              (rj) =>
                                `<button class="mi-pill mi-pill-red mi-pill-btn" data-mi="inspect:${esc(rj.readerId)}" title="Focus camera &amp; inspect ${esc(rj.name)}">✕ ${esc(rj.name)} declined (${Math.round((rj.credibilityScore ?? 0.3) * 100)}%)</button>`,
                            )
                            .join('')}</div>`
                        : ''
                    }
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No viral Living Script editions published yet. When an epistemic rewrite succeeds (or via Publish Living Script), verified code spreads across trusted valley neighbors.</p>'
        }
      </section>

      <section class="mi-block">
        <h3>Live Coding Fleet <span class="mi-count">${agents.length}</span></h3>
        <div class="mi-list">
          ${agents
            .map(
              (ag) => `<article class="mi-coder-card">
                <div class="mi-card-head">
                  <span><button class="mi-link" data-mi="inspect:${esc(ag.agentId)}"><strong>${esc(ag.name)}</strong></button> <small class="mi-muted">· ${esc(ag.rank)} (${esc(ag.siteName)})</small></span>
                  <span class="mi-pill mi-stage-${esc(ag.active ? 'coding' : ag.stage || 'idle')}">${ag.active ? '● coding' : esc(ag.stage || 'idle')} · v${esc(ag.version)}</span>
                </div>
                ${
                  ag.codeLineage || ag.spreadCount > 0
                    ? `<div class="mi-badges"><span class="mi-pill mi-pill-cyan">📖 ${ag.spreadCount > 0 ? 'Spread ×' + esc(ag.spreadCount) : 'From ' + esc(ag.codeLineage.authorName)} · G${esc(ag.codeLineage?.generation ?? 1)}</span></div>`
                    : ''
                }
                ${ag.lastReason ? `<p class="mi-tiny mi-muted">Last trigger: ${esc(ag.lastReason)}</p>` : '<p class="mi-tiny mi-muted">Watching private memories, rumors &amp; social compacts…</p>'}
                <div class="mi-coder-foot">
                  <small class="mi-muted">Swaps ${esc(ag.acceptedSyntheses ?? 0)} · Rejects ${esc(ag.rejectedSyntheses ?? 0)}</small>
                  <div>
                    <button class="mi-mini-btn mi-cyan-btn" data-mi="publish-book:${esc(ag.agentId)}" ${busy ? 'disabled' : ''}>📖 Bind</button>
                    <button class="mi-mini-btn" data-mi="trigger-code:${esc(ag.agentId)}" ${busy || ag.active ? 'disabled' : ''}>⌘ Rewrite</button>
                  </div>
                </div>
              </article>`,
            )
            .join('')}
        </div>
      </section>

      <section class="mi-block">
        <h3>Autonomous Code Stream <span class="mi-count">${events.length}</span></h3>
        ${
          events.length
            ? `<div class="mi-list">${events
                .map(
                  (ev) => `<article class="mi-stream-card mi-stream-${esc(ev.stage || ev.type)}">
                    <div class="mi-card-head">
                      <span><button class="mi-link" data-mi="inspect:${esc(ev.agentId)}"><strong>${esc(ev.name)}</strong></button> <small class="mi-muted">v${esc(ev.version)} · H${esc(ev.hour)}</small></span>
                      <span class="mi-pill ${ev.stage === 'swapped' ? 'mi-pill-tinker' : 'mi-pill-red'}">${esc(ev.stage)}</span>
                    </div>
                    <p class="mi-tiny"><strong>Trigger:</strong> ${esc(ev.reason || 'Live environment I/O')}</p>
                    ${ev.note ? `<p class="mi-tiny mi-muted">${esc(ev.note)}</p>` : ''}
                    ${
                      ev.problems?.length
                        ? `<div class="mi-fault">⚠ ${esc(ev.problems.join(' · '))}</div>`
                        : ''
                    }
                    ${
                      ev.diff?.length
                        ? `<details class="mi-listener"><summary><span>View Verified Diff</span><small>${ev.diff.filter((d) => d.kind !== 'same').length} changed lines</small></summary>${renderDiff(ev.diff)}</details>`
                        : ''
                    }
                  </article>`,
                )
                .join('')}</div>`
            : '<p class="mi-muted">No autonomous rewrites recorded yet. Trigger an epistemic rewrite above or run the clock as rumors, breaches, and bridge bells unfold.</p>'
        }
      </section>
    `
  }

  function render() {
    if (!data && activeTab !== 'chronicle' && activeTab !== 'stream') return
    const m = data
    const tierBadge =
      m?.tier === 'architect'
        ? 'Tinker Architect'
        : m?.tierMeta?.scored === false
          ? 'Tinker Fast'
          : 'Tinker Fast · Scored'
    const stats = m?.stats ?? {}
    const headingTop =
      activeTab === 'stream'
        ? `<small>CONTINUOUS LIVE CODE-WRITING</small>
          <h2>Epistemic Code Stream</h2>
          <div class="mi-badges">
            <span class="mi-pill mi-pill-tinker">⌘ Compile + Yard Verified</span>
            <span class="mi-pill mi-pill-gold">${esc(streamData?.totalSwaps ?? 0)} Live Swaps</span>
          </div>`
        : activeTab === 'chronicle'
          ? `<small>VALLEY CHRONICLE · HOUR ${esc(rumorData?.hour ?? m?.stats?.hour ?? 1)}</small>
          <h2>Rumor Web &amp; Schemes</h2>
          <div class="mi-badges">
            <span class="mi-pill mi-pill-gold">Gold · Trust</span>
            <span class="mi-pill mi-pill-red">Crimson · Rivalry</span>
            <span class="mi-pill mi-pill-violet">Violet · Gossip</span>
          </div>`
          : `<small>${esc(m.rank)} · ${esc(m.placeName)}</small>
          <h2>${esc(m.name)}</h2>
          <div class="mi-badges">
            <span class="mi-pill mi-pill-tinker">✧ ${esc(tierBadge)}</span>
            <span class="mi-pill">Bread ${esc(stats.food ?? 0)}</span>
            <span class="mi-pill">Skill ${esc(stats.skill ?? 1)}</span>
            <span class="mi-pill">v${esc(stats.version ?? 1)}</span>
          </div>`

    drawerEl.innerHTML = `<div class="mi-shell">
      <div class="mi-top">
        <div>${headingTop}</div>
        <button class="mi-close" data-mi="close" aria-label="Close Mind Inspector">×</button>
      </div>

      ${
        activeTab !== 'chronicle' && activeTab !== 'stream' && m
          ? `<div class="mi-actions">
              ${m.id !== 'commander' ? `<button data-mi="focus" title="Focus 3D camera on ${esc(m.name)}">◎ Focus</button>` : ''}
              ${m.id !== 'commander' ? `<button data-mi="talk">❝ Speak</button>` : ''}
              ${m.superior === 'commander' ? `<button data-mi="order">⚑ Order</button>` : ''}
              <button data-mi="refresh">↻ Refresh</button>
            </div>`
          : ''
      }

      <div class="mi-tabs" role="tablist">
        <button role="tab" aria-selected="${activeTab === 'mind'}" class="${activeTab === 'mind' ? 'selected' : ''}" data-mi="tab:mind">Mind</button>
        <button role="tab" aria-selected="${activeTab === 'code'}" class="${activeTab === 'code' ? 'selected' : ''}" data-mi="tab:code">Code</button>
        <button role="tab" aria-selected="${activeTab === 'evolve'}" class="${activeTab === 'evolve' ? 'selected' : ''}" data-mi="tab:evolve">Evolve</button>
        <button role="tab" aria-selected="${activeTab === 'stream'}" class="${activeTab === 'stream' ? 'selected' : ''}" data-mi="tab:stream">Live Code</button>
        <button role="tab" aria-selected="${activeTab === 'chronicle'}" class="${activeTab === 'chronicle' ? 'selected' : ''}" data-mi="tab:chronicle">Rumors</button>
      </div>

      <div class="mi-body">
        ${
          activeTab === 'stream'
            ? renderStreamTab()
            : activeTab === 'chronicle'
              ? renderChronicleTab()
              : activeTab === 'mind'
                ? renderMindTab(m)
                : activeTab === 'code'
                  ? renderCodeTab(m)
                  : renderEvolveTab(m)
        }
      </div>
    </div>`
  }

  drawerEl.addEventListener('input', (e) => {
    if (e.target?.id === 'mi-ep-topic') {
      epFilterTopic = e.target.value
      render()
      const el = drawerEl.querySelector('#mi-ep-topic')
      if (el) {
        el.focus()
        el.setSelectionRange(epFilterTopic.length, epFilterTopic.length)
      }
    }
  })

  drawerEl.addEventListener('change', (e) => {
    if (e.target?.id === 'mi-ep-witnessed') {
      epFilterWitnessed = Boolean(e.target.checked)
      render()
    } else if (e.target?.id === 'mi-ep-conf') {
      epFilterMinConf = e.target.value || 'all'
      render()
    }
  })

  drawerEl.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mi]')
    if (!btn) return
    const cmd = btn.dataset.mi
    if (cmd === 'close') return close()
    if (cmd === 'refresh') {
      if (activeTab === 'chronicle') return loadRumors({ silent: false })
      if (activeTab === 'stream') return loadStream({ silent: false })
      return load(currentId, { silent: false })
    }
    if (cmd.startsWith('rollback:')) {
      const verStr = cmd.slice('rollback:'.length)
      rollbackMind(currentId, verStr ? Number(verStr) : undefined)
      return
    }
    if (cmd.startsWith('trigger-code:')) {
      const target = cmd.slice('trigger-code:'.length)
      triggerLiveRewrite(target || null)
      return
    }
    if (cmd.startsWith('publish-book:')) {
      const target = cmd.slice('publish-book:'.length)
      publishLivingBook(target || currentId || 'mira')
      return
    }
    if (cmd.startsWith('convene-tribunal:')) {
      const topic = cmd.slice('convene-tribunal:'.length)
      conveneOathTribunal(topic ? { topic } : {})
      return
    }
    if (cmd === 'focus' && data) {
      onFocus?.({
        id: data.id,
        name: data.name,
        x: data.x,
        z: data.z,
        at: data.at,
        placeName: data.placeName,
      })
      return
    }
    if (cmd === 'talk' && currentId) {
      onTalk?.(currentId)
      return
    }
    if (cmd === 'order' && currentId) {
      onOrder?.(currentId)
      return
    }
    if (cmd.startsWith('inspect:')) {
      const targetId = cmd.slice(8)
      activeTab = 'mind'
      load(targetId, { focusCamera: true })
      return
    }
    if (cmd.startsWith('edge:')) {
      edgeFilter = cmd.slice(5)
      render()
      return
    }
    if (cmd === 'trigger-incident') {
      triggerValleyAction('/api/incident/trigger', 'Valley incident')
      return
    }
    if (cmd === 'trigger-vey') {
      triggerValleyAction('/api/vey/counter', 'Marshal Vey counter-move')
      return
    }
    if (cmd.startsWith('tab:')) {
      activeTab = cmd.slice(4)
      if (activeTab === 'chronicle') loadRumors({ silent: Boolean(rumorData) })
      else if (activeTab === 'stream') loadStream({ silent: Boolean(streamData) })
      else if (!data && currentId) load(currentId)
      render()
      return
    }
    if (cmd.startsWith('rehearse:')) {
      runEvolve({ mode: 'rehearse', scenario: cmd.slice(9) })
      return
    }
    if (cmd === 'draft') {
      const prompt = drawerEl.querySelector('#mi-evolve-prompt')?.value?.trim() || ''
      if (!prompt) {
        evolveOutput = { kind: 'error', error: 'Write an instruction first.' }
        render()
        return
      }
      runEvolve({ mode: 'draft', prompt })
      return
    }
    if (cmd === 'apply' && draftProposal) {
      runEvolve({
        mode: 'apply',
        routine: draftProposal.after,
        oath: draftProposal.oath,
        note: draftProposal.note,
      })
      return
    }
    if (cmd === 'discard-draft') {
      draftProposal = null
      evolveOutput = null
      render()
    }
  })

  return {
    open,
    openChronicle,
    openCodingStream,
    close,
    isOpen,
    triggerLiveRewrite,
    triggerValleyAction,
    conveneOathTribunal,
    publishLivingBook,
    currentId: () => currentId,
    refresh: () =>
      activeTab === 'chronicle'
        ? loadRumors({ silent: true })
        : activeTab === 'stream'
          ? loadStream({ silent: true })
          : currentId && load(currentId, { silent: true }),
  }
}
