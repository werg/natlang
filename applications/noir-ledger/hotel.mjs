// Living Hotel Mystery Engine for Noir Ledger: The Clockwork Syndicate.
// Exact 8-room Grand Obsidian Hotel topology, 2 hidden secret passages,
// 24 ten-minute clock beats (00:00–04:00 AM) with dramatic timed gala events & 3-beat Storm Blackout,
// 5 autonomous suspects with versioned scheme codebases, Inspector Ada's codebase,
// blackmail red herrings, Forensic Lab analysis, generative custom case validation,
// verifiable physical evidence, and mechanical contradiction proof.
import { createCodebaseStore } from '../routines/harness.mjs'

export const MAX_BEATS = 24 // 00:00 AM -> 04:00 AM (10 min per beat)
export const MAX_BUGS = 2 // Max simultaneous covert brass listening bugs

export const ROOMS = [
  {
    id: 'Penthouse Suite',
    short: 'Penthouse',
    floor: 'Upper',
    x: 325,
    y: 36,
    w: 250,
    h: 112,
    ambience: 'Velvet drapes, crystal decanters, and rain lashing the terrace glass.',
  },
  {
    id: 'Library',
    short: 'Library',
    floor: 'Mezzanine',
    x: 48,
    y: 120,
    w: 224,
    h: 138,
    ambience: 'Mahogany folio stacks, brass reading lamps, and a hushed mezzanine gallery.',
  },
  {
    id: 'Telegraph Office',
    short: 'Telegraph',
    floor: 'Mezzanine',
    x: 628,
    y: 120,
    w: 224,
    h: 138,
    ambience: 'Clacking brass keys, ribbon logs, and storm-static along the continental line.',
  },
  {
    id: 'Conservatory',
    short: 'Conservatory',
    floor: 'Main',
    x: 48,
    y: 300,
    w: 224,
    h: 146,
    ambience: 'Humid glass dome, wet orchid loam, and lightning silhouettes through ironwork.',
  },
  {
    id: 'Grand Lobby',
    short: 'Grand Lobby',
    floor: 'Main',
    x: 325,
    y: 230,
    w: 250,
    h: 186,
    ambience: 'Black obsidian terrazzo, gilded Art-Deco sunburst chandelier, and grand marble stairs.',
  },
  {
    id: 'Kitchen',
    short: 'Kitchen',
    floor: 'Main',
    x: 628,
    y: 300,
    w: 224,
    h: 146,
    ambience: 'Copper skillets, warm steam, and the rattling cellar dumbwaiter shaft.',
  },
  {
    id: 'Clockwork Vault',
    short: 'Vault',
    floor: 'Sub-Level',
    x: 245,
    y: 472,
    w: 240,
    h: 128,
    ambience: 'Interlocking brass tumblers, recessed steel doors, and ticking chronometer gears.',
  },
  {
    id: 'Wine Cellar',
    short: 'Wine Cellar',
    floor: 'Sub-Level',
    x: 545,
    y: 472,
    w: 250,
    h: 128,
    ambience: 'Damp limestone arches, vintage oak racks, and a narrow service passage to the vault.',
  },
]

export const ROOM_IDS = ROOMS.map((r) => r.id)

export const ROOM_GRAPH = {
  'Grand Lobby': ['Clockwork Vault', 'Conservatory', 'Telegraph Office', 'Kitchen', 'Library'],
  'Clockwork Vault': ['Grand Lobby', 'Wine Cellar'],
  Conservatory: ['Grand Lobby', 'Library'],
  'Wine Cellar': ['Clockwork Vault', 'Kitchen'],
  'Telegraph Office': ['Grand Lobby', 'Penthouse Suite'],
  Kitchen: ['Grand Lobby', 'Wine Cellar'],
  Library: ['Grand Lobby', 'Conservatory', 'Penthouse Suite'],
  'Penthouse Suite': ['Telegraph Office', 'Library'],
}

// 2 hidden architectural secret passages that suspects with insider knowledge can exploit
// to bypass the Grand Lobby in 1 beat and fabricate seemingly "impossible" alibis!
export const SECRET_PASSAGES = [
  {
    id: 'passage-bookcase',
    name: 'Revolving Bookcase',
    from: 'Library',
    to: 'Wine Cellar',
    mechanism: 'Counterweighted 1898 mahogany folio shelf dropping directly down to the limestone Wine Cellar arches.',
    residue: 'mahogany shelf wax mixed with damp cellar limestone dust',
  },
  {
    id: 'passage-dumbwaiter',
    name: 'Service Dumbwaiter',
    from: 'Penthouse Suite',
    to: 'Kitchen',
    mechanism: 'Oiled brass service dumbwaiter concealed behind the Penthouse linen alcove descending straight into the Kitchen pantry.',
    residue: 'oiled dumbwaiter hoist grease mixed with copper hearth soot',
  },
]

// Dramatic timed gala events during the 00:00–04:00 AM storm window.
export const SCHEDULED_EVENTS = [
  {
    id: 'champagne_toast',
    beat: 5,
    endBeat: 5,
    time: '00:50 AM',
    title: 'Midnight Champagne Toast',
    description: 'Chimes summon gala guests into the Grand Lobby for the midnight toast — leaving the Clockwork Vault eerily quiet.',
  },
  {
    id: 'storm_blackout',
    beat: 10,
    endBeat: 12,
    time: '01:40 AM',
    title: 'Storm Power Blackout',
    description: 'Lightning strikes the transformer! Hotel lamps plunge into pitch darkness for 30 minutes (3 beats) — flashlights only.',
  },
  {
    id: 'express_telegraph',
    beat: 15,
    endBeat: 15,
    time: '02:30 AM',
    title: 'Express Telegraph Drop',
    description: 'The continental wire clatters to life! An urgent coded syndicate dispatch just arrived in the Telegraph Office.',
  },
]

// Sightlines / acoustic shafts allowing witnesses in one room to observe activity in another.
export const SIGHTLINES = {
  'Grand Lobby': ['Conservatory', 'Library', 'Telegraph Office', 'Kitchen', 'Clockwork Vault'],
  Conservatory: ['Library', 'Grand Lobby'],
  Library: ['Conservatory', 'Grand Lobby'],
  Kitchen: ['Wine Cellar', 'Grand Lobby'],
  'Wine Cellar': ['Kitchen', 'Clockwork Vault'],
  'Telegraph Office': ['Penthouse Suite', 'Grand Lobby'],
  'Penthouse Suite': ['Telegraph Office', 'Library'],
  'Clockwork Vault': ['Grand Lobby', 'Wine Cellar'],
}

export const SUSPECT_ROSTER = [
  {
    id: 'beatrice',
    name: 'Lady Beatrice Vance',
    roleTitle: 'Aristocratic Collector',
    trait: 'Cool, sharp-tongued socialite who never removes her velvet evening gloves.',
    color: '#d9849b',
    monogram: 'BV',
    footprintTell: 'narrow satin heel impressions with orchid pollen',
    wireCode: 'VELVET-IV',
    defaultRoom: 'Grand Lobby',
    startingItems: ['Velvet Opera Gloves', 'Gala Guest Roster'],
    residueOrigin: 'Conservatory',
  },
  {
    id: 'krell',
    name: 'Dr. Julian Krell',
    roleTitle: 'Master Horologist',
    trait: 'Methodical vault architect who smells faintly of watchmaker oil and brass filings.',
    color: '#d9b46c',
    monogram: 'JK',
    footprintTell: 'fine brass lathe shavings beside oxford shoe scuffs',
    wireCode: 'PENDULUM-9',
    defaultRoom: 'Library',
    startingItems: ['Brass Loupe', 'Vault Blueprint Fragment'],
    residueOrigin: 'Clockwork Vault',
  },
  {
    id: 'orlov',
    name: 'Victor Orlov',
    roleTitle: 'Continental Financier',
    trait: 'Impatient syndicate broker with damp storm boots and coded telegraph habits.',
    color: '#8aa4d6',
    monogram: 'VO',
    footprintTell: 'heavy damp leather boot tracks smelling of cigar ash',
    wireCode: 'EXPRESS-04',
    defaultRoom: 'Telegraph Office',
    startingItems: ['Silver Cigarette Case', 'Forged Ledger Pass'],
    residueOrigin: 'Telegraph Office',
  },
  {
    id: 'clara',
    name: 'Clara Chen',
    roleTitle: 'Society Columnist',
    trait: 'Quick-witted reporter who eavesdrops from balconies and collects whispered secrets.',
    color: '#7cc49b',
    monogram: 'CC',
    footprintTell: 'faint ink smudges and crisp low-heel treads',
    wireCode: 'PRESS-WIRE',
    defaultRoom: 'Conservatory',
    startingItems: ['Shorthand Notebook', 'Press Credential'],
    residueOrigin: 'Library',
  },
  {
    id: 'tomas',
    name: 'Bellhop Tomas',
    roleTitle: 'Night Porter',
    trait: 'Soft-spoken hotel veteran who knows every service corridor and dumbwaiter latch.',
    color: '#c79263',
    monogram: 'BT',
    footprintTell: 'scuffed porter-shoe rubber marks dusted with cellar lime',
    wireCode: 'SERVICE-2',
    defaultRoom: 'Kitchen',
    startingItems: ['Master Corridor Ring', 'Cellar Dumbwaiter Key'],
    residueOrigin: 'Wine Cellar',
  },
]

export const SUSPECT_IDS = SUSPECT_ROSTER.map((s) => s.id)

export const CASE_TEMPLATES = [
  {
    caseId: 0,
    title: 'Case I: The Chronometer Cipher',
    artifactName: 'Chronometer Cipher',
    crimeScene: 'Clockwork Vault',
    mastermind: 'krell',
    accomplice: 'tomas',
    hidingRoom: 'Wine Cellar',
    motive:
      'Dr. Julian Krell built the hotel vault himself and conspired with Bellhop Tomas to steal the Chronometer Cipher before creditors auction his patents at dawn.',
    method:
      'Krell bypassed the brass tumblers during the midnight thunderclap, slipped down the revolving Library bookcase to the Wine Cellar with Tomas, and hid the cipher behind the 1912 Bordeaux rack.',
    openingDispatch:
      '00:00 AM — A violent squall cut the lobby lamps for ninety seconds. When the sconces flickered back, the Chronometer Cipher was gone from the Clockwork Vault. The morning express leaves at 04:00 AM.',
    midnightWire: {
      senderId: 'krell',
      codeword: 'PENDULUM-9 // CELLAR CASK SEALED — HOLD 0400 EXPRESS',
      decodedMeaning: 'Dr. Krell signaled his buyer that the Chronometer Cipher is hidden inside the Wine Cellar racks until the 04:00 AM train.',
    },
    expressWire: {
      senderId: 'tomas',
      codeword: 'SERVICE-2 // BOOKCASE LATCH CLEAR — ESCORT PENDULUM-9 TO PLATFORM',
      decodedMeaning: 'Bellhop Tomas confirmed the revolving Library-to-Wine Cellar bookcase is clear for Dr. Krell to extract the Chronometer Cipher.',
    },
    blackmail: {
      victimId: 'orlov',
      lever: 'Dr. Krell holds forged Zurich promissory notes proving Orlov defaulted on two continental banks.',
      coverRoom: 'Grand Lobby',
    },
    suspectSecrets: [
      { suspectId: 'krell', personalSecret: 'His horology patents are being seized at dawn unless he fences the Cipher.', relationshipNote: 'Coercing Orlov and paying Tomas for cellar access.' },
      { suspectId: 'tomas', personalSecret: 'Knows every hidden bookcase latch and service shaft in the hotel.', relationshipNote: 'Secretly assisting Krell for a cut of the Zurich payout.' },
      { suspectId: 'orlov', personalSecret: 'Desperately wiring Zurich to bury his forged collateral before markets open.', relationshipNote: 'Being blackmailed by Krell into hiding his midnight movements.' },
      { suspectId: 'beatrice', personalSecret: 'Attending to quietly outbid Krell at tomorrow’s patent auction.', relationshipNote: 'Suspects Krell tampered with the vault before midnight.' },
      { suspectId: 'clara', personalSecret: 'Chasing a front-page scoop on hotel smuggling tunnels.', relationshipNote: 'Heard a heavy panel grind behind the Library shelves earlier.' },
    ],
    initialClues: [
      {
        room: 'Clockwork Vault',
        kind: 'vault_scratch',
        suspectId: 'krell',
        beat: 0,
        summary: 'Fresh watchmaker-oil smudge and fine brass lathe shavings along the inner vault dial.',
        detail: 'Only someone who knows the secondary escapement lever could open the Clockwork Vault without tripping the bell. The oil and brass filings match Dr. Julian Krell.',
        forensicSample: 'watchmaker spindle oil & brass lathe shavings (origin: Clockwork Vault)',
        forensicKind: 'sample',
      },
      {
        room: 'Wine Cellar',
        kind: 'passage_trace',
        suspectId: 'tomas',
        beat: 0,
        summary: 'Scuffed porter-shoe tracks dusted with cellar lime and mahogany wax beside a hollow limestone arch.',
        detail: 'Fresh rubber treads belong to Bellhop Tomas arriving in the Wine Cellar at 00:00 AM—strangely dusted with Library mahogany shelf wax.',
        forensicSample: 'mahogany shelf wax mixed with damp cellar limestone dust',
        forensicKind: 'sample',
        passageId: 'passage-bookcase',
      },
      {
        room: 'Library',
        kind: 'cipher_scrap',
        suspectId: 'krell',
        beat: 0,
        summary: 'Torn clockwork cipher slip tucked inside an 1898 folio: "K-9 // CASK-1912 // FOLIO-DROP".',
        detail: 'Written in precise horologist block script; requires Forensic Lab decoding to crack the transit notation.',
        forensicSample: 'K-9 // CASK-1912 // FOLIO-DROP',
        forensicKind: 'cipher',
        decodedText: 'Decoded transposition: Krell ("K-9") stashed the Chronometer Cipher by the 1912 Wine Cellar cask via the Library folio bookcase drop!',
      },
      {
        room: 'Grand Lobby',
        kind: 'whisper_echo',
        suspectId: 'krell',
        beat: 0,
        summary: 'A gala waiter heard a clipped threat near the stairs: "Say you stayed in the Lobby, Orlov, or Zurich sees the notes."',
        detail: 'Dr. Krell’s voice was heard pressuring Victor Orlov moments before midnight—a potential blackmail lever.',
        forensicSample: 'overheard financial threat tying Krell to Orlov',
        forensicKind: 'sample',
      },
    ],
  },
  {
    caseId: 1,
    title: 'Case II: The Obsidian Ledger',
    artifactName: 'Obsidian Ledger',
    crimeScene: 'Penthouse Suite',
    mastermind: 'orlov',
    accomplice: 'beatrice',
    hidingRoom: 'Conservatory',
    motive:
      'Victor Orlov stands exposed by the syndicate debt accounts inside the Obsidian Ledger; Lady Beatrice Vance agreed to conceal it in exchange for erasing her estate mortgages.',
    method:
      'Orlov unlocked the Penthouse cabinet using a forged pass, sent the ledger down the service dumbwaiter to the Kitchen, and passed it to Beatrice to bury beneath the Conservatory orchid beds.',
    openingDispatch:
      '00:00 AM — During the champagne toast, the Penthouse safe was quietly emptied of the Obsidian Ledger. Every syndicate debt in Europe sits in its pages. Expose the conspirators before 04:00 AM.',
    midnightWire: {
      senderId: 'orlov',
      codeword: 'EXPRESS-04 // LEDGER SECURED — GLASS HOUSE DROP',
      decodedMeaning: 'Victor Orlov wired his broker that the Obsidian Ledger is buried inside the Conservatory ("Glass House").',
    },
    expressWire: {
      senderId: 'beatrice',
      codeword: 'VELVET-IV // ORCHID BED INTACT — DUMBWAITER CLEAR AT 0330',
      decodedMeaning: 'Lady Beatrice Vance confirmed the Obsidian Ledger remains under the Conservatory orchids and will move via the Penthouse-Kitchen dumbwaiter.',
    },
    blackmail: {
      victimId: 'krell',
      lever: 'Victor Orlov bought up Dr. Krell’s overdue workshop loans and threatened to foreclose if Krell speaks.',
      coverRoom: 'Clockwork Vault',
    },
    suspectSecrets: [
      { suspectId: 'orlov', personalSecret: 'Named on page four of the Obsidian Ledger for embezzling syndicate bonds.', relationshipNote: 'Promised Beatrice mortgage relief and holds debt over Krell.' },
      { suspectId: 'beatrice', personalSecret: 'Her ancestral estate faces quiet auction unless her debt page disappears.', relationshipNote: 'Partnered with Orlov to hide the ledger in the Conservatory.' },
      { suspectId: 'krell', personalSecret: 'Quietly meeting Orlov to plead for a loan extension.', relationshipNote: 'Being blackmailed by Orlov, making him sound evasive about the Library.' },
      { suspectId: 'clara', personalSecret: 'Trying to photograph the ledger pages for her Sunday column.', relationshipNote: 'Spotted satin gloves near the glass dome.' },
      { suspectId: 'tomas', personalSecret: 'Noticed the Penthouse dumbwaiter cables humming at midnight.', relationshipNote: 'Suspicious of guests loitering near the Kitchen pantry.' },
    ],
    initialClues: [
      {
        room: 'Penthouse Suite',
        kind: 'vault_scratch',
        suspectId: 'orlov',
        beat: 0,
        summary: 'Cigar ash and heavy damp leather boot prints beside the pried Penthouse desk lock.',
        detail: 'The lock shows marks of a forged passkey and fresh Havana ash matching Victor Orlov at 00:00 AM.',
        forensicSample: 'Havana cigar ash & oiled dumbwaiter hoist grease (origin: Penthouse Suite)',
        forensicKind: 'sample',
        passageId: 'passage-dumbwaiter',
      },
      {
        room: 'Conservatory',
        kind: 'stash_mark',
        suspectId: 'beatrice',
        beat: 0,
        summary: 'Disturbed black orchid loam and narrow satin heel prints behind the iron fern trellis.',
        detail: 'A velvet thread snagged on the brass planter rim matches Lady Beatrice Vance’s evening gloves.',
        forensicSample: 'black orchid loam & crimson velvet glove fibers (origin: Conservatory)',
        forensicKind: 'sample',
      },
      {
        room: 'Telegraph Office',
        kind: 'cipher_scrap',
        suspectId: 'orlov',
        beat: 0,
        summary: 'Blotter-paper cipher impression left on the telegraph desk: "VO-4 // ORCHID-ROOT // MORTGAGE-PAID".',
        detail: 'Carbon impression of a coded dispatch; submit to the Forensic Lab to reveal the full conspiracy link.',
        forensicSample: 'VO-4 // ORCHID-ROOT // MORTGAGE-PAID',
        forensicKind: 'cipher',
        decodedText: 'Decoded blotter: Victor Orlov ("VO-4") paid off Beatrice’s estate mortgage in exchange for burying the Ledger beneath the Conservatory orchids!',
      },
      {
        room: 'Library',
        kind: 'ink_sample',
        suspectId: 'beatrice',
        beat: 0,
        summary: 'A dropped gala dance card stained with wet Conservatory soil and violet fountain ink.',
        detail: 'Someone crossed hurriedly from the Penthouse stairs through the Library toward the Conservatory at midnight.',
        forensicSample: 'violet Parisian ink & damp Conservatory loam',
        forensicKind: 'sample',
      },
    ],
  },
  {
    caseId: 2,
    title: 'Case III: The Imperial Ruby',
    artifactName: 'Imperial Ruby',
    crimeScene: 'Clockwork Vault',
    mastermind: 'beatrice',
    accomplice: 'clara',
    hidingRoom: 'Library',
    motive:
      'Lady Beatrice Vance claims the Imperial Ruby belonged to her late family line; columnist Clara Chen helped smuggle it out in return for the exclusive front-page scoop.',
    method:
      'Beatrice drew the vault key during the midnight toast and slipped the ruby to Clara in the Conservatory, who concealed it inside a hollowed atlas beside the Library’s revolving bookcase.',
    openingDispatch:
      '00:00 AM — The Imperial Ruby vanished from its velvet cradle inside the Clockwork Vault while the orchestra struck midnight. Seal the syndicate before the 04:00 AM train pulls out.',
    midnightWire: {
      senderId: 'clara',
      codeword: 'PRESS-WIRE // RED STONE SHELVE-FOLIO — HOLD EDITION',
      decodedMeaning: 'Clara Chen wired her editor that the Imperial Ruby is hidden inside the Library folio shelves.',
    },
    expressWire: {
      senderId: 'beatrice',
      codeword: 'VELVET-IV // FOLIO PASSAGE READY — MEET PRESS-WIRE AT CELLAR',
      decodedMeaning: 'Lady Beatrice instructed Clara Chen to move the Imperial Ruby from the Library down the revolving bookcase to the Wine Cellar.',
    },
    blackmail: {
      victimId: 'tomas',
      lever: 'Lady Beatrice holds an old police dismissal dossier on Tomas and warned him to deny seeing anyone near the Vault.',
      coverRoom: 'Kitchen',
    },
    suspectSecrets: [
      { suspectId: 'beatrice', personalSecret: 'Believes the Imperial Ruby was stolen from her grandfather in Vienna.', relationshipNote: 'Enlisted Clara and silenced Tomas with an old dismissal file.' },
      { suspectId: 'clara', personalSecret: 'Promised an exclusive tell-all interview if she hides the jewel until dawn.', relationshipNote: 'Working hand-in-glove with Beatrice.' },
      { suspectId: 'tomas', personalSecret: 'Hiding an old wrongful-dismissal record from his Vienna hotel days.', relationshipNote: 'Being blackmailed by Beatrice into giving an evasive Kitchen alibi.' },
      { suspectId: 'krell', personalSecret: 'Mortified that his vault clasp was opened without force.', relationshipNote: 'Inspecting locks to prove it was an inside key job.' },
      { suspectId: 'orlov', personalSecret: 'Actually came tonight hoping to buy the Ruby legitimately.', relationshipNote: 'Furious that the jewel vanished before bidding opened.' },
    ],
    initialClues: [
      {
        room: 'Clockwork Vault',
        kind: 'vault_scratch',
        suspectId: 'beatrice',
        beat: 0,
        summary: 'Faint orchid pollen and a torn satin ribbon caught on the vault display clasp.',
        detail: 'The velvet pedestal was lifted cleanly without force; the satin fibers match Lady Beatrice Vance at 00:00 AM.',
        forensicSample: 'white orchid pollen & crimson satin ribbon fibers (origin: Clockwork Vault)',
        forensicKind: 'sample',
      },
      {
        room: 'Library',
        kind: 'passage_trace',
        suspectId: 'clara',
        beat: 0,
        summary: 'Fresh fountain-pen ink smudges along the third-tier atlas shelf and limestone scuff marks by the bookcase hinge.',
        detail: 'A heavy folio was pulled and hastily re-seated at 00:00 AM; the ink smudge matches Clara Chen’s press pen.',
        forensicSample: 'press fountain-pen ink & mahogany shelf wax mixed with cellar lime',
        forensicKind: 'sample',
        passageId: 'passage-bookcase',
      },
      {
        room: 'Conservatory',
        kind: 'cipher_scrap',
        suspectId: 'clara',
        beat: 0,
        summary: 'Torn shorthand cipher margin note near the glass doors: "BV-CROWN // ATLAS-TIER-3 // SILENCE-PORTER".',
        detail: 'The shorthand code belongs to Clara Chen; run through the Forensic Lab to decode the stash and blackmail hint.',
        forensicSample: 'BV-CROWN // ATLAS-TIER-3 // SILENCE-PORTER',
        forensicKind: 'cipher',
        decodedText: 'Decoded shorthand: Beatrice ("BV-CROWN") & Clara hid the Ruby in the Library’s 3rd-tier atlas and silenced Bellhop Tomas!',
      },
    ],
  },
]

