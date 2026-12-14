export async function grace(this: Me, event: EventData) {
  const from = event.from
  if (!from) return
  ctx.state.benefactor = from
  const person = ctx.visible.find(
    (p) => p.name === from && p.scope === 'local' && p.id !== ctx.id && p.distance <= 3,
  )
  if (!person) return
  const answer = await this.decide('verse', 'What do I owe for the bread?', ['thank', 'promise', 'silence'], {
    from,
    food: ctx.food,
    gifts: await this.recall({ source: 'gift', person: from }),
  })
  if (answer === 'silence') return
  await person.tell(
    answer === 'promise'
      ? 'When my oven is warm, I shall save you a loaf.'
      : 'My thanks. May your own board never stand bare.',
    'speak',
  )
}
