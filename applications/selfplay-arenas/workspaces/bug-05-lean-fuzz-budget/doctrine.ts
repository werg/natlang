const actions: ActionProposal[] = [];
const modules = ctx.nodes || [];
let budget = Number(ctx.resources.budget || 0);

const pick = await ctx.delegate(
  'patch_auditor',
  'How should we handle unverified modules?',
  ['block_everything', 'random_probe'],
  { tick: ctx.tick }
);

const m = modules[ctx.tick % Math.max(1, modules.length)];
if (!m) return actions;
if (budget >= 2) {
  actions.push(ctx.act('fuzz_probe', { target: String(m.id), x: (ctx.tick * 7) % 41, y: (ctx.tick * 5) % 21, item: 'std' }));
  budget -= 2;
}
if (!m.guardedByMe && budget >= 4 && (pick === 'block_everything' || ctx.tick % 4 === 2)) {
  actions.push(ctx.act('deploy_guard', { target: String(m.id), item: 'block_all_inputs' }));
}
return actions;