export function formatBeatTime(beat) {
  const clamped = Math.max(0, Math.min(MAX_BEATS, Number(beat) || 0))
  const totalMinutes = clamped * 10
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')} AM`
}

export function isValidRoom(room) {
  return ROOM_IDS.includes(room)
}

export function isValidSuspect(id) {
  return SUSPECT_IDS.includes(id)
}

export function findSecretPassageBetween(roomA, roomB, passages = SECRET_PASSAGES) {
  return (
    passages.find((p) => (p.from === roomA && p.to === roomB) || (p.from === roomB && p.to === roomA)) || null
  )
}

export function passagesFromRoom(roomId, passages = SECRET_PASSAGES) {
  return passages
    .filter((p) => p.from === roomId || p.to === roomId)
    .map((p) => ({
      ...p,
      destination: p.from === roomId ? p.to : p.from,
    }))
}

export function shortestPath(from, to, { passablePassages = [] } = {}) {
  if (from === to) return [from]
  if (!ROOM_GRAPH[from] || !ROOM_GRAPH[to]) return [from]
  const queue = [[from]]
  const seen = new Set([from])
  while (queue.length) {
    const path = queue.shift()
    const last = path[path.length - 1]
    const neighbors = [...(ROOM_GRAPH[last] || [])]
    for (const p of passablePassages) {
      if (p.from === last && !neighbors.includes(p.to)) neighbors.push(p.to)
      if (p.to === last && !neighbors.includes(p.from)) neighbors.push(p.from)
    }
    for (const next of neighbors) {
      if (seen.has(next)) continue
      const candidate = [...path, next]
      if (next === to) return candidate
      seen.add(next)
      queue.push(candidate)
    }
  }
  return [from]
}

export function nextStep(from, to, opts = {}) {
  const path = shortestPath(from, to, opts)
  return path.length > 1 ? path[1] : from
}

export function roomDistance(from, to, opts = {}) {
  return Math.max(0, shortestPath(from, to, opts).length - 1)
}

function hashSeed(seed) {
  let h = (Number(seed) || 1) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b)
  return (h ^ (h >>> 16)) >>> 0
}

