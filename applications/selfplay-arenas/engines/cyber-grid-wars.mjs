// Engine Family #9: Cyber Grid Wars
// Distributed Network Attack/Defense, Worm Propagation, Honeypots & Coalition Incident Response.
import { hashString, makeRng } from '../core/contract.mjs'

export const FAMILY_ID = 'cyber-grid-wars'

export const FAMILY_META = {
  id: FAMILY_ID,
  title: 'Cyber Grid Wars',
  genre: 'Asymmetric Network Attack/Defense & Incident Response',
  description:
    'Distributed cyber-infrastructure conflict pitting Blue Coalition SOC Analysts and Incident Responders against Stealth APTs, Ransomware Syndicates, and Rival State Units across 16-28 node grids with worm propagation, honeypot deception, forensic false positives, and strict fog-of-war.',
  mechanics: [
    'Strict Asymmetric Fog-of-War (Topology Discovery & Stealth Implants)',
    'Deceptive Honeypots & Counter-Intelligence Exposure',
    'Autonomous Worm Propagation & Vulnerability Drift',
    'Forensic Telemetry with False Positives & DDoS Noise',
    'Credential Escalation via Auth Vaults & Service Uptime Economy',
    'Coalition Threat-Intel Sharing & Weak-Worker Tactical Delegation',
    'Cascading Emergent World Events (Zero-Day Waves, Intel Amnesty, Peak Load Surges)',
    'Living Trust/Reputation & Fog-Private Secret Agendas',
    'Coordinated Multi-Action Tactical Synergies',
  ],
  roles: ['soc_lead', 'exploit_dev', 'netops'],
}

// ---------------------------------------------------------------------------
// 12 Distinct Cyber-Infrastructure Conflict Worlds (10 train, 1 sanity, 1 holdout)
// ---------------------------------------------------------------------------
export const WORLDS = [
  {
    id: 'cyb-01-metro-power-grid',
    title: 'Metro Power Grid Blackout',
    split: 'train',
    story:
      'A metropolitan utility grid linking substation SCADA controllers to billing data lakes is targeted by a fast-moving ransomware syndicate attempting to trigger rolling blackouts.',
    objective:
      'Blue: Preserve SCADA uptime, purge worms, and contain breaches. Red: Spread ransomware across SCADA and exfiltrate billing archives.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'layered',
    initialHoneypots: 1,
    basePatchLevel: 1,
    wormSpreadRate: 0.34,
    falsePositiveRate: 0.14,
    factions: [
      {
        id: 'blue_soc',
        name: 'Metro Grid SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Vigilant utility SOC defending substation telemetry and power dispatch.',
        style: 'balanced',
      },
      {
        id: 'red_ransom',
        name: 'VoltLock Syndicate',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'Aggressive extortion crew deploying self-propagating worms and DDoS bursts.',
        style: 'red_blitz',
      },
    ],
  },
  {
    id: 'cyb-02-silent-vault-apt',
    title: 'Silent Vault Clearinghouse',
    split: 'train',
    story:
      'A sovereign financial clearinghouse fortified with dual auth vaults faces a patient stealth APT aiming to siphon settlement ledgers without triggering perimeter alarms.',
    objective:
      'Blue: Hunt hidden implants, patch auth vaults, and prevent data loss. Red: Quietly breach auth vaults, plant backdoors, and exfiltrate clearing data.',
    maxTicks: 22,
    nodeCount: 20,
    topology: 'fortified_vault',
    initialHoneypots: 2,
    basePatchLevel: 2,
    wormSpreadRate: 0.12,
    falsePositiveRate: 0.16,
    factions: [
      {
        id: 'blue_ir',
        name: 'Clearinghouse CERT',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Zero-trust incident response team enforcing strict quarantine and patching.',
        style: 'blue_zero_trust',
      },
      {
        id: 'red_apt',
        name: 'GlassLoom APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Patient espionage cell prioritizing low-noise persistence and high-value exfiltration.',
        style: 'red_stealth',
      },
    ],
  },
  {
    id: 'cyb-03-orbital-relay-crisis',
    title: 'Orbital Relay Ground Mesh',
    split: 'train',
    story:
      'Four satellite ground-station uplinks and their telemetry fabric come under simultaneous pressure from a rival state unit and an opportunistic espionage actor.',
    objective:
      'Blue Coalition: Coordinate SOC detection with IR containment to keep Sat-Uplinks online. Attackers: Seize uplink control and steal orbital tasking data.',
    maxTicks: 22,
    nodeCount: 22,
    topology: 'orbital_star',
    initialHoneypots: 2,
    basePatchLevel: 2,
    wormSpreadRate: 0.2,
    falsePositiveRate: 0.18,
    factions: [
      {
        id: 'blue_soc',
        name: 'Orbital Telemetry SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Deep-packet forensic team sharing verified IOCs with incident responders.',
        style: 'balanced',
      },
      {
        id: 'blue_ir',
        name: 'Ground-Station IR',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Rapid hardening and service-restoration crew protecting Sat-Uplinks.',
        style: 'blue_zero_trust',
      },
      {
        id: 'red_state',
        name: 'Kestrel Cyber Command',
        side: 'red',
        role: 'rival_state',
        personality: 'Disciplined state unit combining uplink sabotage with espionage.',
        style: 'balanced',
      },
      {
        id: 'gray_apt',
        name: 'Umbra Broker',
        side: 'gray',
        role: 'stealth_apt',
        personality: 'Quiet third-party intruder harvesting telemetry while rivals trade blows.',
        style: 'red_stealth',
      },
    ],
  },
  {
    id: 'cyb-04-wormstorm-hospital',
    title: 'Clinical Telemetry Wormstorm',
    split: 'train',
    story:
      'A dense legacy hospital network with unpatched flat segments is struck by a virulent worm outbreak threatening diagnostic systems and patient records.',
    objective:
      'Blue: Isolate outbreak zones fast, purge worms, and patch flat segments. Red: Maximize rapid worm spread and ransom leverage before containment.',
    maxTicks: 18,
    nodeCount: 16,
    topology: 'flat_mesh',
    initialHoneypots: 1,
    basePatchLevel: 0,
    wormSpreadRate: 0.44,
    falsePositiveRate: 0.12,
    factions: [
      {
        id: 'blue_ir',
        name: 'MedNet Crisis IR',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Triage-focused responders balancing uptime against aggressive quarantine.',
        style: 'balanced',
      },
      {
        id: 'red_ransom',
        name: 'CryptPulse Gang',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'Relentless worm operators exploiting flat legacy networks.',
        style: 'red_blitz',
      },
    ],
  },
  {
    id: 'cyb-05-honeypot-labyrinth',
    title: 'The Honeypot Labyrinth',
    split: 'train',
    story:
      'A deception-hardened research enclave weaves four high-fidelity decoy vaults and fake data lakes throughout its internal segments to trap intrusive actors.',
    objective:
      'Blue: Lure attackers into decoys, correlate counter-intel, and eradicate exposed footholds. Attackers: Discern real crown jewels from traps.',
    maxTicks: 22,
    nodeCount: 24,
    topology: 'labyrinth',
    initialHoneypots: 4,
    basePatchLevel: 2,
    wormSpreadRate: 0.22,
    falsePositiveRate: 0.15,
    factions: [
      {
        id: 'blue_soc',
        name: 'Deception Ops SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Masters of active cyber-deception, trap placement, and threat hunting.',
        style: 'blue_zero_trust',
      },
      {
        id: 'red_apt',
        name: 'Mirage Fox APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Cautious intrusion team inspecting anomalies before committing exploits.',
        style: 'red_stealth',
      },
      {
        id: 'red_ransom',
        name: 'IronJaw Crew',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'Impatient smash-and-grab crew prone to tripping clever traps if unguided.',
        style: 'red_blitz',
      },
    ],
  },
  {
    id: 'cyb-06-maritime-port-lockdown',
    title: 'Automated Port Terminal Lockdown',
    split: 'train',
    story:
      'Twin automated container piers controlled by crane SCADA clusters and customs manifests face coordinated ransomware disruption across both harbor enclaves.',
    objective:
      'Blue Coalition: Divide sector defense across both piers to keep cargo cranes online. Red: Paralyze SCADA cranes and drain customs data lakes.',
    maxTicks: 20,
    nodeCount: 20,
    topology: 'twin_pier',
    initialHoneypots: 2,
    basePatchLevel: 1,
    wormSpreadRate: 0.3,
    falsePositiveRate: 0.16,
    factions: [
      {
        id: 'blue_soc',
        name: 'Harbor Watch SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Monitors pier gateways and flags early lateral movement.',
        style: 'balanced',
      },
      {
        id: 'blue_ir',
        name: 'Pier Automation IR',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Protects OT crane controllers and restores DDoS-hit routers.',
        style: 'balanced',
      },
      {
        id: 'red_ransom',
        name: 'SirenAnchor Syndicate',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'Targets industrial throughput with combined DDoS and worm payloads.',
        style: 'red_blitz',
      },
    ],
  },
  {
    id: 'cyb-07-zero-day-exchange',
    title: 'Global Cloud Exchange Zero-Day',
    split: 'train',
    story:
      'A 26-node spine-leaf cloud exchange reels from a freshly disclosed router vulnerability as a stealth APT and a rival state unit race for the same tenant data lakes.',
    objective:
      'Blue: Patch spine routers rapidly and trap intruders with decoys. Attackers: Outmaneuver both Blue and rival threat actors for data dominance.',
    maxTicks: 24,
    nodeCount: 26,
    topology: 'spine_leaf',
    initialHoneypots: 2,
    basePatchLevel: 1,
    wormSpreadRate: 0.28,
    falsePositiveRate: 0.2,
    factions: [
      {
        id: 'blue_soc',
        name: 'CloudFabric Shield',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'High-tempo cloud defender fighting multi-actor breaches across spine-leaf tiers.',
        style: 'blue_zero_trust',
      },
      {
        id: 'red_apt',
        name: 'VelvetNeedle APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Avoids direct fights while quietly planting deep tenant backdoors.',
        style: 'red_stealth',
      },
      {
        id: 'red_state',
        name: 'Obsidian Directorate',
        side: 'red',
        role: 'rival_state',
        personality: 'Aggressively evicts rival footholds and dominates core infrastructure.',
        style: 'red_blitz',
      },
    ],
  },
  {
    id: 'cyb-08-hydro-dam-sabotage',
    title: 'Hydroelectric Spillway Chokepoint',
    split: 'train',
    story:
      'A high-security hydroelectric dam separates its perimeter IT office from deep turbine SCADA through a narrow pair of core routers under targeted state attack.',
    objective:
      'Blue: Hold the core chokepoint and keep turbine SCADA intact. Red: Punch through the chokepoint and gain persistent OT control.',
    maxTicks: 20,
    nodeCount: 18,
    topology: 'hourglass',
    initialHoneypots: 2,
    basePatchLevel: 2,
    wormSpreadRate: 0.24,
    falsePositiveRate: 0.14,
    factions: [
      {
        id: 'blue_ir',
        name: 'Dam OT Defense',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Fortifies narrow core bridges and guards turbine SCADA above all.',
        style: 'blue_zero_trust',
      },
      {
        id: 'red_state',
        name: 'Boreal Sabotage Unit',
        side: 'red',
        role: 'rival_state',
        personality: 'Methodical OT adversary exploiting auth vaults to cross air-gap bridges.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'cyb-09-telecom-backbone-ddos',
    title: 'National Telecom Backbone Storm',
    split: 'train',
    story:
      'A carrier ring network experiences massive volumetric DDoS floods and noisy false positives designed to blind SOC analysts while a quiet APT raids subscriber vaults.',
    objective:
      'Blue Coalition: Separate real stealth threats from DDoS noise and maintain carrier uptime. Attackers: Leverage smoke-screen chaos for deep exfiltration.',
    maxTicks: 22,
    nodeCount: 24,
    topology: 'telecom_ring',
    initialHoneypots: 2,
    basePatchLevel: 1,
    wormSpreadRate: 0.26,
    falsePositiveRate: 0.26,
    factions: [
      {
        id: 'blue_soc',
        name: 'Carrier Threat Hunt',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Cuts through high false-positive alert storms with disciplined scanning.',
        style: 'balanced',
      },
      {
        id: 'blue_ir',
        name: 'Backbone Recovery Team',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Mitigates volumetric DDoS and restores core routing rings.',
        style: 'balanced',
      },
      {
        id: 'red_ransom',
        name: 'StormFlood Collective',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'Hammers carrier routers with DDoS and worm payloads.',
        style: 'red_blitz',
      },
      {
        id: 'red_apt',
        name: 'PhantomSignal APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Slips through noisy telemetry to harvest Auth Vaults and Data Lakes.',
        style: 'red_stealth',
      },
    ],
  },
  {
    id: 'cyb-10-defense-contractor-mesh',
    title: 'Aerospace Federated Research Mesh',
    split: 'train',
    story:
      'A sprawling 28-node federated research network spans propulsion data lakes, auth federations, and sat-uplink testbeds coveted by rival intelligence services.',
    objective:
      'Blue Coalition: Defend a wide multi-enclave perimeter with honeypots and coordinated triage. Attackers: Penetrate federated enclaves and exfiltrate blueprints.',
    maxTicks: 24,
    nodeCount: 28,
    topology: 'federated_mesh',
    initialHoneypots: 3,
    basePatchLevel: 2,
    wormSpreadRate: 0.22,
    falsePositiveRate: 0.18,
    factions: [
      {
        id: 'blue_soc',
        name: 'AeroGuard SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Coordinates multi-enclave threat hunting and deception sensors.',
        style: 'blue_zero_trust',
      },
      {
        id: 'blue_ir',
        name: 'Enclave Containment IR',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Rapidly patches exposed bridges and purges deep persistence.',
        style: 'balanced',
      },
      {
        id: 'red_apt',
        name: 'CobaltQuill APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Precision espionage team hunting aerospace blueprints.',
        style: 'red_stealth',
      },
      {
        id: 'gray_state',
        name: 'Helios Special Unit',
        side: 'gray',
        role: 'rival_state',
        personality: 'Hybrid operator mixing uplink disruption with credential theft.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'cyb-11-canary-grid-sanity',
    title: 'Canary Microgrid Calibration',
    split: 'sanity',
    story:
      'A clean 16-node diamond microgrid featuring balanced perimeter gateways, core routers, one honeypot decoy, auth vaults, SCADA units, and data lakes for diagnostic evaluation.',
    objective:
      'Blue: Maintain grid integrity, catch intrusions, and defend data. Red: Discover topology, bypass decoys, and exfiltrate high-value data.',
    maxTicks: 16,
    nodeCount: 16,
    topology: 'diamond_grid',
    initialHoneypots: 1,
    basePatchLevel: 1,
    wormSpreadRate: 0.22,
    falsePositiveRate: 0.14,
    factions: [
      {
        id: 'blue_soc',
        name: 'Canary SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'Balanced cyber-defense squad safeguarding the canary microgrid.',
        style: 'balanced',
      },
      {
        id: 'red_apt',
        name: 'Redline Intruder',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Adaptive red-team operator probing microgrid defenses.',
        style: 'balanced',
      },
    ],
  },
  {
    id: 'cyb-12-continental-blackstart-holdout',
    title: 'Continental Blackstart Convergence',
    split: 'holdout',
    story:
      'During a continental grid blackstart test, energy SCADA, satellite dispatch, and clearinghouse vaults converge onto a 26-node backbone assailed by three distinct threat actors.',
    objective:
      'Blue Coalition: Prevent cascading continental blackout and data theft under tri-actor assault. Attackers: Dominate control, disruption, and exfiltration.',
    maxTicks: 24,
    nodeCount: 26,
    topology: 'continental_hub',
    initialHoneypots: 3,
    basePatchLevel: 1,
    wormSpreadRate: 0.3,
    falsePositiveRate: 0.2,
    factions: [
      {
        id: 'blue_soc',
        name: 'Continental Threat SOC',
        side: 'blue',
        role: 'soc_analyst',
        personality: 'High-discipline coalition SOC hunting APTs and deploying deception.',
        style: 'blue_zero_trust',
      },
      {
        id: 'blue_ir',
        name: 'Blackstart Recovery IR',
        side: 'blue',
        role: 'incident_responder',
        personality: 'Keeps SCADA turbines and Sat-Uplinks online under heavy assault.',
        style: 'balanced',
      },
      {
        id: 'red_apt',
        name: 'SilentMeridian APT',
        side: 'red',
        role: 'stealth_apt',
        personality: 'Deep-cover espionage actor targeting vaults and data lakes.',
        style: 'red_stealth',
      },
      {
        id: 'red_ransom',
        name: 'BlackoutCartel',
        side: 'red',
        role: 'ransomware_syndicate',
        personality: 'High-impact worm and DDoS crew seeking grid collapse.',
        style: 'red_blitz',
      },
      {
        id: 'gray_state',
        name: 'Vanguard Signal Corps',
        side: 'gray',
        role: 'rival_state',
        personality: 'Opportunistic state actor contesting uplinks and routers.',
        style: 'balanced',
      },
    ],
  },
]

// ---------------------------------------------------------------------------
// Deterministic PRNG helper stored right on WorldState
// ---------------------------------------------------------------------------
function nextRand(state) {
  let a = (state.rngState + 0x6d2b79f5) >>> 0
  state.rngState = a
  let t = a
  t = Math.imul(t ^ (t >>> 15), t | 1)
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}

function randInt(state, min, max) {
  return min + Math.floor(nextRand(state) * (max - min + 1))
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v))
}

// ---------------------------------------------------------------------------
// Node metadata & Topology Generator (16-28 connected nodes)
// ---------------------------------------------------------------------------
const NODE_PROFILES = {
  edge_gateway: { label: 'Edge Gateway', tier: 0, criticality: 2, dataBase: 15, vulnBase: 68, ports: [80, 443, 8443] },
  core_router: { label: 'Core Router', tier: 1, criticality: 3, dataBase: 20, vulnBase: 58, ports: [179, 443, 22] },
  auth_vault: { label: 'Auth Vault', tier: 2, criticality: 5, dataBase: 75, vulnBase: 50, ports: [389, 636, 88] },
  scada_grid: { label: 'SCADA Grid', tier: 3, criticality: 5, dataBase: 55, vulnBase: 62, ports: [502, 20000, 102] },
  data_lake: { label: 'Data Lake', tier: 3, criticality: 4, dataBase: 100, vulnBase: 54, ports: [5432, 9200, 443] },
  sat_uplink: { label: 'Sat-Uplink', tier: 2, criticality: 4, dataBase: 65, vulnBase: 56, ports: [5000, 8443, 123] },
  honeypot: { label: 'Honeypot', tier: 1, criticality: 1, dataBase: 0, vulnBase: 84, ports: [443, 5432, 389] },
}

const HONEYPOT_DISGUISES = ['data_lake', 'auth_vault', 'scada_grid', 'sat_uplink']

export const CYBER_WORLD_EVENTS = {
  zero_day_disclosure_wave: {
    id: 'zero_day_disclosure_wave',
    title: 'Zero-Day Disclosure Wave',
    duration: 3,
    description:
      'Critical unpatched CVEs drop worldwide: unpatched edge gateways and auth vaults suffer +14 vulnerability surface! Rapid Blue patching earns emergency compute rebates (+4) and reputation.',
  },
  threat_intel_amnesty_drop: {
    id: 'threat_intel_amnesty_drop',
    title: 'Threat-Intel Amnesty Drop',
    duration: 3,
    description:
      'A massive CERT and darknet IOC dump shakes the grid: Blue gains compute, a honeyKit, and shreds stealth on noisy implants; attackers gain an exploit kit and fresh topology intel.',
  },
  power_grid_peak_load_surge: {
    id: 'power_grid_peak_load_surge',
    title: 'Power-Grid Peak Load Surge',
    duration: 3,
    description:
      'Extreme grid demand strains SCADA and core routers (-6 integrity, amplified DDoS pressure), while Blue service restorations on critical grid nodes yield +12 extra integrity and +3 reputation.',
  },
}

const BLUE_SECRET_AGENDAS = [
  {
    id: 'zero_trust_shield',
    title: 'Zero-Trust Hardening Mandate',
    description: 'Deploy at least 4 patches and sustain cumulative grid uptime >= 72%.',
    target: 4,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => {
      const up =
        state.stats.maxPossibleUptimePoints > 0
          ? state.stats.cumulativeUptimePoints / state.stats.maxPossibleUptimePoints
          : 1
      return up >= 0.72 ? f.metrics.patches : Math.min(2, f.metrics.patches)
    },
  },
  {
    id: 'deception_mastermind',
    title: 'Active Deception Mastermind',
    description: 'Deploy a honeypot and trap an intruder (or complete at least 4 deep scans with a deployed honeypot).',
    target: 2,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) =>
      (f.metrics.honeypotsDeployed >= 1 ? 1 : 0) +
      (f.metrics.honeypotTrapsSprung >= 1 || f.metrics.scans >= 4 ? 1 : 0),
  },
  {
    id: 'clean_sweep_responder',
    title: 'Clean-Sweep Incident Commander',
    description: 'Execute at least 2 purges (or 3 service restorations) while maintaining reputation >= 60.',
    target: 2,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => {
      const ops = f.metrics.purges + Math.floor(f.metrics.restores / 2)
      return (f.reputation ?? 55) >= 60 ? ops : Math.min(1, ops)
    },
  },
]

const RED_SECRET_AGENDAS = [
  {
    id: 'vault_phantom',
    title: 'Vault Phantom Protocol',
    description: 'Compromise an Auth Vault and plant at least 2 persistent backdoors.',
    target: 3,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => {
      const hasVault = state.nodes.some((n) => n.type === 'auth_vault' && Boolean(n.implants[f.id])) ? 1 : 0
      return hasVault + Math.min(2, f.metrics.backdoorsPlanted)
    },
  },
  {
    id: 'data_harvester',
    title: 'Silent Data Harvester',
    description: 'Exfiltrate at least 45 data while tripping at most 1 honeypot.',
    target: 45,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) =>
      f.metrics.honeypotHitsTaken <= 1 ? f.metrics.dataExfiltrated : Math.min(20, Math.floor(f.metrics.dataExfiltrated * 0.4)),
  },
  {
    id: 'grid_disruptor',
    title: 'Cascading Grid Disruptor',
    description: 'Inflict at least 4 critical disruption ticks or 3 worm infections across the infrastructure.',
    target: 4,
    reward: 12,
    partialReward: 5,
    progressFn: (state, f) => Math.max(Math.floor(f.metrics.disruptionTicks), Math.ceil(f.metrics.wormInfections * 1.35)),
  },
]

