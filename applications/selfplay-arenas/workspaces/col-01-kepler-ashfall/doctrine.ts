// Weak Baseline Doctrine (passive, unfocused worker delegation, poor survival planning)
const acts: ActionProposal[] = [];
const extra = ctx.extra || {};
const res = ctx.resources || {};
const nodes = ctx.nodes || [];
const owned = nodes.filter((n: any) => n.explored && n.owner === ctx.factionId);
const unexploredAdj = nodes.filter((n: any) => !n.explored && n.adjacentToOwned);

const focus = await ctx.delegate(
  'foreman',
  'Pick a casual activity for the colony',
  ['idle_conserve', 'mine_home', 'build_habitat', 'build_reactor'],
  { tick: ctx.tick, titanium: res.titanium },
);

const stance = await ctx.delegate(
  'defense_ai',
  'Pick a passive stance',
  ['hold_position', 'shield_storm', 'build_turret'],
  { weather: extra.weather?.status },
);

if (focus === 'mine_home' && owned.length > 0) {
  acts.push(ctx.act('mine', { target: owned[0].id, item: 'titanium' }));
} else if (focus === 'build_habitat' && owned.length > 0 && (res.titanium || 0) >= 35 && (res.biomass || 0) >= 18) {
  acts.push(ctx.act('build_habitat', { target: owned[0].id }));
} else if (focus === 'build_reactor' && owned.length > 0 && (res.titanium || 0) >= 35 && (res.crystal || 0) >= 16) {
  acts.push(ctx.act('build_reactor', { target: owned[0].id }));
} else if (owned.length > 0 && ctx.tick % 3 === 0) {
  acts.push(ctx.act('mine', { target: owned[0].id, item: 'titanium' }));
}

if (unexploredAdj.length > 0 && ctx.tick % 5 === 0) {
  acts.push(ctx.act('survey', { target: unexploredAdj[0].id }));
}

if (stance === 'build_turret' && owned.length > 0 && (res.titanium || 0) >= 40 && (res.crystal || 0) >= 20) {
  acts.push(ctx.act('build_turret', { target: owned[0].id }));
}

return acts;