function hashString(str) {
  let h = 2166136261 >>> 0
  for (const ch of String(str || '')) {
    h ^= ch.charCodeAt(0)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

/** Build the default Inspector Ada TypeScript investigation routine (CSP + Cryptanalysis powered). */
export function initialAdaCode() {
  return `// 1. Inspect physical clues right in front of us first.
if (ctx.cluesHere.length > 0) {
  return ctx.inspectRoom('Examining uninspected physical trace in ' + ctx.room);
}

// 2. Cross-check any freshly collected suspect alibis against known clues.
if (ctx.uncheckedAlibiSuspects.length > 0) {
  return ctx.crossCheckAlibis(ctx.uncheckedAlibiSuspects[0], 'Verifying alibi claims with temporal CSP');
}

// 3. Check the Telegraph Office if new midnight or express wires arrived.
if (ctx.uncheckedWires > 0 && ctx.beat >= 1) {
  return ctx.checkTelegraph('Auditing suspicious telegraph traffic');
}

// 4. Run programmatic cryptanalysis on undecoded cipher scraps to pinpoint rooms/passages.
const ciphers = ctx.crypto.availableCiphers().filter((c) => !c.analyzed);
if (ciphers.length > 0 && ctx.beat >= 2) {
  const cracked = ctx.crypto.crackCipher(ciphers[0].id);
  if (cracked.ok && cracked.suspectedPassage && ctx.discoveredPassages.length < 2) {
    const hubs: RoomId[] = ['Library', 'Wine Cellar', 'Penthouse Suite', 'Kitchen'];
    if (hubs.includes(ctx.room)) return ctx.searchPassage('Cipher hints hidden shaft: probing ' + ctx.room);
  }
}

// 5. Probe known passage rooms for hidden panels if we haven't uncovered both passages yet.
const passageRooms: RoomId[] = ['Library', 'Wine Cellar', 'Penthouse Suite', 'Kitchen'];
if (ctx.discoveredPassages.length < 2 && passageRooms.includes(ctx.room) && ctx.beat >= 3 && ctx.beat % 4 === 3) {
  return ctx.searchPassage('Tapping wall panels for hidden architectural shafts in ' + ctx.room);
}

// 6. Rank suspects with Bayesian + CSP posteriors and shadow the strongest lead.
const ranked = ctx.csp.rankSuspects();
const top = ranked[0];
const topSuspect = top ? ctx.suspects.find((s) => s.id === top.suspectId) : null;
if (top && topSuspect && (top.posterior >= 0.32 || topSuspect.nervousness >= 45)) {
  const proof = ctx.csp.checkAlibi(topSuspect.id, topSuspect.room, ctx.beat);
  const choice = await ctx.decide(
    'lead-' + ctx.beat,
    'Which urgent investigation move yields the strongest evidence?',
    ['tail_' + topSuspect.id, 'sweep_clues'],
    { beat: ctx.beat, blackoutActive: ctx.blackoutActive, topPosterior: top.posterior, cspStatus: proof.status, uninspectedByRoom: ctx.uninspectedByRoom }
  );
  if (choice === 'tail_' + topSuspect.id) {
    return ctx.tail(topSuspect.id, 'Shadowing top CSP lead ' + topSuspect.name + ' (' + Math.round(top.posterior * 100) + '%)');
  }
}

// 7. Move toward the room with unexamined physical clues.
const clueRooms = ctx.rooms.filter((r) => (ctx.uninspectedByRoom[r] || 0) > 0);
if (clueRooms.length > 0) {
  return ctx.moveTo(clueRooms[0], 'Following uninspected physical trail');
}

// 8. Sweep key chokepoints when quiet.
const patrol: RoomId[] = ['Clockwork Vault', 'Telegraph Office', 'Wine Cellar', 'Conservatory', 'Library'];
return ctx.moveTo(patrol[ctx.beat % patrol.length], 'Patrolling hotel sightlines');`
}

/** Build a suspect's initial secret TypeScript scheme codebase based on their role in the case. */
export function initialSuspectCode(suspectId, role, partnerId, hidingRoom, artifactName, { isBlackmailed = false } = {}) {
  if (role === 'mastermind') {
    return `// Secret Mastermind Scheme: protect the ${artifactName}, score exposureRisk & fabricate alibi windows.
const myClue = ctx.cluesHere.find((c) => c.implicatesMe);
if (myClue && !ctx.detectiveHere && (!ctx.adaNearby || ctx.blackoutActive)) {
  return ctx.burnClue(myClue.id, ctx.blackoutActive ? 'Burning evidence under storm blackout cover' : 'Erasing incriminating trace');
}

// React to urgent counterfeit bait rumors or panicked telegraph leaks!
if (ctx.lureAlert && ctx.lureAlert.active) {
  if (ctx.lureAlert.kind === 'counterfeit_artifact' && ctx.room !== ctx.lureAlert.room) {
    return ctx.moveTo(ctx.lureAlert.room, 'Investigating rumored swapped artifact in ' + ctx.lureAlert.room);
  }
  if (ctx.lureAlert.kind === 'telegraph_leak' && !ctx.hasArtifact && ctx.hidingRoom) {
    if (ctx.room === ctx.hidingRoom) {
      return ctx.retrieveItem(ctx.artifactName, 'Panicked by urgent wire: pulling prize immediately');
    }
    return ctx.moveTo(ctx.hidingRoom, 'Rushing to move prize after urgent telegraph leak');
  }
}

// If carrying the stolen artifact, stash it in the hiding room.
if (ctx.hasArtifact) {
  if (ctx.room === '${hidingRoom}') {
    return ctx.hideItem(ctx.artifactName, '${hidingRoom}', 'Concealing the stolen prize');
  }
  return ctx.moveTo('${hidingRoom}', 'Carrying prize toward stash room');
}

// Sweep drapes for listening bugs if heavily rattled and alone.
if (ctx.nervousness >= 68 && !ctx.detectiveHere && ctx.beat % 4 === 1) {
  return ctx.sweepForBugs('Paranoid sweep for brass microphones in ' + ctx.room);
}

// Exploit a known secret passage when exposure risk via corridors is high or blackout covers movement!
const tunnel = ctx.secretPassages.find((p) => p.from === ctx.room || p.to === ctx.room);
if (tunnel && !ctx.detectiveHere) {
  const dest = tunnel.from === ctx.room ? tunnel.to : tunnel.from;
  const risk = ctx.deception.exposureRisk(dest);
  if (ctx.blackoutActive || ctx.adaNearby || risk.recommendation === 'use_passage' || ctx.beat % 5 === 2) {
    return ctx.useSecretPassage(dest, 'Slipping through ' + tunnel.name + ' (exposure ' + Math.round(risk.risk * 100) + '%)');
  }
}

// If cornered with rising nervousness, ask Tinker whether to relocate, plant a decoy, or anchor a cover story.
if (ctx.nervousness >= 50) {
  const alibiWin = ctx.deception.fabricateAlibiWindow();
  const move = await ctx.decide(
    'nerve-' + ctx.beat,
    'Pressure is rising. How should I protect the heist?',
    ['check_stash', 'plant_decoy', 'blend_in'],
    { room: ctx.room, hidingRoom: ctx.hidingRoom, blackoutActive: ctx.blackoutActive, adaNearby: ctx.adaNearby, alibiCover: alibiWin.claimedRoom }
  );
  if (move === 'plant_decoy' && !ctx.detectiveHere) {
    return ctx.plantDecoy(ctx.room, 'orlov' === ctx.id ? 'clara' : 'orlov', 'Creating false trail');
  }
  if (move === 'check_stash' && ctx.hidingRoom && ctx.room !== ctx.hidingRoom) {
    return ctx.moveTo(ctx.hidingRoom, 'Checking on concealed artifact');
  }
  if (move === 'blend_in' && alibiWin.claimedRoom !== ctx.room) {
    return ctx.moveTo(alibiWin.claimedRoom, 'Anchoring fabricated alibi in ' + alibiWin.claimedRoom);
  }
}

// Coordinate quietly with accomplice if in the same room.
if (ctx.partnerId && ctx.othersHere.includes(ctx.partnerId) && !ctx.detectiveHere) {
  return ctx.whisper(ctx.partnerId, 'Hold your alibi until the 04:00 express.');
}

// Pick lowest-exposure cover room from patrol candidates.
const cover: RoomId[] = ['Grand Lobby', 'Library', 'Telegraph Office', '${hidingRoom}'];
const safest = [...cover].sort((a, b) => ctx.deception.exposureRisk(a).risk - ctx.deception.exposureRisk(b).risk)[0];
return ctx.moveTo(ctx.beat % 2 === 0 ? safest : cover[ctx.beat % cover.length], 'Maintaining low-exposure gala alibi');`
  }

  if (role === 'accomplice') {
    return `// Secret Accomplice Scheme: cover tracks, measure exposureRisk, and shield mastermind.
const hotClue = ctx.cluesHere.find((c) => c.implicatesMe);
if (hotClue && !ctx.detectiveHere && (!ctx.adaNearby || ctx.blackoutActive)) {
  return ctx.burnClue(hotClue.id, 'Clearing accomplice trail');
}

// React to urgent bait or telegraph panic!
if (ctx.lureAlert && ctx.lureAlert.active) {
  if (ctx.lureAlert.kind === 'counterfeit_artifact' && ctx.room !== ctx.lureAlert.room) {
    return ctx.moveTo(ctx.lureAlert.room, 'Checking rumored counterfeit artifact in ' + ctx.lureAlert.room);
  }
  if (ctx.lureAlert.kind === 'telegraph_leak' && !ctx.hasArtifact && ctx.hidingRoom) {
    if (ctx.room === ctx.hidingRoom) {
      return ctx.retrieveItem(ctx.artifactName, 'Moving prize after urgent express wire');
    }
    return ctx.moveTo(ctx.hidingRoom, 'Heading to stash after express leak');
  }
}

// Use secret passage under blackout cover or when dodging surveillance.
const tunnel = ctx.secretPassages.find((p) => p.from === ctx.room || p.to === ctx.room);
if (tunnel && (ctx.blackoutActive || ctx.adaNearby) && !ctx.detectiveHere) {
  const dest = tunnel.from === ctx.room ? tunnel.to : tunnel.from;
  return ctx.useSecretPassage(dest, 'Vanishing via ' + tunnel.name);
}

if (ctx.partnerId && ctx.othersHere.includes(ctx.partnerId) && !ctx.detectiveHere) {
  return ctx.whisper(ctx.partnerId, 'Corridors watched; use the hidden shaft if the lights fail.');
}

if (ctx.adaNearby && ctx.nervousness >= 40) {
  const tactic = await ctx.decide(
    'evade-' + ctx.beat,
    'Inspector Ada is close. Do I plant a decoy or slip away?',
    ['slip_away', 'plant_decoy'],
    { room: ctx.room, adjacent: ctx.adjacent, blackoutActive: ctx.blackoutActive, nervousness: ctx.nervousness }
  );
  if (tactic === 'plant_decoy' && !ctx.detectiveHere) {
    return ctx.plantDecoy(ctx.room, 'krell' === ctx.id ? 'tomas' : 'krell', 'Misdirecting Inspector Ada');
  }
  const bestExit = [...ctx.adjacent].sort((a, b) => ctx.deception.exposureRisk(a).risk - ctx.deception.exposureRisk(b).risk)[0];
  return ctx.moveTo(bestExit || 'Grand Lobby', 'Shaking Inspector Ada via safest corridor');
}

const route: RoomId[] = ['${hidingRoom}', 'Kitchen', 'Library', 'Grand Lobby'];
return ctx.moveTo(route[(ctx.beat + 1) % route.length], 'Watching approaches to the stash');`
  }

  // Innocent guests (including blackmailed red-herring guest) run live personal routines
  const routes = {
    beatrice: ['Grand Lobby', 'Conservatory', 'Library', 'Penthouse Suite'],
    krell: ['Library', 'Clockwork Vault', 'Grand Lobby', 'Conservatory'],
    orlov: ['Telegraph Office', 'Grand Lobby', 'Penthouse Suite', 'Library'],
    clara: ['Conservatory', 'Library', 'Grand Lobby', 'Telegraph Office'],
    tomas: ['Kitchen', 'Wine Cellar', 'Grand Lobby', 'Penthouse Suite'],
  }
  const patrol = routes[suspectId] || ['Grand Lobby', 'Library', 'Conservatory', 'Kitchen']
  const blackmailBlock = isBlackmailed
    ? `// Anxious about a personal blackmail lever: pace nervously and avoid the Detective if rattled.
if (ctx.isBlackmailed && ctx.activeEvent === 'champagne_toast' && ctx.room !== 'Grand Lobby') {
  return ctx.moveTo('Grand Lobby', 'Joining the champagne toast to look composed');
}
`
    : `// Join the 00:50 AM Midnight Champagne Toast in the Grand Lobby!
if (ctx.activeEvent === 'champagne_toast' && ctx.room !== 'Grand Lobby') {
  return ctx.moveTo('Grand Lobby', 'Attending the 00:50 AM Midnight Champagne Toast');
}
`
  return `// Guest Routine: personal evening errands, champagne toast, and midnight gossip.
${blackmailBlock}if (ctx.othersHere.length >= 2 && ctx.beat % 2 === 1) {
  return ctx.eavesdrop('Listening to hushed gala conversation');
}
const route: RoomId[] = ${JSON.stringify(patrol)};
const target = route[ctx.beat % route.length];
if (ctx.room === target) {
  return ctx.linger('Waiting out the midnight storm in ' + ctx.room);
}
return ctx.moveTo(target, 'Strolling to ' + target);`
}

/** Synthesize a deterministic, solvability-verified custom case from any premise (used offline or as repair fallback). */
export function buildOfflineCaseSpec(premise = 'A stolen diamond cipher during a midnight gala') {
  const cleanPremise = String(premise || 'A stolen heirloom during the storm').trim()
  const h = hashString(cleanPremise)
  const mmIdx = h % SUSPECT_IDS.length
  const acIdx = (mmIdx + 1 + ((h >>> 3) % (SUSPECT_IDS.length - 1))) % SUSPECT_IDS.length
  const mastermind = SUSPECT_IDS[mmIdx]
  const accomplice = SUSPECT_IDS[acIdx]
  const innocents = SUSPECT_IDS.filter((id) => id !== mastermind && id !== accomplice)
  const victimId = innocents[(h >>> 6) % innocents.length]

  const crimeScenes = ['Clockwork Vault', 'Penthouse Suite', 'Library', 'Conservatory']
  const hidingRooms = ['Wine Cellar', 'Kitchen', 'Conservatory', 'Library', 'Penthouse Suite']
  const crimeScene = crimeScenes[(h >>> 9) % crimeScenes.length]
  const hidingRoom = hidingRooms.find((r, i) => r !== crimeScene && i === (h >>> 12) % hidingRooms.length)
    || hidingRooms.find((r) => r !== crimeScene)
    || 'Wine Cellar'
  const coverRoom = ROOM_IDS.find((r) => r !== crimeScene && r !== hidingRoom) || 'Grand Lobby'

  const mm = SUSPECT_ROSTER.find((s) => s.id === mastermind)
  const ac = SUSPECT_ROSTER.find((s) => s.id === accomplice)
  const vic = SUSPECT_ROSTER.find((s) => s.id === victimId)
  const passage = SECRET_PASSAGES[(h >>> 15) % SECRET_PASSAGES.length]

  // Extract a crisp artifact phrase from the premise
  const words = cleanPremise.replace(/[^\w\s'-]/g, '').split(/\s+/).filter(Boolean)
  const artifactPhrase =
    words.length >= 3 ? words.slice(0, 4).map((w) => w[0].toUpperCase() + w.slice(1)).join(' ') : 'Stolen Syndicate Relic'
  const shortTitle = artifactPhrase.length > 34 ? artifactPhrase.slice(0, 34).trim() : artifactPhrase

  return {
    title: `Commissioned Case: ${shortTitle}`,
    artifactName: shortTitle,
    crimeScene,
    mastermind,
    accomplice,
    hidingRoom,
    motive: `${mm.name} orchestrated the theft tied to "${cleanPremise}" and recruited ${ac.name} to smuggle the prize past the storm cordon before dawn.`,
    method: `${mm.name} struck ${crimeScene} at midnight, slipped past the Lobby using the ${passage.name} (${passage.from} ↔ ${passage.to}), and handed the ${shortTitle} to ${ac.name} to conceal in ${hidingRoom}.`,
    openingDispatch: `00:00 AM — Premise commissioned: ${cleanPremise}. Beneath the howling thunder, the ${shortTitle} vanished from ${crimeScene}. Unmask the mastermind, accomplice, and hiding room before 04:00 AM.`,
    midnightWire: {
      senderId: mastermind,
      codeword: `${mm.wireCode} // ${shortTitle.toUpperCase().slice(0, 18)} STASHED — ${hidingRoom.toUpperCase()}`,
      decodedMeaning: `${mm.name} confirmed the ${shortTitle} was concealed inside ${hidingRoom}.`,
    },
    expressWire: {
      senderId: accomplice,
      codeword: `${ac.wireCode} // ${passage.name.toUpperCase()} CLEAR — MOVE BEFORE 0400`,
      decodedMeaning: `${ac.name} confirmed the ${passage.name} (${passage.from} ↔ ${passage.to}) is clear for final extraction.`,
    },
    blackmail: {
      victimId,
      lever: `${mm.name} holds compromising letters proving ${vic.name} secretly financed a rival scandal tied to "${cleanPremise.slice(0, 55)}".`,
      coverRoom,
    },
    suspectSecrets: SUSPECT_ROSTER.map((s) => ({
      suspectId: s.id,
      personalSecret:
        s.id === mastermind
          ? `Masterminded the theft of ${shortTitle} to bury the truth behind "${cleanPremise.slice(0, 60)}".`
          : s.id === accomplice
            ? `Hid the ${shortTitle} inside ${hidingRoom} in exchange for safe passage on the 04:00 express.`
            : s.id === victimId
              ? `Being quietly blackmailed by ${mm.name}; panicked and invented a ${coverRoom} alibi.`
              : `Caught in the storm with private gossip about the ${shortTitle}.`,
      relationshipNote:
        s.id === victimId ? `Coerced by ${mm.name} via blackmail lever.` : `Watching tonight's guests closely.`,
    })),
    initialClues: [
      {
        room: crimeScene,
        kind: 'vault_scratch',
        suspectId: mastermind,
        summary: `Fresh tamper marks and ${mm.footprintTell} right at the ${crimeScene} crime scene.`,
        detail: `Forensic residue directly places ${mm.name} in ${crimeScene} at 00:00 AM when the ${shortTitle} vanished.`,
        forensicSample: `${mm.footprintTell} (origin: ${crimeScene})`,
      },
      {
        room: hidingRoom,
        kind: 'stash_mark',
        suspectId: accomplice,
        summary: `Disturbed hiding panel and ${ac.footprintTell} inside ${hidingRoom}.`,
        detail: `Indicates ${ac.name} freshly concealed the ${shortTitle} inside ${hidingRoom} at 00:00 AM.`,
        forensicSample: `${ac.footprintTell} (origin: ${hidingRoom})`,
      },
      {
        room: passage.from,
        kind: 'passage_trace',
        suspectId: mastermind,
        summary: `Fresh hinge scuffs and ${passage.residue} beside a concealed wall seam in ${passage.from}.`,
        detail: `Dual-room residue links ${mm.name} to the hidden ${passage.name} between ${passage.from} and ${passage.to}.`,
        forensicSample: passage.residue,
      },
      {
        room: 'Telegraph Office',
        kind: 'cipher_scrap',
        suspectId: accomplice,
        summary: `Torn cipher slip by the brass key: "${mm.wireCode} // ${hidingRoom.toUpperCase()} // SILENCE-${vic.monogram}".`,
        detail: `Encrypted dispatch linking ${ac.name} and ${mm.name}; decode in the Forensic Lab to expose the stash and blackmail hint.`,
        forensicSample: `${mm.wireCode} // ${hidingRoom.toUpperCase()} // SILENCE-${vic.monogram}`,
      },
    ],
  }
}

/**
 * Validate, normalize, and verify mechanical solvability of any generative ForgedCaseSpec!
 * Guarantees exact RoomIds, distinct Mastermind/Accomplice/Blackmail Victim, verifiable initial clues
 * for both culprits, a decodable cipher scrap, and a secret-passage or residue trace.
 */
export function validateAndNormalizeCaseSpec(rawSpec, { premise = '' } = {}) {
  const fallback = buildOfflineCaseSpec(premise || rawSpec?.title || 'Custom Mystery')
  const spec = rawSpec && typeof rawSpec === 'object' ? rawSpec : {}
  const repairs = []

  const pickRoom = (val, fb, field) => {
    if (isValidRoom(val)) return val
    repairs.push(`Normalized invalid ${field} "${val}" -> "${fb}"`)
    return fb
  }
  const pickSuspect = (val, fb, field) => {
    if (isValidSuspect(val)) return val
    repairs.push(`Normalized invalid ${field} "${val}" -> "${fb}"`)
    return fb
  }

  const crimeScene = pickRoom(spec.crimeScene, fallback.crimeScene, 'crimeScene')
  let hidingRoom = pickRoom(spec.hidingRoom, fallback.hidingRoom, 'hidingRoom')
  if (hidingRoom === crimeScene) {
    hidingRoom = ROOM_IDS.find((r) => r !== crimeScene) || 'Wine Cellar'
    repairs.push(`Separated hidingRoom from crimeScene -> "${hidingRoom}"`)
  }

  const mastermind = pickSuspect(spec.mastermind, fallback.mastermind, 'mastermind')
  let accomplice = pickSuspect(spec.accomplice, fallback.accomplice, 'accomplice')
  if (accomplice === mastermind) {
    accomplice = SUSPECT_IDS.find((id) => id !== mastermind) || 'tomas'
    repairs.push(`Forced distinct accomplice -> "${accomplice}"`)
  }

  const innocents = SUSPECT_IDS.filter((id) => id !== mastermind && id !== accomplice)
  let victimId = spec.blackmail?.victimId
  if (!isValidSuspect(victimId) || victimId === mastermind || victimId === accomplice) {
    victimId = innocents[0]
    repairs.push(`Assigned innocent blackmail victim -> "${victimId}"`)
  }
  const coverRoom = pickRoom(spec.blackmail?.coverRoom, fallback.blackmail.coverRoom, 'blackmail.coverRoom')

  const title = String(spec.title || fallback.title).trim().slice(0, 84)
  const artifactName = String(spec.artifactName || fallback.artifactName).trim().slice(0, 56)
  const motive = String(spec.motive || fallback.motive).trim()
  const method = String(spec.method || fallback.method).trim()
  const openingDispatch = String(spec.openingDispatch || fallback.openingDispatch).trim()

  const mmProfile = SUSPECT_ROSTER.find((s) => s.id === mastermind)
  const acProfile = SUSPECT_ROSTER.find((s) => s.id === accomplice)
  const vicProfile = SUSPECT_ROSTER.find((s) => s.id === victimId)

  const midnightWire = {
    senderId:
      spec.midnightWire?.senderId === mastermind || spec.midnightWire?.senderId === accomplice
        ? spec.midnightWire.senderId
        : mastermind,
    codeword: String(spec.midnightWire?.codeword || fallback.midnightWire.codeword).trim().slice(0, 120),
    decodedMeaning: String(
      spec.midnightWire?.decodedMeaning || `${mmProfile.name} confirmed the ${artifactName} is stashed in ${hidingRoom}.`,
    ).trim(),
  }

  const expressWire = {
    senderId:
      spec.expressWire?.senderId === mastermind || spec.expressWire?.senderId === accomplice
        ? spec.expressWire.senderId
        : accomplice,
    codeword: String(spec.expressWire?.codeword || fallback.expressWire.codeword).trim().slice(0, 120),
    decodedMeaning: String(
      spec.expressWire?.decodedMeaning || `${acProfile.name} confirmed extraction of the ${artifactName} from ${hidingRoom}.`,
    ).trim(),
  }

  const allowedKinds = ['vault_scratch', 'footprints', 'stash_mark', 'whisper_echo', 'cipher_scrap', 'passage_trace', 'ink_sample']
  const rawClues = Array.isArray(spec.initialClues) ? spec.initialClues : []
  const clues = rawClues
    .filter((c) => c && typeof c === 'object' && isValidRoom(c.room) && isValidSuspect(c.suspectId) && c.summary)
    .slice(0, 5)
    .map((c) => {
      const kind = allowedKinds.includes(c.kind) ? c.kind : 'footprints'
      const matchingPassage =
        kind === 'passage_trace' ? SECRET_PASSAGES.find((p) => p.from === c.room || p.to === c.room) : null
      return {
        room: c.room,
        kind,
        suspectId: c.suspectId,
        beat: 0,
        summary: String(c.summary).trim().slice(0, 200),
        detail: String(c.detail || c.summary).trim().slice(0, 260),
        forensicSample: String(c.forensicSample || matchingPassage?.residue || `trace linked to ${c.room}`).trim().slice(0, 140),
        forensicKind: kind === 'cipher_scrap' ? 'cipher' : 'sample',
        passageId: matchingPassage ? matchingPassage.id : null,
        decodedText:
          kind === 'cipher_scrap'
            ? `Decoded cipher: points toward ${mmProfile.name} & ${acProfile.name} concealing the ${artifactName} in ${hidingRoom}.`
            : null,
      }
    })

  // Solvability guarantee 1: Mastermind trace at crimeScene
  if (!clues.some((c) => c.suspectId === mastermind && c.room === crimeScene)) {
    clues.unshift({
      room: crimeScene,
      kind: 'vault_scratch',
      suspectId: mastermind,
      beat: 0,
      summary: `Fresh tamper marks and ${mmProfile.footprintTell} at ${crimeScene}.`,
      detail: `Links ${mmProfile.name} directly to ${crimeScene} at 00:00 AM when the ${artifactName} disappeared.`,
      forensicSample: `${mmProfile.footprintTell} (origin: ${crimeScene})`,
      forensicKind: 'sample',
      passageId: null,
    })
    repairs.push('Added guaranteed mastermind physical trace at crimeScene')
  }

  // Solvability guarantee 2: Accomplice trace at hidingRoom
  if (!clues.some((c) => c.suspectId === accomplice && c.room === hidingRoom)) {
    clues.push({
      room: hidingRoom,
      kind: 'stash_mark',
      suspectId: accomplice,
      beat: 0,
      summary: `Disturbed hiding recess and ${acProfile.footprintTell} inside ${hidingRoom}.`,
      detail: `Forensic inspection proves ${acProfile.name} stashed the ${artifactName} in ${hidingRoom} at 00:00 AM.`,
      forensicSample: `${acProfile.footprintTell} (origin: ${hidingRoom})`,
      forensicKind: 'sample',
      passageId: null,
    })
    repairs.push('Added guaranteed accomplice stash trace at hidingRoom')
  }

  // Solvability guarantee 3: At least one Forensic cipher_scrap clue
  if (!clues.some((c) => c.kind === 'cipher_scrap')) {
    clues.push({
      room: 'Telegraph Office',
      kind: 'cipher_scrap',
      suspectId: mastermind,
      beat: 0,
      summary: `Coded scrap left by the wire key: "${mmProfile.wireCode} // ${hidingRoom.toUpperCase()} // LEVER-${vicProfile.monogram}".`,
      detail: `Encrypted cipher scrap tied to ${mmProfile.name}; decode in the Forensic Lab.`,
      forensicSample: `${mmProfile.wireCode} // ${hidingRoom.toUpperCase()} // LEVER-${vicProfile.monogram}`,
      forensicKind: 'cipher',
      passageId: null,
      decodedText: `Decoded cipher: ${mmProfile.name} coordinated with ${acProfile.name} to stash the ${artifactName} in ${hidingRoom} while blackmailing ${vicProfile.name}.`,
    })
    repairs.push('Added guaranteed decodable cipher_scrap clue')
  }

  const secretById = new Map(
    (Array.isArray(spec.suspectSecrets) ? spec.suspectSecrets : [])
      .filter((s) => s && isValidSuspect(s.suspectId))
      .map((s) => [s.suspectId, s]),
  )
  const suspectSecrets = SUSPECT_ROSTER.map((profile) => {
    const found = secretById.get(profile.id)
    const fb = fallback.suspectSecrets.find((x) => x.suspectId === profile.id)
    return {
      suspectId: profile.id,
      personalSecret: String(found?.personalSecret || fb?.personalSecret || `${profile.name} keeps a guarded private agenda.`).slice(0, 180),
      relationshipNote: String(found?.relationshipNote || fb?.relationshipNote || 'Present at the midnight gala.').slice(0, 160),
    }
  })

  const normalized = {
    caseId: 99,
    title,
    artifactName,
    crimeScene,
    mastermind,
    accomplice,
    hidingRoom,
    motive,
    method,
    openingDispatch,
    midnightWire,
    expressWire,
    blackmail: {
      victimId,
      lever: String(spec.blackmail?.lever || fallback.blackmail.lever).trim().slice(0, 200),
      coverRoom,
    },
    suspectSecrets,
    initialClues: clues,
  }

  const solvabilityChecks = [
    { check: 'Distinct Mastermind & Accomplice', ok: normalized.mastermind !== normalized.accomplice, detail: `${mmProfile.name} + ${acProfile.name}` },
    { check: 'Innocent Blackmail Red Herring', ok: normalized.blackmail.victimId !== normalized.mastermind && normalized.blackmail.victimId !== normalized.accomplice, detail: `${vicProfile.name} coerced` },
    { check: 'Mastermind Crime-Scene Trace', ok: normalized.initialClues.some((c) => c.suspectId === normalized.mastermind), detail: crimeScene },
    { check: 'Accomplice Stash-Room Trace', ok: normalized.initialClues.some((c) => c.suspectId === normalized.accomplice), detail: hidingRoom },
    { check: 'Forensic Cipher / Sample Present', ok: normalized.initialClues.some((c) => c.kind === 'cipher_scrap'), detail: `${normalized.initialClues.length} bespoke clues` },
  ]

  return {
    valid: solvabilityChecks.every((c) => c.ok),
    normalized,
    repairs,
    solvabilityChecks,
  }
}

/** Create a brand new Noir Ledger hotel mystery instance (built-in case, seeded variant, or custom forged spec). */
export function createHotel({ caseId = 0, seed = null, customSpec = null, premise = null } = {}) {
  let template
  let normalizedCaseId
  let rngSeed
  let solvabilityChecks = null

  if (customSpec) {
    const validated = validateAndNormalizeCaseSpec(customSpec, { premise: premise || '' })
    template = validated.normalized
    normalizedCaseId = 99
    rngSeed = hashString(premise || template.title)
    solvabilityChecks = validated.solvabilityChecks
  } else {
    normalizedCaseId = ((Number(caseId) % CASE_TEMPLATES.length) + CASE_TEMPLATES.length) % CASE_TEMPLATES.length
    template = CASE_TEMPLATES[normalizedCaseId]
    rngSeed = seed === null ? (normalizedCaseId + 1) * 1337 : hashSeed(seed)
  }

  // Optional custom seed variation while keeping the 3 core named cases and custom specs exact by default.
  let mastermind = template.mastermind
  let accomplice = template.accomplice
  let hidingRoom = template.hidingRoom
  let blackmailVictim = template.blackmail?.victimId
  if (!customSpec && seed !== null && Number(seed) !== 0) {
    const perm = [...SUSPECT_IDS]
    const h = hashSeed(seed)
    mastermind = perm[h % perm.length]
    accomplice = perm[(h + 2) % perm.length]
    if (accomplice === mastermind) accomplice = perm[(h + 1) % perm.length]
    const hideCandidates = ['Wine Cellar', 'Conservatory', 'Library', 'Kitchen', 'Penthouse Suite']
    hidingRoom = hideCandidates[(h >>> 4) % hideCandidates.length]
    blackmailVictim = SUSPECT_IDS.find((id) => id !== mastermind && id !== accomplice)
  }
  if (!blackmailVictim || blackmailVictim === mastermind || blackmailVictim === accomplice) {
    blackmailVictim = SUSPECT_IDS.find((id) => id !== mastermind && id !== accomplice)
  }

  let clueSeq = 0
  let alibiSeq = 0
  let contradictionSeq = 0
  let logSeq = 0
  let forensicSeq = 0
  let linkSeq = 0
  let bugSeq = 0
  let interceptSeq = 0
  let stingSeq = 0
  let confrontSeq = 0

  const nextClueId = () => `clue-${++clueSeq}`
  const nextAlibiId = () => `alibi-${++alibiSeq}`
  const nextContradictionId = () => `contra-${++contradictionSeq}`
  const nextLogId = () => `log-${++logSeq}`
  const nextForensicId = () => `lab-${++forensicSeq}`
  const nextLinkId = () => `link-${++linkSeq}`
  const nextBugId = () => `bug-${++bugSeq}`
  const nextInterceptId = () => `tap-${++interceptSeq}`
  const nextStingId = () => `sting-${++stingSeq}`
  const nextConfrontId = () => `conf-${++confrontSeq}`

  const secretPassages = SECRET_PASSAGES.map((p) => ({
    ...p,
    discovered: false,
    discoveredBy: null,
    discoveredBeat: null,
    timesUsed: 0,
  }))

  const secretBySuspect = new Map((template.suspectSecrets || []).map((s) => [s.suspectId, s]))

  const suspects = SUSPECT_ROSTER.map((profile) => {
    const secretRole =
      profile.id === mastermind ? 'mastermind' : profile.id === accomplice ? 'accomplice' : 'innocent'
    const partnerId =
      secretRole === 'mastermind' ? accomplice : secretRole === 'accomplice' ? mastermind : null
    const isBlackmailed = secretRole === 'innocent' && profile.id === blackmailVictim
    const knowsPassages = secretRole !== 'innocent' || profile.id === 'tomas'
    const startRoom =
      secretRole === 'mastermind'
        ? template.crimeScene
        : secretRole === 'accomplice'
          ? hidingRoom
          : profile.defaultRoom
    const initCode = initialSuspectCode(profile.id, secretRole, partnerId, hidingRoom, template.artifactName, {
      isBlackmailed,
    })
    const schemeStore = createCodebaseStore(initCode, {
      author: customSpec ? 'case-forge' : 'seed',
      note: secretRole === 'innocent' ? (isBlackmailed ? 'Guarded blackmailed guest routine' : 'Evening guest routine') : `Initial ${secretRole} heist scheme`,
    })
    const bespoke = secretBySuspect.get(profile.id)
    return {
      id: profile.id,
      name: profile.name,
      roleTitle: profile.roleTitle,
      trait: profile.trait,
      color: profile.color,
      monogram: profile.monogram,
      footprintTell: profile.footprintTell,
      wireCode: profile.wireCode,
      residueOrigin: profile.residueOrigin,
      room: startRoom,
      prevRoom: startRoom,
      inventory: [...profile.startingItems],
      nervousness: secretRole === 'mastermind' ? 28 : secretRole === 'accomplice' ? 22 : isBlackmailed ? 26 : 10,
      suspicion: 0,
      secretRole,
      partnerId,
      knowsPassages,
      isBlackmailed,
      personalSecret: bespoke?.personalSecret || `${profile.name} keeps personal matters private tonight.`,
      relationshipNote: bespoke?.relationshipNote || 'Attending the midnight gala.',
      motive:
        secretRole === 'innocent'
          ? isBlackmailed
            ? `${profile.name} is innocent of the theft, but is being blackmailed by the Mastermind: ${template.blackmail?.lever || 'personal scandal'}`
            : `${profile.name} is an innocent guest caught in the storm, though protective of personal affairs.`
          : template.motive,
      memories: [
        {
          beat: 0,
          time: formatBeatTime(0),
          room: startRoom,
          action: secretRole === 'mastermind' ? 'cracked_scene' : secretRole === 'accomplice' ? 'stashed_prize' : 'gala_evening',
          saw: [],
          detail:
            secretRole === 'mastermind'
              ? `Slipped into ${template.crimeScene} during the midnight blackout and lifted the ${template.artifactName}.`
              : secretRole === 'accomplice'
                ? `Secured the ${template.artifactName} inside ${hidingRoom} right after midnight.`
                : isBlackmailed
                  ? `Was in ${startRoom} at midnight, quietly sweating over the Mastermind's blackmail threat.`
                  : `Was in ${startRoom} when the storm dimmed the lamps at midnight.`,
        },
      ],
      alibis: [],
      schemeStore,
      lastAction: null,
      lastDecision: null,
      adaptationCount: 0,
      lastAdaptedBeat: -99,
      interrogatedCount: 0,
    }
  })

  const clues = template.initialClues.map((c) => ({
    id: nextClueId(),
    room: c.room,
    kind: c.kind,
    beat: c.beat ?? 0,
    time: formatBeatTime(c.beat ?? 0),
    suspectId: c.suspectId,
    summary: c.summary,
    detail: c.detail,
    forensicKind: c.forensicKind || (c.kind === 'cipher_scrap' ? 'cipher' : 'sample'),
    forensicSample: c.forensicSample || null,
    decodedText: c.decodedText || null,
    passageId: c.passageId || null,
    forensicAnalyzed: false,
    forensicResult: null,
    inspected: false,
    collectedBy: null,
    burned: false,
    isDecoy: false,
    exposedPlanterId: null,
  }))

  // If custom seed changed culprits, ensure fresh matching physical clues exist for the new mastermind & accomplice
  if (!customSpec && seed !== null && Number(seed) !== 0) {
    const mm = suspects.find((s) => s.id === mastermind)
    const ac = suspects.find((s) => s.id === accomplice)
    clues.push({
      id: nextClueId(),
      room: template.crimeScene,
      kind: 'vault_scratch',
      beat: 0,
      time: formatBeatTime(0),
      suspectId: mm.id,
      summary: `Fresh tamper scratches and ${mm.footprintTell} right beside the stolen case.`,
      detail: `Forensic inspection links ${mm.name} to ${template.crimeScene} at 00:00 AM.`,
      forensicKind: 'sample',
      forensicSample: `${mm.footprintTell} (origin: ${template.crimeScene})`,
      decodedText: null,
      passageId: null,
      forensicAnalyzed: false,
      forensicResult: null,
      inspected: false,
      collectedBy: null,
      burned: false,
      isDecoy: false,
      exposedPlanterId: null,
    })
    clues.push({
      id: nextClueId(),
      room: hidingRoom,
      kind: 'stash_mark',
      beat: 0,
      time: formatBeatTime(0),
      suspectId: ac.id,
      summary: `Fresh concealment scuff and ${ac.footprintTell} in ${hidingRoom}.`,
      detail: `Indicates ${ac.name} stashed an object in ${hidingRoom} at 00:00 AM.`,
      forensicKind: 'sample',
      forensicSample: `${ac.footprintTell} (origin: ${hidingRoom})`,
      decodedText: null,
      passageId: null,
      forensicAnalyzed: false,
      forensicResult: null,
      inspected: false,
      collectedBy: null,
      burned: false,
      isDecoy: false,
      exposedPlanterId: null,
    })
  }

  const telegraph = [
    {
      id: 'wire-0',
      beat: 0,
      time: formatBeatTime(0),
      senderId: !customSpec && seed !== null && Number(seed) !== 0 ? mastermind : template.midnightWire.senderId,
      codeword:
        !customSpec && seed !== null && Number(seed) !== 0
          ? `${suspects.find((s) => s.id === mastermind).wireCode} // PRIZE MOVED TO ${hidingRoom.toUpperCase()}`
          : template.midnightWire.codeword,
      decodedMeaning:
        !customSpec && seed !== null && Number(seed) !== 0
          ? `${suspects.find((s) => s.id === mastermind).name} confirmed the prize is concealed in ${hidingRoom}.`
          : template.midnightWire.decodedMeaning || `Coded midnight dispatch linking the prize to ${hidingRoom}.`,
      checked: false,
      forensicAnalyzed: false,
    },
  ]

  const adaCodeStore = createCodebaseStore(initialAdaCode(), {
    author: 'seed',
    note: 'Standard Inspector Ada investigation protocol',
  })

  const hotel = {
    caseId: normalizedCaseId,
    seed: rngSeed,
    customPremise: premise || null,
    solvabilityChecks,
    title: template.title,
    artifactName: template.artifactName,
    crimeScene: template.crimeScene,
    openingDispatch: template.openingDispatch,
    beat: 0,
    maxBeats: MAX_BEATS,
    paused: false,
    speed: 1,
    caseStatus: 'active', // 'active' | 'won' | 'lost'
    secretPassages,
    blackout: {
      active: false,
      startBeat: 10,
      endBeat: 12,
      beatsRemaining: 0,
    },
    activeEvent: null,
    triggeredEvents: [],
    expressWireTemplate: template.expressWire || {
      senderId: accomplice,
      codeword: `${suspects.find((s) => s.id === accomplice).wireCode} // EXPRESS DROP — STASH ${hidingRoom.toUpperCase()}`,
      decodedMeaning: `${suspects.find((s) => s.id === accomplice).name} confirmed extraction from ${hidingRoom} before 04:00 AM.`,
    },
    blackmail: {
      blackmailerId: mastermind,
      victimId: blackmailVictim,
      lever: template.blackmail?.lever || 'Compromising financial notes held by the Mastermind.',
      coverRoom: template.blackmail?.coverRoom || 'Grand Lobby',
      exposed: false,
      exposedAtBeat: null,
    },
    truth: {
      mastermind,
      accomplice,
      hidingRoom,
      initialHidingRoom: hidingRoom,
      carrierId: null, // null when hidden in a room, or suspectId when currently carried
      motive: template.motive,
      method: template.method,
    },
    detective: {
      room: 'Grand Lobby',
      prevRoom: 'Grand Lobby',
    },
    ada: {
      room: 'Grand Lobby',
      prevRoom: 'Grand Lobby',
      tailing: null,
      stakeoutRoom: null,
      orders: [],
      codeStore: adaCodeStore,
      state: {},
      notes: [
        {
          id: 'ada-0',
          beat: 0,
          time: formatBeatTime(0),
          text: 'Inspector Ada online. Ready to sweep clues, probe hidden passages, audit the Telegraph Office, or run your custom investigation code.',
        },
      ],
      sightings: [],
      lastAction: null,
      lastDecision: null,
      lastError: null,
      lastRehearsal: null,
    },
    suspects,
    clues,
    telegraph,
    forensics: [],
    links: [],
    contradictions: [],
    interrogations: [],
    confrontations: [],
    bugs: [],
    bugIntercepts: [],
    sting: null,
    stingHistory: [],
    replayFrames: [],
    _beatHighlights: [],
    accusation: null,
    verdict: null,
    codingStream: [],
    _autoCodingState: {
      lastContraCount: 0,
      lastPassageCount: 0,
      blackoutCoded: false,
    },
    timeline: [
      {
        id: nextLogId(),
        beat: 0,
        time: formatBeatTime(0),
        kind: 'case',
        actor: 'system',
        public: true,
        text: template.openingDispatch,
      },
    ],
    _seq: {
      nextClueId,
      nextAlibiId,
      nextContradictionId,
      nextLogId,
      nextForensicId,
      nextLinkId,
      nextBugId,
      nextInterceptId,
      nextStingId,
      nextConfrontId,
    },
  }

  captureReplayFrame(hotel, [`00:00 AM — ${template.artifactName} vanished from ${template.crimeScene}.`])
  return hotel
}

export function createHotelFromSpec(spec, { premise = '' } = {}) {
  return createHotel({ customSpec: spec, premise })
}

export function addTimeline(hotel, { kind = 'event', actor = 'system', isPublic = true, text, room = null }) {
  const entry = {
    id: hotel._seq.nextLogId(),
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    kind,
    actor,
    public: isPublic,
    room,
    text,
  }
  hotel.timeline.push(entry)
  if (hotel.timeline.length > 260) hotel.timeline.shift()
  return entry
}

export function getSuspect(hotel, id) {
  return hotel.suspects.find((s) => s.id === id) || null
}

// ============================================================================
// Iteration 4: Covert Listening Bugs, Counter-Sting Traps & Temporal Replay
// ============================================================================

export function addBeatHighlight(hotel, text) {
  if (!Array.isArray(hotel._beatHighlights)) hotel._beatHighlights = []
  const clean = String(text || '').trim()
  if (clean && !hotel._beatHighlights.includes(clean)) {
    hotel._beatHighlights.push(clean)
  }
}

/** Capture or update the exact ground-truth replay snapshot for the current beat (0..24). */
export function captureReplayFrame(hotel, extraHighlights = []) {
  const highlights = [...(hotel._beatHighlights || []), ...extraHighlights].filter(Boolean)
  const frame = {
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    blackoutActive: Boolean(hotel.blackout?.active),
    activeEvent: hotel.activeEvent ? { id: hotel.activeEvent.id, title: hotel.activeEvent.title } : null,
    hidingRoom: hotel.truth.hidingRoom,
    carrierId: hotel.truth.carrierId,
    detectiveRoom: hotel.detective.room,
    adaRoom: hotel.ada.room,
    adaAction: hotel.ada.lastAction
      ? {
          kind: hotel.ada.lastAction.kind,
          room: hotel.ada.lastAction.room || hotel.ada.room,
          suspectId: hotel.ada.lastAction.suspectId || null,
          reason: hotel.ada.lastAction.reason || '',
        }
      : null,
    bugs: (hotel.bugs || []).map((b) => ({
      id: b.id,
      room: b.room,
      active: b.active,
      sweptBy: b.sweptBy,
      interceptCount: b.interceptCount,
    })),
    sting: hotel.sting
      ? {
          id: hotel.sting.id,
          active: hotel.sting.active,
          kind: hotel.sting.kind,
          room: hotel.sting.room,
          caughtRedHanded: hotel.sting.caughtRedHanded,
          caughtSuspectId: hotel.sting.caughtSuspectId,
          caughtRoom: hotel.sting.caughtRoom,
        }
      : null,
    suspects: hotel.suspects.map((s) => {
      const meta = s._lastBeatMeta && s._lastBeatMeta.beat === hotel.beat ? s._lastBeatMeta : null
      const rev = s.schemeStore.current()
      const mutatedCode = s.lastAdaptedBeat === hotel.beat
      return {
        id: s.id,
        name: s.name,
        monogram: s.monogram,
        color: s.color,
        secretRole: s.secretRole,
        room: s.room,
        prevRoom: s.prevRoom,
        nervousness: s.nervousness,
        actionKind: meta?.actionKind || s.lastAction?.kind || (hotel.beat === 0 ? 'opening' : 'linger'),
        actionDetail:
          meta?.actionDetail ||
          s.memories[s.memories.length - 1]?.detail ||
          `In ${s.room} at ${formatBeatTime(hotel.beat)}.`,
        usedPassageId: meta?.usedPassageId || null,
        burnedClue: Boolean(meta?.burnedClue),
        sweptBugs: Boolean(meta?.sweptBugs),
        schemeVersion: rev.version,
        mutatedCode,
        mutationNote: mutatedCode ? rev.note : null,
      }
    }),
    events: [...new Set(highlights)].slice(0, 12),
  }

  if (!Array.isArray(hotel.replayFrames)) hotel.replayFrames = []
  const idx = hotel.replayFrames.findIndex((f) => f.beat === hotel.beat)
  if (idx >= 0) {
    const mergedEvents = [...new Set([...(hotel.replayFrames[idx].events || []), ...frame.events])].slice(0, 14)
    hotel.replayFrames[idx] = { ...frame, events: mergedEvents }
  } else {
    hotel.replayFrames.push(frame)
    hotel.replayFrames.sort((a, b) => a.beat - b.beat)
  }
  hotel._beatHighlights = []
  return frame
}

/** Find an active covert listening bug in a specific room. */
export function getActiveBugInRoom(hotel, room) {
  return (hotel.bugs || []).find((b) => b.active && b.room === room) || null
}

/** Plant a covert brass listening bug in `room` (enforces MAX_BUGS = 2 active bugs). */
export function plantListeningBug(hotel, room, plantedBy = 'detective') {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  if (!isValidRoom(room)) throw new Error(`Unknown hotel room: ${room}`)
  const existing = getActiveBugInRoom(hotel, room)
  if (existing) {
    return {
      ok: true,
      alreadyPlanted: true,
      bug: existing,
      replacedBug: null,
      activeCount: hotel.bugs.filter((b) => b.active).length,
    }
  }
  const activeBugs = hotel.bugs.filter((b) => b.active)
  let replacedBug = null
  if (activeBugs.length >= MAX_BUGS) {
    replacedBug = activeBugs[0]
    replacedBug.active = false
    replacedBug.recoveredAtBeat = hotel.beat
  }
  const bug = {
    id: hotel._seq.nextBugId(),
    room,
    plantedBy,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    active: true,
    sweptBy: null,
    sweptAtBeat: null,
    recoveredAtBeat: null,
    interceptCount: 0,
  }
  hotel.bugs.push(bug)
  const actorLabel = plantedBy === 'ada' ? 'Inspector Ada' : 'Detective'
  addTimeline(hotel, {
    kind: 'wiretap',
    actor: plantedBy,
    isPublic: true,
    room,
    text: `🎙️ LISTENING BUG PLANTED (${actorLabel}): Covert brass microphone concealed in ${room}${replacedBug ? ` (relocated from ${replacedBug.room})` : ''}.`,
  })
  addBeatHighlight(hotel, `🎙️ ${actorLabel} planted a covert brass listening bug in ${room}.`)
  return {
    ok: true,
    alreadyPlanted: false,
    bug,
    replacedBug,
    activeCount: hotel.bugs.filter((b) => b.active).length,
  }
}

/** Manually remove/recover an active listening bug from a room. */
export function removeListeningBug(hotel, room) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  const bug = getActiveBugInRoom(hotel, room)
  if (!bug) throw new Error(`No active listening bug in ${room}.`)
  bug.active = false
  bug.recoveredAtBeat = hotel.beat
  addTimeline(hotel, {
    kind: 'wiretap',
    actor: 'detective',
    isPublic: true,
    room,
    text: `🎙️ Listening bug recovered from ${room}.`,
  })
  return { ok: true, bug, activeCount: hotel.bugs.filter((b) => b.active).length }
}

/** Record an audio intercept picked up by a covert brass listening bug! */
export function recordBugIntercept(hotel, { bug, kind, room, suspect, partner = null, summary, transcript = null }) {
  if (!bug) return null
  bug.interceptCount++
  const intercept = {
    id: hotel._seq.nextInterceptId(),
    bugId: bug.id,
    room,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    kind,
    suspectId: suspect?.id || null,
    suspectName: suspect?.name || 'Unknown',
    partnerId: partner?.id || null,
    partnerName: partner?.name || null,
    summary,
    transcript,
  }
  hotel.bugIntercepts.unshift(intercept)
  if (hotel.bugIntercepts.length > 40) hotel.bugIntercepts.length = 40

  addTimeline(hotel, {
    kind: 'wiretap',
    actor: 'bug',
    isPublic: true,
    room,
    text: `🎙️ WIRETAP INTERCEPT (${room}): ${summary}`,
  })
  addBeatHighlight(hotel, `🎙️ Bug in ${room} intercepted ${kind.replace(/_/g, ' ')}: ${suspect?.name || 'unknown'}.`)

  if (suspect) {
    recordAdaSighting(hotel, suspect, `Wiretap acoustic match in ${room}: ${summary}`)
  }
  if (partner && kind === 'whisper') {
    recordAdaSighting(hotel, partner, `Wiretap whispered conversation in ${room} with ${suspect?.name || 'unknown'}.`)
    if (!hotel.links.some((l) => l.kind === 'wiretap' && l.fromSuspectId === suspect?.id && l.toSuspectId === partner.id)) {
      hotel.links.push({
        id: hotel._seq.nextLinkId(),
        kind: 'wiretap',
        fromSuspectId: suspect?.id || null,
        toSuspectId: partner.id,
        room,
        summary: `Wiretap caught ${suspect?.name} whispering to ${partner.name} in ${room}: "${transcript || summary}"`,
        beat: hotel.beat,
        time: formatBeatTime(hotel.beat),
      })
    }
  }
  detectContradictions(hotel)
  return intercept
}

/**
 * Launch a Counter-Sting Decoy Trap:
 *  - `counterfeit_artifact`: plant a UV-marked counterfeit replica in `room` to lure conspirators into inspecting it.
 *  - `telegraph_leak`: broadcast a false urgent syndicate wire warning of a raid, panicking conspirators into moving the real artifact!
 */
export function launchCounterSting(hotel, { kind = 'counterfeit_artifact', room = null, targetSuspectId = null } = {}) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  const stingKind = kind === 'telegraph_leak' ? 'telegraph_leak' : 'counterfeit_artifact'
  const targetRoom =
    stingKind === 'telegraph_leak'
      ? isValidRoom(room)
        ? room
        : 'Telegraph Office'
      : isValidRoom(room)
        ? room
        : hotel.detective.room

  if (targetSuspectId && !isValidSuspect(targetSuspectId)) {
    throw new Error(`Unknown target suspect: ${targetSuspectId}`)
  }

  if (hotel.sting) {
    hotel.sting.active = false
    hotel.stingHistory.unshift({ ...hotel.sting })
  }

  const summary =
    stingKind === 'telegraph_leak'
      ? `False Syndicate Telegraph dispatched: "RAID AT 03:00 — RELOCATE ${hotel.artifactName.toUpperCase()} NOW!" Designed to flush the culprits straight to their real stash.`
      : `UV-marked counterfeit ${hotel.artifactName} planted in ${targetRoom} — guaranteed to stain any conspirator who takes the bait.`

  const sting = {
    id: hotel._seq.nextStingId(),
    active: true,
    kind: stingKind,
    room: targetRoom,
    targetSuspectId: targetSuspectId || null,
    plantedBeat: hotel.beat,
    plantedTime: formatBeatTime(hotel.beat),
    triggered: false,
    triggeredBeat: null,
    caughtRedHanded: false,
    caughtSuspectId: null,
    caughtSuspectName: null,
    caughtRoom: null,
    caughtBy: null,
    summary,
    log: [{ beat: hotel.beat, time: formatBeatTime(hotel.beat), text: summary }],
  }
  hotel.sting = sting

  // Conspirators catch wind of the bait / false leak and their nerves spike!
  for (const s of hotel.suspects) {
    if (s.secretRole !== 'innocent') {
      s.nervousness = Math.min(100, s.nervousness + 8)
    }
  }

  if (stingKind === 'telegraph_leak') {
    hotel.telegraph.push({
      id: `wire-sting-${hotel.telegraph.length}`,
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      senderId: null,
      codeword: `STING-BAIT // RAID IMMINENT — MOVE ${hotel.artifactName.toUpperCase()} BEFORE 0300`,
      decodedMeaning: 'Detective’s false syndicate leak engineered to flush out the real hiding room.',
      checked: true,
      forensicAnalyzed: true,
      isStingBait: true,
    })
  }

  addTimeline(hotel, {
    kind: 'sting',
    actor: 'detective',
    isPublic: true,
    room: targetRoom,
    text: `🪤 COUNTER-STING DEPLOYED: ${summary}`,
  })
  addBeatHighlight(hotel, `🪤 Counter-Sting (${stingKind}) launched at ${targetRoom}.`)
  return { ok: true, sting }
}

/** Spring the active Counter-Sting for a clean Red-Handed Catch! */
export function triggerRedHandedCatch(hotel, suspect, { room, reason, caughtBy = 'ada' } = {}) {
  if (!hotel.sting || hotel.sting.caughtRedHanded || !suspect) return null
  const catchRoom = room || suspect.room
  hotel.sting.active = false
  hotel.sting.triggered = true
  hotel.sting.triggeredBeat = hotel.beat
  hotel.sting.caughtRedHanded = true
  hotel.sting.caughtSuspectId = suspect.id
  hotel.sting.caughtSuspectName = suspect.name
  hotel.sting.caughtRoom = catchRoom
  hotel.sting.caughtBy = caughtBy
  const msg = `RED-HANDED CATCH! ${suspect.name} took the ${hotel.sting.kind === 'telegraph_leak' ? 'false telegraph leak' : 'UV-marked counterfeit bait'} in ${catchRoom} — ${reason || 'caught handling the prize!'}`
  hotel.sting.log.push({ beat: hotel.beat, time: formatBeatTime(hotel.beat), text: msg })

  suspect.nervousness = Math.min(100, suspect.nervousness + 30)
  suspect.suspicion = Math.min(100, suspect.suspicion + 45)

  const clue = {
    id: hotel._seq.nextClueId(),
    room: catchRoom,
    kind: 'sting_catch',
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    suspectId: suspect.id,
    summary: `RED-HANDED STING PROOF (${catchRoom}): ${suspect.name} caught by ${caughtBy === 'ada' ? 'Inspector Ada' : 'UV counter-sting trap'} — ${reason || 'moving the stolen artifact!'}`,
    detail: msg,
    forensicKind: 'sample',
    forensicSample: `luminous UV counter-sting marking dye on ${suspect.name}'s gloves (${catchRoom})`,
    decodedText: null,
    passageId: null,
    forensicAnalyzed: true,
    forensicResult: msg,
    inspected: true,
    collectedBy: caughtBy === 'ada' ? 'ada' : 'detective',
    burned: false,
    isDecoy: false,
    exposedPlanterId: null,
  }
  hotel.clues.push(clue)
  recordAdaSighting(hotel, suspect, msg)
  addTimeline(hotel, {
    kind: 'sting',
    actor: caughtBy,
    isPublic: true,
    room: catchRoom,
    text: `🚨 ${msg}`,
  })
  addBeatHighlight(hotel, `🚨 RED-HANDED STING CATCH: ${suspect.name} trapped in ${catchRoom}!`)
  detectContradictions(hotel, suspect.id)
  return { sting: hotel.sting, clue }
}

/** Discover a hidden architectural secret passage and unlock it on the blueprint & Corkboard! */
export function discoverSecretPassage(hotel, passageId, discoveredBy = 'detective') {
  const passage = hotel.secretPassages.find((p) => p.id === passageId)
  if (!passage || passage.discovered) return null
  passage.discovered = true
  passage.discoveredBy = discoveredBy
  passage.discoveredBeat = hotel.beat
  const label = discoveredBy === 'ada' ? 'Inspector Ada' : discoveredBy === 'forensics' ? 'Forensic Lab' : 'Detective'
  addTimeline(hotel, {
    kind: 'passage',
    actor: discoveredBy,
    isPublic: true,
    room: passage.from,
    text: `SECRET PASSAGE DISCOVERED (${label}): ${passage.name} connecting ${passage.from} ↔ ${passage.to}! ${passage.mechanism}`,
  })
  hotel.links.push({
    id: hotel._seq.nextLinkId(),
    kind: 'passage',
    fromRoom: passage.from,
    toRoom: passage.to,
    fromSuspectId: null,
    toSuspectId: null,
    summary: `Secret Passage uncovered: ${passage.name} (${passage.from} ↔ ${passage.to}). Explains rapid "impossible" alibis bypassing the Lobby!`,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
  })
  return passage
}

/** Apply scheduled timed gala events (00:50 Champagne Toast, 01:40–02:00 Storm Blackout, 02:30 Express Telegraph Drop). */
export function applyScheduledEvents(hotel) {
  const triggered = []

  // Update active blackout window (beats 10, 11, 12)
  if (hotel.beat >= 10 && hotel.beat <= 12) {
    const justStarted = !hotel.blackout.active
    hotel.blackout.active = true
    hotel.blackout.beatsRemaining = 13 - hotel.beat
    hotel.activeEvent = SCHEDULED_EVENTS[1]
    if (justStarted) {
      hotel.triggeredEvents.push('storm_blackout')
      triggered.push(SCHEDULED_EVENTS[1])
      addTimeline(hotel, {
        kind: 'event',
        actor: 'system',
        isPublic: true,
        text: '⚡ 01:40 AM — STORM POWER BLACKOUT! Lightning blows the hotel mains for 30 minutes. Flashlights only — conspirators are moving boldly under cover of darkness!',
      })
    }
  } else if (hotel.blackout.active && hotel.beat >= 13) {
    hotel.blackout.active = false
    hotel.blackout.beatsRemaining = 0
    hotel.activeEvent = null
    addTimeline(hotel, {
      kind: 'event',
      actor: 'system',
      isPublic: true,
      text: '02:10 AM — Auxiliary generators kick in! The brass chandeliers flicker back to life across the Grand Obsidian Hotel.',
    })
  } else {
    hotel.activeEvent = null
  }

  // Beat 5 (00:50 AM): Midnight Champagne Toast pulls innocent guests to Grand Lobby!
  if (hotel.beat === 5 && !hotel.triggeredEvents.includes('champagne_toast')) {
    hotel.triggeredEvents.push('champagne_toast')
    hotel.activeEvent = SCHEDULED_EVENTS[0]
    triggered.push(SCHEDULED_EVENTS[0])
    for (const s of hotel.suspects) {
      if (s.secretRole === 'innocent' && s.room !== 'Grand Lobby') {
        s.prevRoom = s.room
        s.room = nextStep(s.room, 'Grand Lobby')
      }
    }
    addTimeline(hotel, {
      kind: 'event',
      actor: 'system',
      isPublic: true,
      room: 'Grand Lobby',
      text: '🥂 00:50 AM — MIDNIGHT CHAMPAGNE TOAST! Innocent gala guests gather in the Grand Lobby — leaving the Clockwork Vault and sub-levels eerily quiet.',
    })
  }

  // Beat 15 (02:30 AM): Express Telegraph Drop delivers an urgent new wire + cipher scrap!
  if (hotel.beat === 15 && !hotel.triggeredEvents.includes('express_telegraph')) {
    hotel.triggeredEvents.push('express_telegraph')
    hotel.activeEvent = SCHEDULED_EVENTS[2]
    triggered.push(SCHEDULED_EVENTS[2])
    const tpl = hotel.expressWireTemplate
    const sender = getSuspect(hotel, tpl.senderId) || getSuspect(hotel, hotel.truth.accomplice)
    const liveCodeword = tpl.codeword.includes(hotel.truth.hidingRoom.toUpperCase())
      ? tpl.codeword
      : `${tpl.codeword} // CURRENT STASH: ${hotel.truth.hidingRoom.toUpperCase()}`
    const wire = {
      id: `wire-express-${hotel.telegraph.length}`,
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      senderId: sender.id,
      codeword: liveCodeword,
      decodedMeaning: `${tpl.decodedMeaning} (Active hiding room at 02:30 AM: ${hotel.truth.hidingRoom}.)`,
      checked: false,
      forensicAnalyzed: false,
    }
    hotel.telegraph.push(wire)
    hotel.clues.push({
      id: hotel._seq.nextClueId(),
      room: 'Telegraph Office',
      kind: 'cipher_scrap',
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      suspectId: sender.id,
      summary: `02:30 AM Express Telegraph cipher ribbon: "${liveCodeword.slice(0, 72)}"`,
      detail: `Urgent midnight express wire linked to ${sender.name}; decode in the Forensic Lab for exact coordinates.`,
      forensicKind: 'cipher',
      forensicSample: liveCodeword,
      decodedText: wire.decodedMeaning,
      passageId: null,
      forensicAnalyzed: false,
      forensicResult: null,
      inspected: false,
      collectedBy: null,
      burned: false,
      isDecoy: false,
      exposedPlanterId: null,
    })
    addTimeline(hotel, {
      kind: 'telegraph',
      actor: 'system',
      isPublic: true,
      room: 'Telegraph Office',
      text: '⚡ 02:30 AM — EXPRESS TELEGRAPH DROP! The continental wire clatters in the Telegraph Office with a fresh coded syndicate dispatch!',
    })
  }

  return triggered
}

/** Move the player's detective to any hotel room (direct click on blueprint). */
export function moveDetective(hotel, room) {
  if (!isValidRoom(room)) throw new Error(`Unknown hotel room: ${room}`)
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  hotel.detective.prevRoom = hotel.detective.room
  hotel.detective.room = room
  addTimeline(hotel, {
    kind: 'detective',
    actor: 'detective',
    isPublic: true,
    room,
    text: `Detective stepped into ${room}.`,
  })
  return { room, prevRoom: hotel.detective.prevRoom }
}

/** Inspect unexamined clues (and telegraph log if in Telegraph Office, plus optional hidden-panel search) in the detective's current room. */
export function inspectCurrentRoom(hotel, clueId = null, { searchPassage = false } = {}) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')
  const room = hotel.detective.room
  const found = []
  const discoveredPassages = []

  for (const c of hotel.clues) {
    if (c.room !== room) continue
    if (clueId && c.id !== clueId) continue
    if (!c.inspected) {
      c.inspected = true
      c.collectedBy = 'detective'
      found.push(c)
      if (c.passageId) {
        const p = discoverSecretPassage(hotel, c.passageId, 'detective')
        if (p) discoveredPassages.push(p)
      }
    }
  }

  if (searchPassage) {
    const touching = hotel.secretPassages.filter((p) => !p.discovered && (p.from === room || p.to === room))
    for (const p of touching) {
      const disc = discoverSecretPassage(hotel, p.id, 'detective')
      if (disc) discoveredPassages.push(disc)
    }
    if (!touching.length && !discoveredPassages.length) {
      addTimeline(hotel, {
        kind: 'detective',
        actor: 'detective',
        isPublic: true,
        room,
        text: `Tapped walls and molding in ${room} — no undiscovered secret panels here.`,
      })
    }
  }

  const wiresChecked = []
  if (room === 'Telegraph Office') {
    for (const w of hotel.telegraph) {
      if (!w.checked) {
        w.checked = true
        wiresChecked.push(w)
      }
    }
  }

  if (found.length) {
    addTimeline(hotel, {
      kind: 'clue',
      actor: 'detective',
      isPublic: true,
      room,
      text: `Examined ${found.length} clue(s) in ${room}: ${found.map((c) => c.summary).join(' | ')}`,
    })
  }
  if (wiresChecked.length) {
    addTimeline(hotel, {
      kind: 'telegraph',
      actor: 'detective',
      isPublic: true,
      room,
      text: `Audited ${wiresChecked.length} coded telegraph dispatch(es) in the Telegraph Office.`,
    })
  }
  const newContradictions = detectContradictions(hotel)
  return { room, found, wiresChecked, discoveredPassages, newContradictions }
}

/**
 * Forensic Lab Actions:
 *  - `decode_cipher`: decode an inspected cipher_scrap clue or checked telegraph wire into plain intel.
 *  - `match_sample`: chemically match ink/mud/oil/wax residue to room origins, expose planted decoys, or uncover secret passages!
 *  - `cross_link`: cross-link two suspects to expose hidden blackmail levers (clearing red herrings) or confirm syndicate alliances!
 */
export function runForensicAction(hotel, { action, clueId = null, wireId = null, suspectA = null, suspectB = null } = {}) {
  if (hotel.caseStatus !== 'active') throw new Error('Case is already closed.')

  if (action === 'decode_cipher') {
    const clue =
      (clueId && hotel.clues.find((c) => c.id === clueId && c.inspected)) ||
      hotel.clues.find((c) => c.inspected && c.kind === 'cipher_scrap' && !c.forensicAnalyzed)
    const wire =
      !clue &&
      ((wireId && hotel.telegraph.find((w) => w.id === wireId && w.checked)) ||
        hotel.telegraph.find((w) => w.checked && !w.forensicAnalyzed))

    if (!clue && !wire) {
      throw new Error('Inspect a cipher scrap clue or audit a Telegraph Office wire first to decode it.')
    }

    let summary
    let targetId
    if (clue) {
      clue.forensicAnalyzed = true
      const sender = getSuspect(hotel, clue.suspectId)
      const decoded =
        clue.decodedText ||
        `Decoded "${clue.forensicSample || clue.summary}": confirms ${sender?.name || 'a conspirator'} coordinated movement near ${hotel.truth.hidingRoom}.`
      clue.forensicResult = decoded
      summary = `CIPHER DECODED (${clue.room}): ${decoded}`
      targetId = clue.id
    } else {
      wire.forensicAnalyzed = true
      const sender = getSuspect(hotel, wire.senderId)
      const decoded =
        wire.decodedMeaning ||
        `Decoded wire "${wire.codeword}": ${sender?.name || 'conspirator'} signaling stash status.`
      summary = `WIRE DECODED (${wire.time}, ${sender?.name || 'Unknown'}): ${decoded}`
      targetId = wire.id
    }

    const report = {
      id: hotel._seq.nextForensicId(),
      action: 'decode_cipher',
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      targetId,
      summary,
    }
    hotel.forensics.unshift(report)
    addTimeline(hotel, { kind: 'forensics', actor: 'detective', isPublic: true, text: `🔬 FORENSIC LAB: ${summary}` })
    const newContradictions = detectContradictions(hotel)
    return { ok: true, report, newContradictions }
  }

  if (action === 'match_sample') {
    const clue =
      (clueId && hotel.clues.find((c) => c.id === clueId && c.inspected)) ||
      hotel.clues.find((c) => c.inspected && c.kind !== 'cipher_scrap' && !c.forensicAnalyzed)
    if (!clue) {
      throw new Error('Inspect a physical trace (footprints, ink, wax, vault scratch, or decoy) first to analyze its residue.')
    }
    clue.forensicAnalyzed = true
    const discoveredPassages = []
    let summary = ''

    if (clue.isDecoy && clue.plantedBy) {
      const planter = getSuspect(hotel, clue.plantedBy)
      const framed = getSuspect(hotel, clue.suspectId)
      clue.exposedPlanterId = planter?.id || null
      summary = `DECOY EXPOSED! Chemical ink & dust analysis proves the "${framed?.name}" trace in ${clue.room} was FORGED and planted by ${planter?.name} (${planter?.footprintTell})!`
      clue.forensicResult = summary
      if (planter) {
        planter.nervousness = Math.min(100, planter.nervousness + 14)
        planter.suspicion = Math.min(100, planter.suspicion + 25)
      }
      hotel.links.push({
        id: hotel._seq.nextLinkId(),
        kind: 'decoy_exposed',
        fromSuspectId: planter?.id || null,
        toSuspectId: framed?.id || null,
        room: clue.room,
        summary,
        beat: hotel.beat,
        time: formatBeatTime(hotel.beat),
      })
    } else if (clue.passageId) {
      const passage = discoverSecretPassage(hotel, clue.passageId, 'forensics')
      if (passage) discoveredPassages.push(passage)
      const pObj = hotel.secretPassages.find((p) => p.id === clue.passageId)
      const sus = getSuspect(hotel, clue.suspectId)
      summary = `DUAL-ROOM RESIDUE MATCH: Sample "${clue.forensicSample}" matches BOTH ${pObj?.from} and ${pObj?.to} — proving ${sus?.name || 'a suspect'} used the ${pObj?.name} secret passage!`
      clue.forensicResult = summary
    } else {
      const sus = getSuspect(hotel, clue.suspectId)
      const origin = sus?.residueOrigin || clue.room
      summary = `RESIDUE CONFIRMED (${clue.room}): Micro-sample "${clue.forensicSample || sus?.footprintTell}" matches ${sus?.name || 'unknown'}'s signature residue (typical origin: ${origin}). Genuine non-forged evidence.`
      clue.forensicResult = summary
    }

    const report = {
      id: hotel._seq.nextForensicId(),
      action: 'match_sample',
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      targetId: clue.id,
      summary,
      discoveredPassages,
    }
    hotel.forensics.unshift(report)
    addTimeline(hotel, { kind: 'forensics', actor: 'detective', isPublic: true, room: clue.room, text: `🔬 FORENSIC LAB: ${summary}` })
    const newContradictions = detectContradictions(hotel)
    return { ok: true, report, discoveredPassages, newContradictions }
  }

  if (action === 'cross_link') {
    if (!isValidSuspect(suspectA) || !isValidSuspect(suspectB) || suspectA === suspectB) {
      throw new Error('Select two distinct suspects to cross-link for hidden alliances or blackmail levers.')
    }
    const a = getSuspect(hotel, suspectA)
    const b = getSuspect(hotel, suspectB)
    const pair = new Set([suspectA, suspectB])
    let kind = 'none'
    let summary = ''
    let link = null

    if (pair.has(hotel.blackmail.blackmailerId) && pair.has(hotel.blackmail.victimId)) {
      const blackmailer = getSuspect(hotel, hotel.blackmail.blackmailerId)
      const victim = getSuspect(hotel, hotel.blackmail.victimId)
      hotel.blackmail.exposed = true
      hotel.blackmail.exposedAtBeat = hotel.beat
      victim.nervousness = Math.max(8, victim.nervousness - 18)
      blackmailer.nervousness = Math.min(100, blackmailer.nervousness + 12)
      blackmailer.suspicion = Math.min(100, blackmailer.suspicion + 20)
      kind = 'blackmail'
      summary = `BLACKMAIL LEVER EXPOSED! ${blackmailer.name} has been coercing innocent guest ${victim.name}: "${hotel.blackmail.lever}" — explaining ${victim.name}'s evasive ${hotel.blackmail.coverRoom} red-herring alibi! Question ${victim.name} again for a direct lead.`
      if (!hotel.links.some((l) => l.kind === 'blackmail')) {
        link = {
          id: hotel._seq.nextLinkId(),
          kind: 'blackmail',
          fromSuspectId: blackmailer.id,
          toSuspectId: victim.id,
          summary,
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
        }
        hotel.links.push(link)
      }
    } else if (pair.has(hotel.truth.mastermind) && pair.has(hotel.truth.accomplice)) {
      const evidenceForPair =
        hotel.clues.filter((c) => c.inspected && !c.isDecoy && pair.has(c.suspectId)).length +
        hotel.telegraph.filter((w) => w.checked && pair.has(w.senderId)).length +
        hotel.contradictions.filter((c) => pair.has(c.suspectId)).length
      if (evidenceForPair >= 2) {
        kind = 'syndicate'
        summary = `SYNDICATE CONSPIRACY LINK CONFIRMED! Timeline overlaps, physical traces, and wire patterns strongly bind ${a.name} and ${b.name} as active co-conspirators!`
        if (!hotel.links.some((l) => l.kind === 'syndicate')) {
          link = {
            id: hotel._seq.nextLinkId(),
            kind: 'syndicate',
            fromSuspectId: a.id,
            toSuspectId: b.id,
            summary,
            beat: hotel.beat,
            time: formatBeatTime(hotel.beat),
          }
          hotel.links.push(link)
        }
      } else {
        kind = 'insufficient'
        summary = `Cross-link between ${a.name} and ${b.name} shows faint overlap, but you need at least 2 inspected clues/wires/contradictions implicating them to confirm a syndicate bond.`
      }
    } else {
      kind = 'clean'
      summary = `Cross-link analysis found NO secret alliance or blackmail lever between ${a.name} and ${b.name}.`
    }

    const report = {
      id: hotel._seq.nextForensicId(),
      action: 'cross_link',
      kind,
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      suspectA,
      suspectB,
      summary,
      link,
    }
    hotel.forensics.unshift(report)
    addTimeline(hotel, { kind: 'forensics', actor: 'detective', isPublic: true, text: `🔬 FORENSIC CROSS-LINK: ${summary}` })
    return { ok: true, report, link, blackmailExposed: hotel.blackmail.exposed }
  }

  throw new Error(`Unknown forensic action: "${action}". Use decode_cipher, match_sample, or cross_link.`)
}

/** Record an alibi claim from a suspect and immediately run mechanical contradiction detection. */
export function recordAlibi(hotel, suspectId, alibiClaim) {
  const suspect = getSuspect(hotel, suspectId)
  if (!suspect || !alibiClaim || !alibiClaim.claimedRoom || !isValidRoom(alibiClaim.claimedRoom)) return null
  const beatStart = Math.max(0, Math.min(hotel.beat, Math.floor(Number(alibiClaim.beatStart ?? 0))))
  const beatEnd = Math.max(beatStart, Math.min(hotel.beat, Math.floor(Number(alibiClaim.beatEnd ?? hotel.beat))))
  const alibi = {
    id: hotel._seq.nextAlibiId(),
    suspectId,
    beatRecorded: hotel.beat,
    claimedRoom: alibiClaim.claimedRoom,
    beatStart,
    beatEnd,
    timeWindow: `${formatBeatTime(beatStart)}–${formatBeatTime(beatEnd)}`,
    summary: String(alibiClaim.summary || `Claimed to be in ${alibiClaim.claimedRoom}.`).slice(0, 180),
    checked: false,
    contradicted: false,
    coercedRedHerring: suspect.isBlackmailed && !hotel.blackmail.exposed,
  }
  suspect.alibis.push(alibi)
  return alibi
}

/**
 * Mechanically cross-check every suspect's recorded alibi claims against:
 *  - Verified non-decoy collected clues (inspected by Detective or Ada)
 *  - Inspector Ada's verified sightings
 *  - Audited telegraph logs
 * Clues never lie; any mismatch creates a Verified Contradiction and spikes suspect nervousness!
 */
export function detectContradictions(hotel, targetSuspectId = null) {
  const created = []
  const existingKey = new Set(hotel.contradictions.map((c) => `${c.alibiId}:${c.evidenceId}`))

  const inspectedClues = hotel.clues.filter((c) => c.inspected && !c.isDecoy && c.suspectId)
  const checkedWires = hotel.telegraph.filter((w) => w.checked && w.senderId)

  for (const suspect of hotel.suspects) {
    if (targetSuspectId && suspect.id !== targetSuspectId) continue
    for (const alibi of suspect.alibis) {
      alibi.checked = true
      const checkEvidence = (evidenceId, evidenceKind, beat, actualRoom, evidenceSummary) => {
        if (beat < alibi.beatStart || beat > alibi.beatEnd) return
        if (actualRoom === alibi.claimedRoom) return
        const key = `${alibi.id}:${evidenceId}`
        if (existingKey.has(key)) return
        existingKey.add(key)
        alibi.contradicted = true
        const viaPassage = findSecretPassageBetween(alibi.claimedRoom, actualRoom, hotel.secretPassages)
        const passageNote = viaPassage?.discovered
          ? ` (Note: ${viaPassage.name} links ${alibi.claimedRoom} ↔ ${actualRoom} in 1 beat!)`
          : ''
        const contradiction = {
          id: hotel._seq.nextContradictionId(),
          suspectId: suspect.id,
          suspectName: suspect.name,
          alibiId: alibi.id,
          evidenceId,
          evidenceKind,
          beat,
          time: formatBeatTime(beat),
          claimedRoom: alibi.claimedRoom,
          provenRoom: actualRoom,
          summary: `${suspect.name} claimed ${alibi.claimedRoom} (${alibi.timeWindow}), but ${evidenceKind} proves they were in ${actualRoom} at ${formatBeatTime(beat)}: ${evidenceSummary}${passageNote}`,
        }
        hotel.contradictions.push(contradiction)
        created.push(contradiction)
        suspect.nervousness = Math.min(100, suspect.nervousness + 22)
        suspect.suspicion = Math.min(100, suspect.suspicion + 30)
        addTimeline(hotel, {
          kind: 'contradiction',
          actor: 'system',
          isPublic: true,
          room: actualRoom,
          text: `CONTRADICTION PROVEN: ${contradiction.summary}`,
        })
      }

      for (const c of inspectedClues) {
        if (c.suspectId === suspect.id) {
          checkEvidence(c.id, `physical clue (${c.kind})`, c.beat, c.room, c.summary)
        }
      }
      for (const w of checkedWires) {
        if (w.senderId === suspect.id) {
          checkEvidence(w.id, 'telegraph dispatch', w.beat, 'Telegraph Office', `Sent coded wire "${w.codeword}"`)
        }
      }
      for (const s of hotel.ada.sightings) {
        if (s.suspectId === suspect.id) {
          checkEvidence(s.id, 'Inspector Ada sighting', s.beat, s.room, s.summary)
        }
      }
    }
  }
  return created
}

// ============================================================================
// Iteration 3: CSP/SAT Temporal Alibi Solver, Bayesian Suspect Posteriors,
// Programmatic Cryptanalysis, and Adversarial Deception Engine
// ============================================================================

/**
 * Build a strictly ZERO-PEEKING CSP snapshot for Inspector Ada & the Observatory.
 * Includes ONLY legally observed anchors (inspected non-decoy clues, exposed decoy planters,
 * audited telegraph wires, Inspector Ada sightings), recorded alibis, proven contradictions,
 * exposed forensic links/blackmail, and discovered passage IDs.
 */
export function buildAdaCspSnapshot(hotel) {
  const anchorsBySuspect = Object.fromEntries(SUSPECT_IDS.map((id) => [id, []]))
  const alibisBySuspect = Object.fromEntries(SUSPECT_IDS.map((id) => [id, []]))
  const contradictionsBySuspect = Object.fromEntries(SUSPECT_IDS.map((id) => [id, 0]))
  const clueSignalsBySuspect = Object.fromEntries(
    SUSPECT_IDS.map((id) => [id, { strong: 0, medium: 0, light: 0, analyzed: 0, exposedPlanter: 0, exoneratedDecoy: 0 }]),
  )
  const wireSignalsBySuspect = Object.fromEntries(SUSPECT_IDS.map((id) => [id, { checked: 0, decoded: 0 }]))
  const blackoutObserved = new Set()

  const addAnchor = (suspectId, anchor) => {
    if (!anchorsBySuspect[suspectId]) return
    anchorsBySuspect[suspectId].push(anchor)
    if (anchor.beat >= 10 && anchor.beat <= 12) blackoutObserved.add(suspectId)
  }

  // 1. Legally inspected physical clues
  for (const c of hotel.clues) {
    if (!c.inspected) continue
    if (c.isDecoy) {
      if (c.exposedPlanterId && anchorsBySuspect[c.exposedPlanterId]) {
        addAnchor(c.exposedPlanterId, {
          id: c.id,
          beat: c.beat,
          room: c.room,
          source: 'exposed_decoy',
          summary: `Forensics exposed ${c.exposedPlanterId} planting decoy in ${c.room}`,
        })
        clueSignalsBySuspect[c.exposedPlanterId].exposedPlanter++
        if (c.suspectId && clueSignalsBySuspect[c.suspectId]) {
          clueSignalsBySuspect[c.suspectId].exoneratedDecoy++
        }
      }
      continue
    }
    if (!c.suspectId || !anchorsBySuspect[c.suspectId]) continue
    addAnchor(c.suspectId, {
      id: c.id,
      beat: c.beat,
      room: c.room,
      source: `clue:${c.kind}`,
      summary: c.summary,
    })
    const sig = clueSignalsBySuspect[c.suspectId]
    if (c.kind === 'vault_scratch' || c.kind === 'stash_mark' || c.kind === 'sting_catch' || c.kind === 'confession_lead') sig.strong++
    else if (c.kind === 'passage_trace' || c.kind === 'cipher_scrap' || c.kind === 'burnt_remnant' || c.kind === 'bug_tamper') sig.medium++
    else sig.light++
    if (c.forensicAnalyzed) sig.analyzed++
  }

  // 1b. Legally captured listening-bug intercepts
  for (const tap of hotel.bugIntercepts || []) {
    if (tap.suspectId && anchorsBySuspect[tap.suspectId]) {
      addAnchor(tap.suspectId, {
        id: tap.id,
        beat: tap.beat,
        room: tap.room,
        source: `bug:${tap.kind}`,
        summary: tap.summary,
      })
      clueSignalsBySuspect[tap.suspectId].medium++
    }
    if (tap.partnerId && tap.kind === 'whisper' && anchorsBySuspect[tap.partnerId]) {
      addAnchor(tap.partnerId, {
        id: `${tap.id}-partner`,
        beat: tap.beat,
        room: tap.room,
        source: 'bug:whisper',
        summary: tap.summary,
      })
      clueSignalsBySuspect[tap.partnerId].medium++
    }
  }

  // 2. Legally audited telegraph wires
  for (const w of hotel.telegraph) {
    if (!w.checked || !w.senderId || !anchorsBySuspect[w.senderId]) continue
    addAnchor(w.senderId, {
      id: w.id,
      beat: w.beat,
      room: 'Telegraph Office',
      source: 'telegraph_wire',
      summary: `Dispatched coded wire "${w.codeword}"`,
    })
    wireSignalsBySuspect[w.senderId].checked++
    if (w.forensicAnalyzed) wireSignalsBySuspect[w.senderId].decoded++
  }

  // 3. Inspector Ada verified sightings
  for (const s of hotel.ada.sightings) {
    if (!anchorsBySuspect[s.suspectId]) continue
    addAnchor(s.suspectId, {
      id: s.id,
      beat: s.beat,
      room: s.room,
      source: 'ada_sighting',
      summary: s.summary,
    })
  }

  // 4. Recorded alibis & proven contradictions
  for (const s of hotel.suspects) {
    alibisBySuspect[s.id] = s.alibis.map((a) => ({
      id: a.id,
      claimedRoom: a.claimedRoom,
      beatStart: a.beatStart,
      beatEnd: a.beatEnd,
      timeWindow: a.timeWindow,
      contradicted: Boolean(a.contradicted),
      summary: a.summary,
    }))
  }
  for (const contra of hotel.contradictions) {
    if (contradictionsBySuspect[contra.suspectId] !== undefined) {
      contradictionsBySuspect[contra.suspectId]++
    }
  }

  const discoveredPassageIds = hotel.secretPassages.filter((p) => p.discovered).map((p) => p.id)
  const syndicateLinks = hotel.links
    .filter((l) => l.kind === 'syndicate' && l.fromSuspectId && l.toSuspectId)
    .map((l) => [l.fromSuspectId, l.toSuspectId])

  return {
    beat: hotel.beat,
    blackoutOccurred: hotel.beat >= 10,
    anchorsBySuspect,
    alibisBySuspect,
    contradictionsBySuspect,
    clueSignalsBySuspect,
    wireSignalsBySuspect,
    blackoutObserved: [...blackoutObserved],
    blackmail: hotel.blackmail.exposed
      ? {
          exposed: true,
          blackmailerId: hotel.blackmail.blackmailerId,
          victimId: hotel.blackmail.victimId,
        }
      : { exposed: false, blackmailerId: null, victimId: null },
    syndicateLinks,
    discoveredPassageIds,
  }
}

/** Build a strictly ZERO-PEEKING cryptanalysis snapshot (only inspected cipher scraps & checked wires). */
export function buildAdaCryptoSnapshot(hotel) {
  const ciphers = []
  for (const c of hotel.clues) {
    if (!c.inspected || c.kind !== 'cipher_scrap') continue
    ciphers.push({
      id: c.id,
      source: 'clue',
      room: c.room,
      beat: c.beat,
      analyzed: Boolean(c.forensicAnalyzed),
      ciphertext: String(c.forensicSample || c.summary || ''),
    })
  }
  for (const w of hotel.telegraph) {
    if (!w.checked) continue
    ciphers.push({
      id: w.id,
      source: 'wire',
      room: 'Telegraph Office',
      beat: w.beat,
      analyzed: Boolean(w.forensicAnalyzed),
      ciphertext: String(w.codeword || ''),
    })
  }
  return { ciphers }
}

/**
 * Exact shortest-path temporal CSP feasibility solver.
 * Checks whether `suspectId` could physically reach `claimedRoom` at `atBeat`
 * given all legally observed anchors in `cspSnapshot`.
 */
export function checkAlibiTemporal(cspSnapshot, suspectId, claimedRoom, atBeat) {
  const beatNum = Math.max(0, Math.min(MAX_BEATS, Math.floor(Number(atBeat) || 0)))
  if (!isValidSuspect(suspectId) || !isValidRoom(claimedRoom)) {
    return {
      suspectId,
      claimedRoom,
      atBeat: beatNum,
      status: 'IMPOSSIBLE',
      feasible: false,
      minTravelBeats: 99,
      requiresSecretPassage: false,
      anchorsChecked: 0,
      anchorConflicts: [],
      passageHypotheses: [],
    }
  }
  const anchors = cspSnapshot?.anchorsBySuspect?.[suspectId] || []
  const discoveredSet = new Set(cspSnapshot?.discoveredPassageIds || [])
  const anchorConflicts = []
  const passageHypotheses = new Set()
  let hasHardImpossible = false
  let hasPassageOnly = false
  let minTravelBeats = 0
  let tightestMargin = Infinity

  for (const anchor of anchors) {
    const dt = Math.abs(beatNum - anchor.beat)
    const corridorDist = roomDistance(anchor.room, claimedRoom)
    const passageDist = roomDistance(anchor.room, claimedRoom, { passablePassages: SECRET_PASSAGES })
    const margin = dt - corridorDist
    if (margin < tightestMargin || (margin === tightestMargin && corridorDist > minTravelBeats)) {
      tightestMargin = margin
      minTravelBeats = corridorDist
    }
    if (corridorDist > dt) {
      const resolvedByPassage = passageDist <= dt
      let passageHint = null
      if (resolvedByPassage) {
        hasPassageOnly = true
        const pPath = shortestPath(anchor.room, claimedRoom, { passablePassages: SECRET_PASSAGES })
        const usedPassages = []
        for (let i = 0; i < pPath.length - 1; i++) {
          const p = findSecretPassageBetween(pPath[i], pPath[i + 1], SECRET_PASSAGES)
          if (p) {
            const label = discoveredSet.has(p.id)
              ? `${p.name} (${p.from} ↔ ${p.to})`
              : `Hypothesized Secret Passage (${p.from} ↔ ${p.to})`
            usedPassages.push(label)
            passageHypotheses.add(label)
          }
        }
        passageHint = usedPassages.join(' + ') || 'Hypothesized Secret Passage'
      } else {
        hasHardImpossible = true
      }
      anchorConflicts.push({
        anchorId: anchor.id,
        anchorRoom: anchor.room,
        anchorBeat: anchor.beat,
        source: anchor.source,
        summary: anchor.summary,
        availableBeats: dt,
        corridorDist,
        passageDist,
        resolvedByPassage,
        passageHint,
      })
    }
  }

  const status = hasHardImpossible ? 'IMPOSSIBLE' : hasPassageOnly ? 'PASSAGE-REQUIRED' : 'FEASIBLE'
  return {
    suspectId,
    claimedRoom,
    atBeat: beatNum,
    status,
    feasible: !hasHardImpossible,
    minTravelBeats,
    requiresSecretPassage: !hasHardImpossible && hasPassageOnly,
    anchorsChecked: anchors.length,
    anchorConflicts,
    passageHypotheses: [...passageHypotheses],
  }
}

/**
 * Compute Bayesian-and-constraint guilt posteriors across all 5 suspects
 * strictly from legally observed evidence in `cspSnapshot` (ZERO peeking!).
 */
export function rankSuspectsCsp(cspSnapshot, suspectsBrief = SUSPECT_ROSTER, beat = 0) {
  const blackoutSet = new Set(cspSnapshot?.blackoutObserved || [])
  const blackmail = cspSnapshot?.blackmail || { exposed: false, blackmailerId: null, victimId: null }
  const syndicateSet = new Set((cspSnapshot?.syndicateLinks || []).flat())

  const raw = SUSPECT_ROSTER.map((profile) => {
    const id = profile.id
    const brief = suspectsBrief.find((s) => s.id === id) || {}
    const clues = cspSnapshot?.clueSignalsBySuspect?.[id] || {
      strong: 0,
      medium: 0,
      light: 0,
      analyzed: 0,
      exposedPlanter: 0,
      exoneratedDecoy: 0,
    }
    const wires = cspSnapshot?.wireSignalsBySuspect?.[id] || { checked: 0, decoded: 0 }
    const contradictions = cspSnapshot?.contradictionsBySuspect?.[id] || 0
    const alibis = cspSnapshot?.alibisBySuspect?.[id] || []
    const blackmailCleared = Boolean(blackmail.exposed && blackmail.victimId === id)
    const isExposedBlackmailer = Boolean(blackmail.exposed && blackmail.blackmailerId === id)

    let impossibleAlibis = 0
    let passageAlibis = 0
    for (const a of alibis) {
      // Check both window start and end for temporal CSP violations
      const pStart = checkAlibiTemporal(cspSnapshot, id, a.claimedRoom, a.beatStart)
      const pEnd = checkAlibiTemporal(cspSnapshot, id, a.claimedRoom, a.beatEnd)
      if (pStart.status === 'IMPOSSIBLE' || pEnd.status === 'IMPOSSIBLE') impossibleAlibis++
      else if (pStart.status === 'PASSAGE-REQUIRED' || pEnd.status === 'PASSAGE-REQUIRED') passageAlibis++
    }

    let logOdds = 0
    const reasons = []

    const clueCount = clues.strong + clues.medium + clues.light + clues.exposedPlanter
    if (clues.strong > 0) {
      logOdds += clues.strong * 1.15
      reasons.push(`${clues.strong} crime/stash trace(s)`)
    }
    if (clues.medium > 0) {
      logOdds += clues.medium * 0.95
      reasons.push(`${clues.medium} passage/cipher/ash clue(s)`)
    }
    if (clues.light > 0) {
      logOdds += clues.light * 0.65
      reasons.push(`${clues.light} footprint/echo clue(s)`)
    }
    if (clues.analyzed > 0) {
      logOdds += clues.analyzed * 0.35
    }
    if (clues.exposedPlanter > 0) {
      logOdds += clues.exposedPlanter * 1.85
      reasons.push(`caught planting ${clues.exposedPlanter} decoy(s)`)
    }
    if (clues.exoneratedDecoy > 0) {
      logOdds -= clues.exoneratedDecoy * 0.6
      reasons.push('framed by exposed decoy')
    }
    if (wires.checked > 0) {
      logOdds += wires.checked * 0.9 + wires.decoded * 0.5
      reasons.push(`${wires.checked} audited wire(s)`)
    }
    if (contradictions > 0) {
      logOdds += contradictions * (blackmailCleared ? 0.15 : 1.45)
      reasons.push(`${contradictions} proven contradiction(s)`)
    }
    if (impossibleAlibis > 0) {
      logOdds += impossibleAlibis * (blackmailCleared ? 0.1 : 0.85)
      reasons.push(`${impossibleAlibis} CSP-impossible alibi(s)`)
    }
    if (passageAlibis > 0) {
      logOdds += passageAlibis * 1.1
      reasons.push(`${passageAlibis} passage-required alibi(s)`)
    }
    const blackoutGap = Boolean((cspSnapshot?.blackoutOccurred || beat >= 10) && !blackoutSet.has(id))
    if (blackoutGap) {
      logOdds += 0.4
      reasons.push('unobserved during blackout')
    }
    if (blackmailCleared) {
      logOdds -= 2.2
      reasons.push('blackmail victim cleared')
    }
    if (isExposedBlackmailer) {
      logOdds += 1.95
      reasons.push('proven blackmailer')
    }
    if (syndicateSet.has(id)) {
      logOdds += 0.85
      reasons.push('confirmed syndicate link')
    }
    const nerve = Number(brief.nervousness || 0)
    if (nerve >= 50) {
      logOdds += Math.min(0.55, (nerve - 40) * 0.012)
      reasons.push(`high nervousness (${nerve}%)`)
    }

    return {
      suspectId: id,
      name: profile.name,
      logOdds: Number(logOdds.toFixed(3)),
      contradictions,
      impossibleAlibis,
      passageAlibis,
      clueCount,
      wireCount: wires.checked,
      blackoutGap,
      blackmailCleared,
      reasons: reasons.length ? reasons : ['uniform prior (no observed evidence yet)'],
    }
  })

  const maxLog = Math.max(...raw.map((r) => r.logOdds))
  const exps = raw.map((r) => Math.exp(r.logOdds - maxLog))
  const total = exps.reduce((a, b) => a + b, 0) || 1
  return raw
    .map((r, i) => ({
      ...r,
      posterior: Number((exps[i] / total).toFixed(4)),
    }))
    .sort((a, b) => b.posterior - a.posterior)
}

/**
 * Programmatic frequency, Shannon entropy, Caesar-shift chi-squared, and domain-token
 * cryptanalysis on legally observed cipher scraps and audited telegraph wires.
 */
export function crackCipherProgrammatic(ciphers = [], cipherId = null) {
  const target =
    (cipherId && ciphers.find((c) => c.id === cipherId)) ||
    ciphers.find((c) => !c.analyzed) ||
    ciphers[0] ||
    null

  if (!target) {
    return {
      ok: false,
      cipherId: cipherId || null,
      source: null,
      room: null,
      beat: null,
      ciphertext: '',
      entropy: 0,
      topLetters: [],
      letterFrequencies: {},
      bestCaesarShift: 0,
      tokens: [],
      matchedSuspects: [],
      matchedRooms: [],
      suspectedPassage: false,
      confidence: 0,
      decodedHint: 'No inspected cipher scraps or audited wires available yet.',
      error: 'Cipher not found or not yet inspected/audited.',
    }
  }

  const text = String(target.ciphertext || '')
  const upper = text.toUpperCase()
  const counts = {}
  let letters = 0
  for (const ch of upper) {
    if (ch >= 'A' && ch <= 'Z') {
      counts[ch] = (counts[ch] || 0) + 1
      letters++
    }
  }
  const letterFrequencies = {}
  let entropy = 0
  for (const [ch, cnt] of Object.entries(counts)) {
    const p = cnt / Math.max(1, letters)
    letterFrequencies[ch] = Number(p.toFixed(3))
    entropy -= p * Math.log2(p)
  }
  const topLetters = Object.entries(counts)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)
    .map(([ch]) => ch)

  // English letter frequency chi-squared Caesar shift scorer
  const EN_FREQ = [
    0.0817, 0.0149, 0.0278, 0.0425, 0.127, 0.0223, 0.0202, 0.0609, 0.0697, 0.0015, 0.0077, 0.0403, 0.0241,
    0.0675, 0.0751, 0.0193, 0.001, 0.0599, 0.0633, 0.0906, 0.0276, 0.0098, 0.0236, 0.0015, 0.0197, 0.0007,
  ]
  let bestCaesarShift = 0
  let bestChi = Infinity
  if (letters > 0) {
    for (let shift = 0; shift < 26; shift++) {
      let chi = 0
      for (let i = 0; i < 26; i++) {
        const srcCh = String.fromCharCode(65 + ((i + shift) % 26))
        const obs = counts[srcCh] || 0
        const exp = EN_FREQ[i] * letters
        chi += ((obs - exp) * (obs - exp)) / exp
      }
      if (chi < bestChi) {
        bestChi = chi
        bestCaesarShift = shift
      }
    }
  }

  const tokens = upper
    .split(/[^A-Z0-9-]+/)
    .map((t) => t.trim())
    .filter(Boolean)

  const suspectPatterns = {
    beatrice: ['VELVET', 'BEATRICE', 'VANCE', 'BV', 'CROWN'],
    krell: ['PENDULUM', 'KRELL', 'K-9', 'JK', 'HOROLOG'],
    orlov: ['EXPRESS-04', 'ORLOV', 'VO-4', 'VO'],
    clara: ['PRESS-WIRE', 'CLARA', 'CHEN', 'CC', 'EDITION'],
    tomas: ['SERVICE-2', 'TOMAS', 'PORTER', 'BT'],
  }
  const roomPatterns = {
    'Wine Cellar': ['CELLAR', 'CASK', 'BORDEAUX', '1912', 'WINE'],
    Library: ['LIBRARY', 'FOLIO', 'ATLAS', 'SHELF', 'BOOKCASE'],
    Conservatory: ['CONSERVATORY', 'ORCHID', 'GLASS'],
    'Clockwork Vault': ['VAULT', 'PENDULUM', 'CHRONOMETER', 'DIAL'],
    'Penthouse Suite': ['PENTHOUSE', 'SUITE', 'TERRACE'],
    Kitchen: ['KITCHEN', 'PANTRY', 'DUMBWAITER'],
    'Telegraph Office': ['TELEGRAPH', 'WIRE', 'LINE'],
    'Grand Lobby': ['LOBBY', 'FOYER', 'TOAST'],
  }

  const matchedSuspects = []
  for (const [sid, keys] of Object.entries(suspectPatterns)) {
    if (keys.some((k) => upper.includes(k))) matchedSuspects.push(sid)
  }
  const matchedRooms = []
  for (const [rid, keys] of Object.entries(roomPatterns)) {
    if (keys.some((k) => upper.includes(k))) matchedRooms.push(rid)
  }
  const suspectedPassage = /BOOKCASE|FOLIO-DROP|DUMBWAITER|PASSAGE|SHAFT|LATCH/.test(upper)
  const hitScore = matchedSuspects.length * 0.28 + matchedRooms.length * 0.25 + (suspectedPassage ? 0.25 : 0)
  const confidence = Number(Math.min(0.96, Math.max(0.18, 0.2 + hitScore)).toFixed(2))

  const hintParts = []
  if (matchedSuspects.length) hintParts.push(`Suspect callsigns: ${matchedSuspects.join(', ')}`)
  if (matchedRooms.length) hintParts.push(`Location tokens: ${matchedRooms.join(', ')}`)
  if (suspectedPassage) hintParts.push('Hidden passage mechanism referenced')
  const decodedHint = hintParts.length
    ? `${hintParts.join(' · ')} (H=${entropy.toFixed(2)} bits, shift=${bestCaesarShift}).`
    : `High-entropy cipher (${entropy.toFixed(2)} bits, top letters: ${topLetters.join(',')}); submit to Forensic Lab for deep decode.`

  return {
    ok: true,
    cipherId: target.id,
    source: target.source,
    room: target.room,
    beat: target.beat,
    ciphertext: text,
    entropy: Number(entropy.toFixed(2)),
    topLetters,
    letterFrequencies,
    bestCaesarShift,
    tokens,
    matchedSuspects,
    matchedRooms,
    suspectedPassage,
    confidence,
    decodedHint,
  }
}

