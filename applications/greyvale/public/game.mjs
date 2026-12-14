import { height, sites } from './valley.mjs'
let relief = false
// Interpolate the crossings of each three-metre contour on the simulation mesh.
function contours() {
  const path = []
  const point = (x, y) => [x, y, height(x, y)]
  for (let x = 0; x < 100; x++)
    for (let y = 0; y < 100; y++) {
      const ring = [point(x, y), point(x + 1, y), point(x + 1, y + 1), point(x, y + 1)]
      for (let z = 3; z < 48; z += 3) {
        const hits = []
        ring.forEach(([a, b, h], i) => {
          const [c, d, k] = ring[(i + 1) % 4]
          if (h < z === k < z) return
          const t = (z - h) / (k - h)
          hits.push(((a + (c - a) * t) * 10).toFixed(1) + ' ' + ((b + (d - b) * t) * 8).toFixed(1))
        })
        if (hits.length) path.push('M' + hits.join('L'))
      }
    }
  return path.join('')
}
const roads = Object.entries(sites)
  .flatMap(([id, [, x, y, , links]]) =>
    links
      .split(' ')
      .filter((k) => id < k)
      .map((k) => {
        const [, a, b] = sites[k]
        return `M${x * 10} ${y * 8}Q${(a + x) * 5 + 16} ${(b + y) * 4 + 20} ${a * 10} ${b * 8}`
      }),
  )
  .join('')
const survey = `<svg class="survey" viewBox="0 0 1000 800" preserveAspectRatio="none" fill="none" aria-hidden="true">
<path stroke="#f6dfa2" opacity=".45" d="${contours()}"/>
<path stroke="#132636" stroke-width="6" d="${roads}"/>
<path stroke="#f9de96" stroke-width="2.5" stroke-dasharray="7 6" d="${roads}"/></svg>`
const glints = Array.from({ length: 34 }, (_, i) => {
  const [x, y] = [
    [54, 23],
    [50, 38],
    [56, 60],
    [52, 73],
    [57, 87],
    [60, 96],
  ][i % 6]
  return `<i style="left:${x + (((i * 7) % 11) - 5) * 0.51}%;top:${y + (((i * 13) % 9) - 4)}%;animation-delay:-${i * 0.37}s"></i>`
}).join('')
const lanterns = [
  [16, 44],
  [22, 44],
  [84, 24],
  [89, 24],
  [14, 75],
  [19, 74],
  [78, 72],
  [86, 69],
  [46, 46],
  [58, 46],
]
  .map(([x, y]) => `<b style="left:${x}%;top:${y}%"></b>`)
  .join('')
const weather = `<div class="air" aria-hidden="true">${glints}${lanterns}</div>`
const $ = (q) => document.querySelector(q),
  root = $('#game'),
  modal = $('#sheet')
let s,
  tab = 'Council',
  message = '',
  busy = false,
  zoom = false,
  focus = 'bridge',
  timer,
  sound = false,
  audio
const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const icon = (k) => '<i aria-hidden="true" style="--icon:url(/icons/' + k + '.svg)"></i>'
const glyph = (g) =>
  icon({ tower: 'castle', raven: 'bird', pine: 'tree-pine', wave: 'waves', stag: 'shield-half' }[g] || g)
const medal = (a) =>
  '<div class="medal ' +
  (a.side === 'red' ? 'enemy' : '') +
  '" title="' +
  esc(a.name) +
  '">' +
  glyph(a.device) +
  '</div>'
const btn = (a, k, title) =>
  '<button class="square" data-act="' +
  a +
  '" aria-label="' +
  title +
  '" title="' +
  title +
  '">' +
  icon(k) +
  '</button>'
const opt = (k, t, action) =>
  '<button class="option" data-act="' +
  esc(action) +
  '">' +
  icon(k) +
  esc(t) +
  icon('chevron-right') +
  '</button>'
