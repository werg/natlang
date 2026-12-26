const actions: ActionProposal[] = [];
const myUnits = ctx.units || [];
if (!myUnits.length) return actions;

// Weak worker call with unfocused choices
const plan = await ctx.delegate(
  'forager',
  'What should the colony do right now?',
  ['idle_wait', 'basic_forage', 'random_burrow'],
  { biomass: ctx.resources.biomass, tick: ctx.tick }
);

const first = myUnits[0];
if (plan === 'random_burrow') {
  actions.push(ctx.act('burrow', { actorId: first.id }));
} else if (plan === 'basic_forage') {
  actions.push(ctx.act('forage', { actorId: first.id }));
} else if (ctx.tick % 3 === 0) {
  actions.push(ctx.act('forage', { actorId: first.id }));
}
return actions;