/**
 * Build the public zero-peeking CSP Observatory payload exposed on `/api/state` and `/api/coding-stream`.
 */
export function buildCspObservatory(hotel) {
  const cspSnap = buildAdaCspSnapshot(hotel)
  const cryptoSnap = buildAdaCryptoSnapshot(hotel)
  const posteriors = rankSuspectsCsp(cspSnap, hotel.suspects, hotel.beat)

  const alibiProofs = []
  for (const s of hotel.suspects) {
    for (const a of s.alibis) {
      const startProof = checkAlibiTemporal(cspSnap, s.id, a.claimedRoom, a.beatStart)
      const endProof = checkAlibiTemporal(cspSnap, s.id, a.claimedRoom, a.beatEnd)
      // Pick the most constraining proof (IMPOSSIBLE > PASSAGE-REQUIRED > FEASIBLE)
      const rankStatus = (st) => (st === 'IMPOSSIBLE' ? 2 : st === 'PASSAGE-REQUIRED' ? 1 : 0)
      const proof = rankStatus(startProof.status) >= rankStatus(endProof.status) ? startProof : endProof
      alibiProofs.push({
        alibiId: a.id,
        suspectId: s.id,
        suspectName: s.name,
        claimedRoom: a.claimedRoom,
        timeWindow: a.timeWindow,
        beatStart: a.beatStart,
        beatEnd: a.beatEnd,
        atBeat: proof.atBeat,
        status: proof.status,
        feasible: proof.feasible,
        minTravelBeats: proof.minTravelBeats,
        requiresSecretPassage: proof.requiresSecretPassage,
        anchorsChecked: proof.anchorsChecked,
        anchorConflicts: proof.anchorConflicts,
        passageHypotheses: proof.passageHypotheses,
      })
    }
  }

  // Also run live current-location reachability proofs for suspects who have observed anchors
  // (tests whether their current room at hotel.beat is reachable from all observed anchors!)
  const reachabilityProbes = hotel.suspects.map((s) => {
    const proof = checkAlibiTemporal(cspSnap, s.id, s.room, hotel.beat)
    return {
      suspectId: s.id,
      suspectName: s.name,
      room: s.room,
      atBeat: hotel.beat,
      status: proof.status,
      feasible: proof.feasible,
      minTravelBeats: proof.minTravelBeats,
      requiresSecretPassage: proof.requiresSecretPassage,
      anchorsChecked: proof.anchorsChecked,
      anchorConflicts: proof.anchorConflicts.slice(0, 2),
      passageHypotheses: proof.passageHypotheses,
    }
  })

  const cipherAnalyses = cryptoSnap.ciphers.map((c) => crackCipherProgrammatic(cryptoSnap.ciphers, c.id))

  const counts = {
    feasible: alibiProofs.filter((p) => p.status === 'FEASIBLE').length,
    passageRequired: alibiProofs.filter((p) => p.status === 'PASSAGE-REQUIRED').length,
    impossible: alibiProofs.filter((p) => p.status === 'IMPOSSIBLE').length,
    totalAlibis: alibiProofs.length,
    totalAnchors: Object.values(cspSnap.anchorsBySuspect).reduce((acc, arr) => acc + arr.length, 0),
  }

  return {
    updatedAtBeat: hotel.beat,
    posteriors,
    alibiProofs,
    reachabilityProbes,
    cipherAnalyses,
    counts,
  }
}

