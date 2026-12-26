// Weak Baseline Doctrine (passive, unfocused directives, ignores flares, debris & patents)
const acts: ActionProposal[] = [];
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const owned = nodes.filter((n: any) => n.owner === ctx.factionId);

const eng = await ctx.delegate(
  'chief_engineer',
  'Select a cautious orbital activity',
  ['idle_standby', 'build_collector', 'deliver_module', 'beam_power'],
  { tick: ctx.tick, alloys: res.alloys },
);

const ops = await ctx.delegate(
  'debris_ops',
  'Select debris monitoring stance',
  ['monitor_only', 'clear_debris', 'harden_shield'],
  { tick: ctx.tick, energy: res.energy },
);

if (eng === 'build_collector' && owned.length > 0 && (res.alloys || 0) >= 30 && (res.electronics || 0) >= 15) {
  acts.push(ctx.act('build_collector', { target: owned[0].id }));
} else if (eng === 'deliver_module' && owned.length > 0 && (res.alloys || 0) >= 35 && (res.electronics || 0) >= 20) {
  acts.push(ctx.act('deliver_module', { target: owned[0].id, amount: 1 }));
} else if (owned.length > 0 && ctx.tick % 6 === 0 && (res.alloys || 0) >= 24 && (res.electronics || 0) >= 12) {
  acts.push(ctx.act('build_collector', { target: owned[0].id }));
}

if (ops === 'clear_debris' && owned.length > 0 && (owned[0].debris || 0) >= 35 && (res.energy || 0) >= 24) {
  acts.push(ctx.act('clear_debris', { target: owned[0].id }));
}

return acts;
