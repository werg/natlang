// Greyvale's fictional scale and hearing thresholds are game tuning values.
export const sites = {
  keep: ['Greykeep', 18, 49, 'tower', 'watch mill west', 'granary yard'],
  watch: ['Pine Watch', 24, 18, 'pine', 'keep west', 'lookout'],
  mill: ['Amber Mill', 16, 76, 'leaf', 'keep west', 'mill hall'],
  west: ['The Elms', 36, 60, 'stag', 'keep watch mill bridge', 'grove'],
  bridge: ['Crown Bridge', 51, 47, 'crown', 'west east', 'bell river'],
  east: ['High Fell', 69, 43, 'raven', 'bridge red ford', 'lookout'],
  red: ['Redhaven', 85, 23, 'tower', 'east ford', 'granary yard'],
  ford: ['Fox Hollow', 82, 74, 'leaf', 'red east', 'mill hall'],
}
const fixtures = {
  granary: { name: 'Granary', act: 'load', stock: 28, yield: 2 },
  yard: { name: 'Parade yard', act: 'drill', practice: 1 },
  lookout: { name: 'Watch platform', lift: 7 },
  mill: { name: 'Waterwheel', act: 'load', stock: 16, market: 10, noise: 39 },
  hall: { name: 'Guildhall', act: 'recruit' },
  grove: { name: 'Elm bower', act: 'rest', recovery: 2, noise: 24 },
  bell: { name: 'Crown bell', act: 'claim', score: 1 },
  river: { name: 'River rapids', noise: 37 },
}
export const objects = (at) =>
  sites[at][5].split(' ').map((kind) => ({ id: at + '-' + kind, kind, ...fixtures[kind] }))
export const feature = (at, key) => objects(at).find((o) => o[key])?.[key] ?? 0
export const objectiveSite = Object.keys(sites).find((at) => feature(at, 'score'))
export function height(x, y) {
  const hill = (a, b, w) => Math.exp(-((x - a) ** 2 + (y - b) ** 2) / w)
  return (
    9 +
    31 * hill(19, 22, 500) +
    35 * hill(73, 35, 420) +
    17 * hill(20, 54, 170) +
    18 * hill(33, 38, 95) -
    7 * hill(51, 47, 190)
  )
}
export function terrain(at) {
  const [, x, y] = sites[at]
  return { at, x, y, elevation: Math.round(height(x, y)), noise: feature(at, 'noise') || 21 }
}
// Fixed places within a gathering keep distances stable when someone leaves.
export function position(a) {
  if (a.place) return a.place
  const { x, y } = terrain(a.at)
  const seat = Array.from(a.id).reduce((n, c) => n * 31 + c.charCodeAt(0), 0) >>> 0
  return { x: x + ((seat % 7) - 3) * 0.36, y: y + ((Math.floor(seat / 7) % 7) - 3) * 0.45 }
}
export function path(a, b) {
  const p = position(a),
    q = position(b)
  const distance = Math.max(1, Math.hypot((q.x - p.x) * 5, (q.y - p.y) * 4))
  const eye = (v) => height(v.x, v.y) + 1.7
  const from = eye(p) + feature(a.at, 'lift'),
    to = eye(q) + feature(b.at, 'lift')
  const steps = Math.ceil(distance / 2)
  let ridge = 0
  for (let i = 1; i < steps; i++) {
    const t = i / steps
    ridge = Math.max(ridge, height(p.x + (q.x - p.x) * t, p.y + (q.y - p.y) * t) - (from + (to - from) * t))
  }
  return { distance, ridge }
}
export function sight(a, b, t, weather) {
  const { distance, ridge } = path(a, b)
  return (
    !ridge &&
    distance <= [125, 205, 100, 26][(t - 1) % 4] * (weather === 'Mist' ? 0.35 : weather === 'Rain' ? 0.8 : 1)
  )
}
export const levels = { whisper: 34, speak: 62, shout: 88 }
function received(source, listener, level) {
  const { distance, ridge } = path(source, listener)
  return Math.round(level - 20 * Math.log10(distance) - Math.min(24, ridge * 2))
}
export function sound(source, listener, kind, watch) {
  const db = received(source, listener, { footsteps: 53, practice: 64, loading: 58, bell: 115 }[kind])
  if (db >= terrain(listener.at).noise) return { kind, db, watch }
}
export function listen(speaker, listener, d, t, noise = 0, weather) {
  if (speaker === listener || !(d.speech || d.command)) return
  const volume = d.volume ?? 'speak'
  const db = received(speaker, listener, levels[volume]) - (speaker.inside === listener.inside ? 0 : 20)
  const margin = db - Math.max(terrain(listener.at).noise, noise)
  if (margin < 0) return
  const understood = margin >= 9
  const known = speaker.inside === listener.inside && sight(listener, speaker, t, weather)
  const direct = d.to === listener.id || (!d.to && !!d.command && listener.superior === speaker.id)
  return {
    watch: t,
    volume,
    db,
    understood,
    direct,
    overheard: !direct && !!(d.to || d.command),
    speaker: known ? speaker.name : 'Unseen voice',
    side: known ? speaker.side : 'unknown',
    text: understood ? [d.speech, d.command].filter(Boolean).join(' ') : '',
  }
}
