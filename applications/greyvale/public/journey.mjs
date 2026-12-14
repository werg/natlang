import { bonds, invitations, meetingAction } from './bonds.mjs'
import { papers } from './papers.mjs'
import { chart } from './chart.mjs'
import { paint } from './scenery.mjs'
import { centers, gap, route, distanceAlong, ground, shrines } from './paths.mjs'
const $ = (q) => document.querySelector(q),
  input = $('#words'),
  modal = $('dialog'),
  volume = $('#volume')
const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const btn = (k, label) => '<button data-op="' + esc(k) + '">' + esc(label) + '</button>'
const story = (r) => '<p><strong>' + esc(r.who) + '</strong> &nbsp;' + esc(r.text) + '</p>'
const keys = new Set()
let s = await fetch('/field').then((r) => r.json()),
  mode = 'animus',
  recipient = '',
  scene,
  running = !s.end && localStorage.getItem('greyvale.clock') !== 'paused',
  lastTick = performance.now(),
  last = 0,
  waiting = false,
  joy = [0, 0],
  queue = [],
  commands = [],
  status = '',
  expiry = 0,
  primed = ''
function notify(text) {
  status = text
  expiry = Date.now() + 5000
  report()
}
function report() {
  $('#reports').innerHTML =
    (status && Date.now() < expiry
      ? story({ who: 'Greyvale', text: status })
      : s.journal.slice(-1).map(story).join('')) +
    (s.thinking ? story({ who: s.thinking, text: 'Considering…' }) : '')
}
function show(html) {
  $('article').innerHTML = html
  modal.scrollTop = 0
  modal.showModal()
  keys.clear()
}
$('#close').onclick = () => modal.close()
let audio,
  heard = s.voices.at(-1)?.audio?.id ?? 0,
  playing = Promise.resolve()
