const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const treaties = extra.treaties || [];
let treasury = Number(ctx.resources.treasury || 0);

const pick = await ctx.delegate(
  'negotiator',
  'What diplomatic step should we take?',
  ['go_solo', 'blind_accept', 'wait'],
  { tick: ctx.tick }
);

// Blindly accepts negative-surplus treaties without checking private priorities OR ignores treaties altogether!
const pending = treaties.filter((t: any) => t.status === 'pending' && !t.iAmProposer);
if (pick === 'blind_accept' && pending.length > 0 && treasury >= Number(pending[0].escrow || 14)) {
  actions.push(ctx.act('accept_treaty', { target: pending[0].id }));
} else if (treasury >= 24 && nodes.length > 0 && ctx.tick % 4 === 0) {
  // Slow domestic investment on arbitrary issue (far weaker than Pareto logrolling!)
  actions.push(ctx.act('invest_charter', { target: nodes[ctx.tick % nodes.length].id }));
}
return actions;
