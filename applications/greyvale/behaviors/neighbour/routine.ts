// A villager keeps to their home and trade, and goes to stand at the bell for a household that has
// earned it. They reconsider only when they have witnessed something new: bread given, a loan kept
// or broken, a promise made to them.
export async function routine(this: Me, event: EventData) {
  if (ctx.motion) return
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
    if (ctx.here !== ctx.objectiveSite) {
      await this.travelTo(ctx.objectiveSite)
      return
    }
    const bell = ctx.objects.find((o) => o.kind === 'bell')
    if (bell && !bell.use && bell.approach) await bell.approach()
    if (ctx.acts.includes('claim')) await this.claim(house.id)
    return
  }
  if (ctx.here !== ctx.home) await this.travelTo(ctx.home)
}
