# Formal Deduction & Consensus Playbook (`forensic-syndicate`, `byzantine-mesh`, `bug-bounty-duel`)

Use this playbook whenever victory requires exact logical elimination, graph reachability constraints, cryptographic equivocation proofs, witness/ledger cross-referencing, or differential bug verification under steep false-positive penalties.

## 1. Never Act on Unverified Rumors or Single-Signal Shortcuts
- False indictments (`-45`), false quarantines (`-30`), corrupted commits (`-55`), and over-broad regression guards (`-24`) are catastrophic.
- Always establish mathematical proof before filing irreversible commitments.

## 2. Temporal-Spatial Alibi CSP (`forensic-syndicate`)
- Use `ctx.nodes` `travelTimes` (or `ctx.lib.shortestPath`) to test physical feasibility: a suspect verified at `(roomA, tickA)` cannot reach `(roomB, tickB)` whenever `dist(roomA, roomB) > |tickA - tickB|`.
- Eliminate innocent suspects via `verify_alibi` at `crimeTick`, prove the culprit whose physical badge contradicts their claimed alibi, cross-check `casebook` witnesses against verified anchors to reject bribed witnesses, and ONLY THEN cross-reference `decryptedLedgers` against `provenCulprit` (ignoring high-value innocent decoy wires!) to pinpoint `accomplice` and `method`.

## 3. Cryptographic BFT Proofs & Quorum Certificates (`byzantine-mesh`)
- Always cross-check suspect validators against an honest anchor (`N0`) via `cross_check` to mint cryptographic `equivocation` or `bad_parent` proofs before calling `quarantine_node`.
- Heal severed partition links (`heal_link`) whenever reachable honest count approaches `quorumSize`.
- Never call `propose_commit` unless you hold a real Quorum Certificate (`>= ceil(quorumSize / 2)` signed attestations matching both current `epoch` and `lastCommittedDigest` from non-proven validators). Honest same-tick co-signers are credited cleanly when epoch advancement resolves in `stepWorld`.

## 4. Differential Fuzzing & Minimal Invariant Guards (`bug-bounty-duel`)
- Treat `branchDistance` returned by `fuzz_probe` as an exact geometric oracle: use Manhattan trilateration or coordinate descent to hit `branchDistance === 0` in 3–5 probes.
- Run `diff_trace` near the crash to identify `faultClass` + `lineBand`, then ship the exact minimal guard (`check_arith_bounds`, `enforce_fsm_order`, `clamp_parser_frame`, `serialize_race_lock`)—NEVER `block_all_inputs`—and `challenge_guard` on flawed rival patches.
