const actions = [];
const mana = ctx.resources.mana || 0;
const plan = await ctx.delegate('vanguard', 'Choose passive overlord move', ['save_mana', 'spawn_goblins_random', 'arm_random_trap'], {
  mana,
  tick: ctx.tick,
});
const nonEntrance = ctx.nodes.filter((n) => n.tier >= 1);
if (!nonEntrance.length) return actions;
const pick = nonEntrance[ctx.tick % nonEntrance.length];
if (plan === 'spawn_goblins_random' && mana >= 14 && pick.monsterCount < 3) {
  actions.push(ctx.act('spawn_pack', { to: pick.id, item: 'goblins' }));
} else if (plan === 'arm_random_trap' && mana >= 12 && (!pick.trap || !pick.trap.armed)) {
  actions.push(ctx.act('arm_trap', { to: pick.id, item: 'venom' }));
}
return actions;
