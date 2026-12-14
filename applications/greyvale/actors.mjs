// A campaign has one controller. Everyone else runs their own program.
export const residents = (s) =>
  [...s.units, s.mira, ...Object.values(s.locals ?? {}).filter((a) => a.awake)].filter(Boolean)
export const cast = (s) => [...residents(s), s.player].filter(Boolean)
export const cost = (a) => (a.frontier ? 2 : 1)
export const actorEvents = [
  'onTimer',
  'onArrive',
  'onLostContact',
  'onBlocked',
  'onReceive',
  'onHear',
  'onAddressed',
  'onNoise',
  'onArrival',
  'onWeatherChanged',
  'onHungry',
  'onExhaustion',
  'onGift',
  'onLetter',
  'onWatch',
  'onDream',
  'onEnter',
  'onLeave',
  'onRecognize',
]
export function queue(s, a, name, data = {}) {
  if (!a.methods?.[name]) return
  s.serial = (s.serial ?? 0) + 1
  a.events.push({ id: a.id + '#' + s.serial, event: { ...data, name, watch: s.t } })
}