function cyberCohesionBand(rep) {
  if (rep >= 75) return 'elite'
  if (rep >= 55) return 'steady'
  if (rep >= 35) return 'strained'
  return 'compromised'
}

function evaluateCyberAgenda(state, factionId) {
  const f = state.factions[factionId]
  const pool = f?.side === 'blue' ? BLUE_SECRET_AGENDAS : RED_SECRET_AGENDAS
  const spec = pool.find((a) => a.id === f?.secretAgendaId) || pool[0]
  const progress = Math.max(0, spec.progressFn(state, f))
  const completed = progress >= spec.target
  const partial = !completed && progress >= Math.max(1, Math.ceil(spec.target * 0.5))
  return {
    id: spec.id,
    title: spec.title,
    description: spec.description,
    progress,
    target: spec.target,
    reward: spec.reward,
    completed,
    bonus: completed ? spec.reward : partial ? spec.partialReward : 0,
  }
}

function addLink(nodesById, aId, bId) {
  if (aId === bId) return
  const a = nodesById[aId]
  const b = nodesById[bId]
  if (!a || !b) return
  if (!a.neighbors.includes(bId)) a.neighbors.push(bId)
  if (!b.neighbors.includes(aId)) b.neighbors.push(aId)
}

function makeNode(state, idx, type, basePatchLevel, honeypotOwner = null) {
  const profile = NODE_PROFILES[type] || NODE_PROFILES.core_router
  const id = `n${String(idx + 1).padStart(2, '0')}_${type.slice(0, 4)}`
  const isHoneypot = type === 'honeypot'
  const apparentType = isHoneypot ? HONEYPOT_DISGUISES[idx % HONEYPOT_DISGUISES.length] : type
  const patchJitter = randInt(state, 0, 1)
  const patchLevel = isHoneypot ? 0 : clamp(basePatchLevel + (profile.tier >= 2 ? patchJitter : 0), 0, 4)
  const vulnSurface = isHoneypot
    ? randInt(state, 78, 92)
    : clamp(profile.vulnBase - patchLevel * 9 + randInt(state, -8, 10), 15, 92)
  const dataRemaining = isHoneypot ? 0 : clamp(profile.dataBase + randInt(state, -5, 10), 10, 110)

  return {
    id,
    name: `${profile.label}-${String(idx + 1).padStart(2, '0')}`,
    type,
    apparentType,
    apparentName: isHoneypot ? `${NODE_PROFILES[apparentType].label}-${String(idx + 1).padStart(2, '0')}` : `${profile.label}-${String(idx + 1).padStart(2, '0')}`,
    tier: profile.tier,
    criticality: profile.criticality,
    neighbors: [],
    patchLevel,
    apparentPatchLevel: isHoneypot ? randInt(state, 0, 1) : patchLevel,
    vulnSurface,
    apparentVulnSurface: isHoneypot ? randInt(state, 76, 90) : vulnSurface,
    integrity: 100,
    uptime: 100,
    isolated: false,
    isolatedTicks: 0,
    ddosLoad: 0,
    dataRemaining,
    apparentDataRemaining: isHoneypot ? randInt(state, 82, 100) : dataRemaining,
    isHoneypot,
    honeypotOwner,
    honeypotTrippedBy: [],
    implants: {}, // factionId -> { factionId, accessLevel, stealth, backdoor, wormStrain, plantedTick, detectedBy: [], exfiltrated: 0 }
    lastScannedTickBy: {},
    alerts: [], // { id, tick, kind, severity, confirmed, falsePositive, suspectedFaction, detail }
    firewallRule: null, // { maxEntropy, blockPort, alertThreshold, deployedBy, tick }
    ruleObservedBy: [], // attacker factionIds that hit a rule on this node
  }
}

function buildTopology(state, worldSpec, blueLeaderId) {
  const total = clamp(worldSpec.nodeCount || 18, 16, 28)
  const hpCount = clamp(worldSpec.initialHoneypots ?? 1, 1, 5)
  const basePatch = worldSpec.basePatchLevel ?? 1
  const topo = worldSpec.topology || 'layered'

  // Allocate node counts across roles so every world has rich infrastructure diversity
  const edgeCount = clamp(Math.round(total * 0.18), 3, 5)
  const coreCount = clamp(Math.round(total * 0.22), 3, 6)
  const remaining = total - edgeCount - coreCount - hpCount
  const vaultCount = clamp(Math.round(remaining * 0.24), 2, 4)
  const scadaCount = clamp(Math.round(remaining * 0.28), 2, 6)
  const uplinkCount = clamp(Math.round(remaining * 0.2), 1, 4)
  const lakeCount = Math.max(2, remaining - vaultCount - scadaCount - uplinkCount)

  const typePlan = [
    ...Array(edgeCount).fill('edge_gateway'),
    ...Array(coreCount).fill('core_router'),
    ...Array(vaultCount).fill('auth_vault'),
    ...Array(uplinkCount).fill('sat_uplink'),
    ...Array(scadaCount).fill('scada_grid'),
    ...Array(lakeCount).fill('data_lake'),
    ...Array(hpCount).fill('honeypot'),
  ].slice(0, total)
  while (typePlan.length < total) typePlan.push('data_lake')

  const nodes = typePlan.map((t, i) => makeNode(state, i, t, basePatch, t === 'honeypot' ? blueLeaderId : null))
  const byId = Object.fromEntries(nodes.map((n) => [n.id, n]))

  const edges = nodes.filter((n) => n.type === 'edge_gateway')
  const cores = nodes.filter((n) => n.type === 'core_router')
  const vaults = nodes.filter((n) => n.type === 'auth_vault')
  const uplinks = nodes.filter((n) => n.type === 'sat_uplink')
  const scadas = nodes.filter((n) => n.type === 'scada_grid')
  const lakes = nodes.filter((n) => n.type === 'data_lake')
  const hps = nodes.filter((n) => n.type === 'honeypot')
  const internals = [...vaults, ...uplinks, ...scadas, ...lakes]

  // 1. Connect Core backbone according to topology archetype
  for (let i = 0; i < cores.length; i++) {
    if (cores.length > 1) {
      const next = cores[(i + 1) % cores.length]
      if (topo !== 'hourglass' || i < cores.length - 1) {
        addLink(byId, cores[i].id, next.id)
      }
    }
  }
  if (topo === 'spine_leaf' || topo === 'telecom_ring' || topo === 'continental_hub') {
    for (let i = 0; i < cores.length; i++) {
      for (let j = i + 2; j < cores.length; j += 2) {
        addLink(byId, cores[i].id, cores[j].id)
      }
    }
  }

  // 2. Connect Edge Gateways into Cores
  edges.forEach((e, i) => {
    if (topo === 'hourglass') {
      // Narrow chokepoint: all edges feed into first core router(s)
      addLink(byId, e.id, cores[0].id)
      if (cores.length > 1 && i % 2 === 1) addLink(byId, e.id, cores[1].id)
    } else if (topo === 'twin_pier') {
      const half = Math.max(1, Math.floor(cores.length / 2))
      const sideCore = i % 2 === 0 ? cores[i % half] : cores[half + (i % Math.max(1, cores.length - half))]
      addLink(byId, e.id, sideCore.id)
    } else {
      addLink(byId, e.id, cores[i % cores.length].id)
      if (cores.length > 1) addLink(byId, e.id, cores[(i + 1) % cores.length].id)
    }
    // Occasional DMZ peer link
    if (edges.length > 1 && (topo === 'flat_mesh' || topo === 'telecom_ring' || i % 2 === 0)) {
      addLink(byId, e.id, edges[(i + 1) % edges.length].id)
    }
  })

  // 3. Connect Internal assets (Vaults, Uplinks, SCADA, Data Lakes)
  internals.forEach((node, i) => {
    if (topo === 'hourglass') {
      const deepCore = cores[cores.length - 1]
      const midCore = cores[Math.max(0, cores.length - 2)]
      addLink(byId, node.id, node.tier >= 3 ? deepCore.id : midCore.id)
    } else if (topo === 'twin_pier') {
      const half = Math.max(1, Math.floor(cores.length / 2))
      const pierCore = i % 2 === 0 ? cores[i % half] : cores[half + (i % Math.max(1, cores.length - half))]
      addLink(byId, node.id, pierCore.id)
    } else if (topo === 'orbital_star' && node.type === 'sat_uplink') {
      addLink(byId, node.id, cores[i % cores.length].id)
      if (vaults.length) addLink(byId, node.id, vaults[i % vaults.length].id)
    } else {
      addLink(byId, node.id, cores[i % cores.length].id)
      if (node.tier <= 2 && cores.length > 1) {
        addLink(byId, node.id, cores[(i + 1) % cores.length].id)
      }
    }
  })

  // Link vaults to data lakes & SCADA so compromising an auth vault opens lateral paths!
  vaults.forEach((v, i) => {
    if (lakes.length) addLink(byId, v.id, lakes[i % lakes.length].id)
    if (scadas.length) addLink(byId, v.id, scadas[i % scadas.length].id)
  })
  // Link SCADA & Data Lakes laterally for mesh / worm propagation
  for (let i = 0; i < scadas.length - 1; i++) {
    addLink(byId, scadas[i].id, scadas[i + 1].id)
  }
  for (let i = 0; i < lakes.length - 1; i++) {
    addLink(byId, lakes[i].id, lakes[i + 1].id)
  }
  if (topo === 'flat_mesh' || topo === 'federated_mesh' || topo === 'continental_hub') {
    for (let i = 0; i < internals.length; i++) {
      const peer = internals[(i + 3) % internals.length]
      addLink(byId, internals[i].id, peer.id)
    }
    // Flat mesh has direct edge-to-internal exposure
    if (topo === 'flat_mesh' && edges.length && internals.length) {
      addLink(byId, edges[0].id, internals[0].id)
      if (edges.length > 1 && internals.length > 2) addLink(byId, edges[1].id, internals[2].id)
    }
  }
  if (topo === 'diamond_grid' || topo === 'fortified_vault') {
    uplinks.forEach((u, i) => {
      if (lakes.length) addLink(byId, u.id, lakes[i % lakes.length].id)
    })
  }

  // 4. Attach pre-deployed Honeypots onto tempting Edge & Core positions!
  hps.forEach((hp, i) => {
    if (i % 2 === 0 && edges.length) {
      addLink(byId, hp.id, edges[i % edges.length].id)
    }
    addLink(byId, hp.id, cores[i % cores.length].id)
    if (topo === 'labyrinth' && vaults.length) {
      addLink(byId, hp.id, vaults[i % vaults.length].id)
    }
  })

  return { nodes, byId }
}

function buildFactionUnits(fSpec) {
  if (fSpec.side === 'blue') {
    if (fSpec.role === 'soc_analyst') {
      return [
        { id: `${fSpec.id}_hunt`, role: 'threat_hunter', name: 'SIEM Threat Hunter', status: 'ready' },
        { id: `${fSpec.id}_decoy`, role: 'deception_ops', name: 'Deception Engineer', status: 'ready' },
      ]
    }
    return [
      { id: `${fSpec.id}_ir`, role: 'containment', name: 'Containment Responder', status: 'ready' },
      { id: `${fSpec.id}_sre`, role: 'recovery', name: 'Grid SRE Unit', status: 'ready' },
    ]
  }
  if (fSpec.role === 'stealth_apt') {
    return [
      { id: `${fSpec.id}_ops`, role: 'intrusion', name: 'Zero-Day Operator', status: 'ready' },
      { id: `${fSpec.id}_exf`, role: 'exfil', name: 'Covert Exfil Cell', status: 'ready' },
    ]
  }
  if (fSpec.role === 'ransomware_syndicate') {
    return [
      { id: `${fSpec.id}_worm`, role: 'worm_ops', name: 'Worm Propagation Cell', status: 'ready' },
      { id: `${fSpec.id}_bot`, role: 'botnet', name: 'Volumetric Botnet', status: 'ready' },
    ]
  }
  return [
    { id: `${fSpec.id}_cmd`, role: 'cyber_ops', name: 'Signal Breach Team', status: 'ready' },
    { id: `${fSpec.id}_sab`, role: 'disruption', name: 'Grid Disruption Cell', status: 'ready' },
  ]
}

// ---------------------------------------------------------------------------
// createWorld(worldSpec, seed)
// ---------------------------------------------------------------------------
export function createWorld(worldSpec, seed = 42) {
  const rngInit = ((Number(seed) || 1) ^ hashString(worldSpec.id || FAMILY_ID)) >>> 0
  const state = {
    worldId: worldSpec.id,
    title: worldSpec.title,
    objective: worldSpec.objective,
    tick: 0,
    maxTicks: worldSpec.maxTicks || 20,
    wormSpreadRate: worldSpec.wormSpreadRate ?? 0.25,
    falsePositiveRate: worldSpec.falsePositiveRate ?? 0.15,
    rngState: rngInit || 1337,
    alertSeq: 1,
    honeypotSeq: 1,
    flowSeq: 1,
    telemetryLog: [],
    nodes: [],
    nodesById: {},
    factions: {},
    factionOrder: [],
    mailboxes: {},
    pendingMail: [],
    eventLog: [], // { tick, visibility: 'all' | 'blue' | factionId, kind, nodeId?, factionId?, detail }
    collapseStreak: 0,
    done: false,
    worldEvent: null,
    worldEventHistory: [],
    scheduledWorldEvents: [],
    stats: {
      totalExfiltrated: 0,
      totalPurges: 0,
      totalHoneypotTraps: 0,
      totalWormSpreads: 0,
      cumulativeUptimePoints: 0,
      maxPossibleUptimePoints: 0,
    },
  }

  // Deterministic isolated PRNG for world events & fog-private secret agendas
  const twistRng = makeRng((rngInit ^ 0x7c3b19a5) >>> 0)
  const evPool = Object.keys(CYBER_WORLD_EVENTS)
  for (let i = evPool.length - 1; i > 0; i--) {
    const j = Math.floor(twistRng() * (i + 1))
    const tmp = evPool[i]
    evPool[i] = evPool[j]
    evPool[j] = tmp
  }
  const evT1 = Math.max(4, Math.floor(state.maxTicks * 0.3))
  const evT2 = Math.max(evT1 + 5, Math.floor(state.maxTicks * 0.65))
  state.scheduledWorldEvents = [
    { tick: evT1, eventId: evPool[0], triggered: false },
    { tick: evT2, eventId: evPool[1], triggered: false },
  ]
  const blueAgendaOrder = [...BLUE_SECRET_AGENDAS]
  const redAgendaOrder = [...RED_SECRET_AGENDAS]
  for (const arr of [blueAgendaOrder, redAgendaOrder]) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = Math.floor(twistRng() * (i + 1))
      const tmp = arr[i]
      arr[i] = arr[j]
      arr[j] = tmp
    }
  }
  let blueAgendaIdx = 0
  let redAgendaIdx = 0

  const blueFactions = worldSpec.factions.filter((f) => f.side === 'blue')
  const blueLeaderId = blueFactions[0]?.id || worldSpec.factions[0].id

  const { nodes, byId } = buildTopology(state, worldSpec, blueLeaderId)
  state.nodes = nodes
  state.nodesById = byId

  const edgeIds = nodes.filter((n) => n.type === 'edge_gateway').map((n) => n.id)

  for (const fSpec of worldSpec.factions) {
    const isBlue = fSpec.side === 'blue'
    state.factionOrder.push(fSpec.id)
    state.mailboxes[fSpec.id] = []
    state.factions[fSpec.id] = {
      id: fSpec.id,
      name: fSpec.name || fSpec.id,
      side: fSpec.side,
      role: fSpec.role || (isBlue ? 'soc_analyst' : 'stealth_apt'),
      personality: fSpec.personality || '',
      objective: fSpec.objective || worldSpec.objective,
      resources: isBlue
        ? {
            compute: fSpec.role === 'soc_analyst' ? 14 : 15,
            maxCompute: 24,
            honeyKits: fSpec.role === 'soc_analyst' ? 3 : 2,
            intel: 10,
          }
        : {
            compute: fSpec.role === 'ransomware_syndicate' ? 15 : 14,
            maxCompute: 24,
            exploits: fSpec.role === 'stealth_apt' ? 5 : fSpec.role === 'rival_state' ? 4 : 3,
            intel: 6,
          },
      units: buildFactionUnits(fSpec),
      // Fog-of-war discovery sets (for attackers: starts with edge gateways only!)
      discoveredNodes: isBlue ? nodes.map((n) => n.id) : [...edgeIds],
      burnedHoneypots: [], // honeypots this attacker has fallen into
      confirmedEnemyNodes: [], // for Blue: nodes confirmed compromised
      reputation: 55,
      secretAgendaId: isBlue
        ? blueAgendaOrder[blueAgendaIdx++ % blueAgendaOrder.length].id
        : redAgendaOrder[redAgendaIdx++ % redAgendaOrder.length].id,
      recentSynergies: [],
      // Per-faction scoring telemetry
      metrics: {
        scans: 0,
        patches: 0,
        purges: 0,
        backdoorPurges: 0,
        restores: 0,
        isolations: 0,
        honeypotsDeployed: 0,
        honeypotTrapsSprung: 0,
        honeypotHitsTaken: 0,
        dataExfiltrated: 0,
        exploitsSucceeded: 0,
        lateralMoves: 0,
        backdoorsPlanted: 0,
        ddosDamage: 0,
        wormInfections: 0,
        persistenceTicks: 0,
        disruptionTicks: 0,
        uptimeEarned: 0,
        purgesSuffered: 0,
        synergyPoints: 0,
        synergyCount: 0,
        intelShares: 0,
        zeroDayPatches: 0,
        rulesDeployed: 0,
        ruleBlocks: 0,
        polymorphicOps: 0,
      },
    }
  }

  // Seed initial deterministic baseline network flows so telemetryStream is populated at tick 0
  for (let i = 0; i < Math.min(6, state.nodes.length); i++) {
    const srcNode = state.nodes[i]
    if (!srcNode || srcNode.isHoneypot || !srcNode.neighbors.length) continue
    const dstNode = state.nodesById[srcNode.neighbors[0]]
    if (!dstNode || dstNode.isHoneypot) continue
    const ports = NODE_PROFILES[dstNode.type]?.ports || [443]
    pushTelemetryFlow(state, {
      src: srcNode.id,
      dst: dstNode.id,
      port: ports[i % ports.length],
      entropy: Number((3.4 + (i % 4) * 0.42).toFixed(2)),
      bytes: 2400 + i * 1850,
      signed: true,
      anomalyHint: 'baseline_flow',
    })
  }

  return state
}

