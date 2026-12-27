const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const extra = ctx.extra || {};
const attLog = extra.attestationLog || [];
const epoch = Number(extra.epoch || 1);
let ops = Number(ctx.resources.opsBudget || 0);

const pick = await ctx.delegate(
  'consensus_lead',
  'What should the cluster do?',
  ['blind_commit', 'random_quarantine', 'probe_few'],
  { tick: ctx.tick }
);

// Probes high-index nodes (likely including traitors) without checking parentHash or cross-checking!
const reachable = nodes.filter((n: any) => n.reachable && !n.quarantinedByMe);
if (reachable.length > 1 && ops >= 2) {
  const nPick = reachable[reachable.length - 1 - (ctx.tick % Math.min(4, reachable.length))];
  actions.push(ctx.act('probe_node', { target: nPick.id }));
  ops -= 2;
}

// Blindly commits the latest digest seen (even if forged by a traitor!), getting slashed!
const latest = attLog.filter((a: any) => Number(a.epoch) === epoch).slice(-1)[0];
if (latest && ops >= 5 && (ctx.tick % 3 === 2 || pick === 'blind_commit')) {
  actions.push(ctx.act('propose_commit', { item: latest.digest }));
  ops -= 5;
}

// Blindly quarantines an unverified node without cryptographic proof (often honest -> -30 penalty!)
if (ctx.tick === 5 && reachable.length > 2 && ops >= 4) {
  actions.push(ctx.act('quarantine_node', { target: reachable[0].id }));
}
return actions;
