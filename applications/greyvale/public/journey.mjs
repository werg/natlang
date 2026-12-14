import { bonds, invitations, meetingAction } from './bonds.mjs'
import { papers } from './papers.mjs'
import { chart } from './chart.mjs'
import { paint } from './scenery.mjs'
import { centers, gap } from './paths.mjs'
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
  running = false,
  lastTick = 0,
  last = 0,
  waiting = false,
  joy = [0, 0],
  queue = [],
  commands = [],
  status = '',
  expiry = 0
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
      ? '<h3>In this room</h3>' +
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
                who: b.report.witness + ' · watch ' + b.report.t,
                text:
                  b.report.units.map((u) => u.name).join(', ') + ' · ' + (b.report.stock ?? 0) + ' rations',
              })
            : '') +
          (b.loan
            ? '<p>On loan from ' +
              esc(b.loan.lender) +
              ' to ' +
              esc(b.loan.borrower) +
              ' · watch ' +
              b.loan.watch +
              '</p>'
            : '') +
          (b.body ? '<pre>' + esc(b.body) + '</pre>' : '') +
          invitations(s, b, i, readers, btn) +
          (s.player.inside ? btn('put:' + b.id + ':' + b.version, 'Leave here') : '') +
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
      '<h3>The river compact</h3><p>Six bells win the crossing. Otherwise lead after sixteen watches. Pledge at the bell and stay until the watch closes. A stronger, rested household carries more weight. A bearer of the Silver Leaf adds twelve. Ask Serein of the Elms what she wants in return.</p>' +
      (s.council ? btn('petition', 'Ask Mira for a charter') : '') +
      (s.yard ? btn('roll', 'Read muster roll') : '') +
      '<h3>Within sight</h3>' +
      s.people
        .map(
          (p) =>
            btn('talk:' + p.id, p.name + ' · ' + Math.ceil(gap(s.player, p)) + ' m') +
            (p.superior === s.player.id ? btn('order:' + p.id, 'Order ' + p.name) : ''),
        )
        .join('') +
      (s.loans?.length
        ? '<h3>Borrowed and returned</h3>' +
          s.loans.map((l) => story({ who: 'Watch ' + l.watch, text: l.text })).join('')
        : '') +
      (s.promises?.length
        ? '<h3>Words given</h3>' +
          s.promises
            .map((p) =>
              story({
                who: p.person + ' · ' + (centers[p.at]?.name ?? p.at) + ' · watch ' + p.watch,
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
<p>Four days. Two hungry banks. Whoever keeps Crown Bridge sets the toll. Ring six bells for Greykeep or lead after sixteen watches. A tie leaves the river under truce.</p>
<p>Open your journal to order Captain Alden to the bell. Ask Mira to train a recruit and meet her outside the parade yard to seal the charter. Read the roll there. Carry bread yourself or send it with a friend. Press M to send for a witness. Run the clock to let others act.</p>
<p>Move with WASD or the arrow keys. Drag to turn, scroll to zoom, press E to interact and Tab to read your journal. The compass points to Crown Bridge. A direction or Escape takes control back from the Animus.</p>
<p><strong>Animus</strong> is a private conversation. Try “Walk to the first light, kindle it, then whisper to Mira.”</p>
<p><strong>Speak</strong> broadcasts to anyone in earshot. Select a person’s name for a direct conversation. Others can overhear. Mira can wait or follow. Open the field map with M to send a request. Return together to Greykeep for council, training and workshops.</p>
<p>Walking and actions work while the campaign clock is paused. Start time to let the residents go about their business. Decisions use the shared Vigil.</p>`)
function setMode(m, id = '') {
  mode = m
  recipient = m === 'mira' ? 'mira' : id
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
function fieldMap(id = 'bridge') {
  show(chart(s, id, esc, btn))
}
$('#map').onclick = $('#campaign').onclick = () => fieldMap()
$('#clock').onclick = () => {
  running = !running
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
  if (s.thinking) {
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
  if (k.startsWith('try:') || k.startsWith('rate:') || ['seal', 'discard', 'new'].includes(k)) {
    const [action, ...rest] = k.split(':')
    queue.push({
      control: action === 'try' ? 'rehearse' : action,
      argument: action === 'rate' ? 'blue:' + rest[0] : rest.join(':'),
    })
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
  if (k === 'pilgrim' || k.startsWith('way:')) {
    const id = k === 'pilgrim' ? s.goal?.id : k.slice(4)
    if (id) queue.push({ words: 'Walk to ' + id + (k === 'pilgrim' ? ' and kindle it.' : '.') })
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
function render() {
  listen()
  const a = s.player
  $('#clock').textContent = s.end ? 'Ended' : running ? 'Ⅱ Pause' : '▶ Run'
  $('#campaign').textContent =
    'Field map　' + s.bells[0] + ' – ' + s.bells[1] + '　·　' + Math.min(16, s.t) + '/16'
  $('#where').textContent =
    centers[a.at].name + ' · ' + s.weather + ' · ' + ['Dawn', 'Noon', 'Dusk', 'Night'][(s.t - 1) % 4]
  $('#gems').textContent = '◆'.repeat(s.lights.length) + '◇'.repeat(3 - s.lights.length)
  $('#goal').textContent =
    s.end ||
    (s.claim ? 'Pledged · stay for the bell' : Math.ceil(gap(a, centers.bridge)) + ' m · Six bells to win')
  $('#watch').textContent = s.end
    ? ''
    : '●'.repeat(s.beat + 1) + '○'.repeat(3 - s.beat) + '　' + (running ? 'Watch ' + s.t : 'Time paused')
  $('#bag').innerHTML = [
    ['wheat', a.food],
    ['footprints', 10 - a.fatigue],
    ['flame', Math.floor(s.flames)],
  ]
    .map(([k, v]) => '<span><i style="--icon:url(/icons/' + k + '.svg)"></i>' + v + '</span>')
    .join('')
  const nearby = s.objects.filter((o) => gap(a, o) < 3.6).sort((x, y) => gap(a, x) - gap(a, y))
  commands = nearby.flatMap((o) =>
    o.verbs.map((op) => ({ label: labels[op] + ' ' + o.name, action: { op, id: o.id } })),
  )
  const mira = s.people.find((p) => p.id === 'mira')
  if (mira && gap(a, mira) < 6 && !s.yard)
    commands.push({
      label: s.following ? 'Mira · Wait here' : 'Ask Mira to follow',
      action: {
        op: 'say',
        id: mira.id,
        text: s.following ? 'Will you wait here?' : 'Will you walk with me?',
      },
    })
  const person = s.people.filter((p) => gap(a, p) < 4).sort((x, y) => gap(x, a) - gap(y, a))[0]
  if (person && a.food && commands.length < 3 && !s.yard && !s.council)
    commands.push({
      label: 'Give bread · ' + person.name.split(' ')[0],
      action: { op: 'give', id: person.id },
    })
  const context = s.end
    ? esc(s.end)
    : s.route.length
      ? btn('cancel', '✧ ' + s.route[0].op + ' ' + (s.route[0].id ?? '') + ' · Stop ×')
      : commands
          .slice(0, 3)
          .map((cmd, i) => btn(i, (i === 0 ? 'E   ·   ' : '') + cmd.label))
          .join('')
  const subordinate = s.people.find((p) => p.superior === a.id && gap(a, p) <= 14)
  const papers = s.end
    ? btn('restart', 'Another spring')
    : (subordinate && !s.yard && !s.route.length
        ? btn('order:' + subordinate.id, 'Order ' + subordinate.name)
        : '') +
      (s.council ? btn('petition', s.petition.draft ? 'Read charter' : 'Counsel with Mira') : '') +
      (s.yard ? btn('roll', 'Muster roll') : '')
  const buttons = context + papers
  if ($('#context').innerHTML !== buttons) $('#context').innerHTML = buttons
  report()
}
const marks = new Map()
function markers() {
  const target = centers.bridge
  $('#arrow').style.transform =
    'rotate(' + (Math.atan2(target.x - s.player.x, s.player.z - target.z) + scene.heading()) + 'rad)'
  const candidates = [...s.people, ...s.objects.filter((o) => o.kind === 'light' || o.building)]
  const shown = new Set(),
    boxes = []
  for (const o of candidates.sort((a, b) => gap(a, s.player) - gap(b, s.player))) {
    const dist = gap(o, s.player)
    if (dist > (o.kind === 'light' ? 40 : o.building ? 14 : 11)) continue
    const p = scene.project(o.x, o.z, o.building ? 3.6 : 2.44)
    if (
      (p.x * innerWidth < 32000 && p.y * innerHeight < 22000) ||
      (p.x * innerWidth > (innerWidth - 310) * 100 && p.y * innerHeight < 11500) ||
      !p.show ||
      p.x < 6 ||
      p.x > 94 ||
      p.y < 13 ||
      p.y > 77
    )
      continue
    if (
      boxes.some((b) => Math.abs(p.x - b.x) * innerWidth < 11000 && Math.abs(p.y - b.y) * innerHeight < 3900)
    )
      continue
    boxes.push(p)
    let el = marks.get(o.id)
    if (!el) {
      el = document.createElement('button')
      el.className = 'mark'
      el.textContent = o.name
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
    el.style.left = p.x + '%'
    el.style.top = p.y + '%'
    shown.add(o.id)
  }
  for (const [id, el] of marks) el.hidden = !shown.has(id)
}
addEventListener('keydown', (e) => {
  if (modal.open) {
    if (e.key === 'Enter' && e.target.matches('g[data-op]')) run(e.target.dataset.op)
    return
  }
  if (e.key === 'Escape') {
    input.blur()
    queue.push({ cancel: true })
    return
  }
  if (document.activeElement === input || document.activeElement === volume) return
  if (e.code === 'KeyM') return fieldMap()
  if (e.key === 'Enter') {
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
  if (e.code === 'KeyE' && !e.repeat) run(s.route.length ? 'cancel' : '0')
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
  const tick = running && !s.end && now - lastTick >= 5500
  const follow = running ? s.moving : s.companionMoving
  if (
    !x &&
    !z &&
    !queue.length &&
    !tick &&
    (!s.route.length || s.thinking) &&
    !follow &&
    (!s.thinking || now - last < 450)
  ) {
    if (!s.thinking) last = now - 80
    return
  }
  const cmd = queue.shift() ?? {},
    r = scene.heading()
  const setting = {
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
    if (cmd.control === 'rate') notify('Vigil changed to ' + cmd.argument.split(':')[1] + ' flames a minute.')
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
  scene.frame(s, time / 1000)
  markers()
  if (status && Date.now() > expiry) {
    status = ''
    report()
  }
  sync(time)
  requestAnimationFrame(frame)
}
setMode('animus')
render()
try {
  scene = paint($('canvas'), s)
  requestAnimationFrame(frame)
} catch (e) {
  notify('The valley requires WebGL 2. ' + e.message)
  console.error(e)
}
