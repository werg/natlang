const actions: ActionProposal[] = [];
const drones = ctx.units || [];
const beacons = ctx.nodes || [];
const maxThrust = Number(ctx.resources.maxThrust || 2.8);

const mode = await ctx.delegate(
  'flight_controller',
  'Thrust level?',
  ['full_burn', 'coast'],
  { tick: ctx.tick }
);

const tgt = beacons[0];
if (!tgt) return actions;
for (let i = 0; i < drones.length; i++) {
  const d = drones[i];
  const dx = Number(tgt.obsX) - Number(d.x);
  const dy = Number(tgt.obsY) - Number(d.y);
  const dist = Math.hypot(dx, dy) || 1;
  if (dist < 10) {
    actions.push(ctx.act('capture_beacon', { actorId: String(d.id), target: String(tgt.id) }));
  }
  if (mode !== 'coast') {
    actions.push(ctx.act('set_thrust', { actorId: String(d.id), x: (dx / dist) * maxThrust, y: (dy / dist) * maxThrust }));
  }
}
return actions;
