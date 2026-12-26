const actions: ActionProposal[] = [];
const focus = await ctx.delegate(
  'epidemiologist',
  'Select monitoring priority for this turn.',
  ['passive_observe', 'routine_check', 'rapid_containment'],
  { tick: ctx.tick, detected: ctx.extra.detectedOutbreakHubs || 0 }
);
let fund = ctx.resources.funding || 0;
let sup = ctx.resources.supplies || 0;
if (focus === 'routine_check' && fund >= 2 && sup >= 1 && ctx.nodes.length > 0) {
  const h = ctx.nodes[ctx.tick % ctx.nodes.length];
  actions.push(ctx.act('deploy_surveillance', { target: h.id }));
  fund -= 2;
  sup -= 1;
} else if (focus === 'rapid_containment' && fund >= 2) {
  actions.push(ctx.act('calm_public'));
  fund -= 2;
}
if (ctx.tick % 4 === 0 && fund >= 3) {
  const lab = ctx.nodes.find((n) => n.type === 'bio_lab');
  if (lab) actions.push(ctx.act('sequence_strain', { target: lab.id }));
}
return actions;
