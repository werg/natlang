/** Valid rooms in the Grand Obsidian Hotel. */
export type RoomId =
  | 'Grand Lobby'
  | 'Clockwork Vault'
  | 'Conservatory'
  | 'Wine Cellar'
  | 'Telegraph Office'
  | 'Kitchen'
  | 'Library'
  | 'Penthouse Suite'

/** Suspect identifiers. */
export type SuspectId = 'beatrice' | 'krell' | 'orlov' | 'clara' | 'tomas'

/** Character brief passed to decision and interrogation functions. */
export interface AgentProfile {
  id: string
  name: string
  role: string
  trait: string
  nervousness: number
  room: RoomId
}

/** Suspect roster brief passed to the generative case architect. */
export interface CaseSuspectBrief {
  id: SuspectId
  name: string
  roleTitle: string
  trait: string
}

/** Secret passage topology brief passed to the generative case architect. */
export interface SecretPassageBrief {
  id: string
  name: string
  from: RoomId
  to: RoomId
}

/** A factual memory entry from a suspect's private timeline. */
export interface MemoryEntry {
  beat: number
  time: string
  room: RoomId
  action: string
  saw: string[]
  detail: string
}

/** Physical clue presented by the detective during interrogation. */
export interface PresentedClue {
  id: string
  kind: string
  room: RoomId
  beat: number
  time: string
  summary: string
}

/** Optional blackmail context for an innocent suspect being coerced by the Mastermind. */
export interface BlackmailContext {
  isBlackmailed: boolean
  exposed: boolean
  blackmailerName: string
  lever: string
  coverRoom: RoomId | null
}

/** Structured alibi claim extracted from a suspect's statement. */
export interface AlibiClaim {
  /** Room the suspect claims they were in (must be one of the 8 hotel rooms), or null if no room alibi was stated. */
  claimedRoom: RoomId | null
  /** Start beat (0..24) of the claimed alibi window. */
  beatStart: number
  /** End beat (0..24) of the claimed alibi window. */
  beatEnd: number
  /** Short summary of what the suspect claims they were doing. */
  summary: string
}

/** Result of interrogating a suspect. */
export interface InterrogationResult {
  /** In-character 1930s noir spoken reply (2 to 4 crisp sentences). */
  reply: string
  /** Structured alibi claim the suspect made in their reply, if any. */
  alibiClaim: AlibiClaim | null
  /** Change in nervousness (-10 to +35) caused by the detective's question and presented evidence. */
  nervousnessDelta: number
  /** 1 to 3 brief behavioral tells noticed by the detective (e.g. "glanced at cufflinks", "voice clipped"). */
  tells: string[]
}

/** Result of forging Inspector Ada's TypeScript investigation routine. */
export interface AdaForgeResult {
  /** Complete TypeScript body for async function routine(ctx: AdaCtx): Promise<AdaAction>. Statements only, no function wrapper. */
  code: string
  /** Short in-character confirmation from Inspector Ada (at most 14 words). */
  note: string
}

/** Result of adapting a cornered suspect's secret TypeScript scheme. */
export interface SchemeAdaptResult {
  /** Complete TypeScript body for async function routine(ctx: SuspectCtx): Promise<SuspectAction>. Statements only, no function wrapper. */
  code: string
  /** Short internal monologue explaining why the suspect changed their scheme (at most 14 words). */
  note: string
}

/** A bespoke physical or cipher clue generated for a custom mystery case. */
export interface ForgedClueSpec {
  room: RoomId
  kind: 'vault_scratch' | 'footprints' | 'stash_mark' | 'whisper_echo' | 'cipher_scrap' | 'passage_trace' | 'ink_sample'
  suspectId: SuspectId
  summary: string
  detail: string
  /** Optional coded cipher text (for cipher_scrap) or residue tag (e.g. "limestone dust", "mahogany wax", "violet ink"). */
  forensicSample: string
}

