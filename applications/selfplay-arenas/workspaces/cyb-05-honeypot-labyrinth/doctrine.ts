const actions: ActionProposal[] = [];
const nodes = ctx.nodes.filter((n) => !n.isHoneypot);
const posture = await ctx.delegate(
  'soc_lead',
  'Select defensive posture for this tick.',
  ['passive_watch', 'patch_low_edge', 'hunt_alerts'],
  { tick: ctx.tick, alerts: (ctx.extra.alerts || []).length }
);
let budget = ctx.resources.compute || 0;
if (posture === 'patch_low_edge') {
  const low = nodes.find((n) => n.type === 'edge_gateway' && n.patchLevel < 5);
  if (low && budget >= 3) {
    actions.push(ctx.act('patch_node', { target: low.id }));
    budget -= 3;
  }
} else if (posture === 'hunt_alerts') {
  const anyNode = nodes[ctx.tick % Math.max(1, nodes.length)];
  if (anyNode && budget >= 2) {
    actions.push(ctx.act('scan_node', { target: anyNode.id }));
    budget -= 2;
  }
} else {
  const low = nodes[nodes.length - 1];
  if (low && budget >= 2) {
    actions.push(ctx.act('scan_node', { target: low.id }));
    budget -= 2;
  }
}
const broken = nodes.find((n) => n.integrity < 45);
if (broken && budget >= 3) {
  actions.push(ctx.act('restore_service', { target: broken.id }));
}
return actions;
