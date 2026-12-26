const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const res = ctx.resources || {};
const choice = await ctx.delegate(
  'whip',
  'Pick a casual political move for this turn',
  ['campaign_local', 'hold_patrol', 'send_rumor'],
  { tick: ctx.tick }
);
const firstWard = nodes[ctx.tick % Math.max(1, nodes.length)];
if (choice === 'campaign_local' && firstWard && (res.treasury ?? 0) >= 10 && (res.influence ?? 0) >= 4) {
  actions.push(ctx.act('campaign', { target: firstWard.id, amount: 1 }));
} else if (choice === 'hold_patrol' && firstWard && (res.wardenReserve ?? 0) > 0) {
  actions.push(ctx.act('deploy_wardens', { target: firstWard.id }));
} else if (firstWard && (res.treasury ?? 0) >= 10 && (res.influence ?? 0) >= 4) {
  actions.push(ctx.act('campaign', { target: firstWard.id, amount: 1 }));
}
return actions;
