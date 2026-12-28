import type { GameState, Action, Ctx } from './types';
import { decide } from './strategy';

function safeAct(ctx: Ctx, acts: Action[], proposal: Action | null): void {
  if (!proposal) return;
  try {
    const result = ctx.lib.safeAct(ctx, acts, proposal);
    if (result && !result.ok) {
      const reason = result.reason || result.error || 'rejected';
      console.log(`[safeAct] ${proposal.type} rejected: ${reason}`);
    }
  } catch (e) {
    console.log(`[safeAct] ${proposal.type} error: ${e}`);
  }
}

export default function(ctx: Ctx): Action[] {
  const actions: Action[] = [];
  const { tick, maxTicks, phase, nodes, visibleEnemies, dossiers, informants, rivals, deadDrops, intel, morale, heat, budget, units } = ctx.state;
  const myFaction = ctx.factionId;
  const myUnits = units.filter(u => u.factionId === myFaction && u.hp > 0);
  const myUnit = myUnits[0];
  if (!myUnit) return actions;
  const myPos = myUnit.pos;
  const inDanger = heat >= 60;
  const isLate = phase === 'late' || tick >= maxTicks * 0.7;

  if (intel && intel.status === 'resolved') {
    console.log(`[intel] ${intel.type}: ${intel.target}`);
  }

  const myDeadDrops = deadDrops.filter(d => d.owner === myFaction);
  const rivalDeadDrops = deadDrops.filter(d => d.owner !== myFaction);
  const myDossiers = dossiers.filter(d => d.owner === myFaction);
  const rivalDossiers = dossiers.filter(d => d.owner !== myFaction);
  const myInformants = informants.filter(i => i.factionId === myFaction);
  const rivalInformants = informants.filter(i => i.factionId !== myFaction);

  const carrying = myDossiers.length;
  const myIntel = ctx.state.intel;

  const myIntel2 = ctx.state.intel;
  const intelResolved = myIntel2 && myIntel2.status === 'resolved';

  if (intelResolved) {
    const intel = myIntel2 as { type: string; target: string };
    if (intel.type === 'burn_enemy_cover' && intel.target) {
      const rival = rivals.find(r => r.id === intel.target);
      if (rival) {
        const proposal = { type: 'burn_cover', targetId: rival.id, targetPos: rival.pos };
        safeAct(ctx, actions, proposal);
        return actions;
      }
    }
    if (intel.type === 'forge_intel' && intel.target) {
      const proposal = { type: 'forge_intel', targetPos: rivals[0]?.pos };
      safeAct(ctx, actions, proposal);
      return actions;
    }
    if (intel.type === 'surveil_hotspot' && intel.target) {
      const proposal = { type: 'surveil', targetPos: rivals[0]?.pos };
      safeAct(ctx, actions, proposal);
      return actions;
    }
  }

  const safeNeighbor = ctx.lib.safeNeighbor(myPos, nodes, visibleEnemies, myFaction);

  if (intelResolved && myIntel2) {
    const intel = myIntel2 as { type: string; target: string };
    if (intel.type === 'relay_dossiers') {
      if (myDeadDrops.length > 0) {
        const proposal = { type: 'lay_low' };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (carrying > 0 && safeNeighbor) {
        const proposal = { type: 'plant_dead_drop', targetPos: safeNeighbor };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (safeNeighbor) {
        const proposal = { type: 'infiltrate', targetPos: safeNeighbor };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      return actions;
    }
    if (intel.type === 'lay_low') {
      const proposal = { type: 'lay_low' };
      safeAct(ctx, actions, proposal);
      return actions;
    }
    if (intel.type === 'turn_informants') {
      const uncontrolled = myInformants.find(i => !i.controlled);
      if (uncontrolled) {
        const proposal = { type: 'turn_informant', targetId: uncontrolled.id, targetPos: uncontrolled.pos };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (safeNeighbor) {
        const proposal = { type: 'infiltrate', targetPos: safeNeighbor };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      return actions;
    }
    if (intel.type === 'steal_dossiers') {
      const cleanDossiers = rivalDossiers.filter(d => !d.burned);
      if (cleanDossiers.length > 0 && carrying < 2) {
        const proposal = { type: 'steal_dossier', targetId: cleanDossiers[0].id, targetPos: cleanDossiers[0].pos };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (safeNeighbor) {
        const proposal = { type: 'infiltrate', targetPos: safeNeighbor };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      return actions;
    }
  }

  if (intelResolved && myIntel2) {
    const intel = myIntel2 as { type: string; target: string };
    if (intel.type === 'burn_covers') {
      if (rivalDeadDrops.length > 0) {
        const proposal = { type: 'burn_cover', targetId: rivalDeadDrops[0].id, targetPos: rivalDeadDrops[0].pos };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (rivalDossiers.length > 0) {
        const proposal = { type: 'burn_cover', targetId: rivalDossiers[0].id, targetPos: rivalDossiers[0].pos };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      if (safeNeighbor) {
        const proposal = { type: 'infiltrate', targetPos: safeNeighbor };
        safeAct(ctx, actions, proposal);
        return actions;
      }
      return actions;
    }
  }

  if (rivalDeadDrops.length > 0) {
    const proposal = { type: 'retrieve_dead_drop', targetId: rivalDeadDrops[0].id, targetPos: rivalDeadDrops[0].pos };
    safeAct(ctx, actions, proposal);
    return actions;
  }

  if (safeNeighbor) {
    const proposal = { type: 'infiltrate', targetPos: safeNeighbor };
    safeAct(ctx, actions, proposal);
  }
  return actions;
}
