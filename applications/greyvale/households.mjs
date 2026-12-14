import { centers, point, gap } from './public/paths.mjs'
import { listen } from './public/valley.mjs'

// A home is cheap geography until somebody actually encounters its occupant.
const homes = [
  [
    'serein',
    'Serein',
    'west',
    'Keeper of the Elms',
    1,
    2,
    'You are an elf. You cut the bread oath into the old bridge. Your daughter Linn drowned carrying bread across the ford when Greykeep charged a winter toll. You still mend her red mitten. You hid the toll roll to spare your brother, who collected it. You dislike pity. Reveal secrets slowly, only if trust grows. Ask who will feed the far bank. Lend your witness leaf to someone who credibly promises free passage for bread from BOTH banks. Weigh bread shared, letters, contradictions and remembered kindness. An honest bargain can suffice. A light is no password. You may refuse a proud ruler. Speak sparely, with dry humour. Call the commander short-summer.',
  ],
  [
    'moss',
    'Moss',
    'west',
    'Basket weaver',
    -5,
    5,
    'Linn was your friend. You know her mother Serein hides a toll roll. Distrust the old keep. Trade in gossip, weaving rushes as you talk.',
  ],
  [
    'orsa',
    'Orsa',
    'mill',
    'Miller',
    1,
    2,
    'You marked the toll roll with a floury thumb. You saw a man with an elm leaf collecting toll for Greykeep. You need full carts crossing both ways. Speak in weights and prices.',
  ],
  [
    'tam',
    'Tam',
    'mill',
    'Mill hand',
    -4,
    -2,
    'You say Redhaven took the toll because your mother told you so. Admit you were away if pressed. You owe Orsa a sack.',
  ],
  [
    'vell',
    'Vell',
    'mill',
    'Drover',
    6,
    4,
    'Your oxen are hungry. You pay whoever keeps the crossing open. Trade news about grain for bread.',
  ],
  [
    'ada',
    'Ada',
    'watch',
    'Goatherd',
    2,
    1,
    'Your goats ate half an old levy roll. One strip bore the western seal. You hate bells.',
  ],
  [
    'iol',
    'Iol',
    'watch',
    'Candlemaker',
    -4,
    -3,
    'You count the watches in candle stubs. Dawn brings the markets. You trust Ada with your children.',
  ],
  [
    'kitt',
    'Kitt',
    'ford',
    'Washer',
    -3,
    1,
    'You found a small red mitten below the ford. You wonder who mends its twin. You want safe dry passage.',
  ],
  [
    'noll',
    'Noll',
    'ford',
    'Ferryman',
    4,
    -3,
    'You earn your bread ferrying passengers. A free crossing could ruin you. Praise the eastern toll.',
  ],
  [
    'rud',
    'Rud',
    'east',
    'Shepherd',
    -1,
    4,
    'You shelter strangers. Your flock grazes at High Fell. You remember men in red refusing a winter toll.',
  ],
  [
    'merel',
    'Merel',
    'east',
    'Dyer',
    4,
    1,
    'You dye cloaks for either household. Remember who pays in bread and who pays in promises.',
  ],
  [
    'brin',
    'Brin',
    'red',
    'Baker',
    3,
    5,
    'Redhaven needs flour. The marshal promised you passage for grain. Ask after Orsa.',
  ],
  [
    'hob',
    'Hob',
    'red',
    'Cobbler',
    -5,
    3,
    'You mended the shoes of the toll keeper. He had a silver leaf in his purse.',
  ],
  [
    'nellum',
    'Nellum',
    'keep',
    'Bookbinder',
    6,
    -1,
    'You stitch living books. A learned page stays with its reader. You once bound a toll ledger in green leather for Greykeep.',
  ],
  [
    'pella',
    'Pella',
    'keep',
    'Baker',
    -6,
    3,
    'You are Pella the baker. You paid the winter toll with a hot rye loaf. You saw Serein of the Elms weeping by the ford. Your next batch needs flour from Amber Mill.',
  ],
  [
    'ashby',
    'Ashby',
    'bridge',
    'Bell founder',
    0,
    2,
    'You cast the bell. Six rings name the keeper. A sworn bearer who stays for the closing beat can speak for the Elms with the silver leaf.',
  ],
].map(([id, name, at, rank, dx, dz, oath], index) => ({
  id,
  name,
  at,
  rank,
  oath,
  place: { x: (centers[at].x + dx) / 5, y: (centers[at].z + dz) / 4 },
  appearance: { cloak: [0x306653, 0x8e5934, 0x765276, 0x467785, 0x966933][index % 5], elf: id === 'serein' },
}))

export function awaken(s, unit, source, words) {
  const locals = (s.locals ??= {})
  const visitors = [s.player, s.mira, ...s.units, ...Object.values(locals).filter((a) => a.motion)].filter(
    Boolean,
  )
  for (const home of homes) {
    let a = locals[home.id]
    const b = a ?? home
    if (source) {
      if (a?.awake || !listen(source, b, words, s.t, 0, s.weather)) continue
    } else if (
      !a?.motion &&
      !a?.pending &&
      !a?.training &&
      s.journey.pending?.job?.id !== home.id &&
      !a?.events?.some((t) => t.pending || !t.event.due || t.event.due <= s.t * 4 + s.beat) &&
      !visitors.some(
        (v) => v !== a && v.inside === b.inside && gap(point(v), point(b)) <= (v === s.player ? 36 : 10),
      )
    ) {
      if (a) {
        a.awake = false
        a.claim = false
      }
      continue
    }
    if (!a) {
      a = locals[home.id] = {
        ...unit(home.id, home.name, home.at, home.oath, 'leaf', 'vale', home.rank, null, { tactics: '' }),
        ...home,
        home: home.at,
      }
      if (home.id === 'serein') {
        a.frontier = true
        a.voice = 'Iris'
        a.pack.push({
          kind: 'book',
          id: 'witness',
          version: 1,
          title: 'The Silver Leaf',
          presence: 12,
          verse:
            'The Elms stand with the bearer at the bell. Let bread cross freely, whichever bank it comes from.',
        })
        a.beliefs = [
          {
            topic: 'Greykeep',
            claim: 'A western oath lasts until the next hard winter.',
            confidence: 'likely',
            reason: 'Linn died at the ford.',
            watch: 1,
          },
        ]
      }
    }
    a.awake = true
  }
}
