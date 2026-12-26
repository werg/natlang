// Weak Baseline Maritime Doctrine
const acts: ActionProposal[] = [];
const nodesById: Record<string, any> = {};
for (const nd of ctx.nodes) nodesById[nd.id] = nd;

const navPlan = await ctx.delegate(
  'navigator',
  'Pick a casual sailing mood for the fleet.',
  ['monsoon_ambush', 'tailwind_trade', 'hunt_relics', 'blockade_enemy_port'],
  { tick: ctx.tick, ships: ctx.units.length }
);

const qmPlan = await ctx.delegate(
  'quartermaster',
  'Decide whether to hoard gold or spend.',
  ['hoard_coin', 'trade_arbitrage', 'repair_fleet', 'commission_warship'],
  { gold: ctx.resources.gold }
);

for (let i = 0; i < ctx.units.length && acts.length < 6; i++) {
  const ship = ctx.units[i];
  const here = nodesById[ship.nodeId];
  if (!here || !here.neighbors.length) continue;

  // Weak baseline mostly drifts into stormy/random lanes and rarely trades or fights
  if (navPlan === 'monsoon_ambush') {
    const stormNb = here.neighbors.find((id: string) => nodesById[id]?.weather === 'monsoon');
    const pick = stormNb || here.neighbors[(ctx.tick + i) % here.neighbors.length];
    acts.push(ctx.act('sail', { actorId: ship.id, to: pick }));
  } else if (qmPlan === 'trade_arbitrage' && here.kind === 'port' && ctx.tick % 4 === 0) {
    acts.push(ctx.act('trade_port', { actorId: ship.id }));
  } else {
    const pick = here.neighbors[(ctx.tick + i * 2) % here.neighbors.length];
    acts.push(ctx.act('sail', { actorId: ship.id, to: pick }));
  }
}

return acts;