/** Build suspect-scoped deception snapshot for `ctx.deception.exposureRisk` & `fabricateAlibiWindow`. */
export function buildSuspectDeceptionSnapshot(hotel, suspect) {
  const isConspirator = suspect.secretRole !== 'innocent'
  const knownPassages = suspect.knowsPassages
    ? hotel.secretPassages.map((p) => ({ id: p.id, name: p.name, from: p.from, to: p.to }))
    : []
  const witnessRooms = {}
  for (const s of hotel.suspects) {
    if (s.id === suspect.id || s.id === suspect.partnerId) continue
    if (!witnessRooms[s.room]) witnessRooms[s.room] = []
    witnessRooms[s.room].push(s.id)
  }
  const unburnedClueRooms = [
    ...new Set(hotel.clues.filter((c) => !c.burned && !c.isDecoy && c.suspectId === suspect.id).map((c) => c.room)),
  ]
  const spottedRooms = [
    ...new Set(hotel.ada.sightings.filter((si) => si.suspectId === suspect.id).map((si) => si.room)),
  ]
  const recentVisitedRooms = [...new Set(suspect.memories.slice(-6).map((m) => m.room))]

  return {
    suspectId: suspect.id,
    room: suspect.room,
    beat: hotel.beat,
    blackoutActive: hotel.blackout.active,
    detectiveRoom: hotel.detective.room,
    adaRoom: hotel.ada.room,
    adaStakeoutRoom: hotel.ada.stakeoutRoom,
    knownPassages,
    witnessRooms,
    unburnedClueRooms,
    spottedRooms,
    recentVisitedRooms,
    hidingRoom: isConspirator ? hotel.truth.hidingRoom : null,
    partnerId: suspect.partnerId,
    isBlackmailed: suspect.isBlackmailed && !hotel.blackmail.exposed,
    blackmailCoverRoom: suspect.isBlackmailed ? hotel.blackmail.coverRoom : null,
  }
}