const tag = (t) => '<div class="tag">' + esc(t) + '</div>'
const p = (t) => '<p>' + esc(t) + '</p>'
const crest = `<svg class="crest" viewBox="0 0 52 62" fill="#204866" stroke="#e9c682" stroke-width="1.7"><path d="M3 8L26 2L49 8V34Q49 47 26 60Q3 47 3 34Z"/><path fill="none" stroke-width=".8" d="M7 11L26 6L45 11V33Q45 44 26 55Q7 44 7 33Z"/><path fill="#edcc88" stroke="none" d="M12 17h4v4h4v-4h4v9h4v-9h4v4h4v-4h4v11l-2 2v10h-9v-6a3 3 0 0 0-6 0v6h-9V30l-2-2Z"/><path d="M23 13h6m-3-3v6M20 45h12m-9 4h6"/></svg>`
const compass = `<svg class="compass" viewBox="0 0 100 115" stroke="currentColor" fill="none"><text x="50" y="13" fill="currentColor" stroke="none" font-family="Cinzel" text-anchor="middle" font-size="16">N</text><circle cx="50" cy="63" r="31"/><circle cx="50" cy="63" r="34" stroke-dasharray="2 5"/><path d="M22 35L78 91M22 91L78 35"/><path fill="#1e3036" d="M50 18L57 56L95 63L57 70L50 108L43 70L5 63L43 56Z"/><path fill="currentColor" d="M50 18V63L43 56ZM95 63H50L57 56ZM50 108V63L57 70ZM5 63H50L43 70Z"/></svg>`
let received = Date.now()
const flames = () =>
  Math.min(6, Math.floor(s.vigil.flames + ((Date.now() - received) * s.vigil.blue) / 60000))
