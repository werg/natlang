export async function moves(this: Me, event: EventData) {
  if (ctx.motion) return
  const roads = ctx.roads[ctx.here].split(' ')
  const place = await this.decide('verse', 'Where should my rounds begin?', roads, ctx.memories)
  await this.circuit([place, ctx.here])
}