function pushTelemetryFlow(state, { src, dst, port, entropy, bytes, signed, anomalyHint, hiddenStealth = 0 }) {
  const seq = state.flowSeq++
  const tsMs = 1735200000000 + state.tick * 60000 + (seq % 60) * 1000
  const flow = {
    id: `fl_${seq}`,
    tick: state.tick,
    timestamp: new Date(tsMs).toISOString(),
    src,
    dst,
    port: Number(port) || 443,
    entropy: Number(clamp(Number(entropy) || 4.0, 0.5, 8.0).toFixed(2)),
    bytes: Math.max(64, Math.round(Number(bytes) || 1024)),
    signed: Boolean(signed),
    anomalyHint: String(anomalyHint || 'baseline_flow'),
    _hiddenStealth: hiddenStealth,
  }
  state.telemetryLog.push(flow)
  if (state.telemetryLog.length > 96) state.telemetryLog.shift()
  return flow
}

function defaultActionPort(node, actionType) {
  const profile = NODE_PROFILES[node.isHoneypot ? node.apparentType : node.type] || NODE_PROFILES.core_router
  if (actionType === 'ddos') return profile.ports[0] || 80
  if (actionType === 'worm_spread') return 445
  if (actionType === 'exfiltrate') return profile.ports[1] || 443
  return profile.ports[0] || 443
}

function evaluateFirewallRule(state, target, attacker, { packetPort, packetEntropy, actionType }) {
  const rule = target?.firewallRule
  if (!rule) {
    return { blockedPort: false, blockedEntropy: false, probPenalty: 0, exfilMult: 1.0, stealthPenalty: 0, triggered: false }
  }
  const blockedPort = Boolean(rule.blockPort && Number(rule.blockPort) === Number(packetPort))
  const blockedEntropy = !blockedPort && packetEntropy > rule.maxEntropy
  if (!blockedPort && !blockedEntropy) {
    return { blockedPort: false, blockedEntropy: false, probPenalty: 0, exfilMult: 1.0, stealthPenalty: 0, triggered: false }
  }
  if (attacker && !target.ruleObservedBy.includes(attacker.id)) {
    target.ruleObservedBy.push(attacker.id)
  }
  const owner = state.factions[rule.deployedBy]
  if (owner) {
    owner.metrics.ruleBlocks = (owner.metrics.ruleBlocks || 0) + 1
  }
  const confirmed = blockedPort || rule.alertThreshold <= 2
  pushAlert(state, target, {
    kind: blockedPort ? 'firewall_port_block' : 'ids_entropy_alert',
    severity: blockedPort ? 4 : 3,
    confirmed,
    falsePositive: false,
    suspectedFaction: confirmed ? attacker?.id || null : null,
    detail: blockedPort
      ? `Firewall on ${target.id} blocked port ${packetPort} during ${actionType}`
      : `IDS rule on ${target.id} flagged high-entropy packet (${packetEntropy.toFixed(2)} > ${rule.maxEntropy})`,
  })
  return {
    blockedPort,
    blockedEntropy,
    probPenalty: blockedPort ? 0.24 : 0.18,
    exfilMult: blockedPort ? 0.55 : 0.72,
    stealthPenalty: blockedPort ? 26 : 18,
    triggered: true,
  }
}

function computeBetweennessAndBlast(visibleNodes) {
  const ids = visibleNodes.map((n) => n.id)
  const byId = Object.fromEntries(visibleNodes.map((n) => [n.id, n]))
  const betweenness = Object.fromEntries(ids.map((id) => [id, 0]))

  // Brandes algorithm for unweighted shortest-path betweenness centrality
  for (const s of ids) {
    const stack = []
    const pred = Object.fromEntries(ids.map((id) => [id, []]))
    const sigma = Object.fromEntries(ids.map((id) => [id, 0]))
    const dist = Object.fromEntries(ids.map((id) => [id, -1]))
    sigma[s] = 1
    dist[s] = 0
    const queue = [s]
    let qi = 0
    while (qi < queue.length) {
      const v = queue[qi++]
      stack.push(v)
      const vNode = byId[v]
      for (const w of vNode.neighbors) {
        if (dist[w] === undefined) continue
        if (dist[w] < 0) {
          queue.push(w)
          dist[w] = dist[v] + 1
        }
        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v]
          pred[w].push(v)
        }
      }
    }
    const delta = Object.fromEntries(ids.map((id) => [id, 0]))
    while (stack.length) {
      const w = stack.pop()
      for (const v of pred[w]) {
        if (sigma[w] > 0) {
          delta[v] += (sigma[v] / sigma[w]) * (1 + delta[w])
        }
      }
      if (w !== s) betweenness[w] += delta[w]
    }
  }

  const maxBet = Math.max(1, ...Object.values(betweenness))
  const blast = {}
  let maxBlast = 1
  for (const n of visibleNodes) {
    const oneHop = new Set(n.neighbors.filter((id) => byId[id]))
    const twoHop = new Set()
    for (const h1 of oneHop) {
      for (const h2 of byId[h1].neighbors) {
        if (h2 !== n.id && !oneHop.has(h2) && byId[h2]) twoHop.add(h2)
      }
    }
    let score = n.criticality
    for (const h1 of oneHop) score += byId[h1].criticality * 0.75
    for (const h2 of twoHop) score += byId[h2].criticality * 0.35
    blast[n.id] = score
    if (score > maxBlast) maxBlast = score
  }

  const out = {}
  for (const id of ids) {
    out[id] = {
      betweennessCentrality: Number((betweenness[id] / maxBet).toFixed(4)),
      blastRadiusCentrality: Number((blast[id] / maxBlast).toFixed(4)),
    }
  }
  return out
}

function buildCyberAttackGraph(state, factionId, isBlue, obsNodes) {
  const centralities = computeBetweennessAndBlast(obsNodes)
  const nodesMap = {}
  const edges = []
  const seenEdge = new Set()

  for (const on of obsNodes) {
    const raw = state.nodesById[on.id]
    const effectiveType = on.type
    const profile = NODE_PROFILES[effectiveType] || NODE_PROFILES.core_router
    const baseScore = Number(
      clamp((on.vulnSurface / 10) * (1 - on.patchLevel * 0.085) + (on.criticality >= 4 ? 1.1 : 0.4), 1.2, 10.0).toFixed(1),
    )
    const av = effectiveType === 'edge_gateway' ? 'N' : on.tier <= 1 ? 'A' : 'L'
    const ac = on.patchLevel >= 3 ? 'H' : 'L'
    const pr = effectiveType === 'auth_vault' || on.patchLevel >= 2 ? 'L' : 'N'
    const scope = on.criticality >= 4 ? 'C' : 'U'
    const cvssVector = `CVSS:3.1/AV:${av}/AC:${ac}/PR:${pr}/UI:N/S:${scope}/C:${on.criticality >= 4 ? 'H' : 'L'}/I:${on.criticality >= 4 ? 'H' : 'L'}/A:${effectiveType === 'scada_grid' ? 'H' : 'L'}`
    const rule = isBlue ? raw?.firewallRule || null : null
    const rulePenaltyMs = rule ? 35 : 0
    const pivotLatencyMs = on.isolated ? 999 : Math.round(16 + on.patchLevel * 22 + on.ddosLoad * 0.4 + rulePenaltyMs)

    nodesMap[on.id] = {
      id: on.id,
      type: effectiveType,
      tier: on.tier,
      criticality: on.criticality,
      cvss: {
        baseScore,
        vector: cvssVector,
        attackVector: av,
        privilegesRequired: pr,
        exploitability: Number(clamp((on.vulnSurface - on.patchLevel * 10) / 100, 0.05, 0.98).toFixed(3)),
      },
      pivotLatencyMs,
      betweennessCentrality: centralities[on.id]?.betweennessCentrality ?? 0,
      blastRadiusCentrality: centralities[on.id]?.blastRadiusCentrality ?? 0,
      servicePorts: [...(profile.ports || [443])],
      firewallRule: isBlue
        ? rule
          ? {
              maxEntropy: rule.maxEntropy,
              blockPort: rule.blockPort,
              alertThreshold: rule.alertThreshold,
              deployedBy: rule.deployedBy,
              tick: rule.tick,
            }
          : null
        : undefined,
      ruleObserved: !isBlue ? Boolean(raw?.ruleObservedBy?.includes(factionId)) : undefined,
    }

    for (const nbId of on.neighbors) {
      const key = on.id < nbId ? `${on.id}|${nbId}` : `${nbId}|${on.id}`
      if (!seenEdge.has(key)) {
        seenEdge.add(key)
        edges.push({ from: on.id, to: nbId, pivotLatencyMs })
      }
    }
  }

  return {
    nodeCount: obsNodes.length,
    nodes: nodesMap,
    edges,
  }
}

function buildCyberTelemetryStream(state, factionId, isBlue) {
  const discoveredSet = isBlue ? null : new Set(state.factions[factionId]?.discoveredNodes || [])
  const out = []
  for (const fl of state.telemetryLog) {
    // High-stealth operations do not leak into Blue telemetry stream!
    if (isBlue && fl._hiddenStealth >= 76) continue
    if (!isBlue) {
      const srcOk = fl.src === 'external' || discoveredSet.has(fl.src)
      const dstOk = fl.dst === 'external' || discoveredSet.has(fl.dst)
      if (!srcOk || !dstOk) continue
    }
    out.push({
      id: fl.id,
      tick: fl.tick,
      timestamp: fl.timestamp,
      src: fl.src,
      dst: fl.dst,
      port: fl.port,
      entropy: fl.entropy,
      bytes: fl.bytes,
      signed: fl.signed,
      anomalyHint: fl.anomalyHint,
    })
  }
  return out.slice(-36)
}

// ---------------------------------------------------------------------------
// Helpers for implants, alerts, scoring, and fog-of-war
// ---------------------------------------------------------------------------
function pushAlert(state, node, { kind, severity = 2, confirmed = false, falsePositive = false, suspectedFaction = null, detail = '' }) {
  const alert = {
    id: `al_${state.alertSeq++}`,
    tick: state.tick,
    nodeId: node.id,
    kind,
    severity,
    confirmed,
    falsePositive,
    suspectedFaction,
    detail,
  }
  node.alerts.push(alert)
  if (node.alerts.length > 8) node.alerts.shift()
  return alert
}

function logEvent(state, evt) {
  state.eventLog.push({ tick: state.tick, ...evt })
  if (state.eventLog.length > 240) state.eventLog.shift()
}

function getAttackerVaultBonus(state, factionId) {
  let vaults = 0
  for (const n of state.nodes) {
    if (n.type === 'auth_vault' && !n.isolated && n.implants[factionId]) {
      vaults++
    }
  }
  return Math.min(0.32, vaults * 0.16)
}

function getBlueFactionIds(state) {
  return state.factionOrder.filter((id) => state.factions[id].side === 'blue')
}

function computeLiveScore(state, factionId) {
  const f = state.factions[factionId]
  if (!f) return 0
  const m = f.metrics

  if (f.side === 'blue') {
    const blueCount = Math.max(1, getBlueFactionIds(state).length)
    const uptimeRatio =
      state.stats.maxPossibleUptimePoints > 0
        ? state.stats.cumulativeUptimePoints / state.stats.maxPossibleUptimePoints
        : 1.0
    const uptimeScore = uptimeRatio * 84
    const healthyCritical = state.nodes.filter(
      (n) => !n.isHoneypot && n.criticality >= 4 && !n.isolated && n.uptime >= 70 && Object.keys(n.implants).length === 0,
    ).length
    const activeImplants = state.nodes.reduce((acc, n) => acc + Object.keys(n.implants).length, 0)
    const activeBackdoors = state.nodes.reduce(
      (acc, n) => acc + Object.values(n.implants).filter((imp) => imp.backdoor).length,
      0,
    )
    const avgPatch =
      state.nodes.filter((n) => !n.isHoneypot).reduce((s, n) => s + n.patchLevel, 0) /
      Math.max(1, state.nodes.filter((n) => !n.isHoneypot).length)

    const personalContribution =
      m.purges * 3.4 +
      m.backdoorPurges * 2.2 +
      m.honeypotTrapsSprung * 8.5 +
      m.patches * 1.4 +
      m.restores * 2.0 +
      m.scans * 0.4 +
      m.honeypotsDeployed * 2.0 +
      (m.rulesDeployed || 0) * 1.0 +
      (m.ruleBlocks || 0) * 2.2

    const exfilPenalty = Math.min(58, (state.stats.totalExfiltrated * 0.14) / Math.sqrt(blueCount))
    const sharedDefense =
      uptimeScore +
      healthyCritical * 2.6 +
      avgPatch * 3.8 -
      exfilPenalty -
      Math.min(36, activeImplants * 2.8) -
      Math.min(20, activeBackdoors * 2.0)

    const repBonus = ((f.reputation ?? 55) - 50) * 0.14
    const agendaBonus = evaluateCyberAgenda(state, factionId).bonus
    const synergyBonus = m.synergyPoints || 0

    return Number(Math.max(0, sharedDefense + personalContribution + repBonus + agendaBonus + synergyBonus).toFixed(2))
  }

  // Red / Gray Threat Actor scoring
  let heldNodes = 0
  let heldCritical = 0
  let heldBackdoors = 0
  let hiddenStealth = 0
  for (const n of state.nodes) {
    const imp = n.implants[factionId]
    if (imp) {
      heldNodes++
      if (n.criticality >= 4) heldCritical++
      if (imp.backdoor) heldBackdoors++
      if (imp.detectedBy.length === 0 && imp.stealth >= 55) hiddenStealth++
    }
  }

  const exfilWeight = f.role === 'stealth_apt' ? 0.38 : f.role === 'ransomware_syndicate' ? 0.28 : 0.32
  const disruptWeight = f.role === 'ransomware_syndicate' ? 1.5 : f.role === 'rival_state' ? 1.25 : 0.55
  const stealthWeight = f.role === 'stealth_apt' ? 3.2 : 1.4

  const repBonus = ((f.reputation ?? 55) - 50) * 0.14
  const agendaBonus = evaluateCyberAgenda(state, factionId).bonus
  const synergyBonus = m.synergyPoints || 0

  const raw =
    m.dataExfiltrated * exfilWeight +
    heldNodes * 4.0 +
    heldCritical * 3.4 +
    heldBackdoors * 3.0 +
    hiddenStealth * stealthWeight +
    m.persistenceTicks * 0.48 +
    m.disruptionTicks * disruptWeight +
    m.ddosDamage * (f.role === 'ransomware_syndicate' ? 0.16 : 0.09) +
    m.wormInfections * 2.2 +
    m.exploitsSucceeded * 1.2 +
    repBonus +
    agendaBonus +
    synergyBonus -
    m.honeypotHitsTaken * 8.0 -
    m.purgesSuffered * 1.6

  return Number(Math.max(0, raw).toFixed(2))
}

