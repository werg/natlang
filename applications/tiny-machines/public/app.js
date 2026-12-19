import { start, sites, pilots, colors, missions, delay, cargo, manifest, wind, launch, total, over } from './flight.js'
import { createSky } from './sky.js'

const $ = (id) => document.getElementById(id)
const puff =
  '<svg viewBox="0 0 34 29"><path d="M3 19C0 14 4 11 6 10Q8 4 14 4L13 1Q19 0 21 5Q29 6 29 12C38 21 24 27 17 26Q4 26 3 19Z" fill="#fff" stroke="#1b3858" stroke-width="2"/><path d="M12 12v4m10-4v4" stroke="#1b3858" stroke-width="3" stroke-linecap="round"/><path d="M14 17h6l-3 3Z" fill="#ff9820"/></svg>'
function avatar(p) {
  return `<svg viewBox="0 0 76 72" aria-hidden="true"><ellipse cx="38" cy="67" rx="24" ry="4" fill="#19335222"/>
  <path d="M38 5v17M20 53v8m36-8v8" stroke="#193352" stroke-width="6" stroke-linecap="round"/>
  <ellipse cx="38" cy="6" rx="31" ry="3" fill="#193352"/><circle cx="38" cy="6" r="5" fill="#ffb02b"/>
  <rect x="1" y="31" width="74" height="17" rx="7" fill="#ffa527"/>
  <rect x="7" y="15" width="62" height="46" rx="${p ? 17 : 23}" fill="${colors[p]}"/>
  <rect x="11" y="16" width="54" height="39" rx="19" fill="${p ? '#20cabc' : '#ff9643'}"/>
  <rect x="14" y="25" width="48" height="29" rx="14" fill="#182f49"/>
  <path d="M28 35v8m20-8v8" stroke="#abffff" stroke-width="6" stroke-linecap="round"/></svg>`
}
const shieldIcon =
  '<svg viewBox="0 0 24 26"><path d="M12 2 22 6v6q0 7-10 12Q2 19 2 12V6Z" fill="none" stroke="currentColor" stroke-width="2.5"/><path fill="currentColor" d="M12 6v14q7-4 7-9V9Z"/></svg>'
let pinned,
  leader,
  s,
  orders,
  selected,
  shielding,
  flying = false,
  revision = 0,
  waiting,
  manual = false,
  previous = ''