/** Pure host calculation of `ctx.deception.exposureRisk(room)` for tests & parity. */
export function computeExposureRisk(snap, targetRoom) {
  if (!isValidRoom(targetRoom)) {
    return {
      room: targetRoom,
      risk: 0.99,
      corridorSteps: 99,
      viaSecretPassage: false,
      passageName: null,
      detectiveSightline: false,
      adaSightline: false,
      witnessCount: 0,
      pathRooms: [snap.room],
      recommendation: 'high_risk',
    }
  }
  const directPassage = findSecretPassageBetween(snap.room, targetRoom, snap.knownPassages || [])
  const corridorPath = shortestPath(snap.room, targetRoom)
  const pathRooms = directPassage ? [snap.room, targetRoom] : corridorPath
  const blackoutFactor = snap.blackoutActive ? 0.42 : 1.0

  const detInTarget = snap.detectiveRoom === targetRoom
  const adaInTarget = snap.adaRoom === targetRoom
  const detSight = detInTarget || (!snap.blackoutActive && (SIGHTLINES[snap.detectiveRoom] || []).includes(targetRoom))
  const adaSight =
    adaInTarget ||
    snap.adaStakeoutRoom === targetRoom ||
    (!snap.blackoutActive && (SIGHTLINES[snap.adaRoom] || []).includes(targetRoom))

  let risk = 0.04
  if (detInTarget) risk += 0.55
  else if (detSight) risk += 0.2 * blackoutFactor

  if (adaInTarget) risk += 0.48
  else if (adaSight) risk += 0.26 * blackoutFactor

  const targetWitnesses = (snap.witnessRooms?.[targetRoom] || []).length
  risk += Math.min(0.32, targetWitnesses * 0.16 * blackoutFactor)

  let pathWitnesses = targetWitnesses
  if (directPassage) {
    risk += 0.04
  } else {
    for (let i = 1; i < corridorPath.length - 1; i++) {
      const mid = corridorPath[i]
      if (mid === snap.detectiveRoom) risk += 0.28 * blackoutFactor
      if (mid === snap.adaRoom) risk += 0.25 * blackoutFactor
      const wMid = (snap.witnessRooms?.[mid] || []).length
      pathWitnesses += wMid
      risk += Math.min(0.18, wMid * 0.08 * blackoutFactor)
      if (mid === 'Grand Lobby' && !snap.blackoutActive) risk += 0.1
    }
  }

  risk = Number(Math.max(0.02, Math.min(0.99, risk)).toFixed(3))
  const recommendation = directPassage && risk < 0.45
    ? 'use_passage'
    : risk <= 0.26
      ? 'safe'
      : risk <= 0.54
        ? 'caution'
        : 'high_risk'

  return {
    room: targetRoom,
    risk,
    corridorSteps: Math.max(0, corridorPath.length - 1),
    viaSecretPassage: Boolean(directPassage),
    passageName: directPassage ? directPassage.name : null,
    detectiveSightline: detSight,
    adaSightline: adaSight,
    witnessCount: pathWitnesses,
    pathRooms,
    recommendation,
  }
}

/** Pure host calculation of `ctx.deception.fabricateAlibiWindow()` for tests & parity. */
export function computeFabricateAlibiWindow(snap) {
  const hotSet = new Set(snap.unburnedClueRooms || [])
  const spottedSet = new Set(snap.spottedRooms || [])
  const visitedSet = new Set(snap.recentVisitedRooms || [snap.room])
  const avoidedRooms = [...new Set([...hotSet, ...(snap.hidingRoom ? [snap.hidingRoom] : [])])]

  let best = null
  for (const room of ROOM_IDS) {
    const exp = computeExposureRisk(snap, room)
    const dist = roomDistance(snap.room, room, { passablePassages: snap.knownPassages || [] })
    const witnesses = snap.witnessRooms?.[room] || []

    let plausibility = 0.55
    if (visitedSet.has(room)) plausibility += 0.16
    if (dist <= 1) plausibility += 0.14
    else if (dist >= 3) plausibility -= 0.12
    if (room === 'Grand Lobby' || room === 'Library' || room === 'Conservatory') plausibility += 0.09
    if (snap.isBlackmailed && snap.blackmailCoverRoom === room) plausibility += 0.12

    let contradictionRisk = 0.08
    if (hotSet.size > 0 && !hotSet.has(room)) contradictionRisk += 0.22
    if (spottedSet.size > 0 && !spottedSet.has(room)) contradictionRisk += 0.34
    if (room === snap.hidingRoom) {
      plausibility -= 0.3
      contradictionRisk += 0.25
    }
    if (room === snap.detectiveRoom || room === snap.adaRoom) contradictionRisk += 0.22
    if (witnesses.length > 0 && room !== snap.room) contradictionRisk += 0.14 // witnesses might deny seeing them there

    plausibility = Number(Math.max(0.08, Math.min(0.97, plausibility - exp.risk * 0.2)).toFixed(3))
    contradictionRisk = Number(Math.max(0.04, Math.min(0.96, contradictionRisk)).toFixed(3))
    const score = plausibility - contradictionRisk * 0.85

    if (!best || score > best.score) {
      best = {
        score,
        claimedRoom: room,
        plausibility,
        contradictionRisk,
        witnessCover: witnesses.slice(0, 3),
      }
    }
  }

  const beatEnd = Math.max(0, Number(snap.beat) || 0)
  const beatStart = Math.max(0, beatEnd - Math.min(4, beatEnd))
  return {
    claimedRoom: best.claimedRoom,
    beatStart,
    beatEnd,
    plausibility: best.plausibility,
    contradictionRisk: best.contradictionRisk,
    witnessCover: best.witnessCover,
    avoidedRooms,
    summary: `Claim ${best.claimedRoom} (${formatBeatTime(beatStart)}–${formatBeatTime(beatEnd)}) · plausibility ${Math.round(best.plausibility * 100)}%, contradiction risk ${Math.round(best.contradictionRisk * 100)}%.`,
  }
}

/** Build the sandbox observation context for a suspect on the current beat. */
export function buildSuspectObservation(hotel, suspect) {
  const othersHere = hotel.suspects.filter((s) => s.id !== suspect.id && s.room === suspect.room).map((s) => s.id)
  const adaAdjacent = hotel.blackout.active
    ? hotel.ada.room === suspect.room
    : ROOM_GRAPH[suspect.room]?.includes(hotel.ada.room) || hotel.ada.room === suspect.room
  const cluesHere = hotel.clues
    .filter((c) => c.room === suspect.room && !c.burned)
    .map((c) => ({
      id: c.id,
      kind: c.kind,
      beat: c.beat,
      implicatesMe: c.suspectId === suspect.id && !c.isDecoy,
      summary: c.summary,
    }))
  const isConspirator = suspect.secretRole !== 'innocent'
  const knownPassages = suspect.knowsPassages
    ? hotel.secretPassages.map((p) => ({ id: p.id, name: p.name, from: p.from, to: p.to }))
    : []
  const lureAlert =
    isConspirator && hotel.sting?.active && !hotel.sting.caughtRedHanded
      ? {
          active: true,
          kind: hotel.sting.kind,
          room: hotel.sting.room,
          message:
            hotel.sting.kind === 'telegraph_leak'
              ? `Urgent syndicate wire claims a police raid is imminent — relocate ${hotel.artifactName} immediately!`
              : `Whispered rumor: a matching ${hotel.artifactName} was just spotted unguarded in ${hotel.sting.room}!`,
        }
      : null
  return {
    now: hotel.beat * 600_000,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    id: suspect.id,
    name: suspect.name,
    role: suspect.secretRole,
    partnerId: suspect.partnerId,
    room: suspect.room,
    adjacent: [...(ROOM_GRAPH[suspect.room] || [])],
    rooms: [...ROOM_IDS],
    secretPassages: knownPassages,
    blackoutActive: hotel.blackout.active,
    activeEvent: hotel.activeEvent?.id || null,
    isBlackmailed: suspect.isBlackmailed && !hotel.blackmail.exposed,
    blackmailCoverRoom: suspect.isBlackmailed ? hotel.blackmail.coverRoom : null,
    inventory: [...suspect.inventory],
    artifactName: hotel.artifactName,
    hidingRoom: isConspirator ? hotel.truth.hidingRoom : null,
    hasArtifact: hotel.truth.carrierId === suspect.id,
    nervousness: suspect.nervousness,
    adaNearby: adaAdjacent,
    detectiveHere: hotel.detective.room === suspect.room,
    othersHere,
    cluesHere,
    lureAlert,
    state: suspect._sandboxState || {},
    _deception: buildSuspectDeceptionSnapshot(hotel, suspect),
  }
}

