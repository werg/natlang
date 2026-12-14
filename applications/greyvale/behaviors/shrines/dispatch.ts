export async function dispatch(this: Actor, ctx: Turn) {
  const site = ctx.event.at
  if (!site || site !== ctx.here || !ctx.inTown || ctx.inside) return ctx.wait()
  ctx.state.lastArrival = site
  if (!ctx.receipts.some((r) => (typeof r === 'object' && r && 'at' in r && r.at) === site)) return ctx.wait()
  const verdict = await this.decide(
    'verse',
    'Is there news enough to spend a sheet of vellum?',
    ['write', 'keep walking'],
    {
      here: ctx.places[site],
      weather: ctx.weather,
      stock: ctx.stock,
      people: ctx.visible.map((p) => p.name),
    },
  )
  if (verdict === 'write')
    return ctx.play(await this.write('From ' + ctx.places[site] + ', under my own seal.', site))
  return ctx.wait()
}