let audio
function chime(...notes) {
  if (!audio || audio.state !== 'running') return
  notes.forEach((hz, i) => {
    const start = audio.currentTime + i * 0.1
    const osc = audio.createOscillator(),
      gain = audio.createGain()
    osc.frequency.value = hz
    gain.gain.setValueAtTime(0.001, start)
    gain.gain.exponentialRampToValueAtTime(0.065, start + 0.012)
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.28)
    osc.connect(gain).connect(audio.destination)
    osc.start(start)
    osc.stop(start + 0.3)
  })
}
$('sound').onclick = async () => {
  if (!audio) audio = new AudioContext()
  if ($('sound').ariaPressed === 'true') await audio.suspend()
  else await audio.resume()
  $('sound').ariaPressed = String(audio.state === 'running')
  chime(523, 784)
}
const dialog = document.querySelector('dialog')
function popup(title, body, actions) {
  dialog.querySelector('h2').textContent = title
  dialog.querySelector('p').textContent = body
  dialog.querySelector('div').replaceChildren(
    ...actions.map(([label, action]) => {
      const button = document.createElement('button')
      button.textContent = label
      button.onclick = () => {
        dialog.close()
        action?.()
      }
      return button
    }),
  )
  dialog.showModal()
}
for (const [i, name] of sites.entries()) {
  const b = document.createElement('button')
  b.id = 'site' + i
  b.onclick = () => pick(i)
  $('markers').append(b)
}
const sky = createSky(document.querySelector('canvas'), pick)
const count = (n) => n + ' puff' + (n === 1 ? '' : 's')
function render() {
  const loads = cargo(s, orders)
  const amount = loads[0] + loads[1]
  $('mission').innerHTML = `<small>Mission 0${s.level + 1} / 03</small>${missions[s.level].name}`
  $('progress').innerHTML = `<div class="head">Puffs rescued <span>${s.saved} / ${total(s)}</span></div>
  <div class="track">${Array.from({ length: total(s) }, (_, i) => '<i class="' + (i < s.saved ? 'done' : '') + '"></i>').join('')}</div>
  <p>${previous || 'Get everyone home before the storm!'}</p>`
  s.islands.forEach(({ name, left, end }, i) => {
    const b = $('site' + i)
    const turns = end - s.turn + 1
    b.disabled = !left || flying || over(s)
    b.className = 'marker' + (!left ? ' empty' : turns === 1 ? ' urgent' : '')
    const tag = turns === 1 ? '<em>Last flight!</em>' : turns + ' flights left'
    b.innerHTML = `<span>${name} ${left ? puff + left : '✓'}</span><b>${left ? (wind(s) === i ? 'Gust · ' : '') + tag : 'Clear'}</b>`
    b.title = left ? count(left) + ' waiting. ' + (wind(s) === i ? 'Gusts limit Roo to one puff.' : '') : 'All rescued'
  })
  $('round').textContent = 'Flight ' + s.turn
  $('crew').replaceChildren(
    ...pilots.map((name, p) => {
      const i = orders[p],
        n = loads[p]
      const b = document.createElement('button')
      b.className = 'pilot' + (p === selected && !shielding ? ' active' : '')
      b.style.setProperty('--c', p ? '#057680' : '#b94914')
      b.style.setProperty('--tint', p ? '#dcf5ee' : '#ffead6')
      b.disabled = flying
      b.setAttribute('aria-pressed', String(selected === p && !shielding))
      let words =
        waiting === p
          ? 'Checking the map…'
          : manifest(s, p, orders[1 - p]).length
            ? 'Pick my island.'
            : 'I’ll stay at base.'
      if (n)
        words = flying
          ? `Flying to ${sites[i]} for ${count(n)}!`
          : p !== leader && orders[1 - p] === i
            ? `I’ll join you at ${sites[i]} for ${n}.`
            : p !== leader && orders[1 - p] !== null
              ? `${pilots[1 - p]}, I’ve got ${n} at ${sites[i]}!`
              : wind(s) === i && p === 1
                ? `Gusts at ${sites[i]}. Just 1 this trip!`
                : s.islands[i].end === s.turn
                  ? `${sites[i]} is closing! I’ll take ${n}.`
                  : `I’ll take ${n} from ${sites[i]}!`
      b.innerHTML = `${avatar(p)}<div class="says"><div class="line"><strong>${name}</strong><small>${p ? '2 seats' : '1 seat'}</small></div>${words}</div>`
      b.onclick = () => {
        selected = p
        shielding = false
        render()
      }
      return b
    }),
  )
  const danger = s.islands.find(
    (a, i) => a.end === s.turn && a.left > orders.reduce((sum, o, p) => sum + (o === i ? loads[p] : 0), 0),
  )
  $('tip').textContent = flying
    ? 'Watch the pilots bring the puffs back to the lighthouse.'
    : shielding
      ? 'Choose an island to give it one extra flight before the storm.'
      : danger && waiting === null
        ? danger.name + ' needs help now. Redirect a pilot' + (s.shield ? ' or use your shield.' : '.')
        : (manual ? 'Manual flight. ' : '') +
          'Tap an island to send ' +
          pilots[selected] +
          '. Tap a pilot to switch.' +
          (wind(s) != null ? ' Gusts cut Roo to 1 seat.' : '')
  $('shield').innerHTML = shieldIcon + (shielding ? 'Cancel shield' : s.shield ? 'Storm shield ×1' : 'Shield used')
  $('shield').className = shielding ? 'active' : ''
  $('shield').disabled = !s.shield || flying
  $('launch').disabled = !amount || flying || shielding || over(s)
  $('launch').textContent = flying ? 'In flight…' : amount ? 'Launch  ·  ' + count(amount) + '   →' : 'Choose a route'
  $('map').classList.toggle('flying', flying)
  sky.update(s, orders)
}
async function propose(p, rev) {
  if (rev !== revision || manual || !manifest(s, p, orders[1 - p]).length) return
  waiting = p
  render()
  try {
    const res = await fetch('/dispatch', {
      method: 'POST',
      body: JSON.stringify({ state: s, pilot: p, partner: orders[1 - p] }),
    })
    if (!res.ok) throw Error('Pilot unavailable')
    const result = await res.json()
    if (rev !== revision) return
    if (result.manual) manual = true
    else orders[p] = result.target
  } catch {
    if (rev === revision) manual = true
  }
  if (rev === revision) {
    waiting = null
    render()
  }
}
async function plan() {
  orders = [null, null]
  pinned = [false, false]
  leader = 1
  selected = 1
  shielding = false
  waiting = null
  const rev = ++revision
  render()
  await propose(1, rev)
  await propose(0, rev)
}
function pick(i) {
  if (flying || over(s) || !s.islands[i].left) return
  if (shielding) {
    s = delay(s, i)
    chime(523, 659, 784)
    shielding = false
    previous = sites[i] + ' has one extra flight.'
    if (waiting !== null) {
      const p = waiting
      waiting = null
      const rev = ++revision
      propose(p, rev).then(() => {
        if (p === 1 && orders[0] === null) return propose(0, rev)
      })
    } else if (!manual && !pinned[0] && !pinned[1]) {
      plan()
      return
    }
    render()
    return
  }
  const p = selected
  const rev = ++revision
  waiting = null
  orders[p] = i
  selected = 1 - p
  pinned[p] = true
  chime(p ? 440 : 660)
  leader = p
  // Keep the other pilot's explicit order unless this pickup leaves no seats to fill.
  if (pinned[selected] && manifest(s, selected, i).some((a) => a.name === sites[orders[selected]])) {
    render()
    return
  }
  pinned[selected] = false
  orders[selected] = null
  render()
  propose(selected, rev)
}
function begin(level) {
  s = start(level)
  previous = ''
  plan()
}
$('shield').onclick = () => {
  shielding = !shielding
  render()
}
$('restart').onclick = () =>
  popup('Restart mission?', 'This will reset the current rescue.', [
    ['Restart', () => begin(s.level)],
    ['Keep playing'],
  ])