let muted = localStorage.getItem('muted') === 'true'
function unlock() {
  if (muted || !window.AudioContext) return
  audio ??= new AudioContext()
  if (audio.state === 'suspended') audio.resume()
}
addEventListener('keydown', unlock)
addEventListener('pointerdown', unlock)
function listen() {
  for (const v of s.voices) {
    if (!v.audio || v.audio.id <= heard) continue
    heard = v.audio.id
    if (muted || !audio) continue
    const response = fetch('/voice/' + heard)
    playing = playing
      .then(async () => {
        const r = await response
        if (!r.ok) throw Error('Local voices unavailable')
        const buffer = await audio.decodeAudioData(await r.arrayBuffer())
        if (muted) return
        const src = audio.createBufferSource(),
          gain = audio.createGain()
        src.buffer = buffer
        src.connect(gain).connect(audio.destination)
        const now = audio.currentTime,
          level = Math.min(0.83, Math.max(0.15, v.db / 75))
        gain.gain.setValueAtTime(level, now)
        const i = v.audio.emphasis ? v.text.toLowerCase().indexOf(v.audio.emphasis.toLowerCase()) : -1
        if (i >= 0) {
          const t = now + (buffer.duration * i) / v.text.length
          gain.gain.setTargetAtTime(level * 1.35, t, 0.03)
          gain.gain.setTargetAtTime(
            level,
            t + (buffer.duration * v.audio.emphasis.length) / v.text.length,
            0.06,
          )
        }
        await new Promise((resolve) => {
          src.onended = resolve
          src.start()
        })
      })
      .catch(() => notify('Local voices unavailable. Read the journal for dialogue.'))
  }
}
function shelf() {
  const readers = s.people.filter((p) => gap(s.player, p) <= 4)
  return (
    '<h3>✧ The living bindings</h3><p>Your lantern houses an Animus, the last of the ink spirits. Ask it to bind a lesson or a living routine. A reader keeps what they learn. A borrowed cover can hide a curse.</p>' +
    btn('write', 'Dictate a book') +
    bonds(s, readers, btn, esc) +
    (s.nearbyItems.length
      ? (s.player.inside ? '<h3>In this room</h3>' : '<h3>At your feet</h3>') +
        s.nearbyItems.map((o) => btn('take:' + o.id + ':' + o.version, 'Take ' + o.title)).join('')
      : '') +
    '<h3>Your pack</h3>' +
    s.player.pack
      .map(
        (b, i) =>
          '<details class="folio"><summary>' +
          esc(b.title) +
          '</summary><small>' +
          (b.presence
            ? 'WITNESS · +' + b.presence + ' AT THE BELL'
            : b.kind === 'book'
              ? b.hook
                ? 'EVENT · ' + esc(b.hook)
                : b.body
                  ? 'LIVING SCRIPT'
                  : 'FIELD GUIDE'
              : b.kind.toUpperCase()) +
          '</small><p>' +
          esc(b.verse ?? b.text ?? 'Protection from rain.') +
          '</p>' +
          (b.report
            ? story({
                who: b.report.witness + ' · hour ' + b.report.t,
                text:
                  b.report.units.map((u) => u.name).join(', ') + ' · ' + (b.report.stock ?? 0) + ' rations',
              })
            : '') +
          (b.loan
            ? '<p>On loan from ' +
              esc(b.loan.lender) +
              ' to ' +
              esc(b.loan.borrower) +
              ' · hour ' +
              b.loan.hour +
              '</p>'
            : '') +
          (b.body ? '<pre>' + esc(b.body) + '</pre>' : '') +
          invitations(s, b, i, readers, btn) +
          btn('put:' + b.id + ':' + b.version, s.player.inside ? 'Leave here' : 'Leave on ground') +
          (readers.length
            ? '<p>Hand it over or address it for delivery. Each bearer can refuse.</p><input id="reader' +
              i +
              '" placeholder="Optional recipient’s name" aria-label="Final reader"><select id="site' +
              i +
              '" aria-label="Destination">' +
              Object.values(centers)
                .map((o) => '<option value="' + o.id + '">' + esc(o.name) + '</option>')
                .join('') +
              '</select><div>' +
              readers
                .map(
                  (p) =>
                    btn(
                      'hand:' + i + ':' + p.id + ':' + b.id + ':' + b.version,
                      (b.loan?.owner === p.id ? 'Return to ' : 'Give to ') + p.name,
                    ) +
                    (b.loan
                      ? ''
                      : btn('lend:' + i + ':' + p.id + ':' + b.id + ':' + b.version, 'Lend to ' + p.name)),
                )
                .join('') +
              '</div>'
            : '<p>Stand beside someone to hand this over.</p>') +
          '</details>',
      )
      .join('')
  )
}
function journal() {
  show(
    '<h2>Traveler’s journal</h2><p>' +
      esc(centers[s.player.at].name) +
      ' · ' +
      s.player.wetness +
      ' / 10 wetness · ' +
      s.player.food +
      ' rations</p>' +
      '<h3>The river compact</h3><p>Six bells win the crossing. Otherwise lead after sixteen hours. Pledge at the bell and stay until the hour’s bell. A stronger, rested household carries more weight. A bearer of the Silver Leaf adds twelve. Ask Serein of the Elms what she wants in return.</p>' +
      (s.council ? btn('petition', 'Ask Mira for a charter') : '') +
      (s.yard ? btn('roll', 'Read muster roll') : '') +
      '<h3>Within sight</h3><div class="roster">' +
      s.people
        .slice()
        .sort((x, y) => gap(s.player, x) - gap(s.player, y))
        .map(
          (p) =>
            '<div><span><b>' +
            esc(p.name) +
            (p.thinking ? ' <i class="pondering" title="Thinking">•••</i>' : '') +
            '</b><small>' +
            esc(p.rank ?? '') +
            ' · ' +
            Math.ceil(gap(s.player, p)) +
            ' m' +
            (p.claiming ? ' · at the bell for ' + (p.claiming === 'red' ? 'Redhaven' : 'Greykeep') : '') +
            '</small></span>' +
            btn('talk:' + p.id, 'Speak') +
            (p.superior === s.player.id ? btn('order:' + p.id, 'Order') : '') +
            btn('why:' + p.id, 'Why?') +
            '</div>',
        )
        .join('') +
      '</div>' +
      (s.loans?.length
        ? '<h3>Borrowed and returned</h3>' +
          s.loans.map((l) => story({ who: 'Hour ' + l.hour, text: l.text })).join('')
        : '') +
      (s.promises?.length
        ? '<h3>Words given</h3>' +
          s.promises
            .map((p) =>
              story({
                who: p.person + ' · ' + (centers[p.at]?.name ?? p.at) + ' · hour ' + p.hour,
                text: p.text,
              }),
            )
            .join('')
        : '') +
      '<h3>Lantern inscriptions</h3>' +
      s.player.marks.map((m) => '<p>' + esc(m) + '</p>').join('') +
      '<p>The stones at Greykeep, the Elms and Amber Mill remember the winter toll. Light all three to call your companions home.</p>' +
      '<h3>Animus</h3>' +
      (s.goal ? btn('pilgrim', 'Guide me to the next light') : btn('recall', 'Recall to Greykeep')) +
      btn('rest', 'Rest · 1 ration') +
      (s.code
        ? '<details><summary>Read the current routine</summary><pre>' + esc(s.code) + '</pre></details>'
        : '') +
      btn('sound', muted ? 'Enable voices' : 'Mute voices') +
      shelf() +
      '<h3>Within earshot</h3>' +
      s.voices
        .map((v) => story({ who: v.speaker + ' · ' + v.db + ' dB', text: v.text || 'Indistinct' }))
        .join('') +
      s.sounds.map((o) => esc(o.kind) + ' · ' + o.db + ' dB ').join('') +
      '<h3>Journey</h3>' +
      s.journal.slice().reverse().map(story).join('') +
      (s.council || s.end ? btn('restart', 'Begin another spring') : ''),
  )
}
$('#book').onclick = journal
$('#help').onclick = () =>
  show(`<h2>The river compact</h2>
<p>Four days. Two hungry banks. Whoever keeps Crown Bridge sets the toll. Ring six bells for Greykeep or lead after sixteen hours. A tie leaves the river under truce.</p>
<p>Open your journal to order Captain Alden to the bell. Ask Mira to train a recruit and meet her outside the parade yard to seal the charter. Read the roll there. Carry bread yourself or send it with a friend. Press M to send for a witness. Run the clock to let others act.</p>
<p>Tap open ground to walk there, or move with WASD or the arrow keys. Mark a place on the field map and ask your Animus to return to it later. Anyone who comes close can take a book you leave outdoors. Drag to turn, scroll to zoom, press E to interact and Tab to read your journal. The compass follows your trail, then points to Crown Bridge. A direction or Escape takes control back from the Animus.</p>
<p><strong>Animus</strong> is a private conversation. Try “Walk to the first light, kindle it, then whisper to Mira.”</p>
<p><strong>Speak</strong> broadcasts to anyone in earshot. Select a person’s name for a direct conversation. Others can overhear. Mira can wait or follow. Open the field map with M to send a request. Return together to Greykeep for council, training and workshops.</p>
<p>The campaign clock runs on its own; pause it at the top right. Walking and actions work while it is paused. A cloud of dots above someone means they are still thinking. Stand near a person and choose <strong>Why?</strong> to read what they weighed.</p>
<p>The chips above your words are suggestions. Click one to fill it in, click again or press Enter to send.</p>`)
function setMode(m, id = '') {
  mode = m
  recipient = m === 'mira' ? 'mira' : id
  primed = ''
  for (const el of document.querySelectorAll('[data-mode]'))
    el.classList.toggle('selected', el.dataset.mode === mode)
  volume.hidden = mode === 'animus'
  input.placeholder =
    mode === 'animus'
      ? 'Ask your Animus to act…'
      : recipient
        ? (mode === 'order' ? 'Give an order to ' : 'Speak to ') +
          (s.people.find((p) => p.id === recipient)?.name ?? 'Mira') +
          '…'
        : 'Speak aloud to those nearby…'
}
for (const el of document.querySelectorAll('[data-mode]'))
  el.onclick = () => {
    setMode(el.dataset.mode)
    input.focus()
  }
