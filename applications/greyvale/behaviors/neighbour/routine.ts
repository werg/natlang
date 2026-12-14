// A villager keeps to their home and trade, and goes to stand at the bell for a household that has
// earned it. They reconsider only when they have witnessed something new: bread given, a loan kept
// or broken, a promise made to them.
export async function routine(this: Actor, ctx: Turn) {
  if (ctx.motion) return ctx.wait()
  // The question depends only on what was witnessed, so a replay after the answer asks it again.
  if (ctx.state.weighed !== ctx.regard.digest) {
    if (ctx.regard.witnessed)
      ctx.state.standing = await this.decide(
        'allegiance',
        'Whom will you stand for at the Crown Bridge bell, if anyone?',
        [...ctx.households.map((h) => h.name), 'nobody'],
        ctx.regard,
      )
    ctx.state.weighed = ctx.regard.digest
  }
  const house = ctx.households.find((h) => h.name === ctx.state.standing)
  if (house && ctx.food >= 2) {
    if (ctx.here !== ctx.objectiveSite) return ctx.play(await this.travelTo(ctx.objectiveSite))
    const bell = ctx.objects.find((o) => o.kind === 'bell')
    if (bell?.use) return ctx.play({ ...(await bell.use()), for: house.id })
    if (bell?.approach) return ctx.play(await bell.approach())
    return ctx.wait()
  }
  if (ctx.here !== ctx.home) return ctx.play(await this.travelTo(ctx.home))
  return ctx.wait()
}