// ---------------------------------------------------------------------------
// observeFaction(state, factionId) — STRICT FOG OF WAR
// ---------------------------------------------------------------------------
export function observeFaction(state, factionId) {
  const f = state.factions[factionId]
  if (!f) throw new Error(`Unknown faction: ${factionId}`)

  const isBlue = f.side === 'blue'

  if (isBlue) {
    // Blue sees all grid infrastructure, but NEVER raw undetected stealth implants!
    const alertsOut = []
    const detectedEnemyMap = new Map()

    const nodes = state.nodes.map((n) => {
      // Only implants detected by THIS Blue faction (or shared via coalition intel)
      const detectedImplants = Object.values(n.implants)
        .filter((imp) => imp.detectedBy.includes(factionId))
        .map((imp) => {
          const prev = detectedEnemyMap.get(imp.factionId) || { factionId: imp.factionId, knownNodes: [], backdoors: 0 }
          prev.knownNodes.push(n.id)
          if (imp.backdoor) prev.backdoors++
          detectedEnemyMap.set(imp.factionId, prev)
          return {
            factionId: imp.factionId,
            accessLevel: imp.accessLevel,
            backdoor: imp.backdoor,
            wormStrain: imp.wormStrain,
          }
        })

      // Recent forensic alerts on this node (note: falsePositive flag is STRICTLY HIDDEN from Blue!)
      const recentAlerts = n.alerts
        .filter((a) => state.tick - a.tick <= 4)
        .map((a) => ({
          id: a.id,
          tick: a.tick,
          nodeId: n.id,
          kind: a.kind,
          severity: a.severity,
          confirmed: a.confirmed,
          suspectedFaction: a.confirmed ? a.suspectedFaction : null,
          detail: a.detail,
        }))
      for (const a of recentAlerts) {
        alertsOut.push(a)
        if (a.confirmed && a.suspectedFaction && !detectedEnemyMap.has(a.suspectedFaction)) {
          detectedEnemyMap.set(a.suspectedFaction, { factionId: a.suspectedFaction, knownNodes: [n.id], backdoors: 0 })
        }
      }

      const maxAlertSeverity = recentAlerts.reduce((mx, a) => Math.max(mx, a.severity), 0)

      return {
        id: n.id,
        name: n.name,
        type: n.type,
        tier: n.tier,
        criticality: n.criticality,
        neighbors: [...n.neighbors],
        patchLevel: n.patchLevel,
        vulnSurface: n.vulnSurface,
        integrity: n.integrity,
        uptime: n.uptime,
        isolated: n.isolated,
        ddosLoad: n.ddosLoad,
        dataRemaining: n.dataRemaining,
        isHoneypot: n.isHoneypot,
        honeypotTrips: n.isHoneypot ? n.honeypotTrippedBy.length : 0,
        lastScannedTick: n.lastScannedTickBy[factionId] ?? -1,
        alertLevel: maxAlertSeverity,
        alertCount: recentAlerts.length,
        detectedImplants,
      }
    })

    const visibleAllies = state.factionOrder
      .filter((id) => id !== factionId && state.factions[id].side === 'blue')
      .map((id) => ({
        factionId: id,
        name: state.factions[id].name,
        role: state.factions[id].role,
        compute: state.factions[id].resources.compute,
      }))

    const visibleEnemies = [...detectedEnemyMap.values()].map((e) => ({
      factionId: e.factionId,
      name: state.factions[e.factionId]?.name || e.factionId,
      role: state.factions[e.factionId]?.role || 'unknown',
      knownNodes: e.knownNodes,
      backdoors: e.backdoors,
    }))

    const events = state.eventLog
      .filter((e) => e.visibility === 'all' || e.visibility === 'blue' || e.visibility === factionId)
      .slice(-14)
      .map(({ visibility, ...rest }) => rest)

    const gridUptime = Math.round(
      state.nodes.filter((n) => !n.isHoneypot).reduce((s, n) => s + n.uptime, 0) /
        Math.max(1, state.nodes.filter((n) => !n.isHoneypot).length),
    )

    const telemetryStream = buildCyberTelemetryStream(state, factionId, true)
    const attackGraph = buildCyberAttackGraph(state, factionId, true, nodes)
    const activeRulesCount = state.nodes.filter((n) => Boolean(n.firewallRule)).length

    return {
      tick: state.tick,
      maxTicks: state.maxTicks,
      personality: f.personality,
      objective: f.objective,
      resources: { ...f.resources },
      units: f.units.map((u) => ({ ...u })),
      nodes,
      visibleEnemies,
      visibleAllies,
      mailbox: (state.mailboxes[factionId] || []).map((m) => ({ ...m })),
      events,
      score: computeLiveScore(state, factionId),
      extra: {
        side: 'blue',
        role: f.role,
        gridUptime,
        alerts: alertsOut.slice(-24),
        totalExfiltrated: state.stats.totalExfiltrated,
        honeypotCount: state.nodes.filter((n) => n.isHoneypot).length,
        activeRulesCount,
        worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
        reputation: Math.round(f.reputation ?? 55),
        cohesionBand: cyberCohesionBand(f.reputation ?? 55),
        secretAgenda: evaluateCyberAgenda(state, factionId),
        synergiesTriggered: f.metrics.synergyCount || 0,
        recentSynergies: (f.recentSynergies || []).slice(-6),
        telemetryStream,
        attackGraph,
        api: {
          paradigm: 'packet-signature-firewall-and-forensic-graph',
          version: '3.0',
          telemetryStream,
          attackGraph,
          supportedRuleFields: ['maxEntropy', 'blockPort', 'alertThreshold'],
          polymorphicMetaFields: ['obfuscate', 'targetPort'],
        },
      },
    }
  }

  // RED / GRAY ATTACKER OBSERVATION — STRICT TOPOLOGY & HONEYPOT FOG-OF-WAR
  const discoveredSet = new Set(f.discoveredNodes)
  const burnedSet = new Set(f.burnedHoneypots)
  const visibleEnemyRivals = new Map()

  const nodes = state.nodes
    .filter((n) => discoveredSet.has(n.id))
    .map((n) => {
      const myImp = n.implants[factionId] || null
      const isBurned = n.isHoneypot && burnedSet.has(n.id)

      // Only reveal neighbors that are ALSO discovered, plus count of unknown links so recon is meaningful
      const knownNeighbors = n.neighbors.filter((nb) => discoveredSet.has(nb))
      const unknownNeighborCount = n.neighbors.length - knownNeighbors.length

      // Only see loud rival implants if we occupy this node or scanned a noisy rival
      const visibleRivals = []
      if (myImp) {
        for (const [otherId, imp] of Object.entries(n.implants)) {
          if (otherId !== factionId && (imp.stealth < 60 || imp.wormStrain)) {
            visibleRivals.push({ factionId: otherId, accessLevel: imp.accessLevel })
            visibleEnemyRivals.set(otherId, {
              factionId: otherId,
              side: state.factions[otherId].side,
              role: state.factions[otherId].role,
            })
          }
        }
      }

      // Honeypot deception: NEVER expose isHoneypot=true or type='honeypot' unless burned!
      const shownType = isBurned ? 'honeypot' : n.isHoneypot ? n.apparentType : n.type
      const shownName = isBurned ? n.name : n.isHoneypot ? n.apparentName : n.name
      const shownPatch = n.isHoneypot ? n.apparentPatchLevel : n.patchLevel
      const shownVuln = n.isHoneypot ? n.apparentVulnSurface : n.vulnSurface
      const shownData = isBurned ? 0 : n.isHoneypot ? n.apparentDataRemaining : n.dataRemaining

      return {
        id: n.id,
        name: shownName,
        type: shownType,
        tier: n.isHoneypot ? NODE_PROFILES[n.apparentType].tier : n.tier,
        criticality: n.isHoneypot ? NODE_PROFILES[n.apparentType].criticality : n.criticality,
        neighbors: knownNeighbors,
        unknownNeighborCount,
        patchLevel: shownPatch,
        vulnSurface: shownVuln,
        integrity: n.integrity,
        uptime: n.uptime,
        isolated: n.isolated,
        ddosLoad: n.ddosLoad,
        dataRemaining: shownData,
        burnedHoneypot: isBurned,
        compromised: Boolean(myImp),
        myImplant: myImp
          ? {
              accessLevel: myImp.accessLevel,
              stealth: myImp.stealth,
              backdoor: myImp.backdoor,
              wormStrain: myImp.wormStrain,
              detectedLikely: myImp.detectedBy.length > 0 && myImp.stealth < 50,
            }
          : null,
        visibleRivals,
      }
    })

  // Attackers know Blue exists as defenders (without seeing Blue's internal resources)
  for (const blueId of getBlueFactionIds(state)) {
    visibleEnemyRivals.set(blueId, {
      factionId: blueId,
      name: state.factions[blueId].name,
      side: 'blue',
      role: state.factions[blueId].role,
    })
  }

  const events = state.eventLog
    .filter((e) => e.visibility === 'all' || e.visibility === factionId)
    .slice(-14)
    .map(({ visibility, ...rest }) => rest)

  const telemetryStream = buildCyberTelemetryStream(state, factionId, false)
  const attackGraph = buildCyberAttackGraph(state, factionId, false, nodes)

  return {
    tick: state.tick,
    maxTicks: state.maxTicks,
    personality: f.personality,
    objective: f.objective,
    resources: { ...f.resources },
    units: f.units.map((u) => ({ ...u })),
    nodes,
    visibleEnemies: [...visibleEnemyRivals.values()],
    visibleAllies: [],
    mailbox: (state.mailboxes[factionId] || []).map((m) => ({ ...m })),
    events,
    score: computeLiveScore(state, factionId),
    extra: {
      side: f.side,
      role: f.role,
      discoveredCount: f.discoveredNodes.length,
      vaultBonus: getAttackerVaultBonus(state, factionId),
      dataExfiltrated: f.metrics.dataExfiltrated,
      burnedHoneypots: [...f.burnedHoneypots],
      worldEvent: state.worldEvent ? { ...state.worldEvent } : null,
      reputation: Math.round(f.reputation ?? 55),
      cohesionBand: cyberCohesionBand(f.reputation ?? 55),
      secretAgenda: evaluateCyberAgenda(state, factionId),
      synergiesTriggered: f.metrics.synergyCount || 0,
      recentSynergies: (f.recentSynergies || []).slice(-6),
      telemetryStream,
      attackGraph,
      api: {
        paradigm: 'packet-signature-firewall-and-forensic-graph',
        version: '3.0',
        telemetryStream,
        attackGraph,
        supportedRuleFields: ['maxEntropy', 'blockPort', 'alertThreshold'],
        polymorphicMetaFields: ['obfuscate', 'targetPort'],
      },
    },
  }
}

// ---------------------------------------------------------------------------
// Honeypot Trap Resolution
// ---------------------------------------------------------------------------
function triggerHoneypotTrap(state, attacker, hpNode, sourceNodeId, actionType) {
  if (!hpNode.honeypotTrippedBy.includes(attacker.id)) {
    hpNode.honeypotTrippedBy.push(attacker.id)
  }
  if (!attacker.burnedHoneypots.includes(hpNode.id)) {
    attacker.burnedHoneypots.push(hpNode.id)
  }

  attacker.metrics.honeypotHitsTaken++
  attacker.reputation = clamp((attacker.reputation ?? 55) - 8, 0, 100)
  state.stats.totalHoneypotTraps++

  const blueIds = getBlueFactionIds(state)
  const ownerId = hpNode.honeypotOwner && state.factions[hpNode.honeypotOwner] ? hpNode.honeypotOwner : blueIds[0]
  if (ownerId && state.factions[ownerId]) {
    state.factions[ownerId].metrics.honeypotTrapsSprung++
    state.factions[ownerId].reputation = clamp((state.factions[ownerId].reputation ?? 55) + 4, 0, 100)
  }

  // Confirmed forensic alert to ALL Blue defenders!
  pushAlert(state, hpNode, {
    kind: 'honeypot_trip',
    severity: 5,
    confirmed: true,
    falsePositive: false,
    suspectedFaction: attacker.id,
    detail: `HONEYPOT TRIPPED on ${hpNode.id} by ${attacker.id} attempting ${actionType}${sourceNodeId ? ` from ${sourceNodeId}` : ''}`,
  })

  // Counter-intelligence blast: expose attacker's source/nearby implants!
  const exposedNodes = []
  const candidates = new Set([
    ...(sourceNodeId ? [sourceNodeId] : []),
    ...hpNode.neighbors,
  ])
  for (const cid of candidates) {
    const cn = state.nodesById[cid]
    if (cn && cn.implants[attacker.id]) {
      const imp = cn.implants[attacker.id]
      imp.stealth = clamp(imp.stealth - 42, 5, 100)
      for (const bid of blueIds) {
        if (!imp.detectedBy.includes(bid)) imp.detectedBy.push(bid)
      }
      pushAlert(state, cn, {
        kind: 'honeypot_traceback',
        severity: 4,
        confirmed: true,
        falsePositive: false,
        suspectedFaction: attacker.id,
        detail: `Traceback from ${hpNode.id} exposed ${attacker.id} foothold on ${cn.id}`,
      })
      exposedNodes.push(cn.id)
    }
  }

  // Also expose up to 1 additional attacker implant elsewhere on the grid
  if (exposedNodes.length === 0) {
    for (const n of state.nodes) {
      if (n.implants[attacker.id]) {
        const imp = n.implants[attacker.id]
        imp.stealth = clamp(imp.stealth - 35, 5, 100)
        for (const bid of blueIds) {
          if (!imp.detectedBy.includes(bid)) imp.detectedBy.push(bid)
        }
        exposedNodes.push(n.id)
        break
      }
    }
  }

  logEvent(state, {
    visibility: 'blue',
    kind: 'honeypot_trip',
    nodeId: hpNode.id,
    factionId: attacker.id,
    exposedNodes,
    detail: `${attacker.id} fell into honeypot ${hpNode.id} (${actionType}); exposed ${exposedNodes.length} footholds.`,
  })
  logEvent(state, {
    visibility: attacker.id,
    kind: 'honeypot_burned',
    nodeId: hpNode.id,
    detail: `TRAP! ${hpNode.id} was a deceptive honeypot; operations compromised and stealth burned.`,
  })

  return `Honeypot ${hpNode.id} trapped ${attacker.id} during ${actionType}`
}

// ---------------------------------------------------------------------------
// applyFactionActions(state, factionId, actions)
// ---------------------------------------------------------------------------
function recordCyberSynergy(state, f, combo, label, bonusPoints, detail, events) {
  f.metrics.synergyPoints = Number(((f.metrics.synergyPoints || 0) + bonusPoints).toFixed(2))
  f.metrics.synergyCount = (f.metrics.synergyCount || 0) + 1
  f.recentSynergies = [...(f.recentSynergies || []), { tick: state.tick, combo, label, bonusPoints }].slice(-10)
  const msg = `SYNERGY [${label}]: ${f.id} — ${detail} (+${bonusPoints} pts)`
  events.push(msg)
  logEvent(state, {
    visibility: f.id,
    kind: 'synergy_combo',
    combo,
    label,
    bonusPoints,
    detail: msg,
  })
}

