const actions: ActionProposal[] = [];
const myNodes = ctx.nodes.filter((n: any) => n.ownerId === ctx.factionId);
const posture = await ctx.delegate(
  'archmage',
  'Pick passive academy stance this tick.',
  ['idle_meditate', 'weak_ward', 'slow_channel'],
  { tick: ctx.tick, mana: ctx.resources.mana }
);
if (posture === 'weak_ward' && myNodes.length > 0 && ctx.resources.mana >= 12) {
  actions.push(ctx.act('cast_ward', { target: myNodes[0].id }));
} else if (posture === 'slow_channel' && myNodes.length > 0 && myNodes[0].neighbors.length > 0 && ctx.resources.mana >= 10) {
  actions.push(ctx.act('channel_leyline', { from: myNodes[0].id, target: myNodes[0].neighbors[0] }));
} else if (ctx.tick % 4 === 0 && myNodes.length > 0 && ctx.resources.mana >= 10) {
  actions.push(ctx.act('cast_ward', { target: myNodes[myNodes.length - 1].id }));
}
return actions;
