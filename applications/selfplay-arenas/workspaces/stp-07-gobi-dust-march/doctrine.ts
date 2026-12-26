const actions: ActionProposal[] = [];
const units = ctx.units || [];
if (!units.length) return actions;

const order = await ctx.delegate(
  'herdmaster',
  'What should the camp do this turn?',
  ['idle_camp', 'basic_graze', 'sit_shelter'],
  { tick: ctx.tick, provisions: ctx.resources.provisions, season: ctx.extra.season }
);

const first = units[0];
if (order === 'basic_graze') {
  actions.push(ctx.act('graze_herd', { actorId: first.id }));
} else if (order === 'sit_shelter') {
  actions.push(ctx.act('shelter_dzud', { actorId: first.id }));
} else if (ctx.tick % 3 === 0) {
  actions.push(ctx.act('graze_herd', { actorId: first.id }));
}
return actions;
