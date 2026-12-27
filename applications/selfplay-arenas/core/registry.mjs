// Central Registry for all 20 Competitive Multi-Agent Complex World Game Engine Families (240+ worlds).
import * as grandStrategyHex from '../engines/grand-strategy-hex.mjs'
import * as guildMarkets from '../engines/guild-markets.mjs'
import * as fleetArmada from '../engines/fleet-armada.mjs'
import * as colonyFrontier from '../engines/colony-frontier.mjs'
import * as syndicateEspionage from '../engines/syndicate-espionage.mjs'
import * as dungeonLords from '../engines/dungeon-lords.mjs'
import * as ecologicalDominion from '../engines/ecological-dominion.mjs'
import * as maritimeArchipelago from '../engines/maritime-archipelago.mjs'
import * as cyberGridWars from '../engines/cyber-grid-wars.mjs'
import * as civicChronicle from '../engines/civic-chronicle.mjs'
import * as railBarons from '../engines/rail-barons.mjs'
import * as arcaneConclave from '../engines/arcane-conclave.mjs'
import * as orbitalMegastructure from '../engines/orbital-megastructure.mjs'
import * as nomadSteppe from '../engines/nomad-steppe.mjs'
import * as bioLabCrisis from '../engines/bio-lab-crisis.mjs'
import { COGNITIVE_ENGINE_FAMILIES } from '../engines/cognitive-families.mjs'

export const ENGINE_FAMILIES = [
  grandStrategyHex,
  guildMarkets,
  fleetArmada,
  colonyFrontier,
  syndicateEspionage,
  dungeonLords,
  ecologicalDominion,
  maritimeArchipelago,
  cyberGridWars,
  civicChronicle,
  railBarons,
  arcaneConclave,
  orbitalMegastructure,
  nomadSteppe,
  bioLabCrisis,
  ...COGNITIVE_ENGINE_FAMILIES,
]

export const ENGINE_BY_ID = new Map(ENGINE_FAMILIES.map((e) => [e.FAMILY_ID, e]))

export function allWorlds() {
  const out = []
  for (const engine of ENGINE_FAMILIES) {
    for (const world of engine.WORLDS) {
      out.push({ family: engine.FAMILY_ID, engine, world })
    }
  }
  return out
}

export function findWorld(worldId) {
  for (const engine of ENGINE_FAMILIES) {
    const world = engine.WORLDS.find((w) => w.id === worldId)
    if (world) return { family: engine.FAMILY_ID, engine, world }
  }
  return null
}