function walkTo(destination) {
  if (s.end || s.player.inside) return notify(s.end || 'Step outside to walk.')
  queue = queue.filter((c) => !c.destination)
  queue.push({ destination })
}
function fieldMap(id = 'bridge') {
  show(chart(s, id, esc, btn))
  const svg = $('.chart svg'),
    form = $('#pinform')
  if (!form) return
  form.onsubmit = (e) => {
    e.preventDefault()
    const name = $('#pinname').value.trim()
    if (!name) return
    modal.close()
    enqueue({ op: 'mark', name })
  }
  svg.onclick = (e) => {
    if (e.target.closest('[data-op]')) return
    const tap = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM().inverse())
    const spot = { x: tap.x, z: tap.y / 0.79 }
    const box = $('#plotted')
    try {
      const path = route(s.player, spot, s.structures)
      $('.itinerary').setAttribute('points', [s.player, ...path].map((q) => q.x + ',' + q.z * 0.79).join(' '))
      box.innerHTML =
        '<small>Open country · elevation ' +
        Math.round(ground(spot.x, spot.z)) +
        ' m</small><button type="button">Walk to pin · ' +
        Math.ceil(distanceAlong(s.player, path)) +
        ' m</button>'
      box.querySelector('button').onclick = () => {
        modal.close()
        walkTo(spot)
      }
    } catch (error) {
      box.textContent = error.message
    }
  }
}
$('#map').onclick = $('#campaign').onclick = () => fieldMap()
$('#clock').onclick = () => {
  running = !running
  localStorage.setItem('greyvale.clock', running ? 'running' : 'paused')
  lastTick = performance.now()
  render()
}
$('#zoom').onclick = () => scene.zoom()
function enqueue(p) {
  queue.push({ action: p })
}
$('form').onsubmit = (e) => {
  e.preventDefault()
  const text = input.value.trim()
  if (!text) return
  if (mode === 'animus' ? s.thinking : recipient && s.asking?.includes(recipient)) {
    notify('Wait for the current thought to finish.')
    return
  }
  if (mode === 'animus') queue.push({ words: text })
  else enqueue({ op: mode === 'order' ? 'order' : 'say', text, volume: volume.value, id: recipient })
  input.value = ''
  input.blur()
  if (mode === 'order') setMode('say', recipient)
}
function run(k) {
  const meeting = meetingAction(s, k, $)
  if (meeting) {
    modal.close()
    return enqueue(meeting)
  }
  if (k.startsWith('pin:')) return fieldMap(k.slice(4))
  if (k.startsWith('why:')) return why(k.slice(4))
  if (k === 'petition') return show(papers(s, esc, btn).petition())
  if (k === 'roll')
    return fetch('/roll')
      .then((r) => r.json())
      .then((r) => show(r.error ? esc(r.error) : papers(s, esc, btn).roll(r)))
      .catch((e) => notify(e.message))
  if (k === 'restart')
    return show(
      '<h2>Leave this spring behind?</h2><p>This replaces the current campaign.</p>' +
        btn('new', 'Begin again'),
    )
  if (k === 'ask') {
    const petition = $('#petition').value.trim()
    if (!petition || s.thinking) return
    queue.push({ petition })
    modal.close()
    return
  }
  modal.close()
  if (k.startsWith('order:')) {
    setMode('order', k.slice(6))
    input.value = ''
    return input.focus()
  }
  if (k === 'letter')
    return enqueue({
      op: 'write',
      id: $('#bearer').value || undefined,
      text: $('#instructions').value.trim(),
    })
  if (k.startsWith('try:') || ['seal', 'discard', 'new'].includes(k)) {
    const [action, ...rest] = k.split(':')
    queue.push({ control: action === 'try' ? 'rehearse' : action, argument: rest.join(':') })
    return
  }
  if (k === 'welcome') {
    localStorage.setItem('greyvale.welcomed', '1')
    return
  }
  if (k.startsWith('commission:') || k.startsWith('report:')) {
    const [op, site] = k.split(':')
    enqueue({
      op: 'write',
      id: $('#bearer').value || undefined,
      ...(op === 'commission'
        ? { text: $('#instructions').value.trim(), request: site }
        : { text: 'An account of ' + centers[site].name, site }),
    })
    return
  }
  if (k.startsWith('way:')) return walkTo({ id: k.slice(4) })
  if (k.startsWith('forget:')) return enqueue({ op: 'forget', id: k.slice(7) })
  if (k === 'pilgrim') {
    const id = s.goal?.id
    if (id) queue.push({ words: 'Walk to ' + id + ' and kindle it.' })
    return
  }
  if (k === 'sound') {
    muted = !muted
    localStorage.setItem('muted', String(muted))
    if (muted) {
      audio?.close()
      audio = null
      playing = Promise.resolve()
    } else unlock()
    return journal()
  }
  if (k === 'write') {
    setMode('animus')
    input.value = 'Bind a book called '
    return input.focus()
  }
  if (k.startsWith('take:') || k.startsWith('put:')) {
    const [op, item, version] = k.split(':')
    enqueue({ op, item, version: Number(version) })
    return
  }
  if (k.startsWith('hand:') || k.startsWith('lend:')) {
    const [, i, id, item, version] = k.split(':'),
      reader = $('#reader' + i).value.trim(),
      site = $('#site' + i).value
    enqueue({
      op: k.startsWith('lend:') ? 'lend' : 'hand',
      id,
      item,
      version: Number(version),
      delivery: reader ? { reader, site } : undefined,
    })
    return
  }
  if (k === 'cancel') queue.push({ cancel: true })
  else if (k === 'rest' || k === 'recall') enqueue({ op: k })
  else if (k.startsWith('talk:')) {
    setMode('say', k.slice(5))
    input.focus()
  } else if (commands[Number(k)]) enqueue(commands[Number(k)].action)
}
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-op]')
  if (el) run(el.dataset.op)
})
const labels = {
  claim: 'Pledge ·',
  enter: 'Enter',
  leave: 'Exit',
  kindle: 'Kindle',
  load: 'Load food',
  visit: 'Visit',
  inspect: 'Inspect',
}
const nearest = (range) =>
  s.people.filter((p) => gap(s.player, p) < range).sort((x, y) => gap(x, s.player) - gap(y, s.player))[0]
