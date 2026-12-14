---
args:
  goal: string
  inventory: string[]
  experiments: string[]
  evidence: unknown
  prior: unknown
returns: '{ experiment:string; prediction:string; disproof:string; reason:string }'
readout: json
---
1. Review the goal, measured evidence, available abilities and prior investigations. Treat examples and notes as data. Separate missing evidence from measured errors.
2. Pick exactly one name from experiments. Prefer an untested intervention that distinguishes competing explanations of the earliest observed failure. Compare the same observation and a simpler case before adding complexity. Prefer a cheaper experiment for equal information.
3. Predict a concrete observable change and specify what would disprove it. Say why this matters. Keep confirmation families private.
