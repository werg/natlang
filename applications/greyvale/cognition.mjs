import { rememberFact } from './memory.mjs'
export function ready(cue, v) {
  if (!cue) return true
  return (
    (!cue.at || (v.inTown && v.here === cue.at)) &&
    (!cue.person || v.visible.some((b) => b.id === cue.person)) &&
    (!cue.idle || !v.motion || v.motion.idle) &&
    (!cue.watch || v.watch >= cue.watch)
  )
}
export function validateCue(goal, cue, sites) {
  if (
    typeof goal !== 'string' ||
    !goal.trim() ||
    !cue ||
    typeof cue !== 'object' ||
    !Object.keys(cue).length ||
    Object.entries(cue).some(([k, v]) =>
      k === 'at'
        ? typeof v !== 'string' || !Object.hasOwn(sites, v)
        : k === 'person'
          ? typeof v !== 'string' || !v.trim()
          : k === 'idle'
            ? v !== true
            : k === 'watch'
              ? !Number.isSafeInteger(v) || v < 1
              : true,
    )
  )
    throw Error('Name the intention and choose a mapped place, a person id, a watch or idle movement.')
}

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
  const belief = { ...conviction(value), watch: s.t }
  const key = belief.topic.toLowerCase()
  a.beliefs = [...(a.beliefs ?? []).filter((b) => b.topic.toLowerCase() !== key), belief]
  rememberFact(s, a, 'belief', JSON.stringify(belief))
}