function header() {
  const supply = (k, n, t) =>
    '<button data-act="economy">' + icon(k) + '<span><b>' + n + '</b><small>' + t + '</small></span></button>'
  return `<header><div class="brand">${crest}<div><h1><a style="color:inherit;text-decoration:none" href="/">← Greyvale</a></h1><small>The River Compact</small></div></div>
 <div class="res">${supply('coins', s.gold, 'Crowns')}${supply('wheat', s.food, 'Rations')}${supply('users', s.levy, 'Recruits')}<button data-act="vigil" class="flame">${icon('flame')}<span><b id="votive">${flames()}/6</b><small>Vigil</small></span></button></div>
 <div class="controls"><div class="clock">${icon({ Dawn: 'sunrise', Noon: 'sun', Dusk: 'sunset', Night: 'moon' }[s.time])}<div>Day ${s.day} · ${s.time}<small>${s.weather} · W${Math.min(16, s.t)} · ${s.beat + 1}/4</small></div></div>
 ${btn('audio', sound ? 'volume-2' : 'volume-x', 'Toggle sound')}${btn('help', 'circle-help', 'Field guide')}${btn('settings', 'settings', 'Campaign settings')}</div></header>`
}
function board() {
  const pin = ([k, [name, x, y, g]]) => {
    const note = s.intel[k],
      units = [
        ...s.sightings.filter((a) => a.at === k),
        ...(note?.units || [])
          .filter((a) => !s.sightings.some((b) => b.id === a.id))
          .filter(
            (a) => !Object.values(s.intel).some((r) => r.t > note.t && r.units.some((b) => b.id === a.id)),
          ),
      ]
    return `<div data-site="${k}" class="pin ${['red', 'east', 'ford'].includes(k) ? 'red' : k === 'bridge' ? 'neutral' : ''}" style="--x:${x}%;--y:${y + (k === 'west' ? 4 : 6)}%">
    <button class="place" data-act="site:${k}">${glyph(g)}${name}${relief ? '<small>' + s.landscape[k].elevation + ' m</small>' : ''}</button>
    ${relief ? '<span class="surveyNote">' + (s.landscape[k].visible ? 'In view' : 'Out of view') + '</span>' : ''}
    ${k === 'keep' ? '<span class="mark">YOU ARE HERE</span>' : ''}
    <button class="tokens" data-act="site:${k}" title="Last sighting" tabindex="-1">${units.slice(0, 4).map(medal).join('') + (units.length > 4 ? '<span class="medal">+' + (units.length - 4) + '</span>' : '')}</button></div>`
  }
  const side = (n, t) =>
    `<div class="${n ? 'enemy' : ''}">${t} · ${s.bells[n]}<div class="pips">${Array.from({ length: 6 }, (_, i) => '<em class="' + (s.bells[n] > i ? 'on' : '') + '"></em>').join('')}</div></div>`
  return `<section class="map"><div class="land ${s.time} ${s.weather} ${zoom ? 'zoom' : ''}" style="--focus:${s.atlas[focus][1]}% ${s.atlas[focus][2]}%">
 ${relief ? survey : weather}<div class="wisp" style="top:8%;left:30%"></div><div class="wisp" style="bottom:2%;left:36%;animation-delay:-13s"></div>
 ${Object.entries(s.atlas).map(pin).join('')}</div>
 <button class="trophy" data-act="help"><div class="flex tag">${icon('flag')} Campaign objective</div><p>Ring the bridge bell six times</p></button>
 ${compass}
 <button class="layers" aria-pressed="${relief}" data-act="relief">${icon('layers')}${relief ? 'Painting' : 'Relief'}</button>
 <div class="dock"><div class="tools">${btn('zoom', zoom ? 'zoom-out' : 'zoom-in', 'Zoom atlas')}${btn('guide', 'map', 'Roads & reports')}</div>
 <button class="score" data-act="help">${side(0, 'Greykeep')}${icon('bell')}${side(1, 'Redhaven')}</button>
 <div class="flex tempo">${s.end ? '' : btn('tick', 'step-forward', 'Advance one beat')}<button class="primary" data-act="${s.end ? 'end' : 'clock'}">${s.end ? 'Outcome' : playLabel()}</button></div></div></section>`
}
function draft() {
  const d = s.draft
  if (!d) return ''
  return `<div class="draft">${tag(d.proposal + ' · ' + (d.proposal === 'order' ? 'spoken here' : ['revise', 'workshop'].includes(d.proposal) ? '3 crowns' : '8 crowns · 1 recruit · 4 food'))}
 <h3>${esc(d.name || s.books[d.pupil]?.name)}</h3>${p(d.words || d.oath)}
 ${source(Object.fromEntries(Object.entries(d.methods ?? {}).map(([k, v]) => [k + '.ts', v])))}
 ${d.oath ? source({ 'hooks.ts': d.advice + '\n' + d.device, 'moves.ts': d.tactics }) + opt('footprints', 'Rehearse draft', 'trial:draft') : ''}
 <div class="row"><button class="seal" data-act="seal">${icon('stamp')}Seal ${d.proposal}</button><button class="minor" data-act="discard">Discard</button></div></div>`
}
function source(files) {
  return Object.entries(files)
    .map(([k, v]) => '<details><summary>' + esc(k) + '</summary><pre>' + esc(v) + '</pre></details>')
    .join('')
}
function council() {
  const names = s.local.map((a) => a.name)
  const history = s.chat.map((m) => '<div class="speech">' + tag(m.from) + p(m.text) + '</div>').join('')
  return `<div class="portrait"><div><small>Your lieutenant</small><h2>Mira Vale</h2></div><button data-act="settings" class="small"><span class="live"></span>Astra</button></div>
 <div class="scroll" id="talk">
 ${
   history ||
   `<div class="flex">${icon('feather')}${tag('At Greykeep · ' + s.time)}</div>
 <p>Commander, ${s.t === 1 && s.beat === 0 ? 'the river is quiet. Alden and his guards await your word here. Rowan was last seen at the Elms.' : names.length ? esc(names.join(' and ')) + ' at Greykeep. What are your orders?' : 'the yard is empty. We can train a new soldier while we wait for news.'}</p>
 <p>Shall we send a rider, or teach the recruits a new trade?</p>
 ${opt('scroll-text', 'Draft an order', 'ask:Draft an order for the Captain Alden to ')}
 ${opt('users', 'Train a new soldier', 'ask:Recruit and program a soldier that ')}
 ${opt('binoculars', 'Review field reports', 'ask:What have we heard from the field, and what is uncertain?')}`
 }
 ${draft()}</div>
 <form><div class="input"><textarea rows="2" placeholder="Speak with Mira…" aria-label="Speak with Mira">${esc(message)}</textarea><button class="send" title="Send message" aria-label="Send message">${icon('send-horizontal')}</button></div>
 <div class="minor">${icon('map-pin')} Greykeep · In speaking distance</div></form>`
}
function soldier(a) {
  const current = s.local.find((b) => b.id === a.id)
  return `<button class="staff" data-act="book:${a.id}">${medal(current || { ...a, device: 'tower' })}<span>${esc(a.name)}<span class="minor">${current ? (current.training ? 'In training' : 'Present · ' + (current.waiting ? 'Waiting for Vigil' : current.thinking ? 'Thinking' : current.acted ? 'Acted' : 'Ready') + ' · ' + current.food + ' food') : 'Away · last charter W' + a.seen}</span></span>${icon('chevron-right')}</button>`
}
function pane() {
  const nav = ['Council', 'Garrison', 'Journal']
    .map(
      (t, i) =>
        '<button class="' +
        (tab === t ? 'active' : '') +
        '" data-act="tab:' +
        t +
        '">' +
        icon(['message-circle', 'shield', 'book-open'][i]) +
        t +
        '</button>',
    )
    .join('')
  const body =
    tab === 'Council'
      ? council()
      : tab === 'Garrison'
        ? `<div class="scroll"><h2>Training yard</h2>${p('Inspect a charter, its code and who reports to whom. Ask Mira to train a soldier. Revisions take one watch in the yard.')}
 ${opt('warehouse', 'Workshops & charters', 'workshops')}
 ${tag('Roll of service')}${Object.values(s.books).map(soldier).join('')}
 ${opt('users', 'Commission soldier', 'ask:Hire a new soldier whose task is to ')}${opt('coins', 'Market & stores', 'economy')}</div>`
        : `<div class="scroll"><h2>Field journal</h2>${p('Only words heard at home, returning dispatches and the sound of the bell reach this book.')}
 ${opt('map', 'Read the atlas', 'guide')}${s.chronicle.map((e) => tag('Watch ' + e.t) + p(e.text)).join('') || tag('No new dispatches')}</div>`
  return '<aside><div class="tabs">' + nav + '</div>' + body + '</aside>'
}
function render() {
  root.innerHTML = header() + board() + pane()
  const talk = $('#talk')
  if (talk && s.chat.length) talk.scrollTop = talk.scrollHeight
  if ($('textarea')) {
    $('textarea').oninput = (e) => (message = e.target.value)
    $('textarea').disabled = busy
    $('.send').disabled = busy
  }
}
function show(title, html) {
  modal.innerHTML =
    '<div class="row"><h2>' + esc(title) + '</h2>' + btn('close', 'x', 'Close') + '</div>' + html
  modal.showModal()
  modal.scrollTop = 0
}
function profile(x) {
  const info = s.landscape[x]
  const columns = Array.from({ length: 101 }, (_, i) => [i * 4, 68 - height(i, sites[x][2]) * 1.44])
  const [cx, cy] = columns[sites[x][1]]
  return `<div class="sectionView">
 <div>${info.elevation} m · ${info.noise} dB ambient · ${info.visible ? 'In view from Greykeep' : 'Beyond sight'}</div>
 <svg viewBox="0 0 400 72" aria-label="West to east elevation at ${sites[x][0]}">
 <path fill="#527768" stroke="#e1c287" d="M0 74 L${columns.join(' ')} V74 Z"/>
 <path stroke="#ffe0a2" stroke-dasharray="2 2" d="M${cx} 1V${cy}"/>
 <circle cx="${cx}" cy="${cy}" r="4" fill="#ffdb83"/></svg>
 <div>${info.objects.join('  ·  ')}</div></div>`
}
function soundscape() {
  return (
    '<h3>Within earshot</h3>' +
    s.sounds.map((v) => tag(v.kind + ' · ' + v.db + ' dB · Watch ' + v.watch)).join('') +
    (s.voices
      .slice()
      .reverse()
      .map(
        (v) =>
          tag(v.volume + ' · ' + v.db + ' dB' + (v.overheard ? ' · overheard' : '')) +
          p(v.speaker + ' · ' + (v.understood ? v.text : 'Words indistinct')),
      )
      .join('') || p('No voices in the last two watches.'))
  )
}
function site(x) {
  const r = s.intel[x],
    local = x === 'keep'
  focus = x
  show(
    s.atlas[x][0],
    profile(x) +
      s.sightings
        .filter((a) => a.at === x)
        .map((a) => p('In sight · ' + a.name))
        .join('') +
      (local ? opt('warehouse', 'Workshops & charters', 'workshops') + soundscape() : '') +
      p(
        local
          ? 'You and Mira are here. Select Greyvale to return to the valley.'
          : r
            ? 'Last report · Watch ' + r.t + '. The soldier may have moved.'
            : 'No dispatch has arrived. Send someone to visit and return.',
      ) +
      (r?.stock !== undefined ? tag('Stores · ' + r.stock + ' food') : '') +
      (local
        ? s.local.map(soldier).join('')
        : (r?.units ?? [])
            .map((a) => '<div class="flex">' + medal(a) + p(a.name + ' · ' + a.rank) + '</div>')
            .join('')) +
      (r?.news || []).map(p).join('') +
      '<h3>One watch away</h3>' +
      s.atlas[x][4]
        .split(' ')
        .map((k) => opt('footprints', s.atlas[k][0], 'site:' + k))
        .join('') +
      opt('message-circle', 'Discuss with Mira', 'ask:What do we know about ' + s.atlas[x][0] + '?'),
  )
}
function book(id) {
  const a = s.books[id],
    u = s.local.find((b) => b.id === id)
  show(
    a.name,
    p(
      u
        ? (u.training ? 'In training' : 'At Greykeep') +
            ' · ' +
            u.rank +
            ' · ' +
            u.food +
            ' food · ' +
            u.morale +
            ' resolve · ' +
            u.fatigue +
            ' fatigue · ' +
            u.skill +
            ' skill'
        : 'Away from home. This is the last charter Mira saw.',
    ) +
      p('Reports to ' + (s.books[a.superior]?.name || 'you') + '.') +
      tag('Charter ' + a.version + ' · watch ' + a.seen) +
      p(a.oath) +
      (u?.order ? p('Order · ' + u.order) : '') +
      (u
        ? tag(u.wetness + ' / 10 wetness · ' + u.activities.length + ' reactions') +
          u.activities.map((e) => p(e.name + (e.thinking ? ' · considering' : ' · queued'))).join('')
        : '') +
      source(a.files) +
      opt('footprints', 'Rehearse this charter', 'trial:' + id) +
      (u && !u.training
        ? opt('scroll-text', 'Give a local order', 'ask:Tell ' + a.name + ' to ') +
          opt('feather', 'Rewrite in training', 'ask:Revise ' + a.name + ' so that ') +
          opt('copy', 'Train a copy', 'ask:Copy ' + a.name + ' with this change: ')
        : ''),
  )
}
function notify(text, hold = false) {
  clearTimeout(timer)
  $('#notice').textContent = text
  if (!hold) timer = setTimeout(() => ($('#notice').textContent = ''), 7000)
}
function chime() {
  if (!sound) return
  audio ??= new AudioContext()
  for (const hz of [330, 495, 660]) {
    const o = audio.createOscillator(),
      g = audio.createGain()
    o.frequency.value = hz
    o.connect(g).connect(audio.destination)
    g.gain.value = 0.04
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + 2)
    o.start()
    o.stop(audio.currentTime + 2)
  }
}
let running = false,
  stepping = false,
  rate = 4000,
  nextBeat
