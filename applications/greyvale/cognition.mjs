import { rememberFact } from './memory.mjs'
export function conviction(value) {
  if (
    !value ||
    !['topic', 'claim', 'reason'].every((k) => typeof value[k] === 'string' && value[k].trim()) ||
    !['doubtful', 'likely', 'certain'].includes(value.confidence)
  )
    throw Error('Name the topic, claim, reason and confidence (doubtful, likely or certain).')
  const { topic, claim, reason, confidence } = value
  return { topic: topic.trim(), claim, reason, confidence }
}
export function revise(s, a, value) {
  const belief = { ...conviction(value), hour: s.t }
  const key = belief.topic.toLowerCase()
  a.beliefs = [...(a.beliefs ?? []).filter((b) => b.topic.toLowerCase() !== key), belief]
  rememberFact(s, a, 'belief', JSON.stringify(belief))
}
