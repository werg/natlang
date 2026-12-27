/** Rooms in the Grand Obsidian Hotel. */
type RoomId =
  | 'Grand Lobby'
  | 'Clockwork Vault'
  | 'Conservatory'
  | 'Wine Cellar'
  | 'Telegraph Office'
  | 'Kitchen'
  | 'Library'
  | 'Penthouse Suite'

/** Suspect identifiers. */
type SuspectId = 'beatrice' | 'krell' | 'orlov' | 'clara' | 'tomas'

interface SecretPassageView {
  id: string
  name: string
  from: RoomId
  to: RoomId
  discovered: boolean
}

interface ListeningBugView {
  id: string
  room: RoomId
  plantedBy: 'detective' | 'ada'
  beat: number
  active: boolean
  sweptBy: SuspectId | null
  interceptCount: number
}

interface BugInterceptView {
  id: string
  room: RoomId
  beat: number
  time: string
  kind: 'whisper' | 'passage_latch' | 'clue_burn' | 'artifact_move' | 'bug_sweep'
  suspectId: SuspectId | null
  summary: string
}

interface ActiveStingView {
  id: string
  active: boolean
  kind: 'counterfeit_artifact' | 'telegraph_leak'
  room: RoomId
  plantedBeat: number
  caughtRedHanded: boolean
  caughtSuspectId: SuspectId | null
}

interface AdaSuspectView {
  id: SuspectId
  name: string
  room: RoomId
  prevRoom: RoomId
  nervousness: number
  lastSeenBeat: number
  alibiCount: number
  contradictionCount: number
}

interface AdaClueView {
  id: string
  room: RoomId
  kind: string
  beat: number
  inspected: boolean
  suspectId: SuspectId | null
  summary: string
}

interface AdaTelegraphEntry {
  beat: number
  time: string
  senderId: SuspectId | null
  codeword: string
  checked: boolean
}

interface AlibiAnchorConflict {
  anchorId: string
  anchorRoom: RoomId
  anchorBeat: number
  source: string
  summary: string
  availableBeats: number
  corridorDist: number
  passageDist: number
  resolvedByPassage: boolean
  passageHint: string | null
}

interface AlibiFeasibilityResult {
  suspectId: SuspectId
  claimedRoom: RoomId
  atBeat: number
  status: 'FEASIBLE' | 'PASSAGE-REQUIRED' | 'IMPOSSIBLE'
  feasible: boolean
  minTravelBeats: number
  requiresSecretPassage: boolean
  anchorsChecked: number
  anchorConflicts: AlibiAnchorConflict[]
  passageHypotheses: string[]
}

interface SuspectPosterior {
  suspectId: SuspectId
  name: string
  posterior: number
  logOdds: number
  contradictions: number
  impossibleAlibis: number
  passageAlibis: number
  clueCount: number
  wireCount: number
  blackoutGap: boolean
  blackmailCleared: boolean
  reasons: string[]
}

interface AdaCspApi {
  /** Exact shortest-path temporal feasibility solver checking whether suspectId could physically reach claimedRoom at atBeat given all legally observed anchors. */
  checkAlibi(suspectId: SuspectId, claimedRoom: RoomId, atBeat: number): AlibiFeasibilityResult
  /** Bayesian-and-constraint guilt posteriors across all 5 suspects based strictly on legally observed clues, contradictions, blackout gaps, and audited wires. */
  rankSuspects(): SuspectPosterior[]
}

interface CipherSummary {
  id: string
  source: 'clue' | 'wire'
  room: RoomId
  beat: number
  analyzed: boolean
  ciphertext: string
}

interface CipherCrackResult {
  ok: boolean
  cipherId: string | null
  source: 'clue' | 'wire' | null
  room: RoomId | null
  beat: number | null
  ciphertext: string
  entropy: number
  topLetters: string[]
  letterFrequencies: Record<string, number>
  bestCaesarShift: number
  tokens: string[]
  matchedSuspects: SuspectId[]
  matchedRooms: RoomId[]
  suspectedPassage: boolean
  confidence: number
  decodedHint: string
  error?: string
}

interface AdaCryptoApi {
  /** Programmatic frequency, entropy, Caesar-shift, and token cryptanalysis on an inspected cipher scrap or audited wire (defaults to first undecoded). */
  crackCipher(cipherId?: string): CipherCrackResult
  /** List all legally observed cipher scraps and audited telegraph wires available for cryptanalysis. */
  availableCiphers(): CipherSummary[]
}

interface AdaState {
  [key: string]: unknown
}

