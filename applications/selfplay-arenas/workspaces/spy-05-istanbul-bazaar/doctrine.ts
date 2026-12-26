const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const nodeMap: Record<string, any> = {};
for (let i = 0; i < nodes.length; i++) nodeMap[nodes[i].id] = nodes[i];
const activeUnits = (ctx.units || []).filter((u) => u.status === 'active');
if (!activeUnits.length) return actions;

// Weak baseline delegates vaguely and ignores heat, verification, and safe-house routing
const pick = await ctx.delegate(
  'handler',
  'What should agents do?',
  ['wander', 'grab_anything', 'burn_blind'],
  { tick: ctx.tick }
);

for (let i = 0; i < activeUnits.length; i++) {
  const ag = activeUnits[i];
  const node = nodeMap[ag.districtId];
  if (!node) continue;
  const dossiers = node.visibleDossiers || [];
  if (pick === 'grab_anything' && dossiers.length > 0 && ag.carryingCount < 2) {
    actions.push(ctx.act('steal_dossier', { actorId: ag.id, target: dossiers[0].id }));
    continue;
  }
  const nbrs: string[] = node.neighbors || [];
  if (nbrs.length > 0) {
    actions.push(ctx.act('infiltrate', { actorId: ag.id, target: nbrs[(ctx.tick + i) % nbrs.length] }));
  }
}
return actions;