/** Build the sandbox observation context for Inspector Ada on the current beat. */
export function buildAdaObservation(hotel) {
  const discoveredPassages = hotel.secretPassages
    .filter((p) => p.discovered)
    .map((p) => ({ id: p.id, name: p.name, from: p.from, to: p.to, discovered: true }))
  // During Storm Power Blackout, sightlines collapse to Ada's current room (flashlight vision only)!
  const visibleRooms = hotel.blackout.active
    ? new Set([hotel.ada.room])
    : new Set([hotel.ada.room, ...(SIGHTLINES[hotel.ada.room] || [])])

  const adjacent = [...(ROOM_GRAPH[hotel.ada.room] || [])]
  for (const p of discoveredPassages) {
    if (p.from === hotel.ada.room && !adjacent.includes(p.to)) adjacent.push(p.to)
    if (p.to === hotel.ada.room && !adjacent.includes(p.from)) adjacent.push(p.from)
  }

  const uninspectedByRoom = Object.fromEntries(ROOM_IDS.map((r) => [r, 0]))
  for (const c of hotel.clues) {
    if (!c.inspected) uninspectedByRoom[c.room] = (uninspectedByRoom[c.room] || 0) + 1
  }
  const suspects = hotel.suspects.map((s) => ({
    id: s.id,
    name: s.name,
    room: s.room,
    prevRoom: s.prevRoom,
    nervousness: s.nervousness,
    lastSeenBeat: hotel.beat,
    alibiCount: s.alibis.length,
    contradictionCount: hotel.contradictions.filter((c) => c.suspectId === s.id).length,
  }))
  const nearbySuspects = suspects.filter((s) => visibleRooms.has(s.room))
  const cluesHere = hotel.clues
    .filter((c) => c.room === hotel.ada.room && !c.inspected)
    .map((c) => ({
      id: c.id,
      room: c.room,
      kind: c.kind,
      beat: c.beat,
      inspected: c.inspected,
      suspectId: null, // unknown until inspected
      summary: c.summary,
    }))
  const uncheckedAlibiSuspects = hotel.suspects
    .filter((s) => s.alibis.some((a) => !a.checked))
    .map((s) => s.id)
  const forensicPendingCount =
    hotel.clues.filter((c) => c.inspected && !c.forensicAnalyzed).length +
    hotel.telegraph.filter((w) => w.checked && !w.forensicAnalyzed).length

  return {
    now: hotel.beat * 600_000,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    beatsLeft: Math.max(0, hotel.maxBeats - hotel.beat),
    room: hotel.ada.room,
    adjacent,
    rooms: [...ROOM_IDS],
    detectiveRoom: hotel.detective.room,
    blackoutActive: hotel.blackout.active,
    activeEvent: hotel.activeEvent?.id || null,
    discoveredPassages,
    forensicPendingCount,
    nearbySuspects,
    suspects,
    cluesHere,
    uninspectedByRoom,
    uncheckedWires: hotel.telegraph.filter((w) => !w.checked).length,
    telegraph: hotel.telegraph.map((w) => ({
      beat: w.beat,
      time: w.time,
      senderId: w.checked ? w.senderId : null,
      codeword: w.checked ? w.codeword : '[UNCHECKED WIRE]',
      checked: w.checked,
    })),
    uncheckedAlibiSuspects,
    tailing: hotel.ada.tailing,
    stakeoutRoom: hotel.ada.stakeoutRoom,
    activeBugs: (hotel.bugs || [])
      .filter((b) => b.active)
      .map((b) => ({
        id: b.id,
        room: b.room,
        plantedBy: b.plantedBy,
        beat: b.beat,
        active: b.active,
        sweptBy: b.sweptBy,
        interceptCount: b.interceptCount,
      })),
    bugIntercepts: (hotel.bugIntercepts || []).slice(0, 12).map((t) => ({
      id: t.id,
      room: t.room,
      beat: t.beat,
      time: t.time,
      kind: t.kind,
      suspectId: t.suspectId,
      summary: t.summary,
    })),
    activeSting: hotel.sting
      ? {
          id: hotel.sting.id,
          active: hotel.sting.active,
          kind: hotel.sting.kind,
          room: hotel.sting.room,
          plantedBeat: hotel.sting.plantedBeat,
          caughtRedHanded: hotel.sting.caughtRedHanded,
          caughtSuspectId: hotel.sting.caughtSuspectId,
        }
      : null,
    orders: [...hotel.ada.orders],
    state: hotel.ada.state || {},
    _csp: buildAdaCspSnapshot(hotel),
    _crypto: buildAdaCryptoSnapshot(hotel),
  }
}

/** Apply a validated SuspectAction to the hotel simulation and leave physical traces! */
export function applySuspectAction(hotel, suspect, action) {
  const act = action && typeof action === 'object' ? action : { kind: 'linger', reason: 'paused' }
  suspect.lastAction = { beat: hotel.beat, time: formatBeatTime(hotel.beat), ...act }
  suspect._lastBeatMeta = {
    beat: hotel.beat,
    actionKind: act.kind,
    actionDetail: act.reason || '',
    usedPassageId: null,
    burnedClue: false,
    sweptBugs: false,
  }
  const othersInRoom = () => hotel.suspects.filter((s) => s.id !== suspect.id && s.room === suspect.room).map((s) => s.name)

  const logMemory = (actionLabel, detail) => {
    suspect._lastBeatMeta.actionDetail = detail
    suspect.memories.push({
      beat: hotel.beat,
      time: formatBeatTime(hotel.beat),
      room: suspect.room,
      action: actionLabel,
      saw: othersInRoom(),
      detail,
    })
    if (suspect.memories.length > 40) suspect.memories.shift()
  }

  const checkCounterStingCatch = (triggerKind) => {
    if (!hotel.sting?.active || hotel.sting.caughtRedHanded || suspect.secretRole === 'innocent') return
    if (hotel.sting.kind === 'counterfeit_artifact' && suspect.room === hotel.sting.room) {
      triggerRedHandedCatch(hotel, suspect, {
        room: suspect.room,
        reason: `handled the UV-marked counterfeit ${hotel.artifactName} planted in ${suspect.room}!`,
        caughtBy: hotel.ada.room === suspect.room ? 'ada' : 'sting_uv',
      })
      return
    }
    if (
      hotel.sting.kind === 'telegraph_leak' &&
      (triggerKind === 'retrieveItem' || triggerKind === 'hideItem' || hotel.truth.carrierId === suspect.id)
    ) {
      const bugHere = getActiveBugInRoom(hotel, suspect.room)
      const adaWatches =
        hotel.ada.room === suspect.room ||
        hotel.ada.stakeoutRoom === suspect.room ||
        (ROOM_GRAPH[hotel.ada.room] || []).includes(suspect.room)
      const detHere = hotel.detective.room === suspect.room
      if (adaWatches || detHere || bugHere || triggerKind === 'retrieveItem') {
        triggerRedHandedCatch(hotel, suspect, {
          room: suspect.room,
          reason: `rushed to ${triggerKind === 'hideItem' ? 're-hide' : 'retrieve'} the real ${hotel.artifactName} in ${suspect.room} after the false telegraph leak!`,
          caughtBy: adaWatches ? 'ada' : detHere ? 'detective' : bugHere ? 'bug' : 'ada',
        })
      }
    }
  }

  switch (act.kind) {
    case 'useSecretPassage': {
      const target = isValidRoom(act.room) ? act.room : null
      const passage = suspect.knowsPassages && target ? findSecretPassageBetween(suspect.room, target, hotel.secretPassages) : null
      if (!passage) {
        // Fallback to normal move if not standing at a valid passage endpoint
        return applySuspectAction(hotel, suspect, { kind: 'moveTo', room: target || suspect.room, reason: act.reason })
      }
      const prev = suspect.room
      suspect.prevRoom = prev
      suspect.room = target
      passage.timesUsed++
      suspect._lastBeatMeta.usedPassageId = passage.id
      addBeatHighlight(hotel, `⚿ ${suspect.name} jumped ${prev} → ${target} via ${passage.name}!`)
      logMemory(
        'used_secret_passage',
        `Slipped secretly from ${prev} directly to ${target} via the ${passage.name} (bypassing Grand Lobby!).`,
      )
      // Leave a subtle passage_trace clue with dual-room residue!
      const recentTrace = hotel.clues.some(
        (c) => c.room === target && c.kind === 'passage_trace' && c.suspectId === suspect.id && hotel.beat - c.beat <= 2,
      )
      if (!recentTrace) {
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: target,
          kind: 'passage_trace',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: suspect.id,
          summary: `Fresh hinge scrape and ${passage.residue} near a concealed panel in ${target} (${suspect.footprintTell}).`,
          detail: `Impossible-speed transit trace: places ${suspect.name} emerging in ${target} from ${prev} at ${formatBeatTime(hotel.beat)} via ${passage.name}.`,
          forensicKind: 'sample',
          forensicSample: passage.residue,
          decodedText: null,
          passageId: passage.id,
          forensicAnalyzed: false,
          forensicResult: null,
          inspected: false,
          collectedBy: null,
          burned: false,
          isDecoy: false,
          exposedPlanterId: null,
        })
      }
      addTimeline(hotel, {
        kind: 'heist',
        actor: suspect.id,
        isPublic: false,
        room: target,
        text: `${suspect.name} exploited secret passage ${passage.name} (${prev} → ${target})${hotel.blackout.active ? ' under blackout cover' : ''}!`,
      })
      // Covert Listening Bug in EITHER endpoint intercepts the secret-passage latch click & exposes the tunnel!
      const bugAtEnd = getActiveBugInRoom(hotel, target) || getActiveBugInRoom(hotel, prev)
      if (bugAtEnd) {
        if (!passage.discovered) discoverSecretPassage(hotel, passage.id, 'bug')
        recordBugIntercept(hotel, {
          bug: bugAtEnd,
          kind: 'passage_latch',
          room: bugAtEnd.room,
          suspect,
          summary: `Heavy brass latch clicked open! Microphone in ${bugAtEnd.room} caught ${suspect.name} using the ${passage.name} (${prev} → ${target})!`,
          transcript: `[METALLIC LATCH SNAP · FOOTSTEPS DESCENDING ${passage.name.toUpperCase()}]`,
        })
      }
      // If Detective or Ada happens to be in the exit room, they witness the secret panel closing!
      if (hotel.detective.room === target && !passage.discovered) {
        discoverSecretPassage(hotel, passage.id, 'detective')
      } else if (hotel.ada.room === target && !passage.discovered) {
        discoverSecretPassage(hotel, passage.id, 'ada')
      }
      checkCounterStingCatch('useSecretPassage')
      break
    }

    case 'moveTo': {
      const target = isValidRoom(act.room) ? act.room : suspect.room
      const step = nextStep(suspect.room, target)
      const prev = suspect.room
      suspect.prevRoom = prev
      suspect.room = step
      logMemory('moved', `Walked from ${prev} to ${step}.`)
      // Conspirators or nervous guests leave physical footprints when moving!
      if (step !== prev && (suspect.secretRole !== 'innocent' || suspect.nervousness >= 40 || hotel.beat % 4 === 0)) {
        const recentSame = hotel.clues.some(
          (c) => c.room === step && c.suspectId === suspect.id && c.kind === 'footprints' && hotel.beat - c.beat <= 2,
        )
        if (!recentSame) {
          hotel.clues.push({
            id: hotel._seq.nextClueId(),
            room: step,
            kind: 'footprints',
            beat: hotel.beat,
            time: formatBeatTime(hotel.beat),
            suspectId: suspect.id,
            summary: `Fresh ${suspect.footprintTell} entering ${step} from ${prev}.`,
            detail: `Physical trail places ${suspect.name} in ${step} at ${formatBeatTime(hotel.beat)} (arriving from ${prev}).`,
            forensicKind: 'sample',
            forensicSample: `${suspect.footprintTell} (origin: ${prev})`,
            decodedText: null,
            passageId: null,
            forensicAnalyzed: false,
            forensicResult: null,
            inspected: false,
            collectedBy: null,
            burned: false,
            isDecoy: false,
            exposedPlanterId: null,
          })
        }
      }
      // If a conspirator visits the Telegraph Office, they may dispatch an urgent coded wire!
      if (step === 'Telegraph Office' && suspect.secretRole !== 'innocent' && hotel.beat > 0 && hotel.beat % 3 === 0) {
        const wire = {
          id: `wire-${hotel.telegraph.length}`,
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          senderId: suspect.id,
          codeword: `${suspect.wireCode} // STATUS ${hotel.truth.hidingRoom.toUpperCase()} — ${hotel.beat >= 16 ? 'FINAL RUN' : 'HOLD FAST'}`,
          decodedMeaning: `${suspect.name} signaled that the ${hotel.artifactName} is currently concealed in ${hotel.truth.hidingRoom}.`,
          checked: false,
          forensicAnalyzed: false,
        }
        hotel.telegraph.push(wire)
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: step,
          text: `${suspect.name} dispatched coded wire ${wire.codeword}.`,
        })
      }
      addTimeline(hotel, {
        kind: 'move',
        actor: suspect.id,
        isPublic: false,
        room: step,
        text: `${suspect.name} moved ${prev} -> ${step}${act.reason ? ` (${act.reason})` : ''}.`,
      })
      checkCounterStingCatch('moveTo')
      break
    }

    case 'retrieveItem': {
      const item = String(act.item || hotel.artifactName)
      if (item === hotel.artifactName && hotel.truth.carrierId === null && suspect.room === hotel.truth.hidingRoom) {
        hotel.truth.carrierId = suspect.id
        if (!suspect.inventory.includes(hotel.artifactName)) suspect.inventory.push(hotel.artifactName)
        suspect.nervousness = Math.min(100, suspect.nervousness + (hotel.blackout.active ? 3 : 8))
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: suspect.room,
          kind: 'stash_mark',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: suspect.id,
          summary: `Empty concealment recess disturbed in ${suspect.room} with ${suspect.footprintTell}.`,
          detail: `Someone retrieved a hidden parcel from ${suspect.room} at ${formatBeatTime(hotel.beat)}; forensic trace matches ${suspect.name}.`,
          forensicKind: 'sample',
          forensicSample: `${suspect.footprintTell} (origin: ${suspect.room})`,
          decodedText: null,
          passageId: null,
          forensicAnalyzed: false,
          forensicResult: null,
          inspected: false,
          collectedBy: null,
          burned: false,
          isDecoy: false,
          exposedPlanterId: null,
        })
        logMemory('retrieved_artifact', `Retrieved the ${hotel.artifactName} from ${suspect.room} to relocate it!`)
        addBeatHighlight(hotel, `🗝️ ${suspect.name} retrieved the ${hotel.artifactName} from ${suspect.room}!`)
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `${suspect.name} retrieved the ${hotel.artifactName} from ${suspect.room}!`,
        })
        const bugHere = getActiveBugInRoom(hotel, suspect.room)
        if (bugHere) {
          recordBugIntercept(hotel, {
            bug: bugHere,
            kind: 'artifact_move',
            room: suspect.room,
            suspect,
            summary: `Hidden panel pried open! Microphone caught ${suspect.name} retrieving the ${hotel.artifactName} in ${suspect.room}!`,
            transcript: `[PANEL PRIED OPEN · HEAVY VELVET PARCEL LIFTED]`,
          })
        }
        checkCounterStingCatch('retrieveItem')
      } else if (suspect.secretRole !== 'innocent' && hotel.truth.hidingRoom && suspect.room !== hotel.truth.hidingRoom) {
        return applySuspectAction(hotel, suspect, { kind: 'moveTo', room: hotel.truth.hidingRoom, reason: 'heading to retrieve artifact' })
      } else {
        logMemory('checked_cache', `Quietly inspected the corner of ${suspect.room}.`)
      }
      break
    }

    case 'hideItem': {
      const targetRoom = isValidRoom(act.room) ? act.room : suspect.room
      if (targetRoom !== suspect.room) {
        return applySuspectAction(hotel, suspect, { kind: 'moveTo', room: targetRoom, reason: `moving to hide item in ${targetRoom}` })
      }
      const item = String(act.item || hotel.artifactName)
      if (item === hotel.artifactName && hotel.truth.carrierId === suspect.id) {
        hotel.truth.carrierId = null
        hotel.truth.hidingRoom = suspect.room
        suspect.inventory = suspect.inventory.filter((i) => i !== hotel.artifactName)
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: suspect.room,
          kind: 'stash_mark',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: suspect.id,
          summary: `Fresh hiding scuff and ${suspect.footprintTell} near a concealed panel in ${suspect.room}.`,
          detail: `Physical evidence of a freshly concealed parcel in ${suspect.room} at ${formatBeatTime(hotel.beat)}, traced to ${suspect.name}.`,
          forensicKind: 'sample',
          forensicSample: `${suspect.footprintTell} (origin: ${suspect.room})`,
          decodedText: null,
          passageId: null,
          forensicAnalyzed: false,
          forensicResult: null,
          inspected: false,
          collectedBy: null,
          burned: false,
          isDecoy: false,
          exposedPlanterId: null,
        })
        logMemory('hid_artifact', `Re-hid the ${hotel.artifactName} inside ${suspect.room}!`)
        addBeatHighlight(hotel, `📦 ${suspect.name} concealed the ${hotel.artifactName} inside ${suspect.room}!`)
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `${suspect.name} relocated and hid the ${hotel.artifactName} in ${suspect.room}!`,
        })
        const bugHere = getActiveBugInRoom(hotel, suspect.room)
        if (bugHere) {
          recordBugIntercept(hotel, {
            bug: bugHere,
            kind: 'artifact_move',
            room: suspect.room,
            suspect,
            summary: `Concealment panel clicked shut! Microphone caught ${suspect.name} stashing a parcel inside ${suspect.room}!`,
            transcript: `[CONCEALED PANEL SHUT · SCRAPING STONE/TIMBER]`,
          })
        }
        checkCounterStingCatch('hideItem')
      } else {
        logMemory('stashed_note', `Tucked a folded note out of sight in ${suspect.room}.`)
      }
      break
    }

    case 'whisper': {
      const target = getSuspect(hotel, act.targetId)
      const msg = String(act.msg || 'Stay sharp.').slice(0, 120)
      if (target && target.room === suspect.room) {
        logMemory('whispered', `Whispered to ${target.name} in ${suspect.room}: "${msg}"`)
        target.memories.push({
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          room: target.room,
          action: 'heard_whisper',
          saw: [suspect.name],
          detail: `${suspect.name} whispered to me in ${suspect.room}: "${msg}"`,
        })
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: suspect.room,
          kind: 'whisper_echo',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: suspect.id,
          summary: `Overheard hushed whisper in ${suspect.room}: "${msg.slice(0, 64)}"`,
          detail: `Staff passing ${suspect.room} at ${formatBeatTime(hotel.beat)} caught ${suspect.name} whispering to ${target.name}.`,
          forensicKind: 'sample',
          forensicSample: `acoustic echo linking ${suspect.name} & ${target.name}`,
          decodedText: null,
          passageId: null,
          forensicAnalyzed: false,
          forensicResult: null,
          inspected: false,
          collectedBy: null,
          burned: false,
          isDecoy: false,
          exposedPlanterId: null,
        })
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `${suspect.name} whispered to ${target.name} in ${suspect.room}: "${msg}"`,
        })
        const bugHere = getActiveBugInRoom(hotel, suspect.room)
        if (bugHere) {
          recordBugIntercept(hotel, {
            bug: bugHere,
            kind: 'whisper',
            room: suspect.room,
            suspect,
            partner: target,
            summary: `Intercepted whispered conspiracy between ${suspect.name} and ${target.name}: "${msg}"`,
            transcript: `"${msg}"`,
          })
        }
      } else {
        logMemory('lingered', `Looked around ${suspect.room} for someone to speak with.`)
      }
      break
    }

    case 'burnClue': {
      const clue =
        hotel.clues.find((c) => c.id === act.clueId && c.room === suspect.room && !c.burned) ||
        hotel.clues.find((c) => c.room === suspect.room && !c.burned && c.suspectId === suspect.id)
      if (clue && hotel.detective.room !== suspect.room) {
        clue.burned = true
        clue.kind = 'burnt_remnant'
        clue.summary = `Charred matchbook and freshly burned paper ash in ${suspect.room} (${suspect.footprintTell} nearby).`
        clue.detail = `Someone hastily torched an incriminating trace in ${suspect.room} at ${formatBeatTime(hotel.beat)}. Residual traces still point to ${suspect.name}.`
        clue.forensicKind = 'sample'
        clue.forensicSample = `charred sulfur match ash & ${suspect.footprintTell}`
        clue.forensicAnalyzed = false
        clue.beat = hotel.beat
        clue.time = formatBeatTime(hotel.beat)
        clue.inspected = false
        suspect.nervousness = Math.min(100, suspect.nervousness + 6)
        suspect._lastBeatMeta.burnedClue = true
        addBeatHighlight(hotel, `🔥 ${suspect.name} burned physical evidence inside ${suspect.room}!`)
        logMemory('burned_clue', `Burned an incriminating clue in ${suspect.room}, leaving faint match ash.`)
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `${suspect.name} burned physical evidence in ${suspect.room} (leaving charred matchbook ash).`,
        })
        const bugHere = getActiveBugInRoom(hotel, suspect.room)
        if (bugHere) {
          recordBugIntercept(hotel, {
            bug: bugHere,
            kind: 'clue_burn',
            room: suspect.room,
            suspect,
            summary: `Match strike & crackling paper! Microphone caught ${suspect.name} burning evidence in ${suspect.room}!`,
            transcript: `[MATCH STRIKE · PAPER BURNING IN ${suspect.room.toUpperCase()}]`,
          })
        }
      } else {
        logMemory('scanned_room', `Glanced nervously around ${suspect.room} for loose evidence.`)
      }
      break
    }

    case 'sweepForBugs': {
      suspect._lastBeatMeta.sweptBugs = true
      const bugHere = getActiveBugInRoom(hotel, suspect.room)
      if (bugHere) {
        bugHere.active = false
        bugHere.sweptBy = suspect.id
        bugHere.sweptAtBeat = hotel.beat
        suspect.nervousness = Math.min(100, suspect.nervousness + 14)
        suspect.suspicion = Math.min(100, suspect.suspicion + 25)
        logMemory('swept_bug_found', `Swept ${suspect.room} for listening bugs and ripped out a hidden brass microphone!`)
        addBeatHighlight(hotel, `📡 ${suspect.name} swept ${suspect.room} and ripped out a listening bug — exposing themselves!`)
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: suspect.room,
          kind: 'bug_tamper',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: suspect.id,
          summary: `Crushed brass microphone housing torn from ${suspect.room} drapes — ${suspect.footprintTell} right beneath it!`,
          detail: `Final static burst and physical prints prove ${suspect.name} swept ${suspect.room} and destroyed our listening bug at ${formatBeatTime(hotel.beat)}.`,
          forensicKind: 'sample',
          forensicSample: `smashed brass microphone wire & ${suspect.footprintTell}`,
          decodedText: null,
          passageId: null,
          forensicAnalyzed: true,
          forensicResult: `Confirmed tamper by ${suspect.name} (${suspect.footprintTell}).`,
          inspected: true,
          collectedBy: 'bug',
          burned: false,
          isDecoy: false,
          exposedPlanterId: null,
        })
        recordBugIntercept(hotel, {
          bug: bugHere,
          kind: 'bug_sweep',
          room: suspect.room,
          suspect,
          summary: `BUG SWEPT & DESTROYED! Static burst caught ${suspect.name} sweeping ${suspect.room} and ripping out the brass microphone!`,
          transcript: `[GLOVED HAND SCRAPING BRASS · "A WIRE?!" · SIGNAL CUT]`,
        })
      } else {
        logMemory('swept_for_bugs', `Quietly swept curtains and lamps in ${suspect.room} checking for hidden microphones.`)
        if (hotel.ada.room === suspect.room || hotel.detective.room === suspect.room) {
          recordAdaSighting(
            hotel,
            suspect,
            `Caught ${suspect.name} nervously checking behind drapes & lamp shades in ${suspect.room} for listening bugs!`,
          )
          addTimeline(hotel, {
            kind: 'wiretap',
            actor: 'system',
            isPublic: true,
            room: suspect.room,
            text: `👁️ SUSPICIOUS SWEEP: ${suspect.name} was spotted quietly checking drapes in ${suspect.room} for listening bugs!`,
          })
        }
      }
      break
    }

    case 'plantDecoy': {
      const frameTarget =
        getSuspect(hotel, act.targetId) || hotel.suspects.find((s) => s.id !== suspect.id && s.secretRole === 'innocent')
      const targetRoom = isValidRoom(act.room) ? act.room : suspect.room
      if (targetRoom !== suspect.room) {
        return applySuspectAction(hotel, suspect, { kind: 'moveTo', room: targetRoom, reason: 'moving to plant decoy' })
      }
      if (frameTarget) {
        hotel.clues.push({
          id: hotel._seq.nextClueId(),
          room: suspect.room,
          kind: 'decoy_plant',
          beat: hotel.beat,
          time: formatBeatTime(hotel.beat),
          suspectId: frameTarget.id,
          plantedBy: suspect.id,
          summary: `Suspicious monogrammed slip bearing ${frameTarget.name}'s initials — ink looks oddly fresh and smudged.`,
          detail: `FORENSIC TELL: The slip tries to implicate ${frameTarget.name} in ${suspect.room} at ${formatBeatTime(hotel.beat)}, yet the ink is hastily forged and dust around it was disturbed by ${suspect.footprintTell}. Run Match Sample in the Forensic Lab to expose the planter!`,
          forensicKind: 'sample',
          forensicSample: `forged monogram ink & ${suspect.footprintTell}`,
          decodedText: null,
          passageId: null,
          forensicAnalyzed: false,
          forensicResult: null,
          inspected: false,
          collectedBy: null,
          burned: false,
          isDecoy: true,
          exposedPlanterId: null,
        })
        logMemory('planted_decoy', `Planted a forged decoy implicating ${frameTarget.name} in ${suspect.room}.`)
        addTimeline(hotel, {
          kind: 'heist',
          actor: suspect.id,
          isPublic: false,
          room: suspect.room,
          text: `${suspect.name} planted a decoy clue framing ${frameTarget.name} in ${suspect.room}.`,
        })
      }
      break
    }

    case 'eavesdrop': {
      const visible = hotel.blackout.active ? [] : SIGHTLINES[suspect.room] || []
      const spotted = hotel.suspects.filter((s) => s.id !== suspect.id && visible.includes(s.room))
      const note = spotted.length
        ? `Spotted ${spotted.map((s) => `${s.name} in ${s.room}`).join(', ')} from ${suspect.room}.`
        : hotel.blackout.active
          ? `Strained into the blackout darkness from ${suspect.room}; only footsteps echoed.`
          : `Listened along the corridors from ${suspect.room}; only thunder echoed.`
      logMemory('eavesdropped', note)
      break
    }

    default: {
      logMemory('lingered', `Remained quietly in ${suspect.room}.`)
      break
    }
  }

  // If Inspector Ada is staking out the room the suspect just entered or acted in (and not blinded away), log a verified sighting!
  if (hotel.ada.room === suspect.room || (!hotel.blackout.active && hotel.ada.stakeoutRoom === suspect.room)) {
    recordAdaSighting(hotel, suspect, `Observed ${suspect.name} in ${suspect.room} (${act.kind}) during surveillance.`)
  }
}