// The person the context row talks about: the one addressed, else the nearest.
const focus = () =>
  s.people.find((p) => p.id === recipient && p.id !== 'mira' && mode !== 'animus') ?? nearest(6)
function render() {
  listen()
  const a = s.player
  $('#clock').textContent = s.end ? 'Ended' : running ? 'Ⅱ Pause' : '▶ Run'
  $('#clock').setAttribute('aria-pressed', String(running))
  $('#campaign').textContent =
    'Field map　' + s.bells[0] + ' – ' + s.bells[1] + '　·　' + Math.min(16, s.t) + '/16'
  $('#where').textContent =
    (shrines.find((o) => gap(a, o) < 9)?.name ??
      (gap(a, centers[a.at]) > 14 ? 'Beyond ' + centers[a.at].name : centers[a.at].name)) +
    ' · ' +
    s.weather +
    ' · ' +
    ['Dawn', 'Noon', 'Dusk', 'Night'][(s.t - 1) % 4]
  $('#gems').textContent = '◆'.repeat(s.lights.length) + '◇'.repeat(3 - s.lights.length)
  const destination = s.route[0]
  const title = [...s.waymarks, ...s.people, ...s.objects, ...Object.values(centers)].find(
    (o) => o.id === destination?.id,
  )?.name
  $('#quest small').textContent = s.trail.length ? (title ?? 'Open country') : 'Crown Bridge'
  $('#goal').textContent =
    s.end ||
    (s.trail.length ? Math.ceil(distanceAlong(a, s.trail)) + ' m · On foot' : '') ||
    (s.claim ? 'Pledged · stay for the bell' : Math.ceil(gap(a, centers.bridge)) + ' m · Six bells to win')
  $('#watch').innerHTML = s.end
    ? ''
    : '<span class="beats">' +
      '●'.repeat(Math.min(4, 1 + Math.floor(((s.hourLength - s.untilBell) / s.hourLength) * 4))) +
      '○'.repeat(Math.max(0, 3 - Math.floor(((s.hourLength - s.untilBell) / s.hourLength) * 4))) +
      '</span>　' +
      (running ? 'Hour ' + s.t + ' · bell in ' + Math.max(0, Math.ceil(s.untilBell)) + ' s' : 'Time paused')
  const guide = s.guide?.text
    ? '<small>First steps' +
      (s.guide.total ? ' · ' + s.guide.step + ' / ' + s.guide.total : '') +
      '</small><p>' +
      esc(s.guide.text) +
      '</p>'
    : ''
  if ($('#guide').innerHTML !== guide) $('#guide').innerHTML = guide
  $('#guide').hidden = !guide
  $('#bag').innerHTML = [
    ['wheat', a.food, 'rations'],
    ['footprints', 10 - a.fatigue, 'stamina'],
  ]
    .map(
      ([k, v, what]) =>
        '<span title="' +
        what +
        '" aria-label="' +
        v +
        ' ' +
        what +
        '"><i style="--icon:url(/icons/' +
        k +
        '.svg)"></i>' +
        v +
        '</span>',
    )
    .join('')
  const mira = s.people.find((p) => p.id === 'mira')
  const miraTab = $('[data-mode="mira"]')
  miraTab.hidden = !mira && !s.council
  if (miraTab.hidden && mode === 'mira' && !input.value) setMode('animus')
  const nearby = s.objects.filter((o) => gap(a, o) < 3.6).sort((x, y) => gap(a, x) - gap(a, y))
  commands = nearby.flatMap((o) =>
    o.verbs.map((op) => ({ label: labels[op] + ' ' + o.name, action: { op, id: o.id } })),
  )
  if (mira && gap(a, mira) < 6 && !s.yard)
    commands.push({
      label: s.following ? 'Mira · Wait here' : 'Ask Mira to follow',
      action: {
        op: 'say',
        id: mira.id,
        text: s.following ? 'Will you wait here?' : 'Will you walk with me?',
      },
    })
  const person = nearest(4)
  if (person && a.food && commands.length < 3 && !s.yard && !s.council)
    commands.push({
      label: 'Give bread · ' + person.name.split(' ')[0],
      action: { op: 'give', id: person.id },
    })
  for (const item of s.nearbyItems)
    commands.unshift({
      label: 'Take · ' + item.title,
      action: { op: 'take', item: item.id, version: item.version },
    })
  const asked = focus()
  const context = s.end
    ? esc(s.end)
    : s.route.length
      ? btn('cancel', '✧ ' + (title ?? (destination.spot ? 'Open country' : destination.op)) + ' · Stop ×')
      : commands
          .slice(0, 3)
          .map((cmd, i) =>
            i === 0
              ? '<button data-op="0" class="primary"><kbd>E</kbd>' + esc(cmd.label) + '</button>'
              : btn(i, cmd.label),
          )
          .join('')
  const subordinate = s.people.find((p) => p.superior === a.id && gap(a, p) <= 14)
  const papers = s.end
    ? btn('restart', 'Another spring')
    : (subordinate && !s.yard && !s.route.length
        ? btn('order:' + subordinate.id, 'Order ' + subordinate.name)
        : '') +
      (s.council ? btn('petition', s.petition.draft ? 'Read charter' : 'Counsel with Mira') : '') +
      (s.yard ? btn('roll', 'Muster roll') : '') +
      (asked && !s.route.length
        ? '<button data-op="why:' +
          esc(asked.id) +
          '" class="why" title="What has ' +
          esc(asked.name) +
          ' been weighing?">Why? · ' +
          esc(asked.name.split(' ')[0]) +
          '</button>'
        : '')
  const buttons = context + papers
  if ($('#context').innerHTML !== buttons) $('#context').innerHTML = buttons
  chips()
  report()
}
const glyphs = { animus: '✧', say: '❝', mira: '✦', order: '⚑' }
function chips() {
  const list = (s.suggestions ?? []).filter((c) => c?.text).slice(0, 4)
  const html = list
    .map(
      (c, i) =>
        '<button type="button" data-chip="' +
        i +
        '" class="chip' +
        (primed === c.text && input.value === c.text ? ' primed' : '') +
        '" title="' +
        esc(c.text) +
        '"><b aria-hidden="true">' +
        (glyphs[c.mode] ?? '✧') +
        '</b>' +
        esc(c.label || c.text) +
        '</button>',
    )
    .join('')
  const box = $('#chips')
  if (box.innerHTML !== html) box.innerHTML = html
  box.hidden = !list.length
}
$('#chips').onclick = (e) => {
  const el = e.target.closest('[data-chip]'),
    c = el && (s.suggestions ?? []).filter((c) => c?.text)[Number(el.dataset.chip)]
  if (!c) return
  if (primed === c.text && input.value === c.text) return $('form').requestSubmit()
  setMode(['say', 'mira', 'animus', 'order'].includes(c.mode) ? c.mode : 'animus', c.to ?? '')
  input.value = c.text
  primed = c.text
  input.focus()
  chips()
}
input.oninput = () => {
  if (primed && input.value !== primed) {
    primed = ''
    chips()
  }
}
const thought = (h) =>
  '<article><small>Hour ' +
  esc(h.hour) +
  '</small><p>' +
  esc(h.question) +
  '</p><ul>' +
  (h.options ?? [])
    .map(
      (o) =>
        '<li' +
        (o.value === h.chosen ? ' class="chosen"' : '') +
        '><span>' +
        (o.value === h.chosen ? '✓ ' : '') +
        esc(o.value) +
        '</span>' +
        (typeof o.p === 'number'
          ? '<meter min="0" max="1" value="' +
            o.p +
            '" aria-label="Probability"></meter><em>' +
            Math.round(o.p * 100) +
            '%</em>'
          : '') +
        '</li>',
    )
    .join('') +
  '</ul></article>'
