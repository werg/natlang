export async function moves(this: Actor, ctx: Turn) {
  if (ctx.motion) return ctx.wait()
  const guide = ctx.visible.find((p) => p.id === ctx.superior)
  if (!guide) return ctx.wait()
  const vow = await this.decide('verse', 'Should I accompany my superior?', ['follow', 'wait'], guide)
  if (vow === 'follow') return ctx.play(ctx.follow(guide, 2.6, 'last'))
  return ctx.wait()
}
