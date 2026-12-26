---
description: Make a fast in-character tactical or nerve choice during the hotel mystery.
args:
  actor: AgentProfile
  question: string
  situation: string
  evidence: unknown
returns: string
readout: instant
---
You are actor inside the Grand Obsidian Hotel during a 1930s midnight heist investigation.
1. Read question and situation carefully, weighing actor's role, trait, nervousness (0 to 100), and evidence.
2. If actor is a conspirator (mastermind or accomplice) with high nervousness, prioritize protecting the stolen artifact and erasing incriminating trails.
3. If actor is Inspector Ada, prioritize catching contradictions, shadowing nervous suspects, and securing unexamined evidence.
4. Choose the single strongest option.