async function why(id) {
  const name = s.people.find((p) => p.id === id)?.name ?? 'Them'
  show(
    '<section class="why"><small>What they weighed</small><h2>' +
      esc(name) +
      '</h2><p class="faint">Reading their thoughts…</p></section>',
  )
  try {
    const r = await fetch('/why/' + encodeURIComponent(id))
    if (!r.ok)
      throw Error(
        r.status === 404
          ? name + ' is out of sight. Stand where you can see them.'
          : 'Their thoughts are closed to you.',
      )
    const w = await r.json()
    const list = (w.thoughts ?? []).slice().sort((x, y) => (y.hour ?? 0) - (x.hour ?? 0))
    show(
      '<section class="why"><small>What they weighed</small><h2>' +
        esc(w.name ?? name) +
        '</h2>' +
        (list.length
          ? '<p class="faint">Their recent decisions, newest first. Bars show how strongly each answer was favoured when the choice was scored.</p>' +
            list.map(thought).join('')
          : '<p>Nothing weighed yet. They have been following habit and their routine.</p>') +
        btn('talk:' + id, 'Speak to ' + (w.name ?? name).split(' ')[0]) +
        '</section>',
    )
  } catch (e) {
    show(
      '<section class="why"><small>What they weighed</small><h2>' +
        esc(name) +
        '</h2><p>' +
        esc(e.message) +
        '</p></section>',
    )
  }
}
// Fresh words float above the speaker for a few seconds; the journal keeps the history.
const spoken = new Map()
function speakers(now) {
  const talking = new Set()
  for (const p of s.people) {
    const w = p.said
    if (!w?.text) continue
    const key = w.clock + '|' + w.text
    if (spoken.get(p.id)?.key !== key)
      spoken.set(p.id, {
        key,
        text: w.text,
        tone: w.tone,
        until: now + Math.min(11000, 4000 + w.text.length * 55),
      })
    if (spoken.get(p.id).until > now) talking.add(p.id)
  }
  return talking
}
const marks = new Map()
function markers(talking, now) {
  const target = s.trail[0] ?? centers.bridge
  $('#arrow').style.transform =
    'rotate(' + (Math.atan2(target.x - s.player.x, s.player.z - target.z) + scene.heading()) + 'rad)'
  const candidates = [
    ...s.people,
    ...s.objects.filter((o) => o.kind === 'light' || o.kind === 'shrine' || o.building),
  ]
  const shown = new Set(),
    // Keep labels clear of the panels drawn over the valley.
    boxes = ['#quest', '#reports', 'nav', 'header'].flatMap((q) => {
      const r = $(q)?.getBoundingClientRect()
      return r?.width ? [{ l: r.left, r: r.right, t: r.top, b: r.bottom }] : []
    })
  const W = innerWidth,
    H = innerHeight
  const rank = (o) => (talking.has(o.id) ? -1000 : 0) + gap(o, s.player)
  for (const o of candidates.sort((a, b) => rank(a) - rank(b))) {
    const dist = gap(o, s.player),
      person = !!o.rank,
      speaking = person && talking.has(o.id)
    if (dist > (speaking ? 26 : o.kind === 'light' || o.kind === 'shrine' ? 40 : o.building ? 14 : 11))
      continue
    let p
    if (person) p = scene.over(o.id)
    else p = scene.project(o.x, o.z, o.building ? 3.6 : 2.44)
    if (!p || !p.show || p.x < 6 || p.x > 94 || p.y < 13 || p.y > 77) continue
    const words = speaking ? spoken.get(o.id) : null
    // A speech bubble may narrow or slide sideways (its tail still points at the speaker).
    const x = (p.x * W) / 100,
      y = (p.y * H) / 100
    const widths = words ? [Math.min(270, 46 + words.text.length * 7.3), 190] : [18 + o.name.length * 8.6]
    const fits = widths
      .flatMap((w) =>
        [0, 1, -1, 2, -2, 3, -3, 4, -4]
          .map((k) => k * 30)
          .filter((k) => Math.abs(k) <= w / 2 - 18)
          .map((k) => ({ w, k, h: words ? 40 + Math.ceil((words.text.length * 7.3) / (w - 26)) * 20 : 30 })),
      )
      .find(({ w, k, h }) => {
        const l = x + k - w / 2,
          r = x + k + w / 2,
          t = y - h - 6
        return (
          l > 4 && r < W - 4 && !boxes.some((q) => l < q.r + 4 && r > q.l - 4 && t < q.b + 4 && y > q.t - 4)
        )
      })
    if (!fits) continue
    const slide = fits.k
    boxes.push({ l: x + slide - fits.w / 2, r: x + slide + fits.w / 2, t: y - fits.h - 6, b: y })
    let el = marks.get(o.id)
    if (!el) {
      el = document.createElement('button')
      el.className = 'mark'
      el.innerHTML = '<span class="name"></span><span class="tone"></span><span class="said"></span>'
      el.querySelector('.name').textContent = o.name
      el.onclick = () => {
        if (o.rank) run('talk:' + o.id)
        else {
          const i = commands.findIndex((c) => c.action.id === o.id)
          if (i >= 0) run(String(i))
          else run('way:' + o.id)
        }
      }
      marks.set(o.id, el)
      $('#marks').append(el)
    }
    el.classList.toggle('active', o.id === recipient || o.id === 'mira' || o.appearance?.elf)
    el.classList.toggle('thinking', !!o.thinking)
    el.classList.toggle('claim-blue', o.claiming === 'blue')
    el.classList.toggle('claim-red', o.claiming === 'red')
    el.classList.toggle('speaking', !!words)
    el.classList.toggle('leaving', !!words && words.until - now < 700)
    if (words && el.dataset.said !== words.key) {
      el.dataset.said = words.key
      el.querySelector('.said').textContent = words.text
      el.querySelector('.tone').textContent =
        words.tone && !['plain', 'neutral', 'speak'].includes(words.tone) ? '· ' + words.tone : ''
    }
    el.setAttribute(
      'aria-label',
      o.name + (o.thinking ? ', thinking' : '') + (words ? ': ' + words.text : ''),
    )
    el.style.left = 'calc(' + p.x + '% + ' + slide + 'px)'
    el.style.top = p.y + '%'
    el.style.setProperty('--slide', slide + 'px')
    el.style.maxWidth = words ? fits.w + 'px' : ''
    shown.add(o.id)
  }
  for (const [id, el] of marks) el.hidden = !shown.has(id)
}
addEventListener('keydown', (e) => {
  if (modal.open) {
    if (['Enter', ' '].includes(e.key) && e.target.matches('g[data-op]')) {
      e.preventDefault()
      run(e.target.dataset.op)
    }
    return
  }
  if (e.key === 'Escape') {
    input.blur()
    queue.push({ cancel: true })
    return
  }
  if (document.activeElement === input || document.activeElement === volume) return
  if (e.code === 'KeyM') return fieldMap()
  if (e.key === 'Enter' && !e.target.matches('button')) {
    e.preventDefault()
    setMode('say')
    input.focus()
    return
  }
  if (e.key === 'Tab') {
    e.preventDefault()
    journal()
    return
  }
  if (e.code === 'KeyE' && !e.repeat && (s.route.length || commands.length))
    run(s.route.length ? 'cancel' : '0')
  keys.add(e.code)
})
addEventListener('keyup', (e) => keys.delete(e.code))
addEventListener('blur', () => {
  keys.clear()
  joy = [0, 0]
})
input.onfocus = () => keys.clear()
const pad = $('#joy')
pad.onpointerdown = (e) => {
  pad.setPointerCapture(e.pointerId)
  pad.onpointermove(e)
}
pad.onpointermove = (e) => {
  if (pad.hasPointerCapture(e.pointerId)) {
    const b = pad.getBoundingClientRect()
    joy = [e.clientX - b.left - 42, e.clientY - b.top - 42]
  }
}
pad.onpointerup = pad.onpointercancel = () => (joy = [0, 0])
async function sync(now) {
  if (waiting || now - last < 84) return
  const x =
    Number(keys.has('KeyD') || keys.has('ArrowRight')) -
    Number(keys.has('KeyA') || keys.has('ArrowLeft')) +
    joy[0]
  const z =
    Number(keys.has('KeyS') || keys.has('ArrowDown')) -
    Number(keys.has('KeyW') || keys.has('ArrowUp')) +
    joy[1]
  const tick = running && !s.end && now - lastTick >= 1000
  const follow = running ? s.moving : s.companionMoving
  const pending = s.thinking || s.asking?.length || s.suggesting
  const walking = s.route.length && (s.route[0].op !== 'wait' || tick)
  if (!x && !z && !queue.length && !tick && !walking && !follow && (!pending || now - last < 450)) {
    if (!pending) last = now - 80
    return
  }
  const cmd = queue.shift() ?? {},
    r = scene.heading()
  const setting = {
    poll: !walking && !follow && !!pending,
    seconds: Math.min(0.24, (now - last) / 1000),
    dx: x * Math.cos(r) + z * Math.sin(r),
    dz: z * Math.cos(r) - x * Math.sin(r),
    tick,
    running,
    ...cmd,
  }
  last = now
  waiting = true
  if (tick && !cmd.control && !cmd.petition) lastTick = now
  try {
    const res = await fetch('/play', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rev: s.rev,
        action: cmd.control ?? 'journey',
        setting: cmd.control ? cmd.argument : setting,
        message: cmd.words,
      }),
    })
    const v = await res.json()
    if (!res.ok) {
      if (v.world?.player) s = v.world
      else s = await fetch('/field').then((r) => r.json())
      throw Error(v.error)
    }
    if (cmd.control === 'rehearse') {
      show(
        '<h2>At the practice rail</h2><p>This is a rehearsal. No stores have changed hands.</p><pre>' +
          esc(JSON.stringify(v, null, 2)) +
          '</pre>' +
          btn('roll', 'Muster roll'),
      )
      return
    }
    s = v
    if (cmd.control === 'new') {
      running = false
      queue = []
      setMode('animus')
    }
    if (cmd.control === 'seal') notify('Sealed at Greykeep.')
    render()
  } catch (e) {
    running = false
    keys.clear()
    notify(e.message)
  } finally {
    waiting = false
  }
}
function frame(time) {
  const now = Date.now(),
    talking = speakers(now)
  scene.frame(s, time / 1000, { talking })
  markers(talking, now)
  if (status && Date.now() > expiry) {
    status = ''
    report()
  }
  sync(time)
  requestAnimationFrame(frame)
}
setMode('animus')
render()
if (!localStorage.getItem('greyvale.welcomed')) {
  show(`<section class="welcome"><small>Greyvale · 1372</small><h2>Welcome, Commander</h2>
<p>Crown Bridge decides who can afford bread. Ring its bell six times for Greykeep, or lead when sixteen hours have passed.</p>
<dl>
<dt><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></dt><dd>Walk or tap the ground. Drag to look around, scroll to zoom.</dd>
<dt><kbd>E</kbd></dt><dd>Do the first thing offered above your words.</dd>
<dt><kbd>Enter</kbd></dt><dd>Speak aloud. Click a name above someone to address them.</dd>
<dt><kbd>Tab</kbd></dt><dd>Your journal: people in sight, your pack, what you heard.</dd>
<dt><kbd>M</kbd></dt><dd>The field map, to send letters and read reports.</dd>
</dl>
<p>The <strong>Animus</strong> in your lantern acts on private requests. Time runs on its own; pause it at the top right. Dots above a head mean someone is thinking.</p>
${btn('welcome', 'Into the valley')}</section>`)
  modal.addEventListener('close', () => localStorage.setItem('greyvale.welcomed', '1'), { once: true })
  $('[data-op="welcome"]').focus()
}
try {
  scene = paint($('canvas'), s, walkTo)
  requestAnimationFrame(frame)
} catch (e) {
  notify('The valley requires WebGL 2. ' + e.message)
  console.error(e)
}