const playLabel = () => icon(running ? 'pause' : 'play') + (running ? 'Pause' : 'Run clock')
function setClock(on) {
  running = on
  clearTimeout(nextBeat)
  const button = $('[data-act="clock"]')
  if (button) button.innerHTML = playLabel()
  if (on) nextBeat = setTimeout(beat, rate)
}
async function request(action, setting) {
  const r = await fetch('/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, message, setting, rev: s.rev }),
  })
  const data = await r.json()
  if (data.world) {
    s = data.world
    received = Date.now()
  }
  if (!r.ok) throw Error(data.error || 'Try reloading the campaign.')
  received = Date.now()
  return data
}
async function beat() {
  if (stepping || s.end) return
  stepping = true
  try {
    const next = await request('tick')
    const update = next.chronicle.length > s.chronicle.length
    if (next.rev >= s.rev) s = next
    const active = document.activeElement,
      focusInput = active?.matches('textarea')
    const caret = focusInput ? [active.selectionStart, active.selectionEnd] : null
    const scroll = $('.scroll')?.scrollTop
    const frame = document.createElement('template')
    frame.innerHTML = header() + board() + pane()
    for (const selector of ['header', '.score', '.scroll']) {
      const prior = $(selector),
        replacement = frame.content.querySelector(selector)
      if (prior.outerHTML !== replacement.outerHTML) prior.replaceWith(replacement)
    }
    const land = $('.land')
    land.className = frame.content.querySelector('.land').className
    const pins = frame.content.querySelectorAll('.pin')
    land.querySelectorAll('.pin').forEach((pin, index) => {
      const replacement = pins[index]
      if (pin.innerHTML !== replacement.innerHTML) pin.replaceWith(replacement)
    })
    motion()
    if (scroll !== undefined && tab !== 'Journal') $('.scroll').scrollTop = scroll
    if (focusInput && $('textarea') && document.activeElement !== active) {
      $('textarea').focus({ preventScroll: true })
      $('textarea').setSelectionRange(...caret)
    }
    if (update) {
      chime()
      if (!busy) notify(s.chronicle[0].text)
    }
    if (s.end) {
      setClock(false)
      dispatch('end')
    }
  } catch (e) {
    setClock(false)
    notify('Paused · ' + e.message, true)
  } finally {
    stepping = false
    if (running) setClock(true)
  }
}
async function play(action, setting) {
  if (busy) return
  busy = true
  modal.close()
  if (action !== 'chat') setClock(false)
  if (action === 'chat') {
    render()
    if (flames() >= 2) {
      s.vigil.flames = flames() - 2
      received = Date.now()
    }
  }
  notify(action === 'chat' ? 'Mira is writing…' : 'Sealing…', true)
  try {
    const next = await request(action, setting)
    if (next.rev >= s.rev) s = next
    if (action === 'chat' || action === 'new') message = ''
    if (action === 'new') tab = 'Council'
    notify(action === 'seal' ? 'Sealed at Greykeep.' : '')
    chime()
  } catch (err) {
    setClock(false)
    notify('Paused · ' + err.message, true)
  } finally {
    busy = false
    render()
    if (s.end) dispatch('end')
    else if (action === 'rate') dispatch('vigil')
  }
}
function chapel() {
  const selector = (id, name) =>
    '<h3>' +
    name +
    '</h3><div class="rates">' +
    [3, 6, 12]
      .map(
        (rate, i) =>
          '<button data-act="rate:' +
          id +
          ':' +
          rate +
          '" class="' +
          (s.vigil[id] === rate ? 'selected' : '') +
          '">' +
          ['Quiet', 'Steady', 'Fervent'][i] +
          '<br>' +
          rate +
          ' / min</button>',
      )
      .join('') +
    '</div>'
  const waiting = s.local.filter((a) => a.waiting).map((a) => a.name)
  show(
    'The Vigil',
    '<div class="candles">' +
      Array.from(
        { length: 6 },
        (_, i) => '<span class="' + (flames() > i ? 'lit' : '') + '">' + icon('flame') + '</span>',
      ).join('') +
      '</div>' +
      p(
        'The two keeps tend separate votive fires. A private question costs one flame. Consulting Mira or Marshal Vey costs their side two. Practiced routines run freely.',
      ) +
      p(
        'Without enough fire, questions wait in order. Other people keep moving. Flames return in real time, even while paused. A full shrine holds six.',
      ) +
      tag('Greykeep · ' + s.vigil.spent + ' spent') +
      p(waiting.length ? 'Waiting here · ' + waiting.join(', ') : 'No one here is waiting for a flame.') +
      selector('blue', 'Greykeep') +
      selector('red', 'Redhaven') +
      p('Changing a rate pauses the clock. It does not refill the shrine.'),
  )
}
async function trial(id, scenario = 'hungry') {
  setClock(false)
  show(
    'Yard rehearsal',
    p(
      'Try the charter against an invented encounter. The script runs until it acts or requests judgment. No time, stores or Vigil are spent.',
    ) +
      opt('wheat', 'Two hungry allies', 'trial:' + id + ':hungry') +
      opt('message-circle', 'A dubious rumor', 'trial:' + id + ':rumour') +
      tag(scenario === 'hungry' ? 'Bread to share' : 'A stranger at the gate') +
      '<div id="reading"></div>',
  )
  const reading = $('#reading')
  try {
    const turn = await request('rehearse', id + ':' + scenario)
    const result =
      turn.kind === 'ask'
        ? 'Ask NatLang · ' + turn.question
        : turn.kind === 'wait'
          ? 'Listen for one beat'
          : turn.kind === 'offer'
            ? 'Ask NatLang to select a move'
            : turn.list[0].title
    reading.innerHTML = p(result) + '<pre>' + esc(JSON.stringify(turn, null, 2)) + '</pre>'
  } catch (e) {
    reading.textContent = e.message
  }
}
function motion() {
  for (const { actor, from, to } of s.travel ?? []) {
    const dot = document.createElement('span')
    dot.className = 'rider'
    dot.innerHTML = medal(actor)
    const [x, y] = s.atlas.keep.slice(1, 3)
    const [, ex, ey] = s.atlas[from === 'keep' ? to : from]
    dot.style.left = x + '%'
    dot.style.top = y + '%'
    $('.land').append(dot)
    const route = [
      { opacity: 1, transform: 'translate(-50%,0)' },
      {
        opacity: 0,
        transform:
          'translate(' +
          ((ex - x) * $('.land').clientWidth) / 165 +
          'px,' +
          ((ey - y) * $('.land').clientHeight) / 165 +
          'px)',
      },
    ]
    if (from !== 'keep') route.reverse()
    dot.animate(route, { duration: 1550, easing: 'ease-in-out' }).onfinish = () => dot.remove()
  }
}
function dispatch(action) {
  const [k, ...rest] = action.split(':'),
    v = rest.join(':')
  if (k === 'close') modal.close()
  if (k === 'trial') trial(...rest)
  if (k === 'vigil') chapel()
  if (k === 'rate') play('rate', v)
  if (k === 'workshops')
    show(
      'Greykeep workshops',
      p(
        'A charter costs three crowns. Each new workshop starts with eight grain. Its methods run as time passes or a visitor enters.',
      ) +
        s.workshops
          .map(
            (o) =>
              '<section class="shop"><h3>' +
              esc(o.name) +
              '</h3>' +
              tag(o.kind + ' · charter ' + o.version + ' · ' + o.grain + ' grain') +
              (o.notice ? p(o.notice) : '') +
              (o.fault ? p(o.fault) : '') +
              (o.waiting ? tag(o.waiting + ' awaiting judgment') : '') +
              source(Object.fromEntries(Object.entries(o.methods).map(([k, v]) => [k + '.ts', v]))) +
              opt('feather', 'Revise charter', 'ask:Revise the ' + o.name + ' workshop so that ') +
              '</section>',
          )
          .join('') +
        opt(
          'wheat',
          'Commission a bakery',
          'ask:Commission a bakery called Sunloaf. Grind one grain per watch and welcome each visitor by name on entry.',
        ) +
        opt('plus', 'Design a workshop', 'ask:Commission a workshop that '),
    )
  if (k === 'site') site(v)
  if (k === 'book') book(v)
  if (k === 'relief') {
    relief = !relief
    render()
  }
  if (k === 'zoom') {
    zoom = !zoom
    render()
  }
  if (k === 'audio') {
    sound = !sound
    chime()
    render()
  }
  if (k === 'tab') {
    tab = v
    render()
  }
  if (k === 'ask') {
    modal.close()
    tab = 'Council'
    message = v
    render()
    $('textarea').focus()
    $('textarea').scrollIntoView({ block: 'nearest' })
  }
  if (k === 'guide')
    show(
      'Atlas & dispatches',
      p(
        'Badges show people in sight and the last reports about everyone else. Relief shows the roads and heights. Open Greykeep to hear nearby voices.',
      ) +
        Object.entries(s.atlas)
          .map(([x, [name]]) =>
            opt('map-pin', name + ' · ' + (s.intel[x] ? 'W' + s.intel[x].t : 'Unknown'), 'site:' + x),
          )
          .join(''),
    )
  if (k === 'economy')
    show(
      'The quartermaster',
      p('In store · ' + s.gold + ' crowns, ' + s.food + ' rations, ' + s.levy + ' volunteers.') +
        p(
          'The keep receives two rations each watch. Each person eats one from its pack. Loading takes a watch. A person can carry ten. Hungry soldiers lose three resolve.',
        ) +
        p(
          'Each new dawn brings ten crowns, four volunteers and ten grain to each village mill. Pay one crown per person. Debt costs the garrison two resolve. A visitor to a village can recruit one volunteer for three local rations.',
        ) +
        p(
          'At home, hire or copy for eight crowns, one volunteer and four rations. Revising costs three crowns. The yard takes one watch.',
        ) +
        opt('users', 'Ask for a new charter', 'ask:Commission a new soldier of '),
    )
  if (k === 'help')
    show(
      'The River Compact',
      p(
        'Greyvale, 1372. Two keeps dispute the right to collect the river toll. Win six bells or lead after sixteen watches. A tie means a truce.',
      ) +
        '<h3>Give your first order</h3>' +
        p(
          'Ask Mira to send Captain Alden through the Elms to claim Crown Bridge. Read the draft and seal it. Start the clock. Each watch has four beats. A person can act once per watch. While they think, others keep moving. Pause at any time. Mira and you stay at Greykeep. Only the people here can hear you.',
        ) +
        '<h3>Trust travels on foot</h3>' +
        p(
          'Moving takes a full watch. Speech happens before departure. Shouts can carry across the valley. Only direct reports who understand an order adopt it. A returning witness or a hand-carried letter brings news. An enemy can bluff. Send a rider back for fresh reports. Both keeps hear the bell.',
        ) +
        '<h3>The contest</h3>' +
        p(
          'Only claimants compete. Each contributes three times skill + resolve − fatigue, plus three if fed. The higher total rings the bell. A tie rings nothing. Defeat costs resolve. Exhausted losers lose skill and withdraw. Drill raises skill, rest restores resolve.',
        ) +
        opt(
          'feather',
          'Draft the first order',
          'ask:Order Captain Alden to travel through the Elms to Crown Bridge and claim the bell.',
        ),
    )
  if (k === 'settings')
    show(
      'Campaign',
      p('Mira and Marshal Vey · ' + s.model) +
        p('Individuals · ' + s.ranks) +
        opt('timer', 'Seconds per beat · ' + rate / 1000, 'speed') +
        p(
          'People call NatLang when they need judgment. The game saves at each seal, conversation and completed watch on this computer.',
        ) +
        opt('book-open', 'Field guide', 'help') +
        opt('rotate-ccw', 'Start a new campaign', 'reset'),
    )
  if (k === 'end')
    show(
      s.end,
      p('Greykeep ' + s.bells[0] + ' · Redhaven ' + s.bells[1]) + opt('rotate-ccw', 'New campaign', 'reset'),
    )
  if (k === 'reset')
    show(
      'Leave this campaign?',
      p('Starting again replaces the current save.') + opt('rotate-ccw', 'Replace save and begin', 'new'),
    )
  if (k === 'clock') {
    setClock(!running)
    if (running) beat()
  }
  if (k === 'tick') {
    setClock(false)
    beat()
  }
  if (k === 'speed') {
    rate = rate === 4000 ? 1800 : rate === 1800 ? 8000 : 4000
    setClock(running)
    dispatch('settings')
  }
  if (['seal', 'discard', 'new'].includes(k)) play(k)
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-act]')
  if (b) dispatch(b.dataset.act)
})
root.onsubmit = (e) => {
  e.preventDefault()
  if (message.trim()) play('chat')
}
root.onkeydown = (e) => {
  if (e.target.matches('textarea') && e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    if (message.trim()) play('chat')
  }
}
setInterval(() => {
  if (s && $('#votive')) $('#votive').textContent = flames() + '/6'
}, 1000)
try {
  s = await (await fetch('/world')).json()
  render()
} catch {
  notify('Unable to open the campaign. Check the game server and reload.', true)
}