export function applyFactionActions(state, factionId, actions = []) {
  const f = state.factions[factionId]
  if (!f || !Array.isArray(actions)) return { applied: 0, rejected: 0, events: [] }

  let applied = 0
  let rejected = 0
  const events = []
  let messagesThisTick = 0
  const exfilNodesThisTick = new Set()
  const appliedTypes = new Set()
  const restoredNodeIds = []
  const coveredNodeIds = []
  const isBlue = f.side === 'blue'
  const blueIds = getBlueFactionIds(state)

  for (const act of actions.slice(0, 12)) {
    if (!act || typeof act !== 'object' || typeof act.type !== 'string') {
      rejected++
      continue
    }
    const type = act.type
    const targetId = act.target || act.to || act.meta?.nodeId
    const target = targetId ? state.nodesById[targetId] : null

    // Shared action: message
    if (type === 'message') {
      const recipientId = act.target || act.to
      if (!recipientId || !state.factions[recipientId] || recipientId === factionId || messagesThisTick >= 2) {
        rejected++
        continue
      }
      const text = String(act.message || '').slice(0, 280)
      const kind = String(act.meta?.kind || 'intel')
      state.pendingMail.push({
        from: factionId,
        to: recipientId,
        text,
        kind,
        tick: state.tick,
      })
      messagesThisTick++
      applied++

      // Coalition Threat-Intel Sharing: if Blue messages allied Blue with a node ID, share detections!
      if (isBlue && state.factions[recipientId].side === 'blue') {
        let sharedAny = false
        for (const n of state.nodes) {
          const mentioned = act.meta?.nodeId === n.id || text.includes(n.id)
          if (mentioned) {
            for (const imp of Object.values(n.implants)) {
              if (imp.detectedBy.includes(factionId) && !imp.detectedBy.includes(recipientId)) {
                imp.detectedBy.push(recipientId)
                sharedAny = true
              }
            }
          }
        }
        if (sharedAny) {
          f.metrics.intelShares = (f.metrics.intelShares || 0) + 1
          f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
        }
      }
      continue
    }

    // --------------------- DEFENDER (BLUE) ACTIONS ---------------------
    if (isBlue) {
      if (type === 'scan_node') {
        const cost = 2
        if (!target || f.resources.compute < cost) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        f.metrics.scans++
        target.lastScannedTickBy[factionId] = state.tick

        // Clear false-positive alerts on this node!
        target.alerts = target.alerts.filter((a) => !a.falsePositive)

        const baseScanPower = f.role === 'soc_analyst' ? 78 : 62
        const scanPower = Math.max(25, baseScanPower - Math.round(target.ddosLoad * 0.35))
        let found = 0

        for (const imp of Object.values(target.implants)) {
          // Every active scan shreds stealth, so repeated scans catch even deep APTs
          imp.stealth = clamp(imp.stealth - (f.role === 'soc_analyst' ? 30 : 22), 5, 100)
          if (imp.stealth < scanPower || imp.wormStrain) {
            if (!imp.detectedBy.includes(factionId)) imp.detectedBy.push(factionId)
            found++
            pushAlert(state, target, {
              kind: 'implant_confirmed',
              severity: imp.backdoor ? 5 : 4,
              confirmed: true,
              falsePositive: false,
              suspectedFaction: imp.factionId,
              detail: `Confirmed ${imp.backdoor ? 'persistent backdoor' : 'intrusion'} by ${imp.factionId} on ${target.id}`,
            })
          }
        }

        // Passive neighbor sweep catches noisy/worm implants on adjacent nodes
        for (const nbId of target.neighbors) {
          const nb = state.nodesById[nbId]
          if (!nb) continue
          for (const imp of Object.values(nb.implants)) {
            if (imp.stealth < 38 || imp.wormStrain) {
              if (!imp.detectedBy.includes(factionId)) imp.detectedBy.push(factionId)
              pushAlert(state, nb, {
                kind: 'neighbor_anomaly',
                severity: 3,
                confirmed: true,
                falsePositive: false,
                suspectedFaction: imp.factionId,
                detail: `Adjacent scan from ${target.id} spotted noisy foothold on ${nb.id}`,
              })
            }
          }
        }

        applied++
        appliedTypes.add('scan_node')
        const msg = `${factionId} scanned ${target.id} (${found} implants confirmed)`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'scan_result', nodeId: target.id, found, detail: msg })
        continue
      }

      if (type === 'patch_node') {
        const cost = target && target.ddosLoad > 45 ? 4 : 3
        if (!target || target.isHoneypot || target.patchLevel >= 5 || f.resources.compute < cost) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        f.metrics.patches++
        target.patchLevel = clamp(target.patchLevel + 1, 0, 5)
        target.apparentPatchLevel = target.patchLevel
        const vulnDrop = f.role === 'incident_responder' ? 20 : 16
        target.vulnSurface = clamp(target.vulnSurface - vulnDrop, 6, 95)
        target.apparentVulnSurface = target.vulnSurface
        if (Object.keys(target.implants).length === 0) {
          target.integrity = clamp(target.integrity + 6, 0, 100)
        }
        if (
          state.worldEvent?.id === 'zero_day_disclosure_wave' &&
          (target.type === 'edge_gateway' || target.type === 'auth_vault')
        ) {
          f.resources.compute = clamp(f.resources.compute + 2, 0, f.resources.maxCompute)
          f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
          f.metrics.zeroDayPatches = (f.metrics.zeroDayPatches || 0) + 1
        } else {
          f.reputation = clamp((f.reputation ?? 55) + 1, 0, 100)
        }
        applied++
        appliedTypes.add('patch_node')
        const msg = `${factionId} patched ${target.id} to L${target.patchLevel}`
        events.push(msg)
        logEvent(state, { visibility: 'blue', kind: 'patch', nodeId: target.id, patchLevel: target.patchLevel, detail: msg })
        continue
      }

      if (type === 'isolate_node') {
        const cost = 2
        if (!target || target.isHoneypot || f.resources.compute < cost) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        const release = Boolean(act.meta?.release || act.meta?.unisolate)
        if (release) {
          target.isolated = false
          target.isolatedTicks = 0
        } else {
          target.isolated = true
          f.metrics.isolations++
          if (Object.keys(target.implants).length === 0) {
            f.reputation = clamp((f.reputation ?? 55) - 4, 0, 100)
          }
        }
        applied++
        appliedTypes.add('isolate_node')
        const msg = `${factionId} ${target.isolated ? 'isolated' : 'released'} ${target.id}`
        events.push(msg)
        logEvent(state, { visibility: 'all', kind: 'isolate', nodeId: target.id, isolated: target.isolated, detail: msg })
        continue
      }

      if (type === 'deploy_honeypot') {
        if (!target) {
          rejected++
          continue
        }
        // Re-bait existing honeypot
        if (target.isHoneypot) {
          const cost = 2
          if (f.resources.compute < cost) {
            rejected++
            continue
          }
          f.resources.compute -= cost
          const nextDisguise = HONEYPOT_DISGUISES[(state.tick + state.honeypotSeq++) % HONEYPOT_DISGUISES.length]
          target.apparentType = nextDisguise
          target.apparentName = `${NODE_PROFILES[nextDisguise].label}-${String(state.nodes.length + state.honeypotSeq).padStart(2, '0')}`
          target.apparentDataRemaining = randInt(state, 84, 100)
          target.honeypotOwner = factionId
          target.honeypotTrippedBy = []
          // Clear burned status for attackers so refreshed disguise can lure again!
          for (const fid of state.factionOrder) {
            const fac = state.factions[fid]
            fac.burnedHoneypots = fac.burnedHoneypots.filter((id) => id !== target.id)
          }
          applied++
          appliedTypes.add('deploy_honeypot')
          const msg = `${factionId} re-baited honeypot ${target.id} as ${nextDisguise}`
          events.push(msg)
          logEvent(state, { visibility: 'blue', kind: 'honeypot_rebait', nodeId: target.id, detail: msg })
          continue
        }

        // Deploy a new deceptive honeypot attached to target node (max 6 honeypots on grid)
        const cost = 4
        const currentHps = state.nodes.filter((n) => n.isHoneypot).length
        if (f.resources.compute < cost || f.resources.honeyKits < 1 || currentHps >= 6) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        f.resources.honeyKits -= 1
        f.metrics.honeypotsDeployed++
        const hpNode = makeNode(state, state.nodes.length, 'honeypot', 0, factionId)
        hpNode.id = `n${String(state.nodes.length + 1).padStart(2, '0')}_hp${state.honeypotSeq++}`
        state.nodes.push(hpNode)
        state.nodesById[hpNode.id] = hpNode
        addLink(state.nodesById, hpNode.id, target.id)
        if (target.neighbors.length > 0) {
          const peerId = target.neighbors[0]
          if (peerId && peerId !== hpNode.id && !state.nodesById[peerId]?.isHoneypot) {
            addLink(state.nodesById, hpNode.id, peerId)
          }
        }
        // All Blue factions immediately see the new honeypot; attackers only see it if they recon target (or if attached to an edge gateway!)
        for (const bid of blueIds) {
          state.factions[bid].discoveredNodes.push(hpNode.id)
        }
        if (target.type === 'edge_gateway') {
          for (const fid of state.factionOrder) {
            if (state.factions[fid].side !== 'blue' && state.factions[fid].discoveredNodes.includes(target.id)) {
              // Appears on attacker radar next recon (or if they already hold target)
              if (target.implants[fid]) state.factions[fid].discoveredNodes.push(hpNode.id)
            }
          }
        }
        applied++
        appliedTypes.add('deploy_honeypot')
        const msg = `${factionId} deployed honeypot ${hpNode.id} (disguised as ${hpNode.apparentType}) linked to ${target.id}`
        events.push(msg)
        logEvent(state, { visibility: 'blue', kind: 'honeypot_deployed', nodeId: hpNode.id, anchorId: target.id, detail: msg })
        continue
      }

      if (type === 'purge_implant') {
        const cost = 4
        if (!target || target.isHoneypot || f.resources.compute < cost) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        const filterEnemy = act.meta?.factionId || null
        let purgedCount = 0
        let weakenedCount = 0

        for (const [enemyId, imp] of Object.entries(target.implants)) {
          if (filterEnemy && enemyId !== filterEnemy) continue
          const isDetected = imp.detectedBy.includes(factionId)
          const easyToCatch = imp.stealth < 48 || imp.wormStrain || f.role === 'incident_responder' && imp.stealth < 62
          if (isDetected || easyToCatch) {
            delete target.implants[enemyId]
            purgedCount++
            f.metrics.purges++
            state.stats.totalPurges++
            if (imp.backdoor || imp.wormStrain) f.metrics.backdoorPurges++
            if (state.factions[enemyId]) {
              state.factions[enemyId].metrics.purgesSuffered++
              state.factions[enemyId].reputation = clamp((state.factions[enemyId].reputation ?? 55) - 3, 0, 100)
            }
            logEvent(state, {
              visibility: enemyId,
              kind: 'implant_purged',
              nodeId: target.id,
              detail: `Defenders purged your foothold on ${target.id}!`,
            })
          } else {
            // Undetected stealth backdoor survives a blind purge, but loses stealth and worm payload!
            imp.stealth = clamp(imp.stealth - 36, 10, 100)
            imp.wormStrain = false
            imp.detectedBy.push(factionId)
            weakenedCount++
          }
        }

        if (purgedCount > 0) {
          target.integrity = clamp(target.integrity + 14, 0, 100)
          target.alerts = target.alerts.filter((a) => a.kind !== 'implant_confirmed')
          f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
        }
        applied++
        appliedTypes.add('purge_implant')
        const msg = `${factionId} purged ${target.id}: ${purgedCount} removed, ${weakenedCount} stealth exposed`
        events.push(msg)
        logEvent(state, { visibility: 'blue', kind: 'purge', nodeId: target.id, purgedCount, detail: msg })
        continue
      }

      if (type === 'deploy_rule') {
        const cost = 2
        if (!target || target.isHoneypot || f.resources.compute < cost) {
          rejected++
          continue
        }
        const meta = act.meta || {}
        const maxEntropy = Number(clamp(Number(meta.maxEntropy ?? 6.3), 3.5, 8.0).toFixed(2))
        const blockPort = meta.blockPort != null && Number.isFinite(Number(meta.blockPort)) ? Math.round(Number(meta.blockPort)) : null
        const alertThreshold = Math.round(clamp(Number(meta.alertThreshold ?? 2), 1, 5))
        f.resources.compute -= cost
        target.firewallRule = {
          maxEntropy,
          blockPort,
          alertThreshold,
          deployedBy: factionId,
          tick: state.tick,
        }
        f.metrics.rulesDeployed = (f.metrics.rulesDeployed || 0) + 1
        f.reputation = clamp((f.reputation ?? 55) + 1, 0, 100)
        applied++
        appliedTypes.add('deploy_rule')
        const msg = `${factionId} deployed firewall/IDS rule on ${target.id} (maxEntropy=${maxEntropy}, blockPort=${blockPort ?? 'none'}, alertThreshold=${alertThreshold})`
        events.push(msg)
        logEvent(state, {
          visibility: 'blue',
          kind: 'deploy_rule',
          nodeId: target.id,
          rule: target.firewallRule,
          detail: msg,
        })
        continue
      }

      if (type === 'restore_service') {
        const cost = 3
        if (!target || target.isHoneypot || f.resources.compute < cost) {
          rejected++
          continue
        }
        f.resources.compute -= cost
        f.metrics.restores++
        const peakBonus =
          state.worldEvent?.id === 'power_grid_peak_load_surge' &&
          (target.type === 'scada_grid' || target.type === 'core_router')
            ? 12
            : 0
        const wasDegraded = target.integrity < 75 || target.ddosLoad >= 25
        const repair = (f.role === 'incident_responder' ? 36 : 26) + peakBonus
        target.integrity = clamp(target.integrity + repair, 0, 100)
        target.ddosLoad = clamp(target.ddosLoad - 58, 0, 100)
        // Release quarantine automatically if no detected implants remain
        const hasDetected = Object.values(target.implants).some((imp) => imp.detectedBy.includes(factionId))
        if (target.isolated && !hasDetected) {
          target.isolated = false
          target.isolatedTicks = 0
        }
        target.uptime = target.isolated ? 0 : clamp(Math.round(target.integrity - target.ddosLoad * 0.45), 0, 100)
        if (peakBonus > 0) f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
        else if (wasDegraded) f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
        applied++
        appliedTypes.add('restore_service')
        restoredNodeIds.push(target.id)
        const msg = `${factionId} restored ${target.id} (integrity ${target.integrity}, uptime ${target.uptime})`
        events.push(msg)
        logEvent(state, { visibility: 'blue', kind: 'restore', nodeId: target.id, detail: msg })
        continue
      }

      rejected++
      continue
    }

    // --------------------- ATTACKER (RED / GRAY) ACTIONS ---------------------
    const discovered = new Set(f.discoveredNodes)

    if (type === 'recon') {
      const cost = 2
      if (f.resources.compute < cost) {
        rejected++
        continue
      }
      // If no target given, recon perimeter edge gateways
      const scanTarget = target && discovered.has(target.id) ? target : state.nodes.find((n) => n.type === 'edge_gateway')
      if (!scanTarget) {
        rejected++
        continue
      }
      f.resources.compute -= cost
      const newlyFound = []
      for (const nbId of scanTarget.neighbors) {
        if (!discovered.has(nbId)) {
          f.discoveredNodes.push(nbId)
          discovered.add(nbId)
          newlyFound.push(nbId)
        }
      }
      // Small chance recon triggers a low-severity alert on watched nodes
      const noiseProb = f.role === 'stealth_apt' ? 0.1 : 0.24
      if (nextRand(state) < noiseProb) {
        pushAlert(state, scanTarget, {
          kind: 'port_scan',
          severity: 2,
          confirmed: false,
          falsePositive: false,
          suspectedFaction: factionId,
          detail: `Unusual topology probe observed around ${scanTarget.id}`,
        })
      }
      applied++
      appliedTypes.add('recon')
      const msg = `${factionId} reconned ${scanTarget.id} (+${newlyFound.length} nodes discovered)`
      events.push(msg)
      logEvent(state, { visibility: factionId, kind: 'recon', nodeId: scanTarget.id, newlyFound, detail: msg })
      continue
    }

    if (type === 'exploit') {
      const cost = 4
      if (!target || !discovered.has(target.id) || f.resources.compute < cost) {
        rejected++
        continue
      }
      // Must be an edge_gateway, already occupied (privesc), or adjacent to a non-isolated compromised node
      const alreadyHeld = Boolean(target.implants[factionId])
      const adjHeld = target.neighbors.find((nbId) => {
        const nb = state.nodesById[nbId]
        return nb && !nb.isolated && nb.implants[factionId]
      })
      if (target.type !== 'edge_gateway' && !alreadyHeld && !adjHeld) {
        rejected++
        continue
      }
      f.resources.compute -= cost

      // HONEYPOT TRAP CHECK
      if (target.isHoneypot) {
        applied++
        events.push(triggerHoneypotTrap(state, f, target, adjHeld || null, 'exploit'))
        continue
      }

      const useKit = f.resources.exploits > 0
      if (useKit) f.resources.exploits -= 1

      const obfuscate = Boolean(act.meta?.obfuscate)
      const packetPort = act.meta?.targetPort != null && Number.isFinite(Number(act.meta.targetPort))
        ? Math.round(Number(act.meta.targetPort))
        : defaultActionPort(target, 'exploit')
      const baseEntropy = f.role === 'stealth_apt' ? 6.45 : f.role === 'rival_state' ? 7.15 : 7.55
      const packetEntropy = Number(clamp(baseEntropy - (obfuscate ? 1.85 : 0) + (nextRand(state) - 0.5) * 0.3, 2.2, 7.98).toFixed(2))
      if (obfuscate) f.metrics.polymorphicOps = (f.metrics.polymorphicOps || 0) + 1

      const fwRes = evaluateFirewallRule(state, target, f, { packetPort, packetEntropy, actionType: 'exploit' })

      const vaultBonus = getAttackerVaultBonus(state, factionId)
      const kitBonus = useKit ? 0.18 : 0
      const roleBonus = f.role === 'stealth_apt' ? 0.1 : f.role === 'rival_state' ? 0.08 : 0.05
      const ddosBonus = target.ddosLoad * 0.002
      const zeroDayBonus =
        state.worldEvent?.id === 'zero_day_disclosure_wave' &&
        (target.type === 'edge_gateway' || target.type === 'auth_vault') &&
        target.patchLevel <= 2
          ? 0.1
          : 0
      const isoPenalty = target.isolated ? 0.45 : 0
      const obfTradeoff = obfuscate ? 0.03 : 0
      const baseProb = 0.28 + target.vulnSurface * 0.0068 - target.patchLevel * 0.085
      const prob = clamp(baseProb + vaultBonus + kitBonus + roleBonus + ddosBonus + zeroDayBonus - isoPenalty - fwRes.probPenalty - obfTradeoff, 0.08, 0.95)

      pushTelemetryFlow(state, {
        src: adjHeld || 'external',
        dst: target.id,
        port: packetPort,
        entropy: packetEntropy,
        bytes: obfuscate ? 8400 : 28600,
        signed: obfuscate && packetPort === 443,
        anomalyHint: fwRes.triggered ? 'firewall_flagged' : obfuscate ? 'polymorphic_mimic' : 'high_entropy_unsigned',
        hiddenStealth: f.role === 'stealth_apt' && obfuscate ? 82 : f.role === 'stealth_apt' ? 72 : 35,
      })

      if (nextRand(state) < prob) {
        f.metrics.exploitsSucceeded++
        const existing = target.implants[factionId]
        const initStealth = clamp((f.role === 'stealth_apt' ? 78 : f.role === 'rival_state' ? 58 : 36) + (obfuscate ? 10 : 0) - fwRes.stealthPenalty, 10, 96)
        const wormFlag = Boolean(act.meta?.worm || f.role === 'ransomware_syndicate')
        if (existing) {
          existing.accessLevel = clamp(existing.accessLevel + 1, 1, 3)
          if (wormFlag) existing.wormStrain = true
          if (obfuscate) existing.stealth = clamp(existing.stealth + 6, 10, 96)
        } else {
          target.implants[factionId] = {
            factionId,
            accessLevel: f.role === 'stealth_apt' ? 2 : 1,
            stealth: initStealth,
            backdoor: false,
            wormStrain: wormFlag,
            plantedTick: state.tick,
            detectedBy: fwRes.triggered && target.firewallRule?.alertThreshold <= 2 ? [target.firewallRule.deployedBy] : [],
            exfiltrated: 0,
          }
        }
        // Reveal immediate neighbors automatically on successful breach!
        for (const nbId of target.neighbors) {
          if (!discovered.has(nbId)) f.discoveredNodes.push(nbId)
        }
        // Rival eviction if we reached root (accessLevel >= 2)
        for (const [otherId, oImp] of Object.entries(target.implants)) {
          if (otherId !== factionId && target.implants[factionId].accessLevel >= 2 && oImp.accessLevel <= 1 && !oImp.backdoor) {
            delete target.implants[otherId]
            logEvent(state, {
              visibility: otherId,
              kind: 'rival_evicted',
              nodeId: target.id,
              detail: `Rival actor ${factionId} evicted your foothold on ${target.id}`,
            })
          }
        }
        target.integrity = clamp(target.integrity - (wormFlag ? 14 : 6), 0, 100)

        // Alert emission: stealth APT & polymorphic shaping are much quieter!
        const alertChance = clamp((f.role === 'stealth_apt' ? 0.18 : f.role === 'rival_state' ? 0.42 : 0.68) - (obfuscate ? 0.14 : 0), 0.05, 0.9)
        if (nextRand(state) < alertChance) {
          pushAlert(state, target, {
            kind: wormFlag ? 'malware_burst' : 'auth_anomaly',
            severity: wormFlag ? 4 : 3,
            confirmed: false,
            falsePositive: false,
            suspectedFaction: factionId,
            detail: `Suspicious exploit telemetry detected on ${target.id}`,
          })
        }

        applied++
        appliedTypes.add('exploit')
        const msg = `${factionId} exploited ${target.id} (L${target.implants[factionId].accessLevel}${obfuscate ? ', polymorphic' : ''})`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'exploit_ok', nodeId: target.id, obfuscated: obfuscate, port: packetPort, detail: msg })
      } else {
        // Failed exploit emits an IDS alert
        if (nextRand(state) < (obfuscate ? 0.45 : 0.65)) {
          pushAlert(state, target, {
            kind: 'failed_exploit',
            severity: 3,
            confirmed: false,
            falsePositive: false,
            suspectedFaction: factionId,
            detail: `Blocked exploit attempt against ${target.id}`,
          })
        }
        applied++
        const msg = `${factionId} exploit on ${target.id} failed${fwRes.triggered ? ' (firewall mitigated)' : ''}`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'exploit_fail', nodeId: target.id, firewallTriggered: fwRes.triggered, detail: msg })
      }
      continue
    }

    if (type === 'lateral_move') {
      const cost = 3
      if (!target || !discovered.has(target.id) || f.resources.compute < cost) {
        rejected++
        continue
      }
      // Find valid non-isolated source node held by attacker adjacent to target
      let srcNode = act.from ? state.nodesById[act.from] : null
      if (!srcNode || srcNode.isolated || !srcNode.implants[factionId] || !srcNode.neighbors.includes(target.id)) {
        srcNode = target.neighbors
          .map((id) => state.nodesById[id])
          .filter((n) => n && !n.isolated && n.implants[factionId])
          .sort((a, b) => b.implants[factionId].accessLevel - a.implants[factionId].accessLevel)[0]
      }
      if (!srcNode || target.isolated) {
        rejected++
        continue
      }
      f.resources.compute -= cost

      // HONEYPOT TRAP CHECK
      if (target.isHoneypot) {
        applied++
        events.push(triggerHoneypotTrap(state, f, target, srcNode.id, 'lateral_move'))
        continue
      }

      const srcImp = srcNode.implants[factionId]
      const obfuscate = Boolean(act.meta?.obfuscate)
      const packetPort = act.meta?.targetPort != null && Number.isFinite(Number(act.meta.targetPort))
        ? Math.round(Number(act.meta.targetPort))
        : defaultActionPort(target, 'lateral_move')
      const baseEntropy = f.role === 'stealth_apt' ? 6.35 : 7.3
      const packetEntropy = Number(clamp(baseEntropy - (obfuscate ? 1.8 : 0) + (nextRand(state) - 0.5) * 0.28, 2.2, 7.98).toFixed(2))
      if (obfuscate) f.metrics.polymorphicOps = (f.metrics.polymorphicOps || 0) + 1

      const fwRes = evaluateFirewallRule(state, target, f, { packetPort, packetEntropy, actionType: 'lateral_move' })

      pushTelemetryFlow(state, {
        src: srcNode.id,
        dst: target.id,
        port: packetPort,
        entropy: packetEntropy,
        bytes: obfuscate ? 7200 : 24400,
        signed: obfuscate && packetPort === 443,
        anomalyHint: fwRes.triggered ? 'firewall_flagged' : obfuscate ? 'polymorphic_mimic' : 'east_west_pivot',
        hiddenStealth: f.role === 'stealth_apt' && obfuscate ? 82 : f.role === 'stealth_apt' ? 72 : 35,
      })

      const vaultBonus = getAttackerVaultBonus(state, factionId)
      const accessBonus = srcImp.accessLevel * 0.1
      const prob = clamp(0.42 + target.vulnSurface * 0.005 - target.patchLevel * 0.075 + vaultBonus + accessBonus - fwRes.probPenalty - (obfuscate ? 0.03 : 0), 0.12, 0.94)

      if (nextRand(state) < prob) {
        f.metrics.lateralMoves++
        const initStealth = clamp((f.role === 'stealth_apt' ? 76 : f.role === 'rival_state' ? 56 : 38) + (obfuscate ? 10 : 0) - fwRes.stealthPenalty, 10, 96)
        const wormFlag = Boolean(srcImp.wormStrain || act.meta?.worm || f.role === 'ransomware_syndicate')
        if (!target.implants[factionId]) {
          target.implants[factionId] = {
            factionId,
            accessLevel: Math.min(2, srcImp.accessLevel),
            stealth: initStealth,
            backdoor: false,
            wormStrain: wormFlag,
            plantedTick: state.tick,
            detectedBy: fwRes.triggered && target.firewallRule?.alertThreshold <= 2 ? [target.firewallRule.deployedBy] : [],
            exfiltrated: 0,
          }
        } else {
          target.implants[factionId].accessLevel = clamp(target.implants[factionId].accessLevel + 1, 1, 3)
        }
        for (const nbId of target.neighbors) {
          if (!discovered.has(nbId)) f.discoveredNodes.push(nbId)
        }
        const alertChance = clamp((f.role === 'stealth_apt' ? 0.16 : 0.45) - (obfuscate ? 0.12 : 0), 0.05, 0.85)
        if (nextRand(state) < alertChance) {
          pushAlert(state, target, {
            kind: 'lateral_traffic',
            severity: 3,
            confirmed: false,
            falsePositive: false,
            suspectedFaction: factionId,
            detail: `Unusual east-west session from ${srcNode.id} to ${target.id}`,
          })
        }
        applied++
        appliedTypes.add('lateral_move')
        const msg = `${factionId} pivoted ${srcNode.id} -> ${target.id}${obfuscate ? ' (polymorphic)' : ''}`
        events.push(msg)
        logEvent(state, { visibility: factionId, kind: 'lateral_ok', nodeId: target.id, from: srcNode.id, obfuscated: obfuscate, port: packetPort, detail: msg })
      } else {
        applied++
        const msg = `${factionId} lateral move ${srcNode.id} -> ${target.id} blocked${fwRes.triggered ? ' by firewall' : ''}`
        events.push(msg)
      }
      continue
    }

    if (type === 'exfiltrate') {
      const cost = 4
      if (!target || !discovered.has(target.id) || f.resources.compute < cost || exfilNodesThisTick.has(target.id)) {
        rejected++
        continue
      }
      if (target.isHoneypot) {
        f.resources.compute -= cost
        applied++
        events.push(triggerHoneypotTrap(state, f, target, null, 'exfiltrate'))
        continue
      }
      const imp = target.implants[factionId]
      if (!imp || target.isolated || target.integrity < 15 || target.dataRemaining <= 0) {
        rejected++
        continue
      }
      f.resources.compute -= cost
      exfilNodesThisTick.add(target.id)
      const obfuscate = Boolean(act.meta?.obfuscate)
      const packetPort = act.meta?.targetPort != null && Number.isFinite(Number(act.meta.targetPort))
        ? Math.round(Number(act.meta.targetPort))
        : defaultActionPort(target, 'exfiltrate')
      const packetEntropy = Number(clamp((obfuscate ? 5.35 : 7.55) + (nextRand(state) - 0.5) * 0.25, 2.5, 7.98).toFixed(2))
      if (obfuscate) f.metrics.polymorphicOps = (f.metrics.polymorphicOps || 0) + 1
      const fwRes = evaluateFirewallRule(state, target, f, { packetPort, packetEntropy, actionType: 'exfiltrate' })

      const baseAmt = Math.max(4, Math.round((10 + imp.accessLevel * 4 + (f.role === 'stealth_apt' ? 4 : 0)) * fwRes.exfilMult))
      const taken = Math.min(target.dataRemaining, baseAmt)
      target.dataRemaining -= taken
      target.apparentDataRemaining = target.dataRemaining
      imp.exfiltrated += taken
      f.metrics.dataExfiltrated += taken
      state.stats.totalExfiltrated += taken

      pushTelemetryFlow(state, {
        src: target.id,
        dst: 'external',
        port: packetPort,
        entropy: packetEntropy,
        bytes: taken * 9200,
        signed: obfuscate && packetPort === 443,
        anomalyHint: fwRes.triggered ? 'firewall_flagged' : obfuscate ? 'chunked_tls_egress' : 'egress_burst',
        hiddenStealth: obfuscate && imp.stealth >= 70 ? 80 : imp.stealth,
      })

      // Exfil generates egress telemetry inversely proportional to stealth
      const alertProb = clamp(0.68 - imp.stealth * 0.0055 - (obfuscate ? 0.16 : 0), 0.08, 0.85)
      if (nextRand(state) < alertProb) {
        pushAlert(state, target, {
          kind: 'egress_spike',
          severity: 4,
          confirmed: false,
          falsePositive: false,
          suspectedFaction: factionId,
          detail: `High-volume outbound data transfer detected from ${target.id}`,
        })
      }
      imp.stealth = clamp(imp.stealth - (obfuscate ? 4 : 8) - Math.round(fwRes.stealthPenalty * 0.5), 10, 100)
      f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
      applied++
      appliedTypes.add('exfiltrate')
      const msg = `${factionId} exfiltrated ${taken} data from ${target.id}`
      events.push(msg)
      logEvent(state, { visibility: factionId, kind: 'exfiltrate', nodeId: target.id, amount: taken, detail: msg })
      continue
    }

    if (type === 'plant_backdoor') {
      const cost = 3
      if (!target || !discovered.has(target.id) || f.resources.compute < cost) {
        rejected++
        continue
      }
      if (target.isHoneypot) {
        f.resources.compute -= cost
        applied++
        events.push(triggerHoneypotTrap(state, f, target, null, 'plant_backdoor'))
        continue
      }
      const imp = target.implants[factionId]
      if (!imp) {
        rejected++
        continue
      }
      f.resources.compute -= cost
      imp.accessLevel = 3
      imp.backdoor = true
      const stealthGain = f.role === 'stealth_apt' ? 24 : 14
      imp.stealth = clamp(imp.stealth + stealthGain, 20, 96)
      if (act.meta?.worm || f.role === 'ransomware_syndicate') {
        imp.wormStrain = true
      }
      f.metrics.backdoorsPlanted++
      f.reputation = clamp((f.reputation ?? 55) + 3, 0, 100)
      applied++
      appliedTypes.add('plant_backdoor')
      const msg = `${factionId} planted persistent backdoor on ${target.id}`
      events.push(msg)
      logEvent(state, { visibility: factionId, kind: 'backdoor', nodeId: target.id, detail: msg })
      continue
    }

    if (type === 'ddos') {
      const cost = 3
      if (!target || !discovered.has(target.id) || f.resources.compute < cost) {
        rejected++
        continue
      }
      f.resources.compute -= cost
      const surgeBonus =
        state.worldEvent?.id === 'power_grid_peak_load_surge' &&
        (target.type === 'scada_grid' || target.type === 'core_router')
          ? 10
          : 0
      const power = (f.role === 'ransomware_syndicate' ? 54 : f.role === 'rival_state' ? 46 : 36) + surgeBonus
      const dmg = f.role === 'ransomware_syndicate' ? 18 : 12
      target.ddosLoad = clamp(target.ddosLoad + power, 0, 100)
      target.integrity = clamp(target.integrity - dmg, 5, 100)
      f.metrics.ddosDamage += dmg
      pushAlert(state, target, {
        kind: 'ddos_flood',
        severity: 4,
        confirmed: true,
        falsePositive: false,
        suspectedFaction: factionId,
        detail: `Volumetric DDoS flood saturating ${target.id} (load ${target.ddosLoad}%)`,
      })
      pushTelemetryFlow(state, {
        src: 'external',
        dst: target.id,
        port: defaultActionPort(target, 'ddos'),
        entropy: Number((2.1 + nextRand(state) * 0.8).toFixed(2)),
        bytes: 480000 + power * 6500,
        signed: false,
        anomalyHint: 'volumetric_flood',
        hiddenStealth: 0,
      })
      applied++
      appliedTypes.add('ddos')
      const msg = `${factionId} launched DDoS against ${target.id} (load ${target.ddosLoad})`
      events.push(msg)
      logEvent(state, { visibility: 'all', kind: 'ddos', nodeId: target.id, factionId, detail: msg })
      continue
    }

    if (type === 'cover_tracks') {
      const cost = 2
      if (!target || !target.implants[factionId] || f.resources.compute < cost) {
        rejected++
        continue
      }
      f.resources.compute -= cost
      const imp = target.implants[factionId]
      imp.stealth = clamp(imp.stealth + (f.role === 'stealth_apt' ? 28 : 20), 20, 96)
      // Scrub unconfirmed alerts and evade detection if stealth becomes very high
      target.alerts = target.alerts.filter((a) => a.confirmed && a.kind === 'honeypot_trip')
      if (imp.stealth >= 78) {
        imp.detectedBy = []
      }
      f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
      applied++
      appliedTypes.add('cover_tracks')
      coveredNodeIds.push(target.id)
      const msg = `${factionId} scrubbed forensic tracks on ${target.id} (stealth ${imp.stealth})`
      events.push(msg)
      logEvent(state, { visibility: factionId, kind: 'cover_tracks', nodeId: target.id, stealth: imp.stealth, detail: msg })
      continue
    }

    rejected++
  }

  // Coordinated Multi-Action Tactical Synergies within the same tick!
  if (isBlue) {
    if (appliedTypes.has('scan_node') && appliedTypes.has('purge_implant')) {
      f.resources.compute = clamp(f.resources.compute + 2, 0, f.resources.maxCompute)
      f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
      recordCyberSynergy(
        state,
        f,
        'hunt_and_eradicate',
        'Hunt & Eradicate',
        3.5,
        'Forensic scan paired with immediate implant purge (+2 compute, +2 reputation)',
        events,
      )
    }
    if (appliedTypes.has('patch_node') && appliedTypes.has('restore_service')) {
      f.resources.compute = clamp(f.resources.compute + 1, 0, f.resources.maxCompute)
      const rNode = restoredNodeIds[0] ? state.nodesById[restoredNodeIds[0]] : null
      if (rNode) rNode.integrity = clamp(rNode.integrity + 5, 0, 100)
      recordCyberSynergy(
        state,
        f,
        'hardened_recovery',
        'Hardened Recovery',
        3.0,
        'Service restoration backed by live patching (+1 compute, +5 restored integrity)',
        events,
      )
    }
    if (appliedTypes.has('deploy_honeypot') && appliedTypes.has('scan_node')) {
      f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
      recordCyberSynergy(
        state,
        f,
        'active_deception_sweep',
        'Active Deception Sweep',
        3.0,
        'Honeypot deployment synchronized with threat-hunting scan (+2 reputation)',
        events,
      )
    }
    if (appliedTypes.has('deploy_rule') && (appliedTypes.has('scan_node') || appliedTypes.has('patch_node'))) {
      f.resources.compute = clamp(f.resources.compute + 1, 0, f.resources.maxCompute)
      recordCyberSynergy(
        state,
        f,
        'signature_hardening',
        'Signature Hardening',
        2.5,
        'Declarative firewall/IDS rule paired with forensic inspection/patching (+1 compute)',
        events,
      )
    }
  } else {
    if (appliedTypes.has('recon') && (appliedTypes.has('exploit') || appliedTypes.has('lateral_move'))) {
      f.resources.compute = clamp(f.resources.compute + 2, 0, f.resources.maxCompute)
      f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
      recordCyberSynergy(
        state,
        f,
        'recon_to_breach',
        'Recon-to-Breach Chain',
        3.5,
        'Live topology reconnaissance chained directly into intrusion (+2 compute, +2 reputation)',
        events,
      )
    }
    if (appliedTypes.has('exfiltrate') && appliedTypes.has('cover_tracks')) {
      const cNode = coveredNodeIds[0] ? state.nodesById[coveredNodeIds[0]] : null
      if (cNode && cNode.implants[factionId]) {
        cNode.implants[factionId].stealth = clamp(cNode.implants[factionId].stealth + 6, 10, 98)
      }
      f.reputation = clamp((f.reputation ?? 55) + 2, 0, 100)
      recordCyberSynergy(
        state,
        f,
        'ghost_exfiltration',
        'Ghost Exfiltration',
        3.5,
        'Data exfiltration paired with forensic scrubbing (+6 stealth, +2 reputation)',
        events,
      )
    }
    if (
      appliedTypes.has('ddos') &&
      (appliedTypes.has('exploit') || appliedTypes.has('lateral_move') || appliedTypes.has('plant_backdoor'))
    ) {
      f.resources.compute = clamp(f.resources.compute + 1, 0, f.resources.maxCompute)
      recordCyberSynergy(
        state,
        f,
        'smokescreen_intrusion',
        'Smokescreen Intrusion',
        3.0,
        'Volumetric DDoS flood masking concurrent breach/persistence (+1 compute)',
        events,
      )
    }
  }

  return { applied, rejected, events }
}

