const actions: ActionProposal[] = [];
const plan = await ctx.delegate(
  'strain_architect',
  'Select evolution behavior for this tick.',
  ['dormant_drift', 'minor_seed', 'stealth_expansion'],
  { tick: ctx.tick, mutagen: ctx.resources.mutagen || 0, biomass: ctx.resources.biomass || 0 }
);
if (plan === 'minor_seed' && (ctx.resources.biomass || 0) >= 8) {
  const anyUnguarded = ctx.nodes.find((n) => n.unguarded && (n.susceptible || 0) > 100);
  if (anyUnguarded) actions.push(ctx.act('seed_transit', { target: anyUnguarded.id }));
} else if (ctx.tick % 6 === 0 && (ctx.resources.mutagen || 0) >= 8) {
  actions.push(ctx.act('mutate_vector', { item: 'waterborne' }));
}
return actions;
