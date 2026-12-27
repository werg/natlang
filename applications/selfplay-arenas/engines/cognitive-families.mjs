// Index of the 5 Non-Resource-Optimizer Cognitive Self-Play Engine Families.
// Exports COGNITIVE_ENGINE_FAMILIES for drop-in registration without modifying core/registry.mjs.

import * as causalAlchemyLab from './causal-alchemy-lab.mjs'
import * as forensicSyndicate from './forensic-syndicate.mjs'
import * as oracleExchange from './oracle-exchange.mjs'
import * as byzantineMesh from './byzantine-mesh.mjs'
import * as treatyTribunal from './treaty-tribunal.mjs'

export const COGNITIVE_ENGINE_FAMILIES = [
  causalAlchemyLab,
  forensicSyndicate,
  oracleExchange,
  byzantineMesh,
  treatyTribunal,
]

export const COGNITIVE_ENGINE_MAP = Object.fromEntries(
  COGNITIVE_ENGINE_FAMILIES.map((eng) => [eng.FAMILY_ID, eng]),
)
