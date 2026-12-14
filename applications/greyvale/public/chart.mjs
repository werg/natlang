import { centers, gap, river } from './paths.mjs'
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
function map(s, id) {
  const p = s.player
  return `<svg role="group" aria-label="Roads and settlements" viewBox="0 0 500 316">
 <rect width="500" height="316" rx="8" fill="#204448"/>
 <g fill="#19383d" stroke="#79907a" stroke-width=".5" opacity=".8">
 <path d="M0 64 Q60 11 109 33 T190 17 Q240 73 138 100T0 114Z"/>
 <path d="M295 42 Q358 -28 474 86 T467 222 Q340 202 295 42Z"/>
 <path d="M0 296 Q205 180 214 316H0Z"/></g>
 <g fill="#669181" opacity=".44">${groves}</g>
 <polyline points="${water}" stroke="#528692" stroke-width="16" fill="none"/>
 <polyline points="${water}" stroke="#8bbcc0" stroke-width="1" fill="none"/>
 <g fill="none" stroke="#d3bf91" stroke-dasharray="4 4" stroke-width="1.7">${roads}</g>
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
 <g transform="translate(${p.x} ${y(p)})" pointer-events="none"><circle r="10" fill="#fff3" stroke="white"/><path d="M0 -7L6 6L0 3L-6 6Z" fill="white" transform="rotate(${180 - (p.heading * 180) / Math.PI})"/></g>
 </svg>`
}
export function chart(s, id, esc, btn) {
  const spot = centers[id],
    r = s.reports[id]
  const nearby = s.people.filter((p) => gap(s.player, p) <= 4)
  const units = r?.units.map((o) => esc(o.name)).join(' · ')
  return `<section class="chart">
 <small>WATCH ${Math.min(16, s.t)} OF 16　 ·　 ${esc(s.weather)}</small>
 <h2>The river compact</h2>
 <div class="tally"><span>Greykeep　${s.bells[0]}</span><span>${s.bells[1]}　Redhaven</span></div>
 <p>Win six bells or lead at the end of watch 16. Stand by the Crown bell and pledge your presence before the watch ends.</p>
 <div class="leaves"><div>${map(s, id)}
 <small>▲ You　 ● Report on file　 ○ Unknown</small>
 <p>${s.council ? btn('petition', 'Speak with Mira') : 'Meet Mira at Greykeep to commission a charter.'}</p>
 </div><div class="dispatch">
 <h3>${spot.name}</h3>
 ${r ? `<small>${esc(r.witness)} · Watch ${r.t}, beat ${r.beat + 1}</small><p>${units || 'No one recorded'}${r.stock !== undefined ? ' · ' + r.stock + ' rations' : ''}</p><p>${esc(r.news.at(-1) ?? '')}</p>` : '<p>No eyewitness account yet.</p>'}
 ${btn('way:' + id, 'Walk there · ' + Math.ceil(gap(s.player, spot)) + ' m')}
 <h4>Send a letter</h4>
 <textarea id="instructions" rows="3" aria-label="Message">Visit ${spot.name} and bring me a written account of what you find.</textarea>
 <select id="bearer" aria-label="Give letter to"><option value="">Keep letter in my pack</option>${nearby.map((o) => `<option value="${esc(o.id)}">Give to ${esc(o.name)}</option>`).join('')}</select>
 ${btn('commission:' + id, 'Request report')} ${btn('letter', 'Plain letter')}
 ${r ? btn('report:' + id, 'Copy report') : ''}
 <p>Only people within reach can take a letter. They may refuse. Request a report to ask for a round trip. A plain letter can travel to anyone. Run the clock to hear their answer.</p>
 </div></div></section>`
}