type AdaAction =
  | { kind: 'moveTo'; room: RoomId; reason?: string }
  | { kind: 'inspectRoom'; reason?: string }
  | { kind: 'tail'; suspectId: SuspectId; reason?: string }
  | { kind: 'stakeout'; room: RoomId; reason?: string }
  | { kind: 'checkTelegraph'; reason?: string }
  | { kind: 'crossCheckAlibis'; suspectId?: SuspectId; reason?: string }
  | { kind: 'searchPassage'; reason?: string }
  | { kind: 'plantBug'; room: RoomId; reason?: string }
  | { kind: 'report'; note: string }

interface AdaCtx {
  /** Current 10-minute clock beat (0 = 00:00 AM .. 24 = 04:00 AM). */
  beat: number
  /** Human-readable clock string, e.g. "01:20 AM". */
  time: string
  /** Beats remaining until the 04:00 AM express departs. */
  beatsLeft: number
  /** Inspector Ada's current room. */
  room: RoomId
  /** Rooms directly adjacent to Ada's current room (including discovered secret passages). */
  adjacent: RoomId[]
  /** All valid hotel rooms. */
  rooms: RoomId[]
  /** Detective (player) current room. */
  detectiveRoom: RoomId
  /** Whether the Storm Power Blackout (01:40–02:00 AM) is currently plunging the hotel into darkness. */
  blackoutActive: boolean
  /** Name of any active timed gala event on this beat, or null. */
  activeEvent: string | null
  /** Secret passages discovered so far (Library <-> Wine Cellar, Penthouse Suite <-> Kitchen). */
  discoveredPassages: SecretPassageView[]
  /** Number of inspected clues or wires waiting for Forensic Lab analysis. */
  forensicPendingCount: number
  /** Suspects currently visible in Ada's room or along sightlines (restricted to current room during blackout). */
  nearbySuspects: AdaSuspectView[]
  /** Last known status of all 5 suspects. */
  suspects: AdaSuspectView[]
  /** Uninspected clues in Ada's current room. */
  cluesHere: AdaClueView[]
  /** Known uninspected clue counts per room. */
  uninspectedByRoom: Record<RoomId, number>
  /** Number of unchecked telegraph wires logged so far. */
  uncheckedWires: number
  /** Recent telegraph entries already observed. */
  telegraph: AdaTelegraphEntry[]
  /** Suspect IDs with unverified alibi claims waiting for cross-check. */
  uncheckedAlibiSuspects: SuspectId[]
  /** Current tail target, if any. */
  tailing: SuspectId | null
  /** Current stakeout room, if any. */
  stakeoutRoom: RoomId | null
  /** Active covert brass listening bugs currently planted (max 2). */
  activeBugs: ListeningBugView[]
  /** Recent wiretap intercepts captured by listening bugs. */
  bugIntercepts: BugInterceptView[]
  /** Active counter-sting decoy trap, if any. */
  activeSting: ActiveStingView | null
  /** Active player directives, newest last. */
  orders: string[]
  /** Persistent private memory across beats (keep small). */
  state: AdaState
  /** Constraint-Satisfaction (CSP/SAT) Temporal Alibi & Bayesian Suspect Ranking API. */
  csp: AdaCspApi
  /** Cryptanalysis helper for programmatic frequency/substitution cracking of cipher scraps and wires. */
  crypto: AdaCryptoApi

  /** Move one step toward or into a hotel room. */
  moveTo(room: RoomId, reason?: string): AdaAction
  /** Thoroughly examine physical clues in Ada's current room. */
  inspectRoom(reason?: string): AdaAction
  /** Shadow a suspect, moving toward them and logging their room visits. */
  tail(suspectId: SuspectId, reason?: string): AdaAction
  /** Hold surveillance on a room (moving there first if not already present). */
  stakeout(room: RoomId, reason?: string): AdaAction
  /** Inspect the Telegraph Office wire log (moves toward Telegraph Office if elsewhere). */
  checkTelegraph(reason?: string): AdaAction
  /** Cross-check collected alibi claims against sightings and physical evidence. */
  crossCheckAlibis(suspectId?: SuspectId, reason?: string): AdaAction
  /** Search wall panels and shafts in the current room to uncover secret passages (Library, Wine Cellar, Penthouse Suite, Kitchen). */
  searchPassage(reason?: string): AdaAction
  /** Plant a covert brass listening bug in a hotel room (max 2 active; moves toward room if elsewhere). */
  plantBug(room: RoomId, reason?: string): AdaAction
  /** File a concise analytical dispatch to the detective's casebook. */
  report(note: string): AdaAction
  /** Ask the fast NatLang decision model to pick among finite options. */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
