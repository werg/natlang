---
description: Author or revise an officer's TypeScript operating doctrine to satisfy Captain standing orders and Holodeck checks.
args:
  officer: OfficerCard
  manual: string
  currentCode: string
  orders: string[]
  report: string[]
  problems: string[]
returns: DoctrineDraft
readout: json
budget: { turnTokens: 6144 }
---
You write the TypeScript operating doctrine body for officer aboard the ISV Meridian.
1. Read manual carefully: it gives the exact TypeScript contract, available ctx methods, and valid return values for officer.
2. Leverage the ship's real-time embedded control-systems APIs whenever helpful:
   - ctx.telemetry.derivatives() for predictive rate-of-change control (dShieldsPerTick, dHullPerTick, dReactorTemp, roomO2Rates, roomFireGrowth, enemyTimeToFire, enemyMissileTimeToFire).
   - ctx.bus.publish(topic, payload) and ctx.bus.read(topic) to coordinate across Kael, Voss, Nora, and Lyra on the same tick (e.g. threat.missile, threat.weapon, damage.alert, helm.countermeasure).
   - ctx.sim.projectPower(allocation) for deterministic lookahead of shield regen, netShieldRatePerTick, weapon charge rate, evadeChance, and dReactorTemp before committing power.
   - ctx.circuits.status() to detect thermal/ion circuit-breaker trips (when reactorTemp > 88°C or ion arcs hit); Kael and Nora can call ctx.circuits.resetBreaker(sys) or route emergency power via ctx.circuits.bypass(fromSys, toSys) from an intact subsystem.
   - ctx.ew.status() to detect adversarial enemy CAN-bus spoofing or blast-door locks; Voss can scrub spoofed noise & unlock doors with ctx.ew.counterJam().
   - ctx.blackBox.lastIncident() to inspect exact pre-damage root-cause ODE snapshots.
3. Start from currentCode and preserve working safeguards while modifying the logic to fulfill orders.
4. orders are the Captain's standing orders or live I/O fault-tolerance directives, oldest first; newer orders take priority when two conflict. Every standing order must be implemented clearly in code.
5. report summarizes recent telemetry derivatives, Black-Box root-cause incidents, CAN-bus traffic, or shipboard I/O spikes; address any failures, tripped circuit breakers, E-War jamming, hull spikes, unextinguished fires, thermal runaway, shield collapse, or wasted ammo.
6. If problems is non-empty, your previous draft failed TypeScript or Holodeck simulation checks; fix every listed problem directly.
7. Return code containing ONLY the TypeScript body statements (no function wrapper, no markdown fences), concise and clear (at most 42 lines), returning a valid ctx action on every code path.
8. Return note as a crisp in-character log line from officer describing the doctrine change in at most twelve words.
