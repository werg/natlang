import { centers, gap, river, ground, distanceAlong, route, shrines } from './paths.mjs'
import { sites } from './valley.mjs'

const pins = Object.values(centers)
const y = (p) => p.z * 0.79
const edges = (p) =>
  sites[p.id][4]
    .split(' ')
    .filter((id) => id > p.id)
    .map((id) => centers[id])
const water = Array.from({ length: 81 }, (_, i) => river(i * 5) + ',' + i * 5 * 0.79).join(' ')
const roads = pins.flatMap((p) => edges(p).map((q) => `<path d="M${p.x} ${y(p)} L${q.x} ${y(q)}"/>`)).join('')
const groves = Array.from({ length: 105 }, (_, i) => {
  const x = 24 + ((i * 137) % 450),
    z = 15 + ((i * 37 + i * i * 3) % 291)
  if (pins.some((p) => Math.abs(p.x - x) < 48 && Math.abs(y(p) - z) < 25)) return ''
  return `<path transform="translate(${x} ${z})" d="M0 -7L-4 0H-2L-5 5H5L2 0H4Z"/>`
}).join('')
// Contours follow the same elevation field as the walker and the 3D terrain.
function contours() {
  const paths = []
  const step = 5
  for (let level = 12; level <= 40; level += 4) {
    const d = []
    for (let x = 0; x < 500; x += step)
      for (let z = 0; z < 400; z += step) {
        const corners = [
          [x, z],
          [x + step, z],
          [x + step, z + step],
          [x, z + step],
        ]
        let line = false
        for (let i = 0; i < 4; i++) {
          const [a, b] = corners[i],
            [c, e] = corners[(i + 1) % 4]
          const h = ground(a, b),
            k = ground(c, e)
          if (h < level === k < level) continue
          const f = (level - h) / (k - h)
          d.push(
            (line ? 'L' : 'M') + (a + f * (c - a)).toFixed(1) + ' ' + ((b + f * (e - b)) * 0.79).toFixed(1),
          )
          line = !line
        }
      }
    paths.push(`<path d="${d.join('')}" />`)
  }
  return paths.join('')
}
const hills = contours()
function map(s, id, esc, path) {
  const p = s.player
  return `<svg role="group" aria-label="Roads and settlements" viewBox="0 0 500 316">
 <defs>
 <radialGradient id="earth"><stop stop-color="#335850"/><stop offset="1" stop-color="#132f34"/></radialGradient>
 <linearGradient id="stream" x2="0" y2="1"><stop stop-color="#407784"/><stop offset="1" stop-color="#4f9697"/></linearGradient>
 </defs>
 <rect width="500" height="316" rx="8" fill="url(#earth)"/>
 <g stroke="#c8c58a" stroke-width=".8" opacity=".23" fill="none">${hills}</g>
 <g transform="translate(452 56)" stroke="#d7bb7f" fill="none"><circle r="23"/><circle r="18" stroke-dasharray="1 3"/>
 <path d="M0 -28 L5 0 L0 21 L-5 0Z M-21 0H21" fill="#d7bb7f"/><path d="M0 -24 L0 18 L-4 0Z" fill="#18383a"/>
 <text y="-33" text-anchor="middle" fill="#ffdf97" stroke="none" font-size="12">N</text></g>
 <g fill="#669181" opacity=".44">${groves}</g>
 <polyline points="${water}" stroke="url(#stream)" stroke-width="16" fill="none"/>
 <polyline points="${water}" stroke="#8bbcc0" stroke-width="1" fill="none"/>
 <g fill="none" stroke="#d3bf91" stroke-dasharray="4 4" stroke-width="1.7">${roads}</g>
 ${path.length ? `<polyline class="itinerary" points="${[p, ...path].map((q) => q.x + ',' + y(q)).join(' ')}" fill="none" stroke="#ffe294" stroke-width="3"/>` : ''}
 ${pins
   .map(
     (
       o,
     ) => `<g tabindex="0" role="button" aria-label="${o.name}" data-op="pin:${o.id}" transform="translate(${o.x} ${y(o)})">
 <circle r="10" stroke="${id === o.id ? '#ffd77d' : '#c3cdb3'}" stroke-width="${id === o.id ? 3 : 1}" fill="#10222b"/>
 <circle r="4" fill="${s.reports[o.id] ? '#93ebcd' : '#9da999'}"/>
 <text y="25" text-anchor="middle" fill="${id === o.id ? '#ffd77d' : '#fff3d4'}" stroke="#183438" stroke-width="4" paint-order="stroke">${o.name}</text></g>`,
   )
   .join('')}
 ${shrines.map((o) => `<g role="button" tabindex="0" data-op="way:${o.id}" aria-label="Walk to ${o.name}" transform="translate(${o.x} ${y(o)})"><title>${o.name}</title><circle r="12" fill="#163034"/><path d="M0 -10 L6 0 L0 10 L-6 0Z" fill="#be9bef" stroke="#ffeaff"/></g>`).join('')}
 ${s.waymarks.map((o) => `<g role="button" tabindex="0" data-op="way:${o.id}" aria-label="Walk to ${esc(o.name)}" transform="translate(${o.x} ${y(o)})"><title>${esc(o.name)}</title><path d="M0 0V-25L19 -19L0 -13" fill="#ffce76" stroke="#3b241b" stroke-width="2"/></g>`).join('')}
 <g transform="translate(${p.x} ${y(p)})" pointer-events="none"><circle r="10" fill="#fff3" stroke="white"/><path d="M0 -7L6 6L0 3L-6 6Z" fill="white" transform="rotate(${180 - (p.heading * 180) / Math.PI})"/></g>
 </svg>`
}
export function chart(s, id, esc, btn) {
  const spot = centers[id],
    r = s.reports[id]
  const path = s.player.inside ? [] : route(s.player, spot, s.structures)
  const nearby = s.people.filter((p) => gap(s.player, p) <= 4)
  const units = r?.units.map((o) => esc(o.name)).join(' · ')
  return `<section class="chart">
 <small>WATCH ${Math.min(16, s.t)} OF 16　 ·　 ${esc(s.weather)}</small>
 <h2>The river compact</h2>
 <div class="tally"><span>Greykeep　${s.bells[0]}</span><span>${s.bells[1]}　Redhaven</span></div>
 <p>Win six bells or lead at the end of watch 16. Stand by the Crown bell and pledge your presence before the watch ends.</p>
 <div class="leaves"><div>${map(s, id, esc, path)}
 <small>▲ You　 ● Report on file　 ⚑ Waymark　 ◇ Shrine</small>
 <p>Choose a seal for news or tap open country to plot a walk.</p>
 <div class="pins">
 ${s.player.inside ? 'Step outside to mark this place.' : '<form id="pinform"><input id="pinname" aria-label="Name this place" placeholder="Name this place…" required autocomplete="off"/><button>⚑ Mark here</button></form>'}
 ${s.waymarks.map((o) => `<div>${btn('way:' + o.id, '⚑ ' + o.name + ' · ' + Math.ceil(gap(s.player, o)) + ' m')}${btn('forget:' + o.id, 'Erase')}</div>`).join('')}
 </div>
 <details class="shrines"><summary>◇ The wayside libraries</summary>
 <p>Travellers leave living books under the arches. Walk there to see which remain.</p>
 ${shrines.map((o) => btn('way:' + o.id, o.name)).join(' ')}</details>
 <p>${s.council ? btn('petition', 'Speak with Mira') : 'Meet Mira at Greykeep to commission a charter.'}</p>
 </div><div class="dispatch">
 <h3>${spot.name}</h3>
 ${r ? `<small>${esc(r.witness)} · Watch ${r.t}, beat ${r.beat + 1}</small><p>${units || 'No one recorded'}${r.stock !== undefined ? ' · ' + r.stock + ' rations' : ''}</p><p>${esc(r.news.at(-1) ?? '')}</p>` : '<p>No eyewitness account yet.</p>'}
 ${s.player.inside ? 'Step outside to walk.' : btn('way:' + id, 'Walk there · ' + Math.ceil(distanceAlong(s.player, path)) + ' m')}
 <div id="plotted" aria-live="polite"></div>
 <h4>Send a letter</h4>
 <textarea id="instructions" rows="3" aria-label="Message">Visit ${spot.name} and bring me a written account of what you find.</textarea>
 <select id="bearer" aria-label="Give letter to"><option value="">Keep letter in my pack</option>${nearby.map((o) => `<option value="${esc(o.id)}">Give to ${esc(o.name)}</option>`).join('')}</select>
 ${btn('commission:' + id, 'Request report')} ${btn('letter', 'Plain letter')}
 ${r ? btn('report:' + id, 'Copy report') : ''}
 <p>Only people within reach can take a letter. They may refuse. Request a report to ask for a round trip. A plain letter can travel to anyone. Run the clock to hear their answer.</p>
 </div></div></section>`
}
