export async function moves(this: Me, event: EventData) {
  if (ctx.motion) return
  const guide = ctx.visible.find((p) => p.id === ctx.superior)
  if (!guide) return
  const vow = await this.decide('verse', 'Should I accompany my superior?', ['follow', 'wait'], guide)
  if (vow === 'follow') await this.follow(guide, 2.6, 'last')
  else await this.wait(6)
}