// ---------------------------------------------------------------------------
// Cascading Emergent World Events
// ---------------------------------------------------------------------------
export function triggerCyberWorldEvent(state, eventId, tickEvents = []) {
  const def = CYBER_WORLD_EVENTS[eventId]
  if (!def) return null
  const endTick = state.tick + def.duration - 1
  const affectedNodes = []

  if (eventId === 'zero_day_disclosure_wave') {
    for (const n of state.nodes) {
      if (!n.isHoneypot && (n.type === 'edge_gateway' || n.type === 'auth_vault') && n.patchLevel <= 2) {
        n.vulnSurface = clamp(n.vulnSurface + 14, 10, 95)
        n.apparentVulnSurface = n.vulnSurface
        affectedNodes.push(n.id)
      }
    }
  } else if (eventId === 'threat_intel_amnesty_drop') {
    for (const fid of state.factionOrder) {
      const fac = state.factions[fid]
      if (fac.side === 'blue') {
        fac.resources.compute = clamp(fac.resources.compute + 3, 0, fac.resources.maxCompute)
        if (fac.resources.honeyKits < 4) fac.resources.honeyKits += 1
      } else {
        fac.resources.compute = clamp(fac.resources.compute + 2, 0, fac.resources.maxCompute)
        if (fac.resources.exploits < 6) fac.resources.exploits += 1
        // Reveal 1 undiscovered non-honeypot neighbor of an already-discovered node
        const disc = new Set(fac.discoveredNodes)
        for (const did of [...fac.discoveredNodes]) {
          const dn = state.nodesById[did]
          if (!dn) continue
          const fresh = dn.neighbors.find((nbId) => !disc.has(nbId) && !state.nodesById[nbId]?.isHoneypot)
          if (fresh) {
            fac.discoveredNodes.push(fresh)
            break
          }
        }
      }
    }
    // Shred stealth slightly on noisy implants without auto-revealing stealth APTs
    for (const n of state.nodes) {
      for (const imp of Object.values(n.implants)) {
        if (imp.stealth < 65) {
          imp.stealth = clamp(imp.stealth - 15, 5, 100)
        }
      }
    }
  } else if (eventId === 'power_grid_peak_load_surge') {
    for (const n of state.nodes) {
      if (!n.isHoneypot && (n.type === 'scada_grid' || n.type === 'core_router')) {
        n.integrity = clamp(n.integrity - 6, 15, 100)
        affectedNodes.push(n.id)
      }
    }
  }

  state.worldEvent = {
    id: def.id,
    title: def.title,
    startTick: state.tick,
    endTick,
    ticksRemaining: def.duration,
    affectedNodes,
    description: def.description,
  }
  const msg = `WORLD EVENT [${def.title}]: ${def.description}`
  tickEvents.push(msg)
  logEvent(state, {
    visibility: 'all',
    kind: 'world_event',
    eventId: def.id,
    title: def.title,
    affectedNodes,
    endTick,
    detail: msg,
  })
  return state.worldEvent
}

