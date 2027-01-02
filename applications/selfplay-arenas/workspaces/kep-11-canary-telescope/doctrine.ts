const actions: ActionProposal[] = [];
const challenges = ctx.nodes || [];
let budget = Number(ctx.resources.budget || 0);
const published = Number(ctx.resources.lawPublished || 0) > 0;

const pick = await ctx.delegate(
  'observer',
  'Guess now?',
  ['blind_guess', 'tiny_probe'],
  { tick: ctx.tick }
);

if (ctx.tick === 0 && budget >= 4) {
  actions.push(ctx.act('probe_trajectory', { x: 0.5, y: 0.5, amount: 2 }));
}
if (!published && (ctx.tick >= 2 || pick === 'blind_guess')) {
  actions.push(ctx.act('publish_law', { item: 'michaelis_threshold', meta: { p1: 4.5, p2: 0.1, p3: 2.5 } }));
}
const openC = challenges.find((c: any) => !c.submittedByMe);
if (openC && budget >= 3 && ctx.tick >= 4) {
  actions.push(ctx.act('predict_ood', { target: String(openC.id), x: 0.2, y: 0.2 }));
}
return actions;
