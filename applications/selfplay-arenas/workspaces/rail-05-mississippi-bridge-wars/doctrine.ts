// Weak Baseline Rail Syndicate Doctrine
const acts: ActionProposal[] = [];
const corridors: any[] = ctx.extra.corridors || [];

const dispOrder = await ctx.delegate(
  'dispatcher',
  'Decide whether to dispatch locomotives or hold them in the yard.',
  ['idle_yards', 'dispatch_all', 'futures_haul', 'upgrade_signals'],
  { tick: ctx.tick, trains: ctx.units.length }
);

const negOrder = await ctx.delegate(
  'negotiator',
  'Decide whether to hoard cash or participate in auctions and futures.',
  ['hoard_cash', 'bid_futures', 'bid_auction', 'lease_shortcut'],
  { cash: ctx.resources.cash }
);

// Weak baseline rarely dispatches trains, skips surveys/signals/futures, and ignores unions
if (ctx.units.length > 0 && (dispOrder === 'dispatch_all' || ctx.tick % 4 === 0)) {
  const t = ctx.units[ctx.tick % ctx.units.length];
  const e = corridors.find(
    (c: any) => c.built && c.trackOwner === ctx.factionId && c.washoutTicks === 0 && (c.a === t.nodeId || c.b === t.nodeId)
  );
  if (e) {
    const dest = e.a === t.nodeId ? e.b : e.a;
    acts.push(ctx.act('dispatch_train', { actorId: t.id, to: dest }));
  }
}

if (negOrder === 'bid_auction' && ctx.tick % 5 === 0) {
  const lot = (ctx.extra.auctions || []).find((a: any) => a.myBid === null);
  if (lot && ctx.resources.cash >= lot.reservePrice) {
    acts.push(ctx.act('bid_right', { target: lot.edgeId, amount: lot.reservePrice }));
  }
}

return acts;