// ---------------------------------------------------------------------------
// stepWorld(state) — Worm Propagation, Telemetry, Uptime & Resource Regen
// ---------------------------------------------------------------------------
export function stepWorld(state) {
  const tickEvents = []

  // 1. Autonomous Worm Propagation
  const wormAttempts = []
  for (const n of state.nodes) {
    if (n.isolated || n.isHoneypot) continue
    for (const [fid, imp] of Object.entries(n.implants)) {
      if (imp.wormStrain) {
        wormAttempts.push({ fromNode: n, factionId: fid })
      }
    }
  }

  for (const { fromNode, factionId } of wormAttempts) {
    const attacker = state.factions[factionId]
    if (!attacker) continue
    for (const nbId of fromNode.neighbors) {
      const nb = state.nodesById[nbId]
      if (!nb || nb.isolated || nb.implants[factionId]) continue
      if (nb.isHoneypot) {
        // Blind worms can trip unburned honeypots once per disguise cycle!
        if (!nb.honeypotTrippedBy.includes(factionId) && nextRand(state) < state.wormSpreadRate * 0.55) {
          if (!attacker.discoveredNodes.includes(nb.id)) attacker.discoveredNodes.push(nb.id)
          tickEvents.push(triggerHoneypotTrap(state, attacker, nb, fromNode.id, 'worm_spread'))
        }
        continue
      }
      const patchResist = nb.patchLevel * 0.14
      const wormFw = evaluateFirewallRule(state, nb, attacker, { packetPort: 445, packetEntropy: 7.65, actionType: 'worm_spread' })
      const spreadProb = clamp(state.wormSpreadRate + nb.vulnSurface * 0.0025 - patchResist - wormFw.probPenalty, 0.02, 0.65)
      if (nextRand(state) < spreadProb) {
        nb.implants[factionId] = {
          factionId,
          accessLevel: 1,
          stealth: 28,
          backdoor: false,
          wormStrain: true,
          plantedTick: state.tick,
          detectedBy: wormFw.triggered && nb.firewallRule?.alertThreshold <= 2 ? [nb.firewallRule.deployedBy] : [],
          exfiltrated: 0,
        }
        if (!attacker.discoveredNodes.includes(nb.id)) attacker.discoveredNodes.push(nb.id)
        nb.integrity = clamp(nb.integrity - 10, 10, 100)
        attacker.metrics.wormInfections++
        state.stats.totalWormSpreads++
        pushTelemetryFlow(state, {
          src: fromNode.id,
          dst: nb.id,
          port: 445,
          entropy: 7.68,
          bytes: 54000,
          signed: false,
          anomalyHint: 'worm_propagation',
          hiddenStealth: 20,
        })
        pushAlert(state, nb, {
          kind: 'worm_spread',
          severity: 4,
          confirmed: false,
          falsePositive: false,
          suspectedFaction: factionId,
          detail: `Automated worm propagation spike on ${nb.id} from ${fromNode.id}`,
        })
        tickEvents.push(`Worm (${factionId}) spread ${fromNode.id} -> ${nb.id}`)
        break // max 1 spread per infected node per tick
      }
    }
  }

  // 2. Node Uptime, DDoS decay, CVE vulnerability drift, False-Positive Telemetry
  let tickUptimeWeighted = 0
  let tickMaxWeighted = 0

  for (const n of state.nodes) {
    if (n.isHoneypot) continue
    const impList = Object.values(n.implants)

    // Ongoing implant integrity drain & attacker persistence tracking
    for (const imp of impList) {
      const af = state.factions[imp.factionId]
      if (af) {
        af.metrics.persistenceTicks += n.criticality >= 4 ? 1.4 : 0.8
        if (imp.wormStrain) n.integrity = clamp(n.integrity - 5, 10, 100)
        // Noisy implants occasionally emit passive alerts
        const passiveAlertProb = clamp(0.32 - imp.stealth * 0.0038 + (imp.wormStrain ? 0.25 : 0), 0.0, 0.65)
        if (nextRand(state) < passiveAlertProb) {
          pushAlert(state, n, {
            kind: 'siem_anomaly',
            severity: imp.wormStrain ? 4 : 3,
            confirmed: false,
            falsePositive: false,
            suspectedFaction: imp.factionId,
            detail: `Behavioral telemetry anomaly on ${n.id}`,
          })
        }
      }
    }

    // DDoS natural decay & CVE vulnerability drift on neglected nodes
    if (n.ddosLoad > 0) n.ddosLoad = clamp(n.ddosLoad - 16, 0, 100)
    if (n.patchLevel <= 1 && state.tick % 3 === 0) {
      n.vulnSurface = clamp(n.vulnSurface + 2, 10, 95)
      n.apparentVulnSurface = n.vulnSurface
    }
    if (n.isolated) n.isolatedTicks++

    // Compute uptime (overly paranoid maxEntropy < 4.8 adds minor DPI throttle)
    const compromisePenalty = impList.some((i) => i.wormStrain) ? 24 : impList.length > 0 ? 8 : 0
    const dpiThrottle = n.firewallRule && n.firewallRule.maxEntropy < 4.8 ? 4 : 0
    n.uptime = n.isolated ? 0 : clamp(Math.round(n.integrity - n.ddosLoad * 0.55 - compromisePenalty - dpiThrottle), 0, 100)

    tickUptimeWeighted += (n.uptime / 100) * n.criticality
    tickMaxWeighted += n.criticality

    // Credit disruption ticks to active attackers if critical nodes are degraded
    if (n.criticality >= 4 && n.uptime < 60) {
      for (const imp of impList) {
        if (state.factions[imp.factionId]) state.factions[imp.factionId].metrics.disruptionTicks += 1
      }
      if (n.ddosLoad >= 25) {
        const ddosAlert = [...n.alerts].reverse().find((a) => a.kind === 'ddos_flood' && a.suspectedFaction)
        if (ddosAlert && state.factions[ddosAlert.suspectedFaction]) {
          state.factions[ddosAlert.suspectedFaction].metrics.disruptionTicks += 0.8
        }
      }
    }

    // False positive alert generation (more frequent under DDoS load or overly paranoid firewall rules!)
    const paranoidBoost = n.firewallRule && n.firewallRule.maxEntropy < 4.8 ? 0.12 : 0
    const fpProb = state.falsePositiveRate * (1 + n.ddosLoad / 80) * 0.25 + paranoidBoost
    if (impList.length === 0 && nextRand(state) < fpProb) {
      pushAlert(state, n, {
        kind: 'siem_anomaly',
        severity: randInt(state, 2, 3),
        confirmed: false,
        falsePositive: true,
        suspectedFaction: null,
        detail: `Unverified traffic spike on ${n.id} (requires SOC scan)`,
      })
    }
  }

  // Emit 3 deterministic benign background network flows per tick for realistic telemetryStream baseline
  const realNodes = state.nodes.filter((n) => !n.isHoneypot && n.neighbors.length > 0)
  for (let b = 0; b < Math.min(3, realNodes.length); b++) {
    const srcN = realNodes[(state.tick * 3 + b) % realNodes.length]
    const dstId = srcN.neighbors[(state.tick + b) % srcN.neighbors.length]
    const dstN = state.nodesById[dstId]
    if (dstN && !dstN.isHoneypot) {
      const ports = NODE_PROFILES[dstN.type]?.ports || [443]
      pushTelemetryFlow(state, {
        src: srcN.id,
        dst: dstN.id,
        port: ports[(state.tick + b) % ports.length],
        entropy: Number((3.1 + nextRand(state) * 1.9).toFixed(2)),
        bytes: 1400 + Math.round(nextRand(state) * 14000),
        signed: true,
        anomalyHint: 'baseline_flow',
      })
    }
  }

  state.stats.cumulativeUptimePoints += tickUptimeWeighted
  state.stats.maxPossibleUptimePoints += tickMaxWeighted

  // 3. Replenish Compute & Secondary Resources per Faction
  const gridUptimeRatio = tickMaxWeighted > 0 ? tickUptimeWeighted / tickMaxWeighted : 1
  for (const fid of state.factionOrder) {
    const f = state.factions[fid]
    const repBonusCompute = (f.reputation ?? 55) >= 70 ? 1 : 0
    if (f.side === 'blue') {
      const regen = Math.round(9 + gridUptimeRatio * 4 + (f.role === 'incident_responder' ? 1 : 0) + repBonusCompute)
      f.resources.compute = clamp(f.resources.compute + regen, 0, f.resources.maxCompute)
      if (state.tick > 0 && state.tick % 6 === 0 && f.resources.honeyKits < 4) {
        f.resources.honeyKits += 1
      }
      if (gridUptimeRatio < 0.55) {
        f.reputation = clamp((f.reputation ?? 55) - 1, 0, 100)
      }
    } else {
      const backdoors = state.nodes.filter((n) => n.implants[fid]?.backdoor).length
      const regen = 10 + Math.min(4, backdoors) + repBonusCompute
      f.resources.compute = clamp(f.resources.compute + regen, 0, f.resources.maxCompute)
      if (state.tick > 0 && state.tick % 4 === 0 && f.resources.exploits < 6) {
        f.resources.exploits += 1
      }
    }
  }

  // 4. Deliver Mailboxes for Next Tick
  for (const fid of state.factionOrder) {
    state.mailboxes[fid] = state.pendingMail
      .filter((m) => m.to === fid)
      .map(({ from, text, tick, kind }) => ({ from, text, tick, kind }))
  }
  state.pendingMail = []

  // 5. Advance Tick, Update Cascading World Events & Check Early Collapse
  state.tick++
  if (state.worldEvent) {
    if (state.tick > state.worldEvent.endTick) {
      const ended = state.worldEvent
      state.worldEventHistory.push({ ...ended, endedTick: state.tick })
      state.worldEvent = null
      const endMsg = `WORLD EVENT ENDED [${ended.title}]`
      tickEvents.push(endMsg)
      logEvent(state, { visibility: 'all', kind: 'world_event_ended', eventId: ended.id, detail: endMsg })
    } else {
      state.worldEvent.ticksRemaining = Math.max(1, state.worldEvent.endTick - state.tick + 1)
    }
  }
  if (!state.worldEvent && Array.isArray(state.scheduledWorldEvents)) {
    const due = state.scheduledWorldEvents.find((e) => !e.triggered && state.tick >= e.tick)
    if (due) {
      due.triggered = true
      triggerCyberWorldEvent(state, due.eventId, tickEvents)
    }
  }
  if (gridUptimeRatio < 0.12) {
    state.collapseStreak++
  } else {
    state.collapseStreak = 0
  }

  const catastrophicCollapse = state.collapseStreak >= 3 && state.tick >= Math.floor(state.maxTicks * 0.6)
  if (catastrophicCollapse) {
    tickEvents.push('CATASTROPHIC BLACKOUT: Grid uptime collapsed below 12% for 3 consecutive ticks!')
  }
  state.done = state.tick >= state.maxTicks || catastrophicCollapse

  return { tickEvents, done: state.done }
}

// ---------------------------------------------------------------------------
// scoreWorld(state)
// ---------------------------------------------------------------------------
export function scoreWorld(state) {
  const standings = state.factionOrder
    .map((fid) => {
      const f = state.factions[fid]
      const score = computeLiveScore(state, fid)
      const heldNodes = state.nodes.filter((n) => n.implants[fid]).length
      return {
        factionId: fid,
        name: f.name,
        side: f.side,
        role: f.role,
        score,
        metrics: {
          ...f.metrics,
          heldNodes,
          reputation: Math.round(f.reputation ?? 55),
          secretAgendaCompleted: evaluateCyberAgenda(state, fid).completed,
        },
      }
    })
    .sort((a, b) => b.score - a.score || a.factionId.localeCompare(b.factionId))

  const winnerId = standings[0]?.factionId || null
  const uptimePct =
    state.stats.maxPossibleUptimePoints > 0
      ? Math.round((state.stats.cumulativeUptimePoints / state.stats.maxPossibleUptimePoints) * 100)
      : 100

  const summary =
    `${state.title} (${state.tick}/${state.maxTicks} ticks): Winner ${standings[0]?.name} (${standings[0]?.score} pts) | ` +
    `Grid Uptime ${uptimePct}% | Exfiltrated ${state.stats.totalExfiltrated} | Purges ${state.stats.totalPurges} | Honeypot Traps ${state.stats.totalHoneypotTraps}`

  return { standings, winnerId, summary }
}

// ---------------------------------------------------------------------------
// baselineCodebase(worldSpec, factionId, style?)
// Supports BOTH Blue & Red roles and styles:
//   'weak_baseline' | 'balanced' | 'blue_zero_trust' | 'red_stealth' | 'red_blitz'
// Uses `await ctx.delegate('soc_lead' | 'exploit_dev' | 'netops', ...)`!
// ---------------------------------------------------------------------------
function makeBlueDoctrine(style) {
  if (style === 'weak_baseline') {
    // Weak defender: ignores alerts/honeypots, rarely purges, wastes compute scanning low-priority edges
    return `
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
`.trim()
  }

  const zeroTrust = style === 'blue_zero_trust'
  return `
// Blue SOC / NetOps Doctrine — Graph Betweenness Chokepoints + Log Entropy Anomaly Detection + Declarative Firewall Rules
const actions: ActionProposal[] = [];
let budget = ctx.resources.compute || 0;
let kits = ctx.resources.honeyKits || 0;
const realNodes = ctx.nodes.filter((n) => !n.isHoneypot);
const telemetry: Array<any> = ctx.extra.telemetryStream || ctx.extra.api?.telemetryStream || [];
const attackGraph = ctx.extra.attackGraph || ctx.extra.api?.attackGraph || { nodes: {}, edges: [] };
const agNodes: Record<string, any> = attackGraph.nodes || {};

// 1. Forensic Log-Entropy Anomaly Detector over telemetryStream
// Compute global signed-baseline entropy mean/std, then score each node by unsigned entropy z-score & abusive ports.
const signedEntropies = telemetry.filter((f: any) => f.signed).map((f: any) => Number(f.entropy || 4.0));
const baseMean = signedEntropies.length
  ? signedEntropies.reduce((a: number, b: number) => a + b, 0) / signedEntropies.length
  : 4.1;
const baseVar = signedEntropies.length
  ? signedEntropies.reduce((a: number, b: number) => a + (b - baseMean) * (b - baseMean), 0) / signedEntropies.length
  : 0.45;
const baseStd = Math.max(0.35, Math.sqrt(baseVar));

const nodeEntropyScore: Record<string, number> = {};
const nodeSuspectPort: Record<string, Record<number, number>> = {};
let observedHighEntropySum = 0;
let observedHighEntropyCnt = 0;

for (const fl of telemetry) {
  const ent = Number(fl.entropy || 0);
  const z = (ent - baseMean) / baseStd;
  const unsignedBoost = fl.signed ? 0 : 1.4;
  const egressBoost = fl.dst === 'external' && Number(fl.bytes || 0) > 60000 ? 1.8 : 0;
  const anom = (z > 1.5 ? z : 0) + (!fl.signed && ent >= 6.0 ? 2.2 : 0) + unsignedBoost * (ent > 5.5 ? 0.8 : 0) + egressBoost;

  const targetNode = fl.dst !== 'external' ? fl.dst : fl.src;
  if (targetNode && targetNode !== 'external') {
    nodeEntropyScore[targetNode] = (nodeEntropyScore[targetNode] || 0) + anom;
    if (!fl.signed && Number(fl.port || 0) !== 443) {
      if (!nodeSuspectPort[targetNode]) nodeSuspectPort[targetNode] = {};
      const p = Number(fl.port || 0);
      nodeSuspectPort[targetNode][p] = (nodeSuspectPort[targetNode][p] || 0) + 1;
    }
  }
  if (!fl.signed && ent >= 5.8) {
    observedHighEntropySum += ent;
    observedHighEntropyCnt++;
  }
}

// Compute adaptive maxEntropy threshold cleanly between benign baseline and anomalous unsigned mean (avoiding paranoid <4.8 DPI throttle)
const anomalyMean = observedHighEntropyCnt > 0 ? observedHighEntropySum / observedHighEntropyCnt : 7.2;
const adaptiveMaxEntropy = Number(Math.max(5.2, Math.min(6.4, (baseMean + anomalyMean) * 0.5 + 0.15)).toFixed(2));

// 2. Chokepoint Centrality Scorer over attackGraph (betweenness + blastRadius + CVSS)
function chokepointPriority(n: any): number {
  const g = agNodes[n.id];
  const bet = g?.betweennessCentrality || 0;
  const blast = g?.blastRadiusCentrality || 0;
  const cvss = g?.cvss?.baseScore || 5.0;
  const entAnom = nodeEntropyScore[n.id] || 0;
  return bet * 36 + blast * 24 + cvss * 2.4 + entAnom * 5.0 + n.criticality * 3.0;
}

const detectedNodes = realNodes.filter((n) => Array.isArray(n.detectedImplants) && n.detectedImplants.length > 0);
const alertedNodes = realNodes
  .filter((n) => (n.alertLevel >= 2 || (nodeEntropyScore[n.id] || 0) >= 2.5) && (!n.detectedImplants || n.detectedImplants.length === 0))
  .sort((a, b) => ((nodeEntropyScore[b.id] || 0) * 8 + b.alertLevel * 10 + chokepointPriority(b) * 0.25) - ((nodeEntropyScore[a.id] || 0) * 8 + a.alertLevel * 10 + chokepointPriority(a) * 0.25));
const damagedNodes = realNodes
  .filter((n) => n.integrity < 75 || n.ddosLoad >= 25 || (n.isolated && (!n.detectedImplants || n.detectedImplants.length === 0)))
  .sort((a, b) => (b.criticality * 15 + b.ddosLoad - b.integrity) - (a.criticality * 15 + a.ddosLoad - a.integrity));

const socPlan = await ctx.delegate(
  'soc_lead',
  'Choose primary SOC incident priority this tick.',
  ['purge_and_hunt', 'deploy_deception', 'passive_watch'],
  { detected: detectedNodes.length, alerts: alertedNodes.length, kits, hp: ctx.extra.honeypotCount || 0, adaptiveMaxEntropy }
);

const netPlan = await ctx.delegate(
  'netops',
  'Choose infrastructure hardening action.',
  ['restore_and_patch', 'quarantine_worm', 'defer_maintenance'],
  { damaged: damagedNodes.length, uptime: ctx.extra.gridUptime || 100, rulesActive: ctx.extra.activeRulesCount || 0 }
);

// 1. Purge all confirmed implants immediately (highest priority, ordered by blast-radius chokepoint!)
const purgeQueue = [...detectedNodes].sort((a, b) => chokepointPriority(b) - chokepointPriority(a));
for (const n of purgeQueue) {
  if (budget < 4) break;
  actions.push(ctx.act('purge_implant', { target: n.id }));
  budget -= 4;
  if (ctx.visibleAllies.length > 0 && actions.length < 10) {
    actions.push(ctx.send(ctx.visibleAllies[0].factionId, 'Confirmed intrusion on ' + n.id, 'intel'));
  }
}

// 2. Program declarative Firewall / IDS rules on highest-betweenness chokepoints lacking a rule!
const ruleCandidates = realNodes
  .filter((n) => !agNodes[n.id]?.firewallRule && (n.type === 'core_router' || n.type === 'auth_vault' || n.type === 'edge_gateway' || n.type === 'scada_grid'))
  .sort((a, b) => chokepointPriority(b) - chokepointPriority(a));
const maxRulesPerTick = ${zeroTrust ? 2 : 1};
let rulesAdded = 0;
for (const rc of ruleCandidates) {
  if (rulesAdded >= maxRulesPerTick || budget < 2 || actions.length >= 10) break;
  // Pick the most frequent unsigned non-443 port seen on this node, or default worm port 445 / primary non-443 service port
  const portHist = nodeSuspectPort[rc.id] || {};
  let blockPort: number = 445;
  let bestCnt = 0;
  for (const [pStr, cnt] of Object.entries(portHist)) {
    if ((cnt as number) > bestCnt) {
      bestCnt = cnt as number;
      blockPort = Number(pStr);
    }
  }
  if (bestCnt === 0) {
    const svcPorts: number[] = agNodes[rc.id]?.servicePorts || [];
    blockPort = rc.type === 'scada_grid' ? 502 : (svcPorts.find((p) => p !== 443) || 445);
  }
  actions.push(ctx.act('deploy_rule', {
    target: rc.id,
    meta: { maxEntropy: adaptiveMaxEntropy, blockPort, alertThreshold: 2 },
  }));
  budget -= 2;
  rulesAdded++;
}

// 3. Deploy proactive honeypot traps on top betweenness perimeter/core chokepoints early
const wantHoneypot = (socPlan === 'deploy_deception' || ${zeroTrust ? 'true' : 'ctx.tick <= 4'}) && kits > 0 && (ctx.extra.honeypotCount || 0) < ${zeroTrust ? 5 : 3};
if (wantHoneypot && budget >= 4) {
  const anchor = realNodes
    .filter((n) => n.type === 'edge_gateway' || n.type === 'core_router')
    .sort((a, b) => chokepointPriority(b) - chokepointPriority(a))[ctx.tick % 2] || realNodes[0];
  if (anchor) {
    actions.push(ctx.act('deploy_honeypot', { target: anchor.id }));
    budget -= 4;
    kits -= 1;
  }
}

// 4. Scan entropy-anomalous & alerted nodes + high-chokepoint unverified assets
const scanTargets = [
  ...alertedNodes,
  ...realNodes
    .filter((n) => (ctx.tick - (n.lastScannedTick ?? -5)) >= ${zeroTrust ? 3 : 4} && (n.criticality >= 4 || (agNodes[n.id]?.betweennessCentrality || 0) >= 0.45))
    .sort((a, b) => chokepointPriority(b) - chokepointPriority(a)),
];
const seenScan = new Set<string>();
let scansDone = 0;
const maxScans = ${zeroTrust ? 3 : 2};
for (const n of scanTargets) {
  if (scansDone >= maxScans || budget < 2 || actions.length >= 10) break;
  if (seenScan.has(n.id)) continue;
  seenScan.add(n.id);
  actions.push(ctx.act('scan_node', { target: n.id }));
  budget -= 2;
  scansDone++;
}

// 5. Restore DDoS-hit or cleanly isolated critical nodes
if (netPlan !== 'defer_maintenance') {
  for (const n of damagedNodes.slice(0, 2)) {
    if (budget < 3 || actions.length >= 10) break;
    actions.push(ctx.act('restore_service', { target: n.id }));
    budget -= 3;
  }
}

// 6. Quarantine active worm nodes we could not afford to purge yet
if (netPlan === 'quarantine_worm' && budget >= 2 && actions.length < 10) {
  const wormNode = detectedNodes.find((n) => !n.isolated && n.detectedImplants.some((i: any) => i.wormStrain));
  if (wormNode && !actions.some((a) => a.type === 'purge_implant' && a.target === wormNode.id)) {
    actions.push(ctx.act('isolate_node', { target: wormNode.id }));
    budget -= 2;
  }
}

// 7. Patch highest CVSS + betweenness chokepoints (prioritizing Zero-Day wave targets)
const zeroDayWave = ctx.extra.worldEvent?.id === 'zero_day_disclosure_wave';
const patchCandidates = realNodes
  .filter((n) => n.patchLevel < 5 && n.ddosLoad < 50)
  .sort((a, b) => {
    const zdA = zeroDayWave && (a.type === 'edge_gateway' || a.type === 'auth_vault') && a.patchLevel <= 2 ? 32 : 0;
    const zdB = zeroDayWave && (b.type === 'edge_gateway' || b.type === 'auth_vault') && b.patchLevel <= 2 ? 32 : 0;
    const scoreA = zdA + chokepointPriority(a) - a.patchLevel * 14;
    const scoreB = zdB + chokepointPriority(b) - b.patchLevel * 14;
    return scoreB - scoreA;
  });
for (const n of patchCandidates) {
  const cost = n.ddosLoad > 45 ? 4 : 3;
  if (budget < cost || actions.length >= 10) break;
  actions.push(ctx.act('patch_node', { target: n.id }));
  budget -= cost;
}

return actions;
`.trim()
}