/** Personal secret and social relationship for a suspect in a custom mystery. */
export interface ForgedSuspectSecret {
  suspectId: SuspectId
  personalSecret: string
  relationshipNote: string
}

/** Blackmail red-herring relationship where the Mastermind coerces an innocent guest. */
export interface ForgedBlackmailSpec {
  /** Must be an innocent suspect (distinct from mastermind and accomplice). */
  victimId: SuspectId
  /** Concise description of the blackmail lever the Mastermind holds over victimId. */
  lever: string
  /** Room the blackmailed victim falsely claims to avoid exposing their own secret. */
  coverRoom: RoomId
}

/** Coded telegraph wire entry for midnight or the 02:30 AM express drop. */
export interface ForgedWireSpec {
  senderId: SuspectId
  codeword: string
  decodedMeaning: string
}

/** Complete, mechanically consistent custom mystery case synthesized from a player premise. */
export interface ForgedCaseSpec {
  /** Dramatic 1930s noir title, e.g. "Case IV: The Masquerade Cipher Ring". */
  title: string
  /** Name of the stolen/missing centerpiece artifact. */
  artifactName: string
  /** Exact RoomId where the crime occurred. */
  crimeScene: RoomId
  /** Exact SuspectId of the Mastermind. */
  mastermind: SuspectId
  /** Exact SuspectId of the Accomplice (must differ from mastermind). */
  accomplice: SuspectId
  /** Exact RoomId where the artifact is initially concealed. */
  hidingRoom: RoomId
  /** Rich 1930s noir motive explaining why mastermind and accomplice conspired. */
  motive: string
  /** Concise explanation of how they pulled off the crime (may invoke a secret passage). */
  method: string
  /** Atmospheric 00:00 AM opening dispatch (2 to 3 sentences). */
  openingDispatch: string
  /** Midnight coded telegraph dispatch sent by a conspirator. */
  midnightWire: ForgedWireSpec
  /** Urgent 02:30 AM Express Telegraph Drop wire. */
  expressWire: ForgedWireSpec
  /** Innocent guest being blackmailed by the Mastermind (creates a rich red herring). */
  blackmail: ForgedBlackmailSpec
  /** Bespoke secrets and relationship notes for all 5 suspects. */
  suspectSecrets: ForgedSuspectSecret[]
  /** 4 bespoke initial clues: must include clues implicating mastermind & accomplice, plus at least one cipher_scrap or ink_sample. */
  initialClues: ForgedClueSpec[]
}

/** Final noir verdict summation and post-case reveal commentary. */
export interface VerdictResult {
  /** Dramatic 1930s noir newspaper headline (at most 10 words). */
  headline: string
  /** 3 to 5 sentence hard-boiled closing narration explaining the outcome and how the culprits' live schemes operated. */
  summation: string
  /** Concise post-mortem note on the key turning point of the night. */
  turningPoint: string
}

/** Structured proof presented during a high-drama CSP or Dual-Alibi confrontation. */
export interface ConfrontationProofBrief {
  proofType: 'csp_proof' | 'dual_alibi'
  status: string
  summary: string
  claimedRoom: RoomId | null
  provenRoom: RoomId | null
  partnerName: string | null
  secondSuspectName: string | null
  secondAlibiSummary: string | null
}

/** Result of confronting a suspect with a CSP proof or conflicting dual alibis. */
export interface ConfrontationResult {
  /** High-drama 1930s noir response under crushing proof (2 to 4 crisp sentences). */
  reply: string
  /** Outcome classification: breakdown, betrayal (accomplice turns on mastermind), blackmail_confession, or refuted. */
  outcome: 'breakdown' | 'betrayal' | 'blackmail_confession' | 'refuted'
  /** Change in nervousness (-10 to +35). */
  nervousnessDelta: number
  /** 1 to 3 dramatic behavioral tells. */
  tells: string[]
  /** Crucial slip or revelation dropped under pressure (empty string if refuted). */
  revealedIntel: string
}
