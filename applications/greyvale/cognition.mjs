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
