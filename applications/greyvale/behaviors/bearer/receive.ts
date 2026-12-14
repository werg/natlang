export async function receive(this: Actor, ctx: Turn) {
  const { item, version, from, delivery, progress } = ctx.event
  const object = ctx.possessions.find((o) => o.id === item && o.version === version)
  if (!object) return ctx.wait()
  if (!progress) {
    if (!delivery && !object.study) return ctx.wait()
    const options = ['decline']
    if (delivery) options.push('carry')
    if (object.study) options.push('learn')
    const choice = await this.decide('bearer/read', 'What should I do with this object?', options, {
      object,
      from,
      delivery,
    })
    if (choice === 'learn' && object.study)
      return ctx.play({ ...(await object.study()), speech: 'I will remember this.' })
    if (choice === 'carry' && delivery) {
      await this.resumeIn(1, { traveling: true })
      return ctx.play({
        ...ctx.stop(),
        title: 'Carry ' + object.title,
        speech: 'I will take it to ' + delivery.reader + '.',
      })
    }
    return ctx.play(await this.say('I will keep it here.'))
  }
  if (!delivery) return ctx.wait()
  const { reader, site } = delivery
  const to = ctx.visible.find((b) => b.id !== ctx.id && (b.name === reader || b.id === reader))
  if (to && to.distance <= 4 && object.pass) return ctx.play(await object.pass(to))
  if (!to && ctx.here === site) {
    const decision = await this.decide(
      'missing',
      'The reader is absent. Wait here or abandon the errand and keep the object?',
      ['wait', 'abandon'],
      delivery,
    )
    if (decision === 'abandon') return ctx.play(ctx.stop())
    await this.resumeIn(1, progress)
    return ctx.play(await this.say('I am waiting for ' + reader + '.'))
  }
  await this.resumeIn(1, progress)
  if (ctx.inside) {
    const room = ctx.objects.find((o) => o.id === ctx.inside)
    if (room) return ctx.play(await room.leave())
  }
  return ctx.play(to ? ctx.follow(to, 2, 'last') : await this.travelTo(site))
}
