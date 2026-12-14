export async function moves(this: Actor, ctx: Turn) {
  if (ctx.motion) return ctx.wait()
  const roads = ctx.steps.filter((id) => id !== ctx.here)
  if (!roads.length) return ctx.wait()
  const place = await this.decide('verse', 'Where should my rounds begin?', roads, ctx.memories)
  return ctx.play(ctx.circuit([place, ctx.here]))
}