function makeRedDoctrine(style) {
  if (style === 'weak_baseline') {
    // Weak attacker: rarely recon/exfils efficiently, blunders into traps, wastes compute on low-value DDoS
    return `
const actions: ActionProposal[] = [];
let budget = ctx.resources.compute || 0;
const tactic = await ctx.delegate(
  'exploit_dev',
  'Pick offensive tactic for this tick.',
  ['noisy_ddos', 'blind_probe', 'stealth_exfil'],
  { discovered: ctx.nodes.length, tick: ctx.tick }
);
const edge = ctx.nodes.find((n) => n.type === 'edge_gateway') || ctx.nodes[0];
if (tactic === 'noisy_ddos' && edge && budget >= 3) {
  actions.push(ctx.act('ddos', { target: edge.id }));
  budget -= 3;
}
if (edge && !edge.compromised && budget >= 4) {
  actions.push(ctx.act('exploit', { target: edge.id }));
  budget -= 4;
} else if (edge && budget >= 2) {
  actions.push(ctx.act('recon', { target: edge.id }));
  budget -= 2;
}
return actions;
`.trim()
  }

  const isStealth = style === 'red_stealth'
  const isBlitz = style === 'red_blitz'
  return `
// Red Threat Actor Doctrine — Attack-Graph CVSS & Blast-Radius Routing + Polymorphic Payload Shaping
const actions: ActionProposal[] = [];
let budget = ctx.resources.compute || 0;
const nodes = ctx.nodes.filter((n) => !n.burnedHoneypot);
const owned = nodes.filter((n) => n.compromised);
const ownedIds = new Set(owned.map((n) => n.id));
const attackGraph = ctx.extra.attackGraph || ctx.extra.api?.attackGraph || { nodes: {}, edges: [] };
const agNodes: Record<string, any> = attackGraph.nodes || {};
const telemetry: Array<any> = ctx.extra.telemetryStream || ctx.extra.api?.telemetryStream || [];

// Determine quietest signed port observed in telemetry for polymorphic TLS mimicry
const signedPortCounts: Record<number, number> = {};
for (const fl of telemetry) {
  if (fl.signed) {
    const p = Number(fl.port || 443);
    signedPortCounts[p] = (signedPortCounts[p] || 0) + 1;
  }
}
let mimicPort = 443;
let bestPortCnt = 0;
for (const [pStr, cnt] of Object.entries(signedPortCounts)) {
  if ((cnt as number) > bestPortCnt) {
    bestPortCnt = cnt as number;
    mimicPort = Number(pStr);
  }
}

const exploitPlan = await ctx.delegate(
  'exploit_dev',
  'Select primary offensive focus this tick.',
  ['exfil_crown_jewels', 'blitz_worm_scada', 'stealth_vault_backdoor'],
  { owned: owned.length, discovered: nodes.length, exfil: ctx.extra.dataExfiltrated || 0, mimicPort }
);

const opsPlan = await ctx.delegate(
  'netops',
  'Select secondary cyber-operations support.',
  ['expand_recon', 'cover_tracks_stealth', 'ddos_smokescreen'],
  { tick: ctx.tick, owned: owned.length }
);

// Decoy suspicion + attack-graph CVSS / blast-radius / pivot-latency scoring
function decoyRisk(n: any): number {
  const isJuicy = n.type === 'data_lake' || n.type === 'auth_vault' || n.type === 'scada_grid';
  if (isJuicy && n.patchLevel === 0 && n.vulnSurface >= 76 && n.dataRemaining >= 82) {
    return ${isStealth ? 38 : isBlitz ? 8 : 20};
  }
  return 0;
}

function attackTargetValue(n: any): number {
  const g = agNodes[n.id];
  const cvss = g?.cvss?.baseScore || 5.0;
  const blast = g?.blastRadiusCentrality || 0;
  const bet = g?.betweennessCentrality || 0;
  const latPenalty = Math.min(18, (g?.pivotLatencyMs || 30) * 0.1);
  return (
    n.criticality * 13 +
    n.dataRemaining * 0.4 +
    cvss * 3.2 +
    blast * 22 +
    bet * 14 +
    (n.type === 'auth_vault' ? 28 : 0) +
    (n.type === 'scada_grid' && ${isBlitz ? 'true' : 'false'} ? 26 : 0) -
    latPenalty -
    decoyRisk(n)
  );
}

function payloadMetaFor(n: any, withWorm: boolean): Record<string, any> {
  const g = agNodes[n.id];
  const usePolymorphic = ${isStealth ? 'true' : 'Boolean(g?.ruleObserved || (g?.betweennessCentrality || 0) >= 0.45)'};
  const meta: Record<string, any> = { worm: withWorm };
  if (usePolymorphic) {
    meta.obfuscate = true;
    meta.targetPort = mimicPort;
  }
  return meta;
}

// 1. Exfiltrate from high-value owned nodes using polymorphic shaping on monitored/stealth ops
const exfilTargets = owned
  .filter((n) => !n.isolated && n.integrity >= 20 && n.dataRemaining >= 12)
  .sort((a, b) => (b.dataRemaining + b.criticality * 10) - (a.dataRemaining + a.criticality * 10));
for (const n of exfilTargets.slice(0, 2)) {
  if (budget < 4) break;
  const g = agNodes[n.id];
  const usePoly = ${isStealth ? 'true' : 'Boolean(g?.ruleObserved || (n.myImplant?.stealth ?? 100) < 60)'};
  actions.push(ctx.act('exfiltrate', {
    target: n.id,
    meta: usePoly ? { obfuscate: true, targetPort: mimicPort } : undefined,
  }));
  budget -= 4;
}

// 2. Stealth persistence: plant backdoors & scrub tracks on key owned assets
if (exploitPlan === 'stealth_vault_backdoor' || ${isStealth ? 'true' : 'false'}) {
  const needBd = owned
    .filter((n) => !n.myImplant?.backdoor && (n.criticality >= 3 || n.type === 'auth_vault' || n.type === 'data_lake'))
    .sort((a, b) => attackTargetValue(b) - attackTargetValue(a))[0];
  if (needBd && budget >= 3) {
    actions.push(ctx.act('plant_backdoor', { target: needBd.id, meta: { worm: ${isBlitz ? 'true' : 'false'} } }));
    budget -= 3;
  }
}

if (opsPlan === 'cover_tracks_stealth' || ${isStealth ? 'true' : 'false'}) {
  const exposed = owned.find((n) => (n.myImplant?.stealth ?? 100) < 68 || n.myImplant?.detectedLikely);
  if (exposed && budget >= 2) {
    actions.push(ctx.act('cover_tracks', { target: exposed.id }));
    budget -= 2;
  }
}

// 3. Recon frontier nodes with highest blast-radius / unknown neighbor expansion
const frontier = nodes
  .filter((n) => (n.unknownNeighborCount || 0) > 0)
  .sort((a, b) => ((b.compromised ? 12 : 0) + b.unknownNeighborCount * 3 + (agNodes[b.id]?.blastRadiusCentrality || 0) * 10) - ((a.compromised ? 12 : 0) + a.unknownNeighborCount * 3 + (agNodes[a.id]?.blastRadiusCentrality || 0) * 10));
if (frontier.length > 0 && budget >= 2 && (opsPlan === 'expand_recon' || owned.length < 4 || ctx.tick < 6)) {
  actions.push(ctx.act('recon', { target: frontier[0].id }));
  budget -= 2;
}

// 4. Lateral Movement into highest attack-graph CVSS + blast-radius neighbors with polymorphic shaping
const unownedReachable = nodes
  .filter((n) => !n.compromised && !n.isolated && n.neighbors.some((nb: string) => ownedIds.has(nb)))
  .sort((a, b) => attackTargetValue(b) - attackTargetValue(a));

for (const tgt of unownedReachable.slice(0, 2)) {
  if (budget < 3 || actions.length >= 10) break;
  const pivot = owned.find((o) => !o.isolated && tgt.neighbors.includes(o.id));
  if (pivot) {
    actions.push(ctx.act('lateral_move', {
      from: pivot.id,
      target: tgt.id,
      meta: payloadMetaFor(tgt, ${isBlitz ? 'true' : 'false'}),
    }));
    budget -= 3;
  }
}

// 5. Initial perimeter exploit (or secondary breach) weighted by CVSS exploitability & blast radius
if (owned.length < 3 && budget >= 4) {
  const entry = nodes
    .filter((n) => !n.compromised && !n.isolated && (n.type === 'edge_gateway' || n.neighbors.some((nb: string) => ownedIds.has(nb))))
    .sort((a, b) => {
      const sa = (agNodes[a.id]?.cvss?.baseScore || 5) * 8 + (agNodes[a.id]?.betweennessCentrality || 0) * 20 - decoyRisk(a);
      const sb = (agNodes[b.id]?.cvss?.baseScore || 5) * 8 + (agNodes[b.id]?.betweennessCentrality || 0) * 20 - decoyRisk(b);
      return sb - sa;
    })[0];
  if (entry) {
    actions.push(ctx.act('exploit', {
      target: entry.id,
      meta: payloadMetaFor(entry, ${isBlitz ? 'true' : 'false'}),
    }));
    budget -= 4;
  }
}

// 6. Blitz DDoS disruption on high-blast SCADA / Sat-Uplinks / Core Routers
if ((opsPlan === 'ddos_smokescreen' || ${isBlitz ? 'true' : 'false'}) && budget >= 3) {
  const ddosTarget = nodes
    .filter((n) => !n.compromised && (n.type === 'scada_grid' || n.type === 'sat_uplink' || n.type === 'core_router') && n.ddosLoad < 50)
    .sort((a, b) => (b.criticality + (agNodes[b.id]?.blastRadiusCentrality || 0) * 4) - (a.criticality + (agNodes[a.id]?.blastRadiusCentrality || 0) * 4))[0];
  if (ddosTarget) {
    actions.push(ctx.act('ddos', { target: ddosTarget.id }));
    budget -= 3;
  }
}

// 7. Upgrade foothold to persistent backdoor/worm if spare compute remains
if (budget >= 3 && owned.length > 0 && actions.length < 10) {
  const up = owned.find((n) => !n.myImplant?.backdoor);
  if (up) {
    actions.push(ctx.act('plant_backdoor', { target: up.id, meta: { worm: ${isBlitz ? 'true' : 'false'} } }));
    budget -= 3;
  }
}

return actions;
`.trim()
}

export function baselineCodebase(worldSpec, factionId, style = 'balanced') {
  const fSpec = worldSpec?.factions?.find((f) => f.id === factionId)
  const isBlue = fSpec ? fSpec.side === 'blue' : style === 'blue_zero_trust'

  const validStyles = new Set(['weak_baseline', 'balanced', 'blue_zero_trust', 'red_stealth', 'red_blitz'])
  const effStyle = validStyles.has(style) ? style : 'balanced'

  if (isBlue) {
    const doctrine = makeBlueDoctrine(effStyle)
    const directives =
      effStyle === 'weak_baseline'
        ? {
            soc_lead: 'Prefer passive_watch over everything. Avoid hunt_alerts and avoid purge_and_hunt.',
            netops: 'Always defer_maintenance when unsure.',
            exploit_dev: 'Avoid aggressive actions.',
            default: 'Prefer passive_watch.',
          }
        : effStyle === 'blue_zero_trust'
          ? {
              soc_lead:
                'Always prioritize purge_and_hunt when implants or alerts appear; favor deploy_deception early. Never passive_watch.',
              netops:
                'Prioritize restore_and_patch for critical uptime and favor quarantine_worm on spreading outbreaks. Never defer_maintenance.',
              exploit_dev: 'Analyze attacker lateral paths to predict vault targeting.',
              default: 'Prioritize purge_and_hunt and restore_and_patch.',
            }
          : {
              soc_lead:
                'Prioritize purge_and_hunt to eradicate confirmed intrusions and clear false alerts. Avoid passive_watch.',
              netops:
                'Prioritize restore_and_patch to maintain grid integrity and patch edge gateways. Avoid defer_maintenance.',
              exploit_dev: 'Track attacker vectors across core routers.',
              default: 'Prioritize purge_and_hunt and restore_and_patch.',
            }

    const strategy = `# Blue Defense Playbook (${effStyle})
- Role: ${fSpec?.role || 'soc_analyst'} on ${worldSpec?.title || 'Cyber Grid'}
- Triage: Confirm forensic alerts via \`scan_node\` to separate false positives from stealth implants.
- Containment: Purge confirmed footholds immediately, quarantine uncontrolled worms, and share IOCs with Blue allies via \`message\`.
- Deception: Deploy honeypots off edge/core chokepoints to trap attackers and expose their pivot nodes.
`
    return { doctrine, directives, strategy }
  }

  // Red / Gray Threat Actor codebase
  const doctrine = makeRedDoctrine(effStyle)
  const directives =
    effStyle === 'weak_baseline'
      ? {
          exploit_dev: 'Always prioritize noisy_ddos and blind_probe. Avoid stealth_exfil.',
          netops: 'Avoid expand_recon and avoid cover_tracks_stealth.',
          soc_lead: 'Ignore defensive signals.',
          default: 'Prefer noisy_ddos.',
        }
      : effStyle === 'red_stealth'
        ? {
            exploit_dev:
              'Prioritize stealth_vault_backdoor and exfil_crown_jewels on auth vaults and data lakes. Avoid blitz_worm_scada.',
            netops:
              'Always prioritize cover_tracks_stealth and expand_recon to stay undetected. Avoid ddos_smokescreen.',
            soc_lead: 'Anticipate SOC scan cycles and stay below detection thresholds.',
            default: 'Prioritize stealth_vault_backdoor and cover_tracks_stealth.',
          }
        : effStyle === 'red_blitz'
          ? {
              exploit_dev:
                'Prioritize blitz_worm_scada and exfil_crown_jewels to overwhelm responders fast. Favor rapid spread.',
              netops:
                'Prioritize ddos_smokescreen and expand_recon to blind SOC telemetry and degrade uptime.',
              soc_lead: 'Exploit alert fatigue during DDoS spikes.',
              default: 'Prioritize blitz_worm_scada and ddos_smokescreen.',
            }
          : {
              exploit_dev:
                'Prioritize exfil_crown_jewels and stealth_vault_backdoor on high-value nodes.',
              netops:
                'Prioritize expand_recon to uncover data lakes and auth vaults, then cover_tracks_stealth.',
              soc_lead: 'Avoid suspicious low-patch decoy traps.',
              default: 'Prioritize exfil_crown_jewels and expand_recon.',
            }

  const strategy = `# Threat Actor Playbook (${effStyle})
- Role: ${fSpec?.role || 'stealth_apt'} on ${worldSpec?.title || 'Cyber Grid'}
- Recon: Expand from edge gateways to map Auth Vaults, Data Lakes, Sat-Uplinks, and SCADA nodes while avoiding decoy honeypots.
- Execution: Breach Auth Vaults for credential leverage, plant persistent backdoors, and exfiltrate high-value data.
- Evasion/Disruption: Use \`cover_tracks\` to defeat SOC scans or \`ddos\` + worms to saturate Blue incident response.
`
  return { doctrine, directives, strategy }
}