export function recordAdaSighting(hotel, suspect, summary) {
  const already = hotel.ada.sightings.some(
    (s) => s.beat === hotel.beat && s.suspectId === suspect.id && s.room === suspect.room,
  )
  if (already) return null
  const sighting = {
    id: `sight-${hotel.ada.sightings.length + 1}`,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    suspectId: suspect.id,
    suspectName: suspect.name,
    room: suspect.room,
    summary,
  }
  hotel.ada.sightings.push(sighting)
  if (hotel.ada.sightings.length > 60) hotel.ada.sightings.shift()
  return sighting
}

export function addAdaNote(hotel, text) {
  const note = {
    id: `ada-${hotel.ada.notes.length + 1}`,
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    text: String(text || '').slice(0, 220),
  }
  hotel.ada.notes.unshift(note)
  if (hotel.ada.notes.length > 30) hotel.ada.notes.length = 30
  addTimeline(hotel, {
    kind: 'ada',
    actor: 'ada',
    isPublic: true,
    room: hotel.ada.room,
    text: `Ada: ${note.text}`,
  })
  return note
}

/** Apply a validated AdaAction to the hotel simulation. */
export function applyAdaAction(hotel, action) {
  const act = action && typeof action === 'object' ? action : { kind: 'inspectRoom', reason: 'default sweep' }
  hotel.ada.lastAction = { beat: hotel.beat, time: formatBeatTime(hotel.beat), ...act }
  const passablePassages = hotel.secretPassages.filter((p) => p.discovered)

  switch (act.kind) {
    case 'moveTo': {
      const target = isValidRoom(act.room) ? act.room : hotel.ada.room
      const step = nextStep(hotel.ada.room, target, { passablePassages })
      hotel.ada.prevRoom = hotel.ada.room
      hotel.ada.room = step
      hotel.ada.stakeoutRoom = null
      hotel.ada.tailing = null
      for (const s of hotel.suspects) {
        if (s.room === step) recordAdaSighting(hotel, s, `Crossed paths with ${s.name} in ${step}.`)
      }
      addAdaNote(hotel, `Moved to ${step}${act.reason ? ` — ${act.reason}` : ''}.`)
      break
    }

    case 'inspectRoom': {
      const found = []
      for (const c of hotel.clues) {
        if (c.room === hotel.ada.room && !c.inspected) {
          c.inspected = true
          c.collectedBy = 'ada'
          found.push(c)
          if (c.passageId) discoverSecretPassage(hotel, c.passageId, 'ada')
        }
      }
      if (found.length) {
        addAdaNote(hotel, `Logged ${found.length} clue(s) in ${hotel.ada.room}: ${found[0].summary}`)
        detectContradictions(hotel)
      } else {
        addAdaNote(hotel, `Swept ${hotel.ada.room}; no unexamined traces remain.`)
      }
      break
    }

    case 'searchPassage': {
      const hidden = hotel.secretPassages.find(
        (p) => !p.discovered && (p.from === hotel.ada.room || p.to === hotel.ada.room),
      )
      if (hidden) {
        discoverSecretPassage(hotel, hidden.id, 'ada')
        addAdaNote(
          hotel,
          `Found hidden passage! ${hidden.name} connects ${hidden.from} ↔ ${hidden.to} — bypassing Grand Lobby sightlines!`,
        )
      } else {
        const undiscovered = hotel.secretPassages.find((p) => !p.discovered)
        if (undiscovered) {
          const step = nextStep(hotel.ada.room, undiscovered.from, { passablePassages })
          hotel.ada.prevRoom = hotel.ada.room
          hotel.ada.room = step
          addAdaNote(hotel, `No concealed panel in previous room; heading toward ${undiscovered.from} (via ${step}) to tap panels.`)
        } else {
          addAdaNote(hotel, 'Both hotel secret passages are already mapped on the blueprint.')
        }
      }
      break
    }

    case 'tail': {
      const target = getSuspect(hotel, act.suspectId)
      if (!target) {
        addAdaNote(hotel, `Lost track of tail target; holding ${hotel.ada.room}.`)
        break
      }
      hotel.ada.tailing = target.id
      hotel.ada.stakeoutRoom = null
      const step = nextStep(hotel.ada.room, target.room, { passablePassages })
      hotel.ada.prevRoom = hotel.ada.room
      hotel.ada.room = step
      const visible =
        step === target.room || (!hotel.blackout.active && (SIGHTLINES[step] || []).includes(target.room))
      if (visible) {
        recordAdaSighting(hotel, target, `Tailed ${target.name} in ${target.room}.`)
        if (target.secretRole !== 'innocent') {
          target.nervousness = Math.min(100, target.nervousness + 9)
        }
        addAdaNote(hotel, `Tailing ${target.name} — confirmed in ${target.room} (nervousness ${target.nervousness}%).`)
      } else {
        addAdaNote(hotel, `Tracking ${target.name} through ${step}${hotel.blackout.active ? ' by flashlight beam' : ''}.`)
      }
      break
    }

    case 'stakeout': {
      const room = isValidRoom(act.room) ? act.room : hotel.ada.room
      hotel.ada.stakeoutRoom = room
      hotel.ada.tailing = null
      if (hotel.ada.room !== room) {
        const step = nextStep(hotel.ada.room, room, { passablePassages })
        hotel.ada.prevRoom = hotel.ada.room
        hotel.ada.room = step
        addAdaNote(hotel, `Moving into position to stake out ${room} (via ${step}).`)
      } else {
        const present = hotel.suspects.filter((s) => s.room === room)
        for (const s of present) {
          recordAdaSighting(hotel, s, `Stakeout caught ${s.name} inside ${room}.`)
          if (s.secretRole !== 'innocent') s.nervousness = Math.min(100, s.nervousness + 6)
        }
        addAdaNote(
          hotel,
          present.length
            ? `Stakeout at ${room}: spotted ${present.map((s) => s.name).join(', ')}.`
            : `Holding quiet stakeout at ${room}.`,
        )
      }
      break
    }

    case 'checkTelegraph': {
      if (hotel.ada.room !== 'Telegraph Office') {
        const step = nextStep(hotel.ada.room, 'Telegraph Office', { passablePassages })
        hotel.ada.prevRoom = hotel.ada.room
        hotel.ada.room = step
        addAdaNote(hotel, `Heading to Telegraph Office (via ${step}) to audit wire ribbons.`)
      } else {
        const freshlyChecked = []
        for (const w of hotel.telegraph) {
          if (!w.checked) {
            w.checked = true
            freshlyChecked.push(w)
          }
        }
        if (freshlyChecked.length) {
          const latest = freshlyChecked[freshlyChecked.length - 1]
          const sender = getSuspect(hotel, latest.senderId)
          addAdaNote(
            hotel,
            `Telegraph audit uncovered ${freshlyChecked.length} coded wire(s)! Latest (${latest.time}): ${sender?.name || 'Unknown'} — "${latest.codeword}".`,
          )
          detectContradictions(hotel)
        } else {
          addAdaNote(hotel, 'Telegraph ribbon audited — no new outgoing wires since last check.')
        }
      }
      break
    }

    case 'crossCheckAlibis': {
      const found = detectContradictions(hotel, isValidSuspect(act.suspectId) ? act.suspectId : null)
      if (found.length) {
        addAdaNote(hotel, `Alibi cross-check BROKE ${found.length} alibi(s)! ${found[0].summary}`)
      } else {
        addAdaNote(hotel, 'Cross-checked all current alibis against collected evidence; gather more clues or statements.')
      }
      break
    }

    case 'plantBug': {
      const target = isValidRoom(act.room) ? act.room : hotel.ada.room
      if (hotel.ada.room !== target) {
        const step = nextStep(hotel.ada.room, target, { passablePassages })
        hotel.ada.prevRoom = hotel.ada.room
        hotel.ada.room = step
      }
      if (hotel.ada.room === target) {
        const planted = plantListeningBug(hotel, target, 'ada')
        addAdaNote(
          hotel,
          planted.alreadyPlanted
            ? `Verified active listening bug in ${target}.`
            : `Planted covert brass listening bug in ${target} (${planted.activeCount}/${MAX_BUGS} active)${act.reason ? ` — ${act.reason}` : ''}.`,
        )
      } else {
        addAdaNote(hotel, `Moving toward ${target} (via ${hotel.ada.room}) to plant a covert brass listening bug.`)
      }
      break
    }

    case 'report': {
      addAdaNote(hotel, act.note || 'Standing by on hotel frequency.')
      break
    }
  }

  // If Ada happens to corner a suspect currently carrying the real stolen artifact during an active sting, spring a red-handed catch!
  if (hotel.sting?.active && !hotel.sting.caughtRedHanded && hotel.truth.carrierId) {
    const carrier = getSuspect(hotel, hotel.truth.carrierId)
    if (carrier && carrier.room === hotel.ada.room) {
      triggerRedHandedCatch(hotel, carrier, {
        room: hotel.ada.room,
        reason: `Inspector Ada intercepted ${carrier.name} carrying the stolen ${hotel.artifactName} red-handed!`,
        caughtBy: 'ada',
      })
    }
  }
}

/** Grade a formal accusation and close the case. */
export function gradeAccusation(hotel, { mastermind, accomplice, hidingRoom }) {
  if (!isValidSuspect(mastermind) || !isValidSuspect(accomplice) || !isValidRoom(hidingRoom)) {
    throw new Error('Select a valid Mastermind, Accomplice, and Hiding Room.')
  }
  const mmRight = mastermind === hotel.truth.mastermind
  const acRight = accomplice === hotel.truth.accomplice
  const roomRight = hidingRoom === hotel.truth.hidingRoom
  const score = (mmRight ? 40 : 0) + (acRight ? 30 : 0) + (roomRight ? 30 : 0)
  const won = mmRight && acRight && roomRight
  hotel.caseStatus = won ? 'won' : 'lost'
  hotel.paused = true
  hotel.accusation = {
    beat: hotel.beat,
    time: formatBeatTime(hotel.beat),
    mastermind,
    accomplice,
    hidingRoom,
    mmRight,
    acRight,
    roomRight,
    score,
    won,
  }
  addTimeline(hotel, {
    kind: 'accusation',
    actor: 'detective',
    isPublic: true,
    text: won
      ? `CASE SOLVED (${score}/100)! Exposed ${getSuspect(hotel, mastermind).name} & ${getSuspect(hotel, accomplice).name} with the ${hotel.artifactName} in ${hidingRoom}.`
      : `ACCUSATION FILED (${score}/100) — The Clockwork Syndicate slipped through the storm.`,
  })
  return hotel.accusation
}

/** Public state snapshot sent to the UI (redacts hidden roles & suspect code while active). */
export function getPublicState(hotel) {
  const revealed = hotel.caseStatus !== 'active'
  return {
    caseId: hotel.caseId,
    seed: hotel.seed,
    customPremise: hotel.customPremise,
    solvabilityChecks: hotel.solvabilityChecks,
    title: hotel.title,
    artifactName: hotel.artifactName,
    crimeScene: hotel.crimeScene,
    openingDispatch: hotel.openingDispatch,
    beat: hotel.beat,
    maxBeats: hotel.maxBeats,
    time: formatBeatTime(hotel.beat),
    beatsLeft: Math.max(0, hotel.maxBeats - hotel.beat),
    paused: hotel.paused,
    speed: hotel.speed,
    caseStatus: hotel.caseStatus,
    rooms: ROOMS,
    graph: ROOM_GRAPH,
    sightlines: SIGHTLINES,
    secretPassages: hotel.secretPassages.map((p) => ({
      id: p.id,
      name: p.name,
      from: p.from,
      to: p.to,
      discovered: p.discovered || revealed,
      discoveredBy: p.discoveredBy,
      mechanism: p.discovered || revealed ? p.mechanism : null,
      timesUsed: revealed ? p.timesUsed : undefined,
    })),
    blackout: { ...hotel.blackout },
    activeEvent: hotel.activeEvent ? { ...hotel.activeEvent } : null,
    scheduledEvents: SCHEDULED_EVENTS.map((ev) => ({
      ...ev,
      triggered: hotel.triggeredEvents.includes(ev.id),
      active: hotel.activeEvent?.id === ev.id,
    })),
    blackmail:
      hotel.blackmail.exposed || revealed
        ? {
            exposed: true,
            blackmailerId: hotel.blackmail.blackmailerId,
            blackmailerName: getSuspect(hotel, hotel.blackmail.blackmailerId)?.name,
            victimId: hotel.blackmail.victimId,
            victimName: getSuspect(hotel, hotel.blackmail.victimId)?.name,
            lever: hotel.blackmail.lever,
            coverRoom: hotel.blackmail.coverRoom,
          }
        : { exposed: false },
    detective: { ...hotel.detective },
    ada: {
      room: hotel.ada.room,
      prevRoom: hotel.ada.prevRoom,
      tailing: hotel.ada.tailing,
      stakeoutRoom: hotel.ada.stakeoutRoom,
      orders: hotel.ada.orders,
      code: hotel.ada.codeStore.code(),
      currentRevision: hotel.ada.codeStore.current(),
      history: hotel.ada.codeStore.history(12),
      notes: hotel.ada.notes.slice(0, 16),
      sightings: hotel.ada.sightings.slice(-20),
      lastAction: hotel.ada.lastAction,
      lastDecision: hotel.ada.lastDecision,
      lastError: hotel.ada.lastError,
      lastRehearsal: hotel.ada.lastRehearsal,
    },
    suspects: hotel.suspects.map((s) => ({
      id: s.id,
      name: s.name,
      roleTitle: s.roleTitle,
      trait: s.trait,
      color: s.color,
      monogram: s.monogram,
      room: s.room,
      prevRoom: s.prevRoom,
      nervousness: s.nervousness,
      suspicion: s.suspicion,
      alibis: s.alibis,
      interrogatedCount: s.interrogatedCount,
      adaptationCount: s.adaptationCount,
      blackmailExposed: Boolean(s.isBlackmailed && (hotel.blackmail.exposed || revealed)),
      ...(revealed
        ? {
            secretRole: s.secretRole,
            partnerId: s.partnerId,
            personalSecret: s.personalSecret,
            schemeVersion: s.schemeStore.current().version,
          }
        : {}),
    })),
    clues: hotel.clues.map((c) => ({
      id: c.id,
      room: c.room,
      kind: c.kind,
      beat: c.beat,
      time: c.time,
      inspected: c.inspected,
      collectedBy: c.collectedBy,
      burned: c.burned,
      suspectId: c.inspected ? c.suspectId : null,
      summary: c.inspected ? c.summary : `Unexamined ${c.kind.replace(/_/g, ' ')} trace in ${c.room}`,
      detail: c.inspected ? c.detail : null,
      forensicKind: c.inspected ? c.forensicKind : null,
      forensicSample: c.inspected ? c.forensicSample : null,
      forensicAnalyzed: c.forensicAnalyzed,
      forensicResult: c.forensicAnalyzed ? c.forensicResult : null,
      isDecoySuspected: c.inspected && c.isDecoy,
      exposedPlanterId: c.exposedPlanterId || null,
    })),
    telegraph: hotel.telegraph.map((w) => ({
      id: w.id,
      beat: w.beat,
      time: w.time,
      checked: w.checked,
      forensicAnalyzed: w.forensicAnalyzed,
      senderId: w.checked ? w.senderId : null,
      senderName: w.checked ? getSuspect(hotel, w.senderId)?.name || 'Unknown' : null,
      codeword: w.checked ? w.codeword : '[Coded Wire — Inspect Telegraph Office]',
      decodedMeaning: w.checked && w.forensicAnalyzed ? w.decodedMeaning : null,
    })),
    forensics: hotel.forensics.slice(0, 18),
    links: hotel.links,
    contradictions: hotel.contradictions,
    csp: buildCspObservatory(hotel),
    maxBugs: MAX_BUGS,
    bugs: (hotel.bugs || []).map((b) => ({
      id: b.id,
      room: b.room,
      plantedBy: b.plantedBy,
      beat: b.beat,
      time: b.time,
      active: b.active,
      sweptBy: b.sweptBy,
      sweptByName: b.sweptBy ? getSuspect(hotel, b.sweptBy)?.name || b.sweptBy : null,
      sweptAtBeat: b.sweptAtBeat,
      interceptCount: b.interceptCount,
    })),
    bugIntercepts: (hotel.bugIntercepts || []).slice(0, 20),
    sting: hotel.sting
      ? {
          id: hotel.sting.id,
          active: hotel.sting.active,
          kind: hotel.sting.kind,
          room: hotel.sting.room,
          plantedBeat: hotel.sting.plantedBeat,
          plantedTime: hotel.sting.plantedTime,
          triggered: hotel.sting.triggered,
          caughtRedHanded: hotel.sting.caughtRedHanded,
          caughtSuspectId: hotel.sting.caughtSuspectId,
          caughtSuspectName: hotel.sting.caughtSuspectName,
          caughtRoom: hotel.sting.caughtRoom,
          caughtBy: hotel.sting.caughtBy,
          summary: hotel.sting.summary,
          log: hotel.sting.log.slice(-6),
        }
      : null,
    confrontations: (hotel.confrontations || []).slice(-12),
    interrogations: hotel.interrogations.slice(-24),
    accusation: hotel.accusation,
    verdict: hotel.verdict,
    timeline: hotel.timeline.filter((e) => e.public || revealed).slice(-40),
  }
}

/** Full Behind-the-Curtain reveal (unlocked once case closes or when explicitly requested after case end). */
export function getRevealState(hotel) {
  return {
    unlocked: hotel.caseStatus !== 'active',
    caseStatus: hotel.caseStatus,
    title: hotel.title,
    artifactName: hotel.artifactName,
    customPremise: hotel.customPremise,
    truth: {
      ...hotel.truth,
      mastermindName: getSuspect(hotel, hotel.truth.mastermind)?.name,
      accompliceName: getSuspect(hotel, hotel.truth.accomplice)?.name,
    },
    blackmail: {
      blackmailerId: hotel.blackmail.blackmailerId,
      blackmailerName: getSuspect(hotel, hotel.blackmail.blackmailerId)?.name,
      victimId: hotel.blackmail.victimId,
      victimName: getSuspect(hotel, hotel.blackmail.victimId)?.name,
      lever: hotel.blackmail.lever,
      coverRoom: hotel.blackmail.coverRoom,
      exposed: hotel.blackmail.exposed,
    },
    secretPassages: hotel.secretPassages,
    bugs: hotel.bugs || [],
    bugIntercepts: hotel.bugIntercepts || [],
    sting: hotel.sting || null,
    confrontations: hotel.confrontations || [],
    accusation: hotel.accusation,
    verdict: hotel.verdict,
    suspects: hotel.suspects.map((s) => ({
      id: s.id,
      name: s.name,
      roleTitle: s.roleTitle,
      color: s.color,
      secretRole: s.secretRole,
      partnerId: s.partnerId,
      isBlackmailed: s.isBlackmailed,
      personalSecret: s.personalSecret,
      motive: s.motive,
      nervousness: s.nervousness,
      adaptationCount: s.adaptationCount,
      currentCode: s.schemeStore.code(),
      history: s.schemeStore.history(12),
      memories: s.memories,
      alibis: s.alibis,
    })),
    replayFrames: hotel.caseStatus !== 'active' ? hotel.replayFrames || [] : [],
    fullTimeline: hotel.timeline,
  }
}
