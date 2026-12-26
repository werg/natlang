const actions: ActionProposal[] = [];
const ownNodes = ctx.nodes.filter((n: any) => n.owner === ctx.factionId);
const units = ctx.units || [];

// Delegate to marshal with vague weak-baseline directives
const posture = await ctx.delegate(
  'marshal',
  'Choose field posture for this turn',
  ['hold_reserve', 'press_advantage', 'seize_objective'],
  { tick: ctx.tick, unitCount: units.length, gold: ctx.resources.gold }
);

if (ctx.tick % 2 === 0) {
  const logi = await ctx.delegate(
    'quartermaster',
    'Choose economic focus',
    ['hoard_gold', 'recruit_frontline', 'fortify_chokepoint'],
    { gold: ctx.resources.gold, iron: ctx.resources.iron }
  );
  if (logi === 'recruit_frontline' && ctx.resources.gold >= 30 && ctx.resources.iron >= 20 && ctx.resources.food >= 20 && ownNodes[0]) {
    actions.push(ctx.act('recruit', { target: ownNodes[0].id, amount: 12 }));
  }
}

if (posture !== 'hold_reserve' && units.length > 0) {
  const u = units[0];
  const node = ctx.nodes.find((n: any) => n.id === u.nodeId);
  if (node && Array.isArray(node.neighbors)) {
    const nb = ctx.nodes.find((n: any) => node.neighbors.includes(n.id) && n.owner !== ctx.factionId);
    if (nb && u.strength > 40) {
      actions.push(ctx.act('attack', { actorId: u.id, to: nb.id }));
    }
  }
}

if (ctx.tick === 1 && ctx.extra?.factions?.length > 1) {
  const other = ctx.extra.factions.find((f: any) => f.id !== ctx.factionId);
  if (other) actions.push(ctx.send(other.id, 'Standing watch on our borders.', 'status'));
}

return actions;
