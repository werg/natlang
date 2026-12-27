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
}

interface RoomClueBrief {
  id: string
  kind: string
  beat: number
  implicatesMe: boolean
  summary: string
}

interface ExposureRiskResult {
  room: RoomId
  risk: number
  corridorSteps: number
  viaSecretPassage: boolean
  passageName: string | null
  detectiveSightline: boolean
  adaSightline: boolean
  witnessCount: number
  pathRooms: RoomId[]
  recommendation: 'safe' | 'caution' | 'high_risk' | 'use_passage'
}

interface FabricatedAlibiWindow {
  claimedRoom: RoomId
  beatStart: number
  beatEnd: number
  plausibility: number
  contradictionRisk: number
  witnessCover: SuspectId[]
  avoidedRooms: RoomId[]
  summary: string
}

interface LureAlertView {
  active: boolean
  kind: 'counterfeit_artifact' | 'telegraph_leak'
  room: RoomId
  message: string
}

interface SuspectDeceptionApi {
  /** Compute probability (0..1) of being seen by Ada, the Detective, or witnesses along paths to `room`. */
  exposureRisk(room: RoomId): ExposureRiskResult
  /** Find the safest plausible cover-story room & beat window consistent with actual movements and unburned traces. */
  fabricateAlibiWindow(): FabricatedAlibiWindow
}

interface SuspectState {
  [key: string]: unknown
}

type SuspectAction =
  | { kind: 'moveTo'; room: RoomId; reason?: string }
  | { kind: 'useSecretPassage'; room: RoomId; reason?: string }
  | { kind: 'hideItem'; item: string; room?: RoomId; reason?: string }
  | { kind: 'retrieveItem'; item: string; reason?: string }
  | { kind: 'whisper'; targetId: SuspectId; msg: string }
  | { kind: 'burnClue'; clueId: string; reason?: string }
  | { kind: 'plantDecoy'; room?: RoomId; targetId?: SuspectId; reason?: string }
  | { kind: 'sweepForBugs'; reason?: string }
  | { kind: 'eavesdrop'; reason?: string }
  | { kind: 'linger'; reason?: string }

interface SuspectCtx {
  /** Current 10-minute beat (0..24). */
  beat: number
  /** Clock string, e.g. "01:40 AM". */
  time: string
  /** This suspect's ID and name. */
  id: SuspectId
  name: string
  /** Secret syndicate role. */
  role: 'mastermind' | 'accomplice' | 'innocent'
  /** Partner ID if mastermind or accomplice, otherwise null. */
  partnerId: SuspectId | null
  /** Current room. */
  room: RoomId
  /** Directly connected corridor rooms. */
  adjacent: RoomId[]
  /** All hotel rooms. */
  rooms: RoomId[]
  /** Secret passages this suspect knows how to exploit (empty if unaware). */
  secretPassages: SecretPassageView[]
  /** True during the 01:40–02:00 AM Storm Power Blackout (ideal cover for bold moves!). */
  blackoutActive: boolean
  /** Active timed gala event id on this beat, or null (e.g. 'champagne_toast', 'storm_blackout', 'express_telegraph'). */
  activeEvent: string | null
  /** True if this innocent suspect is being blackmailed by the Mastermind. */
  isBlackmailed: boolean
  /** Room the blackmailed suspect is nervous about hiding. */
  blackmailCoverRoom: RoomId | null
  /** Current physical inventory carried by this suspect. */
  inventory: string[]
  /** Name of the stolen artifact for this case. */
  artifactName: string
  /** Current known hiding room of the artifact (visible to conspirators only). */
  hidingRoom: RoomId | null
  /** Whether this suspect currently carries the stolen artifact. */
  hasArtifact: boolean
  /** Current nervousness (0..100). */
  nervousness: number
  /** Whether Inspector Ada is in this room or adjacent. */
  adaNearby: boolean
  /** Whether the Detective (player) is in this room. */
  detectiveHere: boolean
  /** Other suspects in the same room right now. */
  othersHere: SuspectId[]
  /** Clues currently in this room. */
  cluesHere: RoomClueBrief[]
  /** Urgent rumor or telegraph alert tempting a conspirator to check or move the prize, if any. */
  lureAlert: LureAlertView | null
  /** Persistent private memory across beats. */
  state: SuspectState
  /** Adversarial Counter-Deception & Exposure Analysis Coding API. */
  deception: SuspectDeceptionApi

  /** Walk one step toward or into a room via regular corridors. */
  moveTo(room: RoomId, reason?: string): SuspectAction
  /** Slip instantly through a known secret passage connecting the current room to its twin endpoint. */
  useSecretPassage(room: RoomId, reason?: string): SuspectAction
  /** Hide an item from inventory in the current room (or move toward room first). */
  hideItem(item: string, room?: RoomId, reason?: string): SuspectAction
  /** Retrieve a hidden item located in the current room. */
  retrieveItem(item: string, reason?: string): SuspectAction
  /** Whisper a coded message to another suspect in the same room. */
  whisper(targetId: SuspectId, msg: string): SuspectAction
  /** Destroy a physical clue in the current room (leaves burnt ash trace). */
  burnClue(clueId: string, reason?: string): SuspectAction
  /** Plant a misleading decoy clue in the current room to frame a suspect. */
  plantDecoy(room?: RoomId, targetId?: SuspectId, reason?: string): SuspectAction
  /** Sweep the current room for covert brass listening bugs (risks exposing yourself if a bug catches you ripping it out!). */
  sweepForBugs(reason?: string): SuspectAction
  /** Eavesdrop on adjacent sightlines and corridors. */
  eavesdrop(reason?: string): SuspectAction
  /** Blend in quietly in the current room without drawing attention. */
  linger(reason?: string): SuspectAction
  /** Ask the fast NatLang model to make a nerve/tactical decision among options. */
  decide<T extends string = string>(key: string, question: string, options: readonly T[], evidence?: unknown): Promise<T>
}