$('help').onclick = () =>
  popup(
    'Bring the puffs home',
    `Each island shows how many puffs need a lift and how many launches remain before the storm. Take as long as you like to plan.

Roo has two seats, Pip has one. Tap a pilot and an island to set a route. The partner can propose a new pickup. Both can fly to the same island.

Gusts limit Roo to one seat. The storm shield gives one island an extra flight once per mission. Rescue every puff to advance.`,
    [['Got it']],
  )
dialog.oncancel = (e) => {
  if (over(s)) e.preventDefault()
}
$('launch').onclick = async () => {
  const next = launch(s, orders)
  chime(440, 554, 659)
  flying = true
  ++revision
  waiting = null
  for (const id of ['help', 'restart']) $(id).disabled = true
  render()
  await sky.fly()
  for (const id of ['help', 'restart']) $(id).disabled = false
  chime(...(next.lost ? [440, 330, 220] : [659, 784, 988, 1318]))
  flying = false
  previous = count(next.saved - s.saved) + ' home on flight ' + s.turn + '!'
  const missed = s.islands.filter(
    (a, i) => a.end === s.turn && a.left > orders.reduce((n, o, p) => n + (o === i ? cargo(s, orders)[p] : 0), 0),
  )
  s = next
  if (!over(s)) return plan()
  orders = [null, null]
  render()
  if (s.lost)
    popup(
      'Storm over ' + missed.map((a) => a.name).join(' & '),
      count(s.lost) +
        ' stranded. ' +
        s.saved +
        ' reached home. ' +
        (s.shield ? 'Try using your shield to buy another flight.' : 'Try sending both pilots to the same island.'),
      [['Try again', () => begin(s.level)]],
    )
  else if (s.level + 1 < missions.length)
    popup(
      'Everyone’s home!',
      s.saved +
        ' puffs safe. ' +
        (s.level === 0
          ? 'Next up, watch for gusts. Roo can only carry one puff in high winds.'
          : 'Next up, two islands need help at once. Time your shield carefully.'),
      [
        ['Next mission  →', () => begin(s.level + 1)],
        ['Replay', () => begin(s.level)],
      ],
    )
  else
    popup('Skies clear!', 'You rescued all three island groups. Pip and Roo are home safe.', [
      ['Play again', () => begin(0)],
    ])
}
begin(0)
