const actions: ActionProposal[] = [];
const traderChoice = await ctx.delegate(
  'trader',
  'Pick a casual trading habit for this tick.',
  ['hold_cash', 'random_buy', 'dump_cargo'],
  { cash: ctx.resources.cash, tick: ctx.tick }
);
const moveChoice = await ctx.delegate(
  'caravan_master',
  'Should caravans wander or stay parked?',
  ['park_idle', 'wander_neighbor'],
  { caravans: ctx.units.length, tick: ctx.tick }
);

const nodeById: Record<string, any> = {};
for (const n of ctx.nodes) nodeById[n.id] = n;
const commodities: any[] = ctx.extra.commodities || [];
const idleCars = ctx.units.filter((u) => u.status === 'idle');

for (const car of idleCars) {
  const city = nodeById[car.city];
  if (!city) continue;
  // Naive sell regardless of profit margin
  for (const item of Object.keys(car.cargo || {})) {
    const qty = car.cargo[item] || 0;
    if (qty > 0 && (traderChoice === 'dump_cargo' || ctx.tick % 2 === 0)) {
      actions.push(ctx.act('sell', { actorId: car.id, target: city.id, item, amount: qty }));
    }
  }
  // Naive small buy of cheapest/first commodity without checking destination spread
  if (traderChoice === 'random_buy' && ctx.resources.cash > 220 && car.cargoUsed < 8 && commodities.length > 0) {
    const pick = commodities[(ctx.tick + car.id.length) % commodities.length];
    const p = (city.buyPrices && city.buyPrices[pick.id]) || 50;
    const qty = Math.min(4, Math.floor((ctx.resources.cash * 0.2) / Math.max(1, p)));
    if (qty > 0) actions.push(ctx.act('buy', { actorId: car.id, target: city.id, item: pick.id, amount: qty }));
  }
  if (moveChoice === 'wander_neighbor' && city.neighbors && city.neighbors.length > 0) {
    const open = city.neighbors.filter((nb: any) => !nb.weatherBlocked);
    if (open.length > 0) {
      const nb = open[(ctx.tick + car.id.length) % open.length];
      actions.push(ctx.act('dispatch_caravan', { actorId: car.id, to: nb.to }));
    }
  }
}
return actions.slice(0, 12);
