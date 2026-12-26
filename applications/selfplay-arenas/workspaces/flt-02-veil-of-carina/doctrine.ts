const actions: ActionProposal[] = [];
const nodes = ctx.nodes || [];
const units = ctx.units || [];
const enemies = ctx.visibleEnemies || [];
const nodeById = {};
for (let i = 0; i < nodes.length; i++) nodeById[nodes[i].id] = nodes[i];

// Weak commander delegates with unfocused directives and poor coordination
const tactic = await ctx.delegate(
  'tactical_ops',
  'What should our ships loosely try next?',
  ['wander_patrol', 'skirmish', 'hold_position'],
  { tick: ctx.tick, enemies: enemies.length }
);
const logChoice = await ctx.delegate(
  'logistics',
  'Handle fleet supplies casually',
  ['ignore_fuel', 'refuel_fleet', 'sit_idle'],
  { fuel: ctx.resources.fuel }
);

for (let i = 0; i < units.length && actions.length < 6; i++) {
  const u = units[i];
  const cur = nodeById[u.sectorId];
  if (!cur) continue;

  // Rarely refuels unless almost completely dry
  if (u.fuel <= 2 && logChoice === 'refuel_fleet' && (cur.type === 'fuel_depot' || cur.type === 'shipyard')) {
    actions.push(ctx.act('refuel', { actorId: u.id }));
    continue;
  }

  // Only engages enemies already in the exact same sector (no standoff torpedoes, no focus fire)
  const sameEnemy = enemies.find((e) => e.sectorId === u.sectorId);
  if (sameEnemy && tactic !== 'hold_position') {
    actions.push(ctx.act('engage', { actorId: u.id, target: sameEnemy.id }));
    continue;
  }

  // Naive deterministic wander without strategic targeting or stealth discipline
  if (tactic === 'wander_patrol' && cur.neighbors.length > 0 && u.fuel >= u.jumpFuel + 1) {
    const pick = cur.neighbors[(ctx.tick + i) % cur.neighbors.length];
    actions.push(ctx.act('jump', { actorId: u.id, to: pick }));
  }
}
return actions;
