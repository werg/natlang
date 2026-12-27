const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const log = extra.labLog || [];
const targets = extra.targets || [];
let budget = Number(ctx.resources.labBudget || 0);
const ids: string[] = nodes.map((n: any) => String(n.id));

if (!ctx.state.obs) {
  ctx.state.obs = [];
  ctx.state.claimed = {};
}
for (let i = 0; i < log.length; i++) {
  if (log[i].kind === 'obs') ctx.state.obs.push(log[i].values || {});
}

const pick = await ctx.delegate(
  'experimentalist',
  'What should the lab do?',
  ['observe_more', 'guess_laws', 'guess_synthesis'],
  { tick: ctx.tick }
);

if (budget >= 2 && (ctx.state.obs.length < 9 || pick === 'observe_more')) {
  actions.push(ctx.act('observe_system', {}));
  budget -= 2;
}

// Naive correlational learner: claims highest Pearson correlated pairs as direct causal laws (falls straight into confounders!)
const obs = ctx.state.obs;
if (obs.length >= 6) {
  let bestPair: any = null;
  let bestAbs = 0;
  for (let i = 0; i < ids.length - 1; i++) {
    for (let j = i + 1; j < ids.length; j++) {
      const a = ids[i], b = ids[j];
      const key = a + '->' + b;
      if (ctx.state.claimed[key]) continue;
      let ma = 0, mb = 0;
      for (let k = 0; k < obs.length; k++) { ma += Number(obs[k][a] || 0); mb += Number(obs[k][b] || 0); }
      ma /= obs.length; mb /= obs.length;
      let num = 0, da = 0, db = 0;
      for (let k = 0; k < obs.length; k++) {
        const xa = Number(obs[k][a] || 0) - ma;
        const xb = Number(obs[k][b] || 0) - mb;
        num += xa * xb; da += xa * xa; db += xb * xb;
      }
      const r = Math.sqrt(da * db) > 1e-6 ? num / Math.sqrt(da * db) : 0;
      if (Math.abs(r) > bestAbs) {
        bestAbs = Math.abs(r);
        bestPair = { a, b, r, key };
      }
    }
  }
  if (bestPair && bestAbs >= 0.45) {
    ctx.state.claimed[bestPair.key] = true;
    actions.push(ctx.act('submit_law_claim', { from: bestPair.a, to: bestPair.b, item: bestPair.r >= 0 ? 'positive' : 'negative' }));
  }
}

if (pick === 'guess_synthesis' && targets.length > 0 && budget >= 8 && ctx.tick % 5 === 4) {
  const t = targets[0];
  actions.push(ctx.act('synthesize_target', { target: t.id, meta: { interventions: { [ids[0]]: 1.0 } } }));
}
return actions;
