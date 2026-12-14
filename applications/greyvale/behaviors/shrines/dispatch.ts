export async function dispatch(this: Me, event: EventData) {
  const site = event.at
  if (!site || site !== ctx.here || !ctx.inTown || ctx.inside) return
  ctx.state.lastArrival = site
  if (!ctx.receipts.some((r) => (typeof r === 'object' && r && 'at' in r && r.at) === site)) return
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
  if (verdict === 'write') await this.write('From ' + ctx.places[site] + ', under my own seal.', site)
}
