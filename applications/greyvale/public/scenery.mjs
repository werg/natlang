import * as T from './three.module.min.js'
import { centers, ground, river, gap, clear, shrines, lights as lanternStones } from './paths.mjs'
import { sites } from './valley.mjs'

const pi = Math.PI
const shapes = {
  box: new T.BoxGeometry(),
  stone: new T.DodecahedronGeometry(1),
  gem: new T.OctahedronGeometry(1),
  round: new T.SphereGeometry(1, 12, 9),
  pole: new T.CylinderGeometry(1, 1, 1, 10),
  taper: new T.CylinderGeometry(0.63, 1, 1, 10),
  roof: new T.ConeGeometry(1, 1, 4).rotateY(pi / 4),
  cone: new T.ConeGeometry(1, 1, 8),
  ring: new T.TorusGeometry(1, 0.035, 6, 40),
}
const oakColor = 0x674430
const matte = new T.MeshStandardMaterial({ roughness: 0.92, metalness: 0.04, flatShading: true })
const glow = new T.MeshBasicMaterial()
function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  g.position.set(x, y, z)
  parent.add(g)
  return g
}
function part(parent, type, color, x, y, z, w, h, d = w, light = false) {
  const mat = (light ? glow : matte).clone()
  mat.color.set(color)
  const mesh = new T.Mesh(shapes[type], mat)
  mesh.position.set(x, y, z)
  mesh.scale.set(w, h, d)
  mesh.receiveShadow = mesh.castShadow = !light
  parent.add(mesh)
  return mesh
}
// A small deterministic generator per person: the same id always dresses the same way.
function seeded(id) {
  let h = 2166136261
  for (const c of String(id)) h = Math.imul(h ^ c.charCodeAt(0), 16777619)
  return () => {
    h = (h + 0x6d2b79f5) | 0
    let v = Math.imul(h ^ (h >>> 15), 1 | h)
    v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296
  }
}
const skins = [0xf1c6a0, 0xe2a77a, 0xd99462, 0xc07a4e, 0xa0623e, 0x7d4a31]
const hairs = [0x392937, 0x2a1d1a, 0x5a3a22, 0x8a5a2b, 0xbf9150, 0x8d8580, 0xa8432a, 0xe0cc98]
const trousers = [0x39262a, 0x4a3b2e, 0x2f3340, 0x5a4636, 0x3c4636]
const scarves = [0xf9dfaa, 0xe8d3b0, 0xd2ad6e, 0xdcc6a0, 0xb9cdb9, 0xe6b8a0]
const household = { blue: 0x4b8cff, red: 0xff5546, vale: 0x7cf0d4 }
const ringShape = new T.RingGeometry(0.46, 0.62, 40).rotateX(-pi / 2)
const lensRingShape = new T.RingGeometry(0.64, 0.78, 44).rotateX(-pi / 2)
const focusRingShape = new T.RingGeometry(0.84, 1.04, 48).rotateX(-pi / 2)
const shadowDiskGeo = new T.CircleGeometry(0.68, 24).rotateX(-pi / 2)
const thinkRingGeo = new T.TorusGeometry(0.42, 0.028, 8, 36).rotateX(pi / 2)
const sharedGeometries = new Set([
  ...Object.values(shapes),
  ringShape,
  lensRingShape,
  focusRingShape,
  shadowDiskGeo,
  thinkRingGeo,
])
const sharedMaterials = new Set([matte, glow])

function softDot(inner = 'rgba(255,255,255,1)', mid = 'rgba(255,255,255,0.55)') {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d'),
    r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, inner)
  r.addColorStop(0.28, mid)
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(c)
}

function contactShadowTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d'),
    r = g.createRadialGradient(32, 32, 2, 32, 32, 30)
  r.addColorStop(0, 'rgba(8,16,24,0.64)')
  r.addColorStop(0.55, 'rgba(8,16,24,0.28)')
  r.addColorStop(1, 'rgba(8,16,24,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(c)
}

function body(scene, a, shadowTex, glowTex) {
  const r = seeded(a.id),
    pick = (list) => list[Math.floor(r() * list.length)]
  const root = group(scene),
    torso = group(root, 0, 0.84),
    head = group(torso)
  const hero = a.id === 'commander',
    mira = a.id === 'mira'
  const elf = a.appearance?.elf,
    soldier = a.side === 'blue' || a.side === 'red'

  // Soft ground contact shadow for crisp readability against terrain
  const shadowDisk = new T.Mesh(
    shadowDiskGeo,
    new T.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
    }),
  )
  shadowDisk.position.y = 0.03
  root.add(shadowDisk)

  // Distinct faction heraldry & richer cloak palette
  const baseCloak =
    a.appearance?.cloak ??
    (hero ? 0x1f4f85 : mira ? 0x9b3e35 : a.side === 'red' ? 0x922a31 : a.side === 'blue' ? 0x24568d : 0x3a6f5e)
  const tone = new T.Color(baseCloak)
  if (!hero && !mira) tone.offsetHSL((r() - 0.5) * 0.03, (r() - 0.5) * 0.08, (r() - 0.5) * 0.07)
  const cloak = tone.getHex()
  const trimColor =
    a.side === 'blue' ? 0xf2c25c : a.side === 'red' ? 0xe59c4d : elf ? 0xb5f5d8 : 0xd6b06b
  const hair = elf ? 0xe6dcb8 : mira ? 0x81321c : hero ? 0x392937 : pick(hairs),
    skin = hero || mira || elf ? 0xd99462 : pick(skins),
    boot = 0x342428,
    cloth = hero || mira ? boot : pick(trousers),
    gold = 0xf5bd59
  const style =
    hero || mira || elf
      ? 'plain'
      : pick(
          soldier
            ? ['hood', 'cap', 'helm', 'bare', 'helm']
            : ['hat', 'kerchief', 'bare', 'hood', 'cap', 'bun'],
        )
  const legs = [],
    arms = []
  for (const side of [-1, 1]) {
    const leg = group(root, side * 0.138, 0.81, 0)
    legs.push(leg)
    part(leg, 'pole', cloth, 0, -0.34, 0, 0.116, 0.63)
    part(leg, 'taper', 0x65402d, 0, -0.53, 0, 0.14, 0.37)
    part(leg, 'box', boot, 0, -0.725, 0.045, 0.243, 0.15, 0.37)
    const arm = group(torso, side * 0.303, 0.52, 0)
    arms.push(arm)
    part(arm, 'taper', cloak, 0, -0.245, 0, 0.113, 0.48)
    part(arm, 'pole', trimColor, 0, -0.415, 0, 0.122, 0.048)
    part(arm, 'round', hero || mira ? boot : skin, 0, -0.525, 0, 0.094, 0.12)
    // Distinct faction pauldrons / shoulder heraldry for soldiers & leaders
    part(
      torso,
      'round',
      hero ? 0xd49c3d : soldier ? (a.side === 'red' ? 0x6e2329 : 0x1c3f6b) : cloak,
      side * 0.286,
      0.506,
      0,
      soldier || hero ? 0.17 : 0.154,
      0.112,
      0.194,
    )
    if (soldier && !mira) {
      part(torso, 'pole', trimColor, side * 0.292, 0.48, 0, 0.165, 0.026, 0.185)
    }
  }
  part(torso, 'taper', cloak, 0, 0.19, 0, 0.344, 0.86, 0.237)
  part(torso, 'pole', boot, 0, 0.13, 0, 0.324, 0.113, 0.232)
  part(torso, 'box', trimColor, 0, 0.135, 0.234, 0.132, 0.1, 0.038)
  // Chest heraldic crest for Greykeep & Redhaven
  if (soldier && !mira) {
    part(torso, 'gem', trimColor, 0, 0.42, 0.228, 0.082, 0.11, 0.025)
  }
  part(head, 'round', skin, 0, 0.92, 0, 0.265, 0.32, 0.267)
  for (const x of [-0.094, 0.094]) part(head, 'round', 0x271c29, x, 0.93, 0.248, 0.022, 0.037, 0.023)
  part(head, 'round', skin, 0, 0.885, 0.262, 0.034, 0.04, 0.03)
  if (!['helm', 'hood'].includes(style)) part(head, 'round', hair, 0, 1.055, -0.05, 0.293, 0.255, 0.29)
  const long = mira || elf || (style !== 'helm' && r() < 0.3)
  part(head, 'round', hair, 0, 0.923, -0.164, 0.286, long ? 0.45 : 0.211, 0.18)
  let top = 1.31
  if (style === 'hood') {
    part(head, 'round', cloak, 0, 1.0, -0.075, 0.315, 0.31, 0.305)
    part(head, 'cone', cloak, 0, 1.16, -0.29, 0.1, 0.24).rotation.x = -1.1
  } else if (style === 'cap') part(head, 'taper', cloak, 0, 1.19, -0.026, 0.321, 0.24)
  else if (style === 'helm') {
    const steel = pick([0x99a2a8, 0xa89b86, 0x7b8890])
    part(head, 'round', steel, 0, 1.08, -0.02, 0.29, 0.2, 0.29)
    part(head, 'pole', steel, 0, 1.08, -0.02, 0.4, 0.035)
    part(head, 'cone', trimColor, 0, 1.3, -0.02, 0.048, 0.1)
    top = 1.35
  } else if (style === 'hat') {
    const felt = pick([0xc9a35c, 0x5b4632, 0x7b5a3a, 0x40505a])
    part(head, 'pole', felt, 0, 1.15, -0.02, 0.45, 0.035)
    part(head, 'taper', felt, 0, 1.26, -0.02, 0.21, 0.2)
    part(head, 'pole', pick(scarves), 0, 1.185, -0.02, 0.222, 0.05)
    top = 1.36
  } else if (style === 'kerchief') {
    const cloth2 = pick([0xb3473a, 0xd9a441, 0x5d8a74, 0xe8dcc0, 0x7f5a86])
    part(head, 'round', cloth2, 0, 1.07, -0.06, 0.305, 0.22, 0.3)
    part(head, 'stone', cloth2, 0, 1.0, -0.3, 0.07, 0.07)
  } else if (style === 'bun') part(head, 'round', hair, 0, 1.2, -0.17, 0.12, 0.12)
  part(torso, 'taper', hero ? 0x173557 : cloak, 0, 0.29, -0.19, 0.394, 0.69, 0.223)
  const cape = part(torso, 'taper', cloak, 0, -0.118, -0.277, 0.448, 0.92, 0.16)
  cape.rotation.x = 0.21
  part(torso, 'taper', trimColor, 0, -0.545, -0.37, 0.444, 0.056, 0.156)
  const scarf = part(
    torso,
    'pole',
    hero ? 0xf0ad3b : mira ? 0xf9dfaa : a.side === 'blue' ? 0xdde9f8 : a.side === 'red' ? 0xf2cfa8 : pick(scarves),
    0,
    0.676,
    0,
    0.328,
    0.132,
    0.307,
  )
  scarf.rotation.z = 0.09
  if (hero) {
    part(head, 'pole', gold, 0, 1.146, -0.03, 0.295, 0.088)
    for (let n = 0; n < 6; n++)
      part(
        head,
        'cone',
        gold,
        0.268 * Math.sin((n * pi) / 3),
        1.244,
        0.268 * Math.cos((n * pi) / 3) - 0.03,
        0.073,
        0.16,
      )
    top = 1.33
    part(torso, 'gem', gold, 0, 0.17, -0.428, 0.121, 0.19, 0.037)
    part(torso, 'gem', 0x95fff8, 0, 0.17, -0.464, 0.063, 0.104, 0.018, true)
    part(arms[0], 'pole', boot, 0, 0, 0.13, 0.033, 1.78)
    part(arms[0], 'gem', 0x6cfff4, 0, 0.96, 0.13, 0.135, 0.23, 0.135, true)
    part(arms[0], 'ring', gold, 0, 0.95, 0.13, 0.21, 0.27, 0.21)
    if (glowTex) {
      const animusGlow = new T.Sprite(
        new T.SpriteMaterial({
          map: glowTex,
          color: 0x64fff2,
          transparent: true,
          opacity: 0.72,
          blending: T.AdditiveBlending,
          depthWrite: false,
        }),
      )
      animusGlow.position.set(0, 0.96, 0.13)
      animusGlow.scale.setScalar(1.35)
      arms[0].add(animusGlow)
    }
  } else if (elf) {
    for (const sign of [-1, 1]) {
      part(head, 'cone', skin, sign * 0.314, 0.97, 0, 0.082, 0.29).rotation.z = -sign * 1.04
      part(head, 'gem', gold, sign * 0.27, 0.86, 0.025, 0.025, 0.09, 0.03)
      for (let i = 0; i < 4; i++)
        part(
          head,
          'gem',
          i % 2 ? 0x99dabc : gold,
          sign * (0.056 + i * 0.055),
          1.2 - i * 0.016,
          0.23 - i * 0.023,
          0.038,
          0.115,
          0.026,
        ).rotation.z = -sign * (i + 1) * 0.23
      part(torso, 'taper', hair, sign * 0.215, 0.727, 0.14, 0.074, 0.57, 0.062)
    }
    part(torso, 'gem', 0xb7ffe0, 0, 0.61, 0.318, 0.074, 0.13, 0.05, true)
    part(head, 'gem', 0xb7ffe0, 0, 1.17, 0.26, 0.039, 0.079, 0.03, true)
    top = 1.3
  } else if (mira) {
    for (let i = 0; i < 5; i++)
      part(torso, 'stone', hair, 0.054 * (i % 2), 0.73 - i * 0.13, -0.376, 0.134 - i * 0.013, 0.136, 0.105)
  }
  const tall = hero || mira ? 1 : elf ? 1.09 : 0.93 + r() * 0.14,
    broad = hero || mira || elf ? 1 : 0.92 + r() * 0.18
  root.scale.set(broad, tall, broad)
  const book = group(torso, 0.31, 0.06, -0.21)
  book.rotation.z = 0.14
  part(book, 'box', 0x773032, 0, 0, 0, 0.29, 0.36, 0.1)
  part(book, 'box', 0xffda8b, 0, 0, -0.055, 0.23, 0.3, 0.018)
  part(book, 'box', 0x743334, 0, 0, -0.069, 0.214, 0.284, 0.012)
  part(book, 'gem', gold, 0, 0, -0.083, 0.055, 0.086, 0.022)

  // Standing at the bell: a pennant on the back and a ring of household light at the feet.
  const banner = group(torso, -0.22, 0.62, -0.34)
  part(banner, 'pole', oakColor, 0, 0.45, 0, 0.022, 1.45)
  part(banner, 'stone', 0xf5bd59, 0, 1.19, 0, 0.04, 0.05)
  const flag = part(banner, 'box', 0xffffff, -0.15, 0.95, 0, 0.3, 0.4, 0.02)
  flag.rotation.y = 0.5
  const halo = new T.Mesh(
    ringShape,
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.85, depthWrite: false }),
  )
  halo.position.y = 0.045
  root.add(halo)

  // Mind Lens allegiance ring at the feet
  const lensRing = new T.Mesh(
    lensRingShape,
    new T.MeshBasicMaterial({
      color: household[a.side] ?? household.vale,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    }),
  )
  lensRing.position.y = 0.055
  lensRing.visible = false
  root.add(lensRing)

  // Animated Tinker thinking halo hovering softly around the crown
  const thinkRing = new T.Mesh(
    thinkRingGeo,
    new T.MeshBasicMaterial({
      color: a.tier === 'architect' || hero || mira || elf ? 0x8efae4 : 0xffd77d,
      transparent: true,
      opacity: 0.82,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  thinkRing.position.y = 0.84 + top + 0.08
  thinkRing.visible = false
  root.add(thinkRing)

  const phase = r() * 20
  let look = 0,
    nextLook = phase % 5,
    sway = 0
  return {
    book,
    root,
    top: (0.84 + top) * tall,
    claim(side) {
      banner.visible = halo.visible = !!household[side] && side !== 'vale'
      if (!banner.visible) return
      flag.material.color.set(side === 'red' ? 0xb33a33 : 0x2f5fa8)
      halo.material.color.set(household[side])
    },
    setLens(on, side) {
      lensRing.visible = Boolean(on)
      if (!on) return
      lensRing.material.color.set(household[side] ?? household.vale)
    },
    pose(time, speed, dt, talk = 0, thinking = false) {
      const swing = Math.sin(time * 10) * speed
      const breath = Math.sin(time * 1.9 + phase)
      if (time > nextLook) {
        look = speed > 0.2 ? 0 : r() < 0.45 ? 0 : (r() - 0.5) * 1.3
        nextLook = time + 2.5 + r() * 5
      }
      const ease = 1 - Math.exp(-dt * 3.5)
      head.rotation.y += ((speed > 0.2 ? 0 : look) - head.rotation.y) * ease
      head.rotation.z += ((thinking ? 0.13 : 0) - head.rotation.z) * ease
      head.rotation.x = thinking ? 0.1 : talk * 0.07 * Math.sin(time * 7.5)
      sway += (talk - sway) * (1 - Math.exp(-dt * 5))
      legs[0].rotation.x = swing * 0.57
      legs[1].rotation.x = -swing * 0.57
      arms[0].rotation.x = hero ? -0.17 : -swing * 0.38 + (thinking ? -0.25 : 0)
      arms[1].rotation.x = swing * 0.38 * (1 - sway) - sway * (0.85 + 0.22 * Math.sin(time * 4.6 + phase))
      arms[1].rotation.z = sway * (0.3 + 0.12 * Math.sin(time * 3.1))
      torso.position.y = 0.84 + 0.012 * breath + 0.043 * Math.abs(swing)
      torso.scale.set(1 + 0.008 * breath, 1 + 0.01 * breath, 1 + 0.012 * breath)
      cape.rotation.x = 0.21 + speed * 0.28 + Math.sin(time * 3 + phase) * 0.035
      if (halo.visible) halo.scale.setScalar(1 + 0.08 * Math.sin(time * 3))
      if (lensRing.visible) lensRing.scale.setScalar(1 + 0.05 * Math.sin(time * 2.4 + phase))
      thinkRing.visible = thinking
      if (thinking) {
        thinkRing.rotation.y = time * 1.8
        thinkRing.rotation.z = Math.sin(time * 2.2) * 0.14
        thinkRing.scale.setScalar(1 + 0.11 * Math.sin(time * 4.2))
        thinkRing.material.opacity = 0.55 + 0.35 * Math.sin(time * 4.2)
      }
    },
  }
}

// Painterly alpine time-of-day keyframes: Golden-rose Dawn, Crisp cerulean alpine Noon, Warm alpenglow Dusk, Luminous moonlit Night.
// Each row: [at, zenith, horizon, hemiSky, hemiGround, hemiInt, sunColor, sunPower, night, rimColor, rimPower]
const day = [
  [0.0, 0x525d94, 0xf8b98e, 0xffdcbf, 0x6f745c, 1.32, 0xffad6c, 1.82, 0.3, 0xa8d6ff, 0.42],
  [0.48, 0x437cc7, 0xf8dcb6, 0xffebd0, 0x7f8c66, 1.44, 0xffcf88, 2.18, 0.03, 0xbce2ff, 0.38],
  [1.0, 0x2c6ec2, 0xcce8f7, 0xedf6ff, 0x6f8458, 1.48, 0xfff0cc, 2.38, 0.0, 0xcbe8ff, 0.36],
  [2.0, 0x3074c7, 0xd4ecf8, 0xf0f6ff, 0x728458, 1.48, 0xffeec6, 2.34, 0.0, 0xcce8ff, 0.36],
  [2.52, 0x38417c, 0xf59d5e, 0xffca96, 0x685654, 1.24, 0xff8c48, 2.08, 0.12, 0x9fc2ff, 0.48],
  [2.98, 0x1e254e, 0x8b5d7a, 0x9689c2, 0x3a334a, 0.94, 0xd092b4, 0.78, 0.68, 0x88b8ff, 0.46],
  [3.28, 0x0b1430, 0x1e3358, 0x7495d1, 0x2a3145, 0.88, 0xb6d0ff, 0.72, 1.0, 0x72e6e0, 0.44],
  [3.84, 0x0d1633, 0x22385e, 0x7898d4, 0x2c3348, 0.88, 0xb6d0ff, 0.72, 1.0, 0x72e6e0, 0.44],
  [4.0, 0x525d94, 0xf8b98e, 0xffdcbf, 0x6f745c, 1.32, 0xffad6c, 1.82, 0.3, 0xa8d6ff, 0.42],
].map(([at, zen, hor, hi, lo, hemi, sun, power, night, rim, rimPower]) => ({
  at,
  zen: new T.Color(zen),
  hor: new T.Color(hor),
  hi: new T.Color(hi),
  lo: new T.Color(lo),
  hemi,
  sun: new T.Color(sun),
  power,
  night,
  rim: new T.Color(rim),
  rimPower,
}))
const rainGrey = new T.Color(0x889da8),
  mistGrey = new T.Color(0xcfd8d6)

// A thought cloud with three pulsing dots, drawn facing the camera above a person who is thinking.
function cloud(scene, tint) {
  const g = group(scene),
    ink = new T.MeshBasicMaterial({ color: 0x0d212b, transparent: true, opacity: 0.9 })
  const puff = (x, y, w, h) => {
    const m = new T.Mesh(shapes.round, ink)
    m.position.set(x, y, 0)
    m.scale.set(w, h, 0.02)
    g.add(m)
  }
  puff(0, 0, 0.29, 0.14)
  puff(-0.13, 0.05, 0.13, 0.11)
  puff(0.12, 0.06, 0.14, 0.1)
  puff(0.2, -0.17, 0.045, 0.04)
  puff(0.25, -0.24, 0.028, 0.025)
  const rim = new T.Mesh(
    shapes.round,
    new T.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.5 }),
  )
  rim.position.z = -0.01
  rim.scale.set(0.305, 0.155, 0.01)
  g.add(rim)
  const dots = [-0.13, 0, 0.13].map((x) => {
    const d = new T.Mesh(shapes.round, new T.MeshBasicMaterial({ color: tint }))
    d.position.set(x, 0, 0.03)
    g.add(d)
    return d
  })
  g.visible = false
  return {
    g,
    pulse(t) {
      dots.forEach((d, i) => {
        const k = Math.max(0, Math.sin(t * 4.2 - i * 0.9))
        d.scale.setScalar(0.035 + 0.018 * k)
        d.position.y = 0.025 * k
      })
    },
  }
}

export function paint(canvas, initial, onGround) {
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.06

  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(47, 1, 0.08, 420)
  const daylight = new T.HemisphereLight(0xedf6ff, 0x6f8458, 1.48)
  scene.add(daylight)
  const sun = new T.DirectionalLight(0xfff0cc, 2.38)
  sun.castShadow = true
  sun.shadow.mapSize.set(2048, 2048)
  Object.assign(sun.shadow.camera, { left: -36, right: 36, bottom: -36, top: 36, near: 0.5, far: 165 })
  sun.shadow.normalBias = 0.025
  sun.shadow.bias = -0.0002
  scene.add(sun, sun.target)
  // Soft shadowless counter-rim light keeps character silhouettes and warm stonework crisp across Dawn/Noon/Dusk/Night
  const rimLight = new T.DirectionalLight(0xcbe8ff, 0.36)
  scene.add(rimLight, rimLight.target)
  scene.background = new T.Color(0xcce8f7)
  scene.fog = new T.FogExp2(0xcce8f7, 0.01)

  // Procedural atmospheric sky dome with smooth zenith-to-horizon gradient & radiant sun/moon disc
  const skyUniforms = {
    uZenith: { value: new T.Color(0x3b7ec7) },
    uHorizon: { value: new T.Color(0xd8eef8) },
    uSunColor: { value: new T.Color(0xfff1d4) },
    uSunDir: { value: new T.Vector3(0.4, 0.6, 0.4).normalize() },
    uNight: { value: 0.0 },
  }
  const skyDome = new T.Mesh(
    new T.SphereGeometry(340, 28, 18),
    new T.ShaderMaterial({
      side: T.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: skyUniforms,
      vertexShader: `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 uZenith;
        uniform vec3 uHorizon;
        uniform vec3 uSunColor;
        uniform vec3 uSunDir;
        uniform float uNight;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizon, uZenith, pow(h, 0.58));
          float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
          float glow = pow(sunDot, mix(10.0, 28.0, uNight)) * mix(0.45, 0.22, uNight);
          float disc = smoothstep(0.9965, 0.9988, sunDot) * mix(1.15, 0.85, uNight);
          col += uSunColor * (glow + disc);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    }),
  )
  skyDome.frustumCulled = false
  scene.add(skyDome)

  let seed = 2133
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (a) => a[Math.floor(rand() * a.length)]
  const world = group(scene),
    interior = group(scene)
  const wheels = [],
    tiles = [],
    windows = [],
    swayingBanners = [],
    chimneys = []
  const batches = new Map(),
    dummy = new T.Object3D()

  function add(type, color, x, y, z, w, h, d = w, ry = 0, rz = 0, light = false, sway = false) {
    const key = type + Number(light) + (sway ? 'W' : '') + '/' + Math.floor(x / 54) + '/' + Math.floor(z / 54)
    if (!batches.has(key)) batches.set(key, { type, light, sway, list: [] })
    dummy.position.set(x, y, z)
    dummy.scale.set(w, h, d)
    dummy.rotation.set(0, ry, rz)
    dummy.updateMatrix()
    batches.get(key).list.push([dummy.matrix.clone(), new T.Color(color)])
  }

  // Soften foreground scenery over the commander + gentle wind-sway for foliage canopies.
  const sightline = { value: new T.Vector4() }
  const uTime = { value: 0 }
  function makeSceneryMat(base, wind = false) {
    const mat = base.clone()
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.sightline = sightline
      shader.uniforms.uTime = uTime
      if (wind) {
        shader.vertexShader =
          'uniform float uTime;\n' +
          shader.vertexShader.replace(
            '#include <begin_vertex>',
            `
            #include <begin_vertex>
            vec4 wp = instanceMatrix * vec4(transformed, 1.0);
            float breeze = sin(uTime * 1.45 + wp.x * 0.19 + wp.z * 0.14) * 0.085;
            transformed.x += breeze * max(0.0, position.y + 0.5);
            transformed.z += cos(uTime * 1.15 + wp.z * 0.17) * 0.055 * max(0.0, position.y + 0.5);
            `,
          )
      }
      shader.fragmentShader =
        'uniform vec4 sightline;\n' +
        shader.fragmentShader.replace(
          '#include <clipping_planes_fragment>',
          `
      #include <clipping_planes_fragment>
      if (1.0 / gl_FragCoord.w < sightline.w - 0.45) {
        vec2 delta = (gl_FragCoord.xy - sightline.xy) / sightline.z;
        float coverage = smoothstep(0.65, 1.23, length(delta * vec2(1.34, 1.0)));
        if (coverage < 1.0) {
          float grain = fract(52.982 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711,0.00584))));
          if (grain > coverage) discard;
        }
      }`,
        )
    }
    return mat
  }
  const scenerySolid = makeSceneryMat(matte, false)
  const sceneryWind = makeSceneryMat(matte, true)
  const sceneryGlow = makeSceneryMat(glow, false)

  function flush() {
    for (const { type, light, sway, list } of batches.values()) {
      const mat = light ? sceneryGlow : sway ? sceneryWind : scenerySolid
      const mesh = new T.InstancedMesh(shapes[type], mat, list.length)
      list.forEach(([m, c], i) => {
        mesh.setMatrixAt(i, m)
        mesh.setColorAt(i, c)
      })
      mesh.receiveShadow = mesh.castShadow = !light
      mesh.computeBoundingSphere()
      tiles.push(mesh)
      world.add(mesh)
    }
    batches.clear()
  }

  const road = []
  for (const [id, c] of Object.entries(centers))
    for (const other of sites[id][4].split(' ')) {
      if (other < id) continue
      const target = centers[other]
      for (let i = 0; i <= 100; i++) {
        const t = i / 100,
          x = c.x + (target.x - c.x) * t,
          z = c.z + (target.z - c.z) * t
        if (Math.abs(x - river(z)) > 10) road.push({ x, z })
      }
    }

  // Animated shimmering river surface with sunlit ripples & gentle bank foam
  const waterPts = [],
    waterUvs = [],
    waterIdx = []
  const riverSegs = 200
  for (let i = 0; i <= riverSegs; i++) {
    const z = i * 2
    for (let s = 0; s < 2; s++) {
      const side = s === 0 ? -1 : 1
      const x = river(z) + side * 6.5
      waterPts.push(x, ground(x, z) + 0.27, z)
      waterUvs.push(s, z * 0.08)
    }
    if (i < riverSegs) {
      const base = i * 2
      waterIdx.push(base, base + 2, base + 1, base + 1, base + 2, base + 3)
    }
  }
  const riverGeo = new T.BufferGeometry()
  riverGeo.setAttribute('position', new T.Float32BufferAttribute(waterPts, 3))
  riverGeo.setAttribute('uv', new T.Float32BufferAttribute(waterUvs, 2))
  riverGeo.setIndex(waterIdx)
  riverGeo.computeVertexNormals()
  const riverUniforms = {
    uTime,
    uNight: skyUniforms.uNight,
    uSunColor: skyUniforms.uSunColor,
  }
  const riverMat = new T.MeshStandardMaterial({
    color: 0x3b8698,
    roughness: 0.18,
    metalness: 0.22,
    side: T.DoubleSide,
  })
  riverMat.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = riverUniforms.uTime
    shader.uniforms.uNight = riverUniforms.uNight
    shader.uniforms.uSunColor = riverUniforms.uSunColor
    shader.vertexShader =
      'uniform float uTime;\nvarying vec2 vRiverUv;\n' +
      shader.vertexShader.replace(
        '#include <begin_vertex>',
        `
        #include <begin_vertex>
        vRiverUv = uv;
        transformed.y += sin(uv.y * 4.5 - uTime * 2.1 + uv.x * 3.14) * 0.032;
        `,
      )
    shader.fragmentShader =
      'uniform float uTime;\nuniform float uNight;\nuniform vec3 uSunColor;\nvarying vec2 vRiverUv;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `
        #include <color_fragment>
        float bank = abs(vRiverUv.x - 0.5) * 2.0;
        float w1 = sin(vRiverUv.y * 6.5 - uTime * 2.4 + sin(vRiverUv.x * 9.0) * 0.8);
        float w2 = cos(vRiverUv.y * 11.0 - uTime * 3.3 - vRiverUv.x * 7.5);
        float ripple = smoothstep(0.45, 0.95, (w1 + w2) * 0.5);
        float foam = smoothstep(0.82, 0.98, bank + w1 * 0.06);
        vec3 deepCol = mix(vec3(0.14, 0.45, 0.56), vec3(0.06, 0.16, 0.29), uNight);
        vec3 shallowCol = mix(vec3(0.28, 0.64, 0.69), vec3(0.11, 0.24, 0.36), uNight);
        diffuseColor.rgb = mix(deepCol, shallowCol, bank * 0.7);
        diffuseColor.rgb += uSunColor * ripple * mix(0.26, 0.1, uNight);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.86, 0.95, 0.96), foam * mix(0.42, 0.14, uNight));
        `,
      )
  }
  const riverMesh = new T.Mesh(riverGeo, riverMat)
  riverMesh.receiveShadow = true
  world.add(riverMesh)

  // Richer alpine meadow & highland terrain vertex colors
  const land = new T.PlaneGeometry(520, 420, 260, 210).rotateX(-pi / 2).translate(250, 0, 200)
  const pos = land.attributes.position,
    colors = []
  const towns = Object.values(centers)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      h = ground(x, z)
    pos.setY(i, h - (Math.abs(x - river(z)) < 5 ? 1 : 0))
    const square = towns.some((p) => Math.hypot(p.x - x, p.z - z) < 8.5)
    const trail = road.some((p) => Math.abs(p.x - x) < 1.9 && Math.abs(p.z - z) < 1.9)
    const riverBank = Math.abs(x - river(z)) < 9.5
    const baseHex = square
      ? 0xd1b380
      : trail
        ? 0xdab882
        : riverBank
          ? 0x5b8656
          : h > 30
            ? 0x7e9658
            : 0x6b934c
    const c = new T.Color(baseHex)
    c.multiplyScalar(0.89 + 0.14 * rand() + 0.075 * Math.sin(x * 0.45) * Math.cos(0.32 * z))
    colors.push(c.r, c.g, c.b)
  }
  land.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  land.computeVertexNormals()
  const earth = new T.Mesh(land, new T.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }))
  earth.receiveShadow = true
  world.add(earth)

  const oak = 0x674430,
    trim = 0x422f2b,
    cream = 0xe8c78f,
    brass = 0xe6b252
  function tree(x, z, size, autumn = false) {
    const h = ground(x, z)
    add('pole', oak, x, h + size * 0.29, z, size * 0.046, size * 0.67)
    if (autumn) {
      const tint = pick([
        [0xc96422, 0xf3a82c],
        [0xac4827, 0xdb6d27],
        [0xd28a26, 0xf8c242],
      ])
      for (let i = 0; i < 7; i++)
        add(
          'stone',
          tint[Number(i > 3)],
          x + Math.cos(i) * size * 0.22,
          h + size * (0.6 + i * 0.05),
          z + Math.sin(i) * size * 0.24,
          size * 0.272,
          size * 0.3,
          size * 0.24,
          rand() * 3,
          0,
          false,
          true,
        )
    } else {
      const green = pick([
        [0x1d4b37, 0x2c6848, 0x4a8e58],
        [0x1c4a40, 0x2d6d54, 0x4b946c],
      ])
      for (let k = 0; k < 3; k++)
        add(
          'cone',
          green[k],
          x,
          h + size * (0.43 + 0.195 * k),
          z,
          size * (0.244 - k * 0.037),
          size * 0.55,
          size * (0.244 - k * 0.037),
          0,
          0,
          false,
          true,
        )
    }
  }
  function house(x, z, tint) {
    const h = ground(x, z)
    const box = (c, a, b, d, w, y, l) => add('box', c, x + a, h + b, z + d, w, y, l)
    box(0x88765e, 0, 0.1, 0, 6.65, 1.45, 6.45)
    box(cream, 0, 2.56, 0, 6.25, 4, 6)
    for (const d of [-3, 3]) for (const a of [-3, -1.16, 1.16, 3]) box(oak, a, 2.61, d, 0.22, 4.35, 0.24)
    for (const y of [0.72, 3, 4.44]) box(trim, 0, y, 0, 6.55, 0.19, 6.3)
    box(trim, 0, 1.39, 3.06, 1.7, 2.78, 0.22)
    for (let i = -3; i <= 3; i++) box(oak, i * 0.19, 1.255, 3.205, 0.17, 2.52, 0.11)
    for (const a of [-2.08, 2.08]) {
      box(trim, a, 1.99, 3.1, 1.19, 1.46, 0.17)
      add('box', 0xffc864, x + a, h + 1.99, z + 3.22, 0.91, 1.14, 0.085, 0, 0, true)
      windows.push(new T.Vector3(x + a, h + 1.99, z + 3.4))
      box(oak, a, 2, 3.3, 0.09, 1.2, 0.09)
      box(oak, a, 2, 3.3, 1, 0.085, 0.09)
      box(oak, a, 1.26, 3.22, 1.43, 0.2, 0.56)
      for (let i = 0; i < 7; i++)
        add(
          'stone',
          pick([0x668639, 0xab4436, 0xffbc2c]),
          x + a + rand() - 0.5,
          h + 1.46,
          z + 3.35,
          0.17,
          0.19,
        )
    }
    for (let i = 0; i < 3; i++)
      add('roof', i === 0 ? trim : tint, x, h + 5.73 + i * 0.26, z, 5.63 - 0.23 * i, 3.3)
    box(0x8c6451, 1.94, 6.22, -0.61, 0.71, 3.13, 0.73)
    box(0xbc8762, 1.94, 7.88, -0.61, 0.93, 0.29, 0.93)
    chimneys.push(new T.Vector3(x + 1.94, h + 8.15, z - 0.61))
    box(brass, 0, 3.68, 3.22, 1.9, 0.56, 0.14)
  }

  function addSwayingBanner(x, y, z, primaryColor, accentColor, scale = 1, vertical = false) {
    const pivot = group(world, x, y, z)
    if (vertical) {
      part(pivot, 'box', primaryColor, 0, -1.3 * scale, 0, 1.55 * scale, 2.9 * scale, 0.08)
      part(pivot, 'gem', accentColor, 0, -1.25 * scale, 0.07, 0.48 * scale, 0.88 * scale, 0.08)
      part(pivot, 'box', accentColor, 0, -2.72 * scale, 0.02, 1.56 * scale, 0.12 * scale, 0.09)
    } else {
      part(pivot, 'box', primaryColor, 1.05 * scale, 0, 0, 2.1 * scale, 1.02 * scale, 0.07)
      part(pivot, 'box', accentColor, 1.15 * scale, 0, 0.05, 1.6 * scale, 0.18 * scale, 0.06)
    }
    swayingBanners.push({ pivot, vertical, phase: rand() * pi * 2 })
  }

  function tower(x, z, r, faction) {
    const h = ground(x, z)
    const bannerColor = faction === 'red' ? 0xb5322b : 0x265c96
    const roofColor = faction === 'red' ? 0x5c2f34 : 0x2d4b6e
    add('pole', 0xcab999, x, h + 4.4, z, r, 11)
    for (let i = 0; i < 10; i++) {
      const a = (i * pi) / 5
      add('box', trim, x + Math.sin(a) * r, h + 7.6, z + Math.cos(a) * r, 0.38, 1.48, 0.14, a)
      add('box', 0xe0cfa9, x + Math.sin(a) * r, h + 10.55, z + Math.cos(a) * r, 0.88, 1.28, 0.68, a)
    }
    for (let i = 0; i < 3; i++) add('pole', 0x80756b, x, h + 3 + i * 3.35, z, r + 0.23, 0.34)
    add('cone', roofColor, x, h + 13.41, z, r + 1, 6.5)
    add('pole', oak, x, h + 17.36, z, 0.072, 2.8)
    addSwayingBanner(x, h + 18.0, z, bannerColor, brass, 1, false)
    add('stone', brass, x, h + 16.58, z, 0.25, 0.36)
  }

  for (const c of towns) {
    const { x, z } = c
    if (c.id === 'keep' || c.id === 'red') {
      const faction = c.id === 'red' ? 'red' : 'blue'
      const wallBanner = faction === 'red' ? 0x9b2c2a : 0x24558a
      for (const side of [-1, 1]) tower(x + side * 12, z - 19, 3.1, faction)
      tower(x - 4, z - 27, 4.2, faction)
      tower(x + 4, z - 29, 3.25, faction)
      for (const side of [-1, 1]) {
        const h = ground(x + side * 7, z - 17)
        add('box', 0xc7b394, x + side * 7, h + 2, z - 17, 9, 7, 1.5)
        for (let i = 0; i < 6; i++)
          add('box', 0xdcc8a6, x + side * (3 + i * 1.52), h + 5.97, z - 17, 0.88, 1.12, 1.35)
        addSwayingBanner(x + side * 5, h + 5.5, z - 16.1, wallBanner, brass, 1, true)
      }
    }
    for (let i = 0; i < 230; i++) {
      const dx = rand() * 15 - 7.5,
        dz = rand() * 16 - 8
      const h = ground(x + dx, z + dz)
      add(
        'stone',
        pick([0xcdaf81, 0xd1bb93, 0xbfa27a, 0xb49978]),
        x + dx,
        h + 0.018,
        z + dz,
        0.24 + rand() * 0.45,
        0.036,
        0.21 + rand() * 0.31,
        rand() * 3,
      )
    }
    for (let i = 0; i < 310; i++) {
      const dx = rand() * 46 - 23,
        dz = rand() * 42 - 21
      if (Math.hypot(dx, dz) < 8 || Math.abs(dx) < 3) continue
      const h = ground(x + dx, z + dz)
      add('cone', 0x779141, x + dx, h + 0.14, z + dz, 0.095, 0.46)
      add('stone', pick([0xffae22, 0xffecc4, 0xe89c37, 0xc17b97]), x + dx, h + 0.39, z + dz, 0.105, 0.085)
    }
    for (const side of [-1, 1]) {
      tree(x + side * 10, z + 2, 5.6, true)
      tree(x + side * 16, z - 5, 10, true)
    }
  }
  for (const b of initial.structures)
    if (b.building) house(b.x, b.z - 3.6, b.kind === 'yard' ? 0x42617a : 0x9a4332)
  let bellAnchor = new T.Vector3(centers.bridge.x, ground(centers.bridge.x, centers.bridge.z) + 2.7, centers.bridge.z)
  for (const o of initial.structures) {
    const x = o.x,
      z = o.z - 3.6,
      y = ground(x, z)
    if (o.kind === 'mill') {
      const wheel = group(world, x - 3.55, y + 1.63, z)
      wheels.push(wheel)
      for (let i = 0; i < 10; i++) {
        const spoke = group(wheel)
        spoke.rotation.x = (i * pi) / 5
        part(spoke, 'box', oak, 0, 0.93, 0, 0.22, 1.9, 0.18)
        part(spoke, 'box', trim, 0, 1.84, 0, 1.1, 0.22, 0.59)
      }
      for (const side of [-0.47, 0.47])
        part(wheel, 'ring', oak, side, 0, 0, 1.69, 1.69, 1.69).rotation.y = pi / 2
    }
    if (o.kind === 'lookout') {
      for (const a of [-1, 1])
        for (const b of [-1, 1]) add('pole', oak, x + a * 1.6, y + 3, z + b * 1.6, 0.18, 7.3)
      add('box', trim, x, y + 6.6, z, 4.6, 0.5, 4.6)
      add('box', cream, x, y + 7.5, z, 4, 1.6, 4)
      add('roof', 0x355468, x, y + 10, z, 3.8, 2.4)
    }
    if (o.kind === 'bell') {
      bellAnchor.set(x, y + 2.7, z)
      for (const a of [-1, 1]) add('pole', oak, x + a * 1.5, y + 2, z, 0.24, 4)
      add('box', oak, x, y + 4, z, 3.7, 0.3, 0.38)
      add('roof', 0x345164, x, y + 4.8, z, 3, 1.6)
      add('taper', brass, x, y + 2.7, z, 1.05, 1.8)
      add('pole', 0xa47131, x, y + 1.83, z, 1.24, 0.19)
      add('stone', trim, x, y + 1.5, z, 0.32, 0.5)
    }
    if (o.kind === 'grove') {
      for (const d of [-3, 3]) tree(x + d, z, 9, true)
      add('box', oak, x, y + 0.55, z, 3, 0.18, 0.7)
      for (const a of [-1, 1]) add('box', trim, x + a, y + 0.25, z, 0.21, 0.6, 0.51)
    }
  }

  const dot = softDot()
  const shadowTex = contactShadowTexture()

  // Warm flickering lantern posts at Greykeep, Crown Bridge, the Elms, Amber Mill, Redhaven, & Lantern Stones
  const lanternCoords = [
    { x: centers.keep.x + 3.2, z: centers.keep.z + 3.2, color: 0xffb34e },
    { x: centers.keep.x - 4.2, z: centers.keep.z - 2.4, color: 0xffaa44 },
    { x: centers.bridge.x - 6.8, z: 185.2, color: 0xffbe5c },
    { x: centers.bridge.x + 6.8, z: 190.8, color: 0xffbe5c },
    { x: centers.west.x + 3.0, z: centers.west.z - 2.0, color: 0xffd07a },
    { x: centers.mill.x + 3.4, z: centers.mill.z + 2.8, color: 0xffa845 },
    { x: centers.red.x - 3.6, z: centers.red.z + 3.0, color: 0xff8444 },
  ]
  const lanternPosts = lanternCoords.map((lp, idx) => {
    const y = ground(lp.x, lp.z)
    add('pole', trim, lp.x, y + 1.5, lp.z, 0.09, 3.0)
    add('box', brass, lp.x, y + 3.05, lp.z, 0.42, 0.12, 0.42)
    add('box', lp.color, lp.x, y + 2.75, lp.z, 0.28, 0.44, 0.28, 0, 0, true)
    const aura = new T.Sprite(
      new T.SpriteMaterial({
        map: dot,
        color: lp.color,
        transparent: true,
        opacity: 0.2,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    aura.position.set(lp.x, y + 2.78, lp.z)
    aura.scale.setScalar(3.4)
    world.add(aura)
    return { pos: new T.Vector3(lp.x, y + 2.8, lp.z), aura, color: lp.color, phase: idx * 1.7 + 0.5 }
  })

  // The old wayside libraries, each built around one suspended piece of coloured glass.
  const reliquaries = shrines.map(({ x, z }, index) => {
    const y = ground(x, z - 1.6)
    const color = [0x88ffee, 0xffcb70, 0xbda2ff][index]
    const basalt = 0x465059,
      stone = 0x89857a
    for (const side of [-1, 1]) {
      const u = x + side * 2.15
      for (let i = 0; i < 5; i++)
        add('box', i % 2 ? stone : basalt, u, y + i * 0.85 + 0.33, z - 1.6, i === 0 ? 1.42 : 0.93, 1, 0.96)
      for (const h of [1.32, 3.98]) add('box', brass, u, y + h, z - 1.6, 1.15, 0.12, 1.08)
      add('box', color, u, y + 2.55, z - 1.09, 0.075, 1.8, 0.05, 0, 0, true)
      const base = ground(u, z + 1.4)
      add('box', basalt, u, y - 0.4, z - 1.6, 1.55, 1.1, 1.4)
      add('stone', stone, u, base + 0.24, z + 1.4, 0.74, 0.72, 0.72)
      add('pole', brass, u, base + 0.88, z + 1.4, 0.31, 0.14)
      add('gem', color, u, base + 1.24, z + 1.4, 0.17, 0.41, 0.17, 0, 0, true)
    }
    for (let i = 0; i <= 12; i++) {
      const a = (i * pi) / 12
      add(
        'box',
        i === 6 ? brass : basalt,
        x + 2.15 * Math.cos(a),
        y + 4.4 + 2.15 * Math.sin(a),
        z - 1.6,
        0.93,
        0.58,
        1.02,
        0,
        a,
      )
    }
    const root = group(world, x, y + 3.9, z - 1.6)
    const ring = part(root, 'ring', brass, 0, 0, 0, 1.23, 1.23, 1.23)
    const jewel = part(root, 'gem', color, 0, 0, 0, 0.4, 0.92, 0.4, true)
    for (let i = 0; i < 12; i++) {
      const a = (i * pi) / 6
      part(ring, 'gem', color, Math.cos(a), Math.sin(a), 0, 0.05, 0.1, 0.05, true)
    }
    const aura = new T.Sprite(
      new T.SpriteMaterial({
        map: dot,
        color,
        transparent: true,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    aura.scale.setScalar(5.5)
    root.add(aura)
    const scatter = seeded('garden' + index)
    for (let i = 0; i < 280; i++) {
      const a = i * 2.39996,
        r = 2 + scatter() * 10
      const u = x + r * Math.cos(a),
        v = z + r * Math.sin(a),
        h = ground(u, v)
      if (Math.abs(x - u) < 1.9 && v > z - 3) continue
      const size = 0.1 + 0.33 * scatter()
      add('cone', i % 2 ? 0x719348 : 0x91aa58, u, h + size * 0.34, v, size * 0.27, size)
      if (i % 3 === 0)
        add('stone', i % 2 ? color : 0xffe6af, u, h + size * 0.8, v, 0.068, 0.07, 0.07, 0, 0, true)
    }
    for (let i = 0; i < 42; i++) {
      const a = (i * pi) / 21,
        u = x + 3.45 * Math.cos(a),
        v = z + 3.45 * Math.sin(a)
      add('stone', i % 2 ? 0xa9a18b : 0xc2b59b, u, ground(u, v) - 0.04, v, 0.36, 0.19, 0.32, a)
    }
    for (let i = 0; i < 4; i++) tree(x + (i % 2 ? 1 : -1) * (4 + i), z - 6 - i, 7 + i, index !== 2)
    return { ring, jewel, aura }
  })

  for (let i = 0; i < 1150; i++) {
    const c = towns[i % towns.length]
    const x = i < 410 ? c.x + rand() * 74 - 37 : rand() * 492,
      z = i < 410 ? c.z + rand() * 74 - 37 : rand() * 396
    if (
      towns.some((p) => Math.hypot(x - p.x, z - p.z) < 16) ||
      Math.abs(x - river(z)) < 9 ||
      road.some((p) => Math.abs(p.x - x) < 2.6 && Math.abs(p.z - z) < 2.6)
    )
      continue
    if (!shrines.some((p) => Math.hypot(p.x - x, p.z - z) < 9)) tree(x, z, rand() * 8 + 4, rand() < 0.22)
  }
  for (let i = 0; i < 66; i++) {
    const angle = (i * 2 * pi) / 66
    const x = 250 + 268 * Math.sin(angle),
      z = 200 + 222 * Math.cos(angle)
    const h = 50 + rand() * 63
    add('cone', 0x5c798a, x, h * 0.27, z, 57, h)
    add('cone', 0xedf1e8, x, h * 0.65, z, 15, h * 0.26)
  }
  for (let i = -10; i <= 10; i++) add('box', oak, 255 + i, ground(255 + i, 188) + 0.29, 188, 0.974, 0.34, 6.3)
  flush()

  // Ambient floating sunlit dust & Animus spirit-motes around player
  const sparks = new T.BufferGeometry(),
    pts = []
  for (let i = 0; i < 360; i++) pts.push(rand() * 38 - 19, rand() * 13, rand() * 38 - 19)
  sparks.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  const motes = new T.Points(
    sparks,
    new T.PointsMaterial({
      map: dot,
      color: 0xffe8a0,
      size: 0.22,
      transparent: true,
      opacity: 0.72,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  world.add(motes)

  // Golden sunlit fireflies emerging at dusk & night over meadows and riverbanks
  const ffSeed = seeded('fireflies')
  const fireflyCount = 140
  const fireflyData = Array.from({ length: fireflyCount }, () => ({
    ox: ffSeed() * 48 - 24,
    oz: ffSeed() * 48 - 24,
    h: 0.7 + ffSeed() * 3.8,
    ph: ffSeed() * pi * 2,
    spd: 0.55 + ffSeed() * 0.9,
  }))
  const fireflyPos = new Float32Array(fireflyCount * 3)
  const fireflyGeo = new T.BufferGeometry()
  fireflyGeo.setAttribute('position', new T.BufferAttribute(fireflyPos, 3))
  const fireflyMat = new T.PointsMaterial({
    map: dot,
    color: 0xffe06e,
    size: 0.44,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const fireflies = new T.Points(fireflyGeo, fireflyMat)
  fireflies.frustumCulled = false
  world.add(fireflies)

  // Drifting autumn leaves near The Elms & valley groves
  const leafSeed = seeded('leaves')
  const leafCount = 110
  const leafColors = [0xe26b26, 0xf2a732, 0xc8452a, 0xd88829]
  const leafData = Array.from({ length: leafCount }, (_, i) => ({
    nearElms: i < 65,
    ox: (leafSeed() - 0.5) * (i < 65 ? 64 : 44),
    oz: (leafSeed() - 0.5) * (i < 65 ? 64 : 44),
    h: 1.5 + leafSeed() * 11,
    fall: 0.55 + leafSeed() * 0.7,
    ph: leafSeed() * pi * 2,
    spin: (leafSeed() - 0.5) * 2.6,
  }))
  const leafMesh = new T.InstancedMesh(
    shapes.gem,
    new T.MeshBasicMaterial({ side: T.DoubleSide }),
    leafCount,
  )
  leafMesh.frustumCulled = false
  for (let i = 0; i < leafCount; i++) {
    leafMesh.setColorAt(i, new T.Color(leafColors[i % leafColors.length]))
  }
  leafMesh.instanceColor.needsUpdate = true
  world.add(leafMesh)

  // Soft alpine snow / mist flecks carried on highland winds
  const windSeed = seeded('mountainWind')
  const fleckCount = 180
  const windFleckData = Array.from({ length: fleckCount }, () => ({
    x: windSeed() * 48 - 24,
    y: windSeed() * 16,
    z: windSeed() * 48 - 24,
    spd: 0.7 + windSeed() * 0.8,
  }))
  const windFleckPos = new Float32Array(fleckCount * 3)
  const windFleckGeo = new T.BufferGeometry()
  windFleckGeo.setAttribute('position', new T.BufferAttribute(windFleckPos, 3))
  const windFleckMat = new T.PointsMaterial({
    map: dot,
    color: 0xe6f3ff,
    size: 0.26,
    transparent: true,
    opacity: 0.22,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const windFlecks = new T.Points(windFleckGeo, windFleckMat)
  windFlecks.frustumCulled = false
  world.add(windFlecks)

  // Pulsing Crown Bridge Bell shockwave rings (triggered when an hour's bell contest resolves)
  const bellWaveGeo = new T.TorusGeometry(1, 0.048, 10, 64).rotateX(pi / 2)
  const bellShockGroup = group(world, bellAnchor.x, bellAnchor.y, bellAnchor.z)
  const bellRings = [0, 1].map(() => {
    const m = new T.Mesh(
      bellWaveGeo,
      new T.MeshBasicMaterial({
        color: 0xffd97d,
        transparent: true,
        opacity: 0,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    m.visible = false
    bellShockGroup.add(m)
    return m
  })
  const bellFlare = new T.Sprite(
    new T.SpriteMaterial({
      map: dot,
      color: 0xffd97d,
      transparent: true,
      opacity: 0,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  bellFlare.scale.setScalar(6)
  bellFlare.visible = false
  bellShockGroup.add(bellFlare)
  let seenBellKey = null
  let seenBellHour = initial.t ?? 1
  let seenTribunalId = initial.latestTribunal?.id ?? null
  const bellWave = { active: false, startedAt: -10, color: 0xffd97d }

  // 3D Mind Lens Social Web: glowing aerial Bezier arcs + traveling pulse beads
  const ARC_COLORS = {
    trust: 0xffcf63,
    rivalry: 0xff4757,
    gossip: 0xc07bff,
    lineage: 0x52f2c8,
    tribunal: 0xffe066,
  }
  const MAX_ARCS = 36
  const ARC_SEGS = 24
  const socialWebGroup = group(world)
  socialWebGroup.visible = false
  const arcPool = Array.from({ length: MAX_ARCS }, () => {
    const positions = new Float32Array((ARC_SEGS + 1) * 3)
    const geo = new T.BufferGeometry()
    geo.setAttribute('position', new T.BufferAttribute(positions, 3))
    const mat = new T.LineBasicMaterial({
      color: 0xffcf63,
      transparent: true,
      opacity: 0.78,
      blending: T.AdditiveBlending,
      depthWrite: false,
    })
    const line = new T.Line(geo, mat)
    line.frustumCulled = false
    line.visible = false
    socialWebGroup.add(line)
    const bead = new T.Sprite(
      new T.SpriteMaterial({
        map: dot,
        color: 0xffcf63,
        transparent: true,
        opacity: 0.95,
        blending: T.AdditiveBlending,
        depthWrite: false,
      }),
    )
    bead.scale.setScalar(0.52)
    bead.visible = false
    socialWebGroup.add(bead)
    return { line, geo, positions, mat, bead }
  })
  const arcStart = new T.Vector3()
  const arcEnd = new T.Vector3()
  const arcCtrl = new T.Vector3()

  // Dedicated orbiting spirit-motes around the commander's Animus lantern
  const animusMotesCount = 14
  const animusMoteMesh = new T.InstancedMesh(
    shapes.gem,
    new T.MeshBasicMaterial({ color: 0x9cf4df, transparent: true, opacity: 0.85 }),
    animusMotesCount,
  )
  animusMoteMesh.frustumCulled = false
  world.add(animusMoteMesh)

  // Subtle chimney smoke wisps curling gently upward above valley houses
  const smokeMat = new T.SpriteMaterial({
    map: dot,
    color: 0xe6e0d4,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  })
  const smokeWisps = chimneys.flatMap((c, ci) =>
    Array.from({ length: 4 }, (_, wi) => {
      const sp = new T.Sprite(smokeMat.clone())
      sp.scale.setScalar(1.1)
      world.add(sp)
      return { sp, base: c, phase: (ci * 0.37 + wi * 0.25) % 1 }
    }),
  )

  // Glints on the river: sunlit/moonlit streaks drifting with the current
  const glint = seeded('river'),
    flecks = Array.from({ length: 190 }, () => ({
      z: glint() * 140,
      off: glint() * 10.6 - 5.3,
      len: glint() * 1.6 + 0.35,
      ph: glint() * 7,
      speed: 0.65 + glint() * 0.95,
    }))
  const shimmer = new T.InstancedMesh(
    shapes.box,
    new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    flecks.length,
  )
  shimmer.frustumCulled = false
  shimmer.setColorAt(0, new T.Color())
  world.add(shimmer)
  const surface = (z) => (ground(river(z) - 6.3, z) + ground(river(z) + 6.3, z)) / 2 + 0.3,
    fleckColor = new T.Color()

  const actorMap = new Map(),
    beacons = new Map()

  // Rain sheets
  const drops = seeded('rain'),
    rainPts = []
  for (let i = 0; i < 1700; i++) {
    const x = drops() * 44 - 22,
      z = drops() * 44 - 22,
      y = drops() * 20
    rainPts.push(x, y, z, x + 0.09, y + 0.62, z + 0.03)
  }
  const rainGeometry = new T.BufferGeometry()
  rainGeometry.setAttribute('position', new T.Float32BufferAttribute(rainPts, 3))
  const rainMaterial = new T.LineBasicMaterial({
    color: 0xc8e6f2,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  })
  const rain = group(world),
    sheets = [0, 20].map((y) => {
      const l = new T.LineSegments(rainGeometry, rainMaterial)
      l.position.y = y
      l.frustumCulled = false
      rain.add(l)
      return l
    })

  // Night: warm haloes on every lit window, dynamic flickering lantern & hearth point lights, and starfield.
  const haloGeometry = new T.BufferGeometry().setFromPoints(windows)
  const haloMaterial = new T.PointsMaterial({
    map: dot,
    color: 0xffb257,
    size: 2.8,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const haloes = new T.Points(haloGeometry, haloMaterial)
  world.add(haloes)

  const hearths = [0, 1, 2, 3].map(() => {
    const l = new T.PointLight(0xffa94d, 0, 14, 1.35)
    scene.add(l)
    return l
  })

  const twinkle = seeded('stars'),
    starPts = []
  for (let i = 0; i < 900; i++) {
    const a = twinkle() * pi * 2,
      e = Math.asin(0.06 + twinkle() * 0.94)
    starPts.push(Math.cos(a) * Math.cos(e) * 310, Math.sin(e) * 310, Math.sin(a) * Math.cos(e) * 310)
  }
  const starGeometry = new T.BufferGeometry()
  starGeometry.setAttribute('position', new T.Float32BufferAttribute(starPts, 3))
  const starMaterial = new T.PointsMaterial({
    color: 0xeaf1ff,
    size: 2.0,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  })
  const stars = new T.Points(starGeometry, starMaterial)
  stars.frustumCulled = false
  scene.add(stars)

  const lamp = new T.PointLight(0x5ef8ec, 4.4, 9.5)
  scene.add(lamp)

  // Pulsing ground focus ring for inspecting / focusing residents from the Live Code or Rumor observatory
  const focusRing = new T.Mesh(
    focusRingShape,
    new T.MeshBasicMaterial({
      color: 0x7efce4,
      transparent: true,
      opacity: 0.9,
      blending: T.AdditiveBlending,
      depthWrite: false,
    }),
  )
  focusRing.visible = false
  world.add(focusRing)

  // Precomputed light sources (avoids per-frame array/Vector3 allocations)
  const cachedLightSources = [
    ...lanternPosts.map((lp) => ({ pos: lp.pos, boost: 1.3, phase: lp.phase, lightId: null })),
    ...lanternStones.map((ls, i) => ({
      pos: new T.Vector3(ls.x, ground(ls.x, ls.z) + 1.7, ls.z),
      boost: 0.9,
      phase: i * 2.1,
      lightId: ls.id,
    })),
    ...windows.map((w, i) => ({ pos: w, boost: 1.0, phase: i * 0.9, lightId: null })),
  ]
  const nearestHearths = Array(hearths.length).fill(null)
  const nearestHearthDists = new Float64Array(hearths.length)
  let cachedLightsMask = -1

  part(interior, 'box', oak, 0, -0.18, 0, 9, 0.35, 8)
  for (let i = -4; i <= 4; i++) part(interior, 'box', i % 2 ? 0x95623c : 0x845638, i, 0.025, 0, 0.96, 0.07, 8)
  part(interior, 'box', cream, 0, 1.75, -4, 9, 3.5, 0.3)
  for (let i = -4; i <= 4; i += 2) part(interior, 'box', trim, i, 1.9, -3.78, 0.3, 3.8, 0.34)
  for (const x of [-2.4, 2.4]) {
    part(interior, 'pole', oak, x, 0.68, -2.14, 0.66, 1.32)
    for (const y of [0.23, 1]) part(interior, 'pole', trim, x, y, -2.14, 0.68, 0.125)
    part(interior, 'box', 0xffcd6e, x, 2.35, -3.6, 1, 1.6, 0.15, true)
  }

  let yaw = 0,
    zoom = 13,
    pitch = 0.32,
    drag
  const focusState = { active: false, id: null, x: 0, z: 0, desiredYaw: null }
  const camTarget = new T.Vector3()
  let camTargetInit = false
  const ray = new T.Raycaster()
  const onPointerDown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, moved: false }
    canvas.setPointerCapture(e.pointerId)
  }
  const onPointerMove = (e) => {
    if (!drag || !e.isPrimary) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 6) return
    focusState.desiredYaw = null
    yaw -= dx * 0.006
    pitch = Math.max(0.14, Math.min(1.31, pitch + dy * 0.005))
    drag = { x: e.clientX, y: e.clientY, moved: true }
  }
  const onPointerUp = (e) => {
    if (!drag || !e.isPrimary) return
    const tap = !drag.moved && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6
    drag = null
    if (!tap || !world.visible) return
    const bounds = canvas.getBoundingClientRect()
    ray.setFromCamera(
      {
        x: (2 * (e.clientX - bounds.left)) / bounds.width - 1,
        y: 1 - (2 * (e.clientY - bounds.top)) / bounds.height,
      },
      camera,
    )
    const hit = ray.intersectObject(earth, false)[0]
    if (hit) onGround?.({ x: hit.point.x, z: hit.point.z })
  }
  const onPointerCancel = (e) => {
    if (e.isPrimary) drag = null
  }
  const onWheel = (e) => {
    e.preventDefault()
    zoom = Math.max(4, Math.min(50, zoom * Math.exp(e.deltaY * 0.001)))
  }
  canvas.addEventListener('pointerdown', onPointerDown)
  canvas.addEventListener('pointermove', onPointerMove)
  canvas.addEventListener('pointerup', onPointerUp)
  canvas.addEventListener('lostpointercapture', onPointerCancel)
  canvas.addEventListener('pointercancel', onPointerCancel)
  canvas.addEventListener('wheel', onWheel, { passive: false })

  let last = 0,
    clock = null,
    wet = 0,
    misty = 0
  const sky = {
      zen: new T.Color(),
      hor: new T.Color(),
      hi: new T.Color(),
      lo: new T.Color(),
      sun: new T.Color(),
      rim: new T.Color(),
    },
    tint = new T.Color(),
    riverTintColor = new T.Color(0x9be6f2),
    sunWay = new T.Vector3(),
    rimWay = new T.Vector3(),
    moonWay = new T.Vector3(18, 42, -20),
    lift = new T.Vector3(),
    camCenter = new T.Vector3(),
    camOffset = new T.Vector3(),
    camRight = new T.Vector3(),
    focusPos = new T.Vector3()

  function light(at, s) {
    const i = day.findIndex((k, n) => n + 1 < day.length && at >= k.at && at <= day[n + 1].at),
      a = day[Math.max(0, i)],
      b = day[Math.max(0, i) + 1],
      f = (at - a.at) / (b.at - a.at || 1)
    for (const key of ['zen', 'hor', 'hi', 'lo', 'sun', 'rim']) sky[key].copy(a[key]).lerp(b[key], f)
    const night = a.night + (b.night - a.night) * f
    tint.copy(rainGrey).multiplyScalar(1 - 0.78 * night)
    sky.hor.lerp(tint, wet * 0.62)
    sky.zen.lerp(tint, wet * 0.52)
    sky.hi.lerp(tint, wet * 0.4)
    tint.copy(mistGrey).multiplyScalar(1 - 0.75 * night)
    sky.hor.lerp(tint, misty * 0.72)
    sky.zen.lerp(tint, misty * 0.45)

    daylight.color.copy(sky.hi)
    daylight.groundColor.copy(sky.lo)
    daylight.intensity = (a.hemi + (b.hemi - a.hemi) * f) * (1 - 0.12 * wet)
    sun.color.copy(sky.sun)
    sun.intensity = (a.power + (b.power - a.power) * f) * (1 - 0.55 * wet - 0.4 * misty)
    rimLight.color.copy(sky.rim)
    rimLight.intensity = (a.rimPower + (b.rimPower - a.rimPower) * f) * (1 - 0.35 * wet)
    const u = Math.min(1, Math.max(0, (at - 0.08) / 2.84))
    sunWay.set(Math.cos(u * pi) * 42, 8 + Math.sin(u * pi) * 39, 22).lerp(moonWay, night)
    rimWay.set(-sunWay.x * 0.75, 18, -sunWay.z * 0.75)

    skyUniforms.uZenith.value.copy(sky.zen)
    skyUniforms.uHorizon.value.copy(sky.hor)
    skyUniforms.uSunColor.value.copy(sky.sun)
    skyUniforms.uSunDir.value.copy(sunWay).normalize()
    skyUniforms.uNight.value = night

    if (s.player.inside) {
      sky.hor.set(0x231e21)
      daylight.intensity = Math.max(daylight.intensity, 1.35)
      sun.intensity = Math.max(sun.intensity, 1.2)
    }
    skyDome.visible = !s.player.inside
    scene.background.copy(sky.hor)
    scene.fog.color.copy(sky.hor)
    scene.fog.density = 0.0095 + 0.022 * misty + 0.005 * wet + 0.0055 * night
    return night
  }

  // The lantern traces the body's actual turns across open ground.
  const pathLight = new T.InstancedMesh(shapes.gem, new T.MeshBasicMaterial({ color: 0xbffff1 }), 96)
  pathLight.frustumCulled = false
  world.add(pathLight)
  const star = group(world, 0, 0, 0)
  const wheel = part(star, 'ring', 0xffda84, 0, 0.12, 0, 0.62, 0.62, 0.62, true)
  wheel.rotation.x = pi / 2
  const shard = part(star, 'gem', 0xcaffef, 0, 0.7, 0, 0.17, 0.35, 0.17, true)
  const cache = group(world, 0, 0, 0)
  part(cache, 'box', 0xbd7444, 0, 0.18, 0, 0.58, 0.34, 0.42)
  part(cache, 'box', 0xfed48a, 0, 0.19, 0, 0.085, 0.36, 0.44, true)
  part(cache, 'box', 0xfed48a, 0, 0.19, 0, 0.6, 0.36, 0.07, true)

  function showTrail(s, t, p) {
    const item = s.nearbyItems.find((o) => Number.isFinite(o.x))
    cache.visible = !!item
    if (item) cache.position.set(item.x, ground(item.x, item.z), item.z)
    const path = s.trail ?? [],
      end = path.at(-1)
    star.visible = !!end
    pathLight.count = 0
    if (!end) return
    const surfaceAt = (x, z) =>
      ground(x, z) + (Math.abs(x - river(z)) < 9 && Math.abs(z - 188) < 3.1 ? 0.6 : 0.18)
    star.position.set(end.x, surfaceAt(end.x, end.z), end.z)
    shard.position.y = 0.78 + 0.12 * Math.sin(3 * t)
    shard.rotation.y = t
    let a = p,
      step = 0.25 + ((t * 1.35) % 0.95)
    for (const b of path) {
      const length = gap(a, b)
      for (; step < length && pathLight.count < 96; step += 0.95) {
        const x = a.x + ((b.x - a.x) * step) / length,
          z = a.z + ((b.z - a.z) * step) / length
        dummy.position.set(x, surfaceAt(x, z), z)
        dummy.rotation.set(0, t, 0)
        dummy.scale.setScalar(0.078 + 0.02 * Math.sin(t * 4 - pathLight.count))
        dummy.updateMatrix()
        pathLight.setMatrixAt(pathLight.count++, dummy.matrix)
      }
      if (pathLight.count >= 96) break
      step -= length
      a = b
    }
    pathLight.instanceMatrix.needsUpdate = true
  }

  function frame(s, t, cues = {}) {
    const dt = Math.min(0.09, t - last)
    last = t
    uTime.value = t
    for (const wheel of wheels) wheel.rotation.x -= dt * (s.weather === 'Rain' ? 0.78 : 0.38)
    for (const b of swayingBanners) {
      if (b.vertical) {
        b.pivot.rotation.x = 0.06 + Math.sin(t * 2.1 + b.phase) * 0.09
      } else {
        b.pivot.rotation.y = Math.sin(t * 2.4 + b.phase) * 0.22
        b.pivot.rotation.z = Math.cos(t * 1.8 + b.phase) * 0.06
      }
    }

    const width = canvas.clientWidth,
      height = canvas.clientHeight
    if (
      canvas.width !== Math.floor(width * Math.min(devicePixelRatio, 1.6)) ||
      canvas.height !== Math.floor(height * Math.min(devicePixelRatio, 1.6))
    ) {
      renderer.setPixelRatio(Math.min(devicePixelRatio, 1.6))
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    }
    const hour = ((((s.t ?? 1) - 1) % 4) + 4) % 4,
      target = hour + Math.min(1, Math.max(0, 1 - (s.untilBell ?? 11) / (s.hourLength ?? 22)))
    if (clock === null) {
      clock = target
      wet = Number(s.weather === 'Rain')
      misty = Number(s.weather === 'Mist')
    }
    let step = target - clock
    step -= 4 * Math.round(step / 4)
    clock = (clock + step * (1 - Math.exp(-dt * 0.7)) + 4) % 4
    wet += (Number(s.weather === 'Rain') - wet) * (1 - Math.exp(-dt * 0.8))
    misty += (Number(s.weather === 'Mist') - misty) * (1 - Math.exp(-dt * 0.8))
    const night = light(clock, s)
    const mindLensOn = Boolean(cues.mindLens)

    const live = [s.player, ...s.people]
    for (const [id, m] of actorMap) m.root.visible = live.some((a) => a.id === id)
    for (const a of live) {
      const y = ground(a.x, a.z) + (Math.abs(a.x - river(a.z)) < 9 && Math.abs(a.z - 188) < 3 ? 0.43 : 0)
      if (!actorMap.has(a.id)) {
        const m = body(scene, a, shadowTex, dot)
        actorMap.set(a.id, m)
        m.root.position.set(a.x, y, a.z)
        m.cloud = cloud(scene, a.id === s.player.id || a.tier === 'architect' ? 0x9cf4df : 0xffd98a)
      }
      const m = actorMap.get(a.id),
        r = m.root,
        dx = a.x - r.position.x,
        dz = a.z - r.position.z
      const d = Math.hypot(dx, dz)
      m.book.visible = a.carrying
      r.visible = true
      if (d > 0.04) {
        const delta = Math.atan2(dx, dz) - r.rotation.y
        r.rotation.y += Math.atan2(Math.sin(delta), Math.cos(delta)) * (1 - Math.exp(-dt * 12))
      } else if (a.id === 'commander' && a.heading === 0 && !m.moved) r.rotation.y = pi
      if (d > 0.04) m.moved = true
      r.position.lerp(lift.set(a.x, y, a.z), d > 40 ? 1 : 1 - Math.exp(-dt * 13))
      const claiming = a.id === s.player.id ? (s.claim ? 'blue' : null) : (a.claiming ?? null)
      if (m.claimed !== claiming) m.claim((m.claimed = claiming))
      m.setLens(mindLensOn && a.id !== s.player.id, a.allegiance?.side ?? a.side ?? 'vale')
      m.thinking = a.id === s.player.id ? !!s.thinking : !!a.thinking
      m.pose(t, Math.min(d * 3, 1), dt, cues.talking?.has(a.id) ? 1 : 0, m.thinking)
    }

    const p = actorMap.get('commander').root.position
    showTrail(s, t, p)

    // Smooth camera focus toward inspected resident (or smoothly back to Commander)
    let desiredTarget = p
    if (focusState.active && !s.player.inside) {
      const mFocus = focusState.id ? actorMap.get(focusState.id) : null
      if (mFocus?.root.visible) {
        focusPos.copy(mFocus.root.position)
      } else {
        const fy =
          ground(focusState.x, focusState.z) +
          (Math.abs(focusState.x - river(focusState.z)) < 9 && Math.abs(focusState.z - 188) < 3 ? 0.43 : 0)
        focusPos.set(focusState.x, fy, focusState.z)
      }
      desiredTarget = focusPos
      focusRing.visible = true
      focusRing.position.set(focusPos.x, focusPos.y + 0.08, focusPos.z)
      focusRing.scale.setScalar(1 + 0.14 * Math.sin(t * 3.8))
      focusRing.material.opacity = 0.62 + 0.3 * Math.sin(t * 3.8)
    } else {
      focusRing.visible = false
    }
    if (!camTargetInit) {
      camTarget.copy(desiredTarget)
      camTargetInit = true
    } else {
      camTarget.lerp(desiredTarget, 1 - Math.exp(-dt * 5.2))
    }
    if (focusState.active && focusState.desiredYaw !== null) {
      const dyaw = Math.atan2(Math.sin(focusState.desiredYaw - yaw), Math.cos(focusState.desiredYaw - yaw))
      yaw += dyaw * (1 - Math.exp(-dt * 4.5))
      if (Math.abs(dyaw) < 0.015) focusState.desiredYaw = null
    }

    // Orbiting Animus spirit-motes softly circling the commander's lantern
    for (let i = 0; i < animusMotesCount; i++) {
      const ang = t * (0.9 + (i % 3) * 0.28) + i * ((pi * 2) / animusMotesCount)
      const rad = 0.85 + 0.55 * Math.sin(t * 0.7 + i * 1.3)
      const h = 1.2 + 0.85 * Math.sin(t * 1.4 + i * 0.9)
      dummy.position.set(p.x + Math.cos(ang) * rad, p.y + h, p.z + Math.sin(ang) * rad)
      dummy.rotation.set(t, ang, 0)
      const sc = (0.026 + 0.015 * Math.sin(t * 3.1 + i)) * (s.lights.length === 3 ? 1.4 : 1)
      dummy.scale.setScalar(sc)
      dummy.updateMatrix()
      animusMoteMesh.setMatrixAt(i, dummy.matrix)
    }
    animusMoteMesh.instanceMatrix.needsUpdate = true

    // Rising chimney smoke wisps near the player
    for (const w of smokeWisps) {
      const cycle = (t * 0.16 + w.phase) % 1
      const distSq = w.base.distanceToSquared(p)
      w.sp.visible = !s.player.inside && distSq < 120 * 120
      if (!w.sp.visible) continue
      w.sp.position.set(
        w.base.x + Math.sin(t * 0.7 + w.phase * 6) * (0.3 + cycle * 1.4),
        w.base.y + cycle * 4.8,
        w.base.z + Math.cos(t * 0.5 + w.phase * 5) * (0.2 + cycle * 0.8),
      )
      w.sp.scale.setScalar(0.65 + cycle * 1.9)
      w.sp.material.opacity = Math.sin(cycle * pi) * (0.22 - 0.1 * night)
    }

    for (const { ring, jewel, aura } of reliquaries) {
      aura.material.opacity = 0.45 + night * 0.34 + Math.sin(t * 2) * 0.08
      ring.rotation.z = t * 0.16
      jewel.rotation.y = t
      jewel.position.y = Math.sin(t * 1.6) * 0.17
    }
    for (const tile of tiles) {
      const b = tile.boundingSphere,
        rPlayer = b.center.distanceTo(p) - b.radius,
        rCam = b.center.distanceTo(camTarget) - b.radius,
        range = Math.min(rPlayer, rCam)
      tile.visible = range < 145
      tile.castShadow = tile.receiveShadow && rCam < 38
    }
    world.visible = !s.player.inside
    interior.visible = !world.visible
    interior.position.copy(p)
    interior.rotation.y = yaw
    lamp.position.copy(p)
    lamp.position.y += 1.85
    lamp.intensity = s.lights.length === 3 ? 16 : 2.5 + 13 * night

    // Lantern Stones with orbiting glowing spirit-motes
    for (const b of s.objects.filter((o) => o.kind === 'light')) {
      if (!beacons.has(b.id)) {
        const g = group(world, b.x, ground(b.x, b.z), b.z)
        part(g, 'taper', 0x5d6663, 0, 0.44, 0, 0.52, 0.9)
        part(g, 'pole', brass, 0, 0.94, 0, 0.45, 0.16)
        const gem = part(g, 'gem', 0xa0fffb, 0, 1.55, 0, 0.23, 0.44, 0.23, true)
        part(g, 'ring', brass, 0, 1.56, 0, 0.43, 0.59, 0.43)
        gem.userData.halo = new T.Sprite(
          new T.SpriteMaterial({
            map: dot,
            transparent: true,
            blending: T.AdditiveBlending,
            depthWrite: false,
          }),
        )
        gem.userData.halo.position.y = 1.56
        gem.userData.halo.scale.setScalar(3.0)
        g.add(gem.userData.halo)
        // 8 floating spirit motes circling the lantern stone
        gem.userData.motes = Array.from({ length: 8 }, (_, mi) => {
          const m = part(g, 'gem', 0x9bfef0, 0, 1.4, 0, 0.04, 0.07, 0.04, true)
          m.userData.phase = (mi * pi * 2) / 8
          return m
        })
        beacons.set(b.id, gem)
      }
      const gem = beacons.get(b.id),
        lit = s.lights.includes(b.id)
      const col = lit ? 0xffc749 : 0x8dffee
      gem.material.color.set(col)
      gem.userData.halo.material.color.set(lit ? 0xffb340 : 0x6fffe8)
      gem.userData.halo.material.opacity = (lit ? 0.45 : 0.24 + 0.58 * night) * (0.86 + 0.14 * Math.sin(t * 2.5))
      gem.rotation.y = t * (lit ? 1.5 : 0.9)
      gem.position.y = 1.58 + 0.1 * Math.sin(t * 2.1)
      gem.userData.motes.forEach((m, mi) => {
        const speed = lit ? 1.7 : 0.95
        const ang = t * speed + m.userData.phase
        const rad = 0.62 + 0.18 * Math.sin(t * 1.4 + mi)
        m.position.set(Math.cos(ang) * rad, 1.2 + ((t * 0.45 + mi * 0.25) % 1.4), Math.sin(ang) * rad)
        m.material.color.set(col)
      })
    }

    // Flickering lantern posts & lit windows cast warm pools of light at Dusk & Night
    const duskGlow = Math.min(1, Math.max(night, (clock > 2.2 && clock < 3.4 ? 0.55 : 0)))
    haloMaterial.opacity = Math.min(1, duskGlow * 1.2) * (s.player.inside ? 0 : 0.88)
    for (const lp of lanternPosts) {
      const flicker = 0.86 + 0.14 * Math.sin(t * 6.5 + lp.phase) * Math.cos(t * 3.7 + lp.phase * 1.3)
      lp.aura.material.opacity = s.player.inside ? 0 : (0.14 + 0.72 * duskGlow) * flicker
      lp.aura.scale.setScalar((2.8 + 1.4 * duskGlow) * flicker)
    }

    const lightsMask = s.lights.length
    if (lightsMask !== cachedLightsMask) {
      cachedLightsMask = lightsMask
      for (const src of cachedLightSources) {
        if (src.lightId) src.boost = s.lights.includes(src.lightId) ? 1.5 : 0.9
      }
    }
    for (let i = 0; i < hearths.length; i++) {
      nearestHearths[i] = null
      nearestHearthDists[i] = Infinity
    }
    for (let si = 0; si < cachedLightSources.length; si++) {
      const src = cachedLightSources[si]
      const dSq = src.pos.distanceToSquared(camTarget)
      if (dSq >= nearestHearthDists[hearths.length - 1]) continue
      let k = hearths.length - 1
      while (k > 0 && dSq < nearestHearthDists[k - 1]) {
        nearestHearthDists[k] = nearestHearthDists[k - 1]
        nearestHearths[k] = nearestHearths[k - 1]
        k--
      }
      nearestHearthDists[k] = dSq
      nearestHearths[k] = src
    }
    hearths.forEach((l, i) => {
      const src = nearestHearths[i]
      if (src) {
        l.position.copy(src.pos).add(lift.set(0, 0.25, 0.7))
        const flicker = 0.88 + 0.12 * Math.sin(t * 5.8 + src.phase)
        l.intensity = s.player.inside ? 0 : duskGlow * 15 * src.boost * flicker
      } else {
        l.intensity = 0
      }
    })

    starMaterial.opacity = Math.max(0, night - 0.22) * 1.25 * (1 - wet) * (1 - misty * 0.85)
    stars.position.copy(p)
    skyDome.position.copy(p)

    // River sunlit/moonlit current flecks
    const shine = (1 - 0.58 * night) * (1 - 0.45 * wet)
    flecks.forEach((f, i) => {
      const z = p.z - 70 + ((((f.z + t * f.speed) % 140) + 140) % 140),
        k = Math.max(0, Math.sin(t * 1.8 + f.ph))
      dummy.position.set(river(z) + f.off, surface(z), z)
      dummy.scale.set(f.len * (0.35 + 0.65 * k), 0.014, 0.12)
      dummy.rotation.set(0, -Math.atan(0.5 * Math.cos((z - 188) * 0.028)), 0)
      dummy.updateMatrix()
      shimmer.setMatrixAt(i, dummy.matrix)
      shimmer.setColorAt(
        i,
        fleckColor.copy(sky.sun).lerp(riverTintColor, 0.45).multiplyScalar(k * k * shine),
      )
    })
    shimmer.instanceMatrix.needsUpdate = true
    shimmer.instanceColor.needsUpdate = true

    rain.visible = wet > 0.02
    rainMaterial.opacity = 0.42 * wet
    rainMaterial.color.setHex(night > 0.5 ? 0x7d93a8 : 0xc8e6f2)
    rain.position.set(p.x, p.y - 6, p.z)
    sheets[0].position.y = -((t * 17) % 20)
    sheets[1].position.y = sheets[0].position.y + 20

    motes.position.set(p.x, p.y - 2, p.z)
    motes.rotation.y = t * 0.024
    motes.material.color.setHex(night > 0.5 ? 0xb8ffe8 : 0xffe89e)

    // Golden sunlit fireflies dancing at dusk & night
    const fireflyAlpha = s.player.inside ? 0 : Math.max(0, (duskGlow - 0.08) * 1.15) * (1 - wet * 0.65)
    fireflies.visible = fireflyAlpha > 0.02
    if (fireflies.visible) {
      fireflyMat.opacity = Math.min(0.92, fireflyAlpha * (0.78 + 0.22 * Math.sin(t * 2.8)))
      for (let i = 0; i < fireflyCount; i++) {
        const f = fireflyData[i]
        const fx = p.x + f.ox + Math.sin(t * f.spd + f.ph) * 2.2
        const fz = p.z + f.oz + Math.cos(t * f.spd * 0.8 + f.ph) * 2.2
        const fy = ground(fx, fz) + f.h + Math.sin(t * 1.9 + f.ph * 2) * 0.55
        fireflyPos[i * 3] = fx
        fireflyPos[i * 3 + 1] = fy
        fireflyPos[i * 3 + 2] = fz
      }
      fireflyGeo.attributes.position.needsUpdate = true
    }

    // Drifting autumn leaves near The Elms & valley trees
    leafMesh.visible = !s.player.inside
    if (leafMesh.visible) {
      for (let i = 0; i < leafCount; i++) {
        const l = leafData[i]
        const cx = l.nearElms ? centers.west.x : p.x
        const cz = l.nearElms ? centers.west.z : p.z
        const driftX = Math.sin(t * 0.65 + l.ph) * 2.8 + ((t * 0.85) % 14) - 7
        const driftZ = Math.cos(t * 0.52 + l.ph * 1.3) * 2.4
        const lx = cx + l.ox + driftX
        const lz = cz + l.oz + driftZ
        const span = 12
        const drop = ((l.h - t * l.fall) % span + span) % span
        const ly = ground(lx, lz) + 0.15 + drop
        dummy.position.set(lx, ly, lz)
        dummy.rotation.set(t * l.spin + l.ph, t * 1.4 + l.ph, Math.sin(t * 2.1 + l.ph) * 0.8)
        dummy.scale.set(0.14, 0.024, 0.09)
        dummy.updateMatrix()
        leafMesh.setMatrixAt(i, dummy.matrix)
      }
      leafMesh.instanceMatrix.needsUpdate = true
    }

    // Soft snow / mist flecks carried on alpine mountain winds
    const altitude = Math.max(0, (ground(p.x, p.z) - 16) / 24)
    const windAlpha = s.player.inside ? 0 : Math.min(0.68, 0.14 + altitude * 0.36 + misty * 0.34)
    windFlecks.visible = windAlpha > 0.05
    if (windFlecks.visible) {
      windFleckMat.opacity = windAlpha
      for (let i = 0; i < fleckCount; i++) {
        const w = windFleckData[i]
        const span = 48
        const wx = p.x + ((((w.x + t * 2.8 * w.spd) % span) + span) % span) - span / 2
        const wz = p.z + ((((w.z + t * 1.15 * w.spd) % span) + span) % span) - span / 2
        const wy = p.y - 2 + ((((w.y - t * 0.9 * w.spd) % 16) + 16) % 16)
        windFleckPos[i * 3] = wx
        windFleckPos[i * 3 + 1] = wy
        windFleckPos[i * 3 + 2] = wz
      }
      windFleckGeo.attributes.position.needsUpdate = true
    }

    // Crown Bridge Bell / Oath-Tribunal shockwave ring
    const lb = s.lastBell
    const bellKey = lb ? lb.hour + '|' + lb.winner + '|' + lb.blue + '|' + lb.red : null
    const lt = s.latestTribunal
    if (lt?.id && lt.id !== seenTribunalId) {
      seenTribunalId = lt.id
      bellWave.active = true
      bellWave.startedAt = t
      bellWave.color = lt.favoredHouse === 'red' ? 0xff7052 : 0x52f2c8
    } else if ((bellKey && bellKey !== seenBellKey) || (s.t && s.t > seenBellHour)) {
      seenBellKey = bellKey
      seenBellHour = s.t ?? seenBellHour
      bellWave.active = true
      bellWave.startedAt = t
      bellWave.color =
        lb?.winner === 'blue' ? 0x5ca6ff : lb?.winner === 'red' ? 0xff5546 : 0xffd97d
    }
    if (bellWave.active && !s.player.inside) {
      const elapsed = t - bellWave.startedAt
      if (elapsed > 4.6) {
        bellWave.active = false
        bellRings.forEach((r) => (r.visible = false))
        bellFlare.visible = false
      } else {
        bellRings.forEach((ring, ri) => {
          const localT = elapsed - ri * 0.55
          if (localT < 0 || localT > 3.8) {
            ring.visible = false
            return
          }
          const prog = localT / 3.8
          const eased = 1 - Math.pow(1 - prog, 2.6)
          ring.visible = true
          ring.scale.setScalar(0.8 + eased * (ri === 0 ? 36 : 26))
          ring.position.y = ri * 0.45 + eased * 1.4
          ring.material.color.setHex(bellWave.color)
          ring.material.opacity = (1 - prog) * (ri === 0 ? 0.9 : 0.6)
        })
        const flareProg = Math.min(1, elapsed / 2.2)
        bellFlare.visible = flareProg < 1
        bellFlare.material.color.setHex(bellWave.color)
        bellFlare.material.opacity = (1 - flareProg) * 0.88
        bellFlare.scale.setScalar(4 + flareProg * 14)
      }
    } else {
      bellRings.forEach((r) => (r.visible = false))
      bellFlare.visible = false
    }

    // 3D Mind Lens Social Web: glowing aerial relationship arcs between characters
    const arcs = mindLensOn && !s.player.inside ? (cues.socialArcs ?? s.socialArcs ?? []) : []
    socialWebGroup.visible = mindLensOn && !s.player.inside && arcs.length > 0
    if (socialWebGroup.visible) {
      let used = 0
      for (const edge of arcs) {
        if (used >= MAX_ARCS) break
        const mFrom = actorMap.get(edge.from)
        const mTo = actorMap.get(edge.to)
        if (!mFrom?.root.visible || !mTo?.root.visible) continue
        const slot = arcPool[used]
        arcStart.copy(mFrom.root.position)
        arcStart.y += mFrom.top * 0.86
        arcEnd.copy(mTo.root.position)
        arcEnd.y += mTo.top * 0.86
        const dist = arcStart.distanceTo(arcEnd)
        if (dist < 0.25 || dist > 95) continue
        const liftH =
          1.9 +
          Math.min(6.8, dist * 0.24) +
          (edge.kind === 'lineage'
            ? 0.9
            : edge.kind === 'tribunal'
              ? 1.15
              : edge.kind === 'gossip'
                ? 0.55
                : edge.kind === 'rivalry'
                  ? 0.28
                  : 0)
        arcCtrl.lerpVectors(arcStart, arcEnd, 0.5)
        arcCtrl.y = Math.max(arcStart.y, arcEnd.y) + liftH
        // Subtle perpendicular bow so reciprocal/parallel edges never overlap
        const perpScale =
          edge.kind === 'rivalry'
            ? -0.35
            : edge.kind === 'gossip'
              ? 0.35
              : edge.kind === 'lineage'
                ? -0.55
                : edge.kind === 'tribunal'
                  ? 0.55
                  : 0.12
        arcCtrl.x += -(arcEnd.z - arcStart.z) * (perpScale / Math.max(1, dist))
        arcCtrl.z += (arcEnd.x - arcStart.x) * (perpScale / Math.max(1, dist))

        for (let si = 0; si <= ARC_SEGS; si++) {
          const u = si / ARC_SEGS
          const inv = 1 - u
          slot.positions[si * 3] = inv * inv * arcStart.x + 2 * inv * u * arcCtrl.x + u * u * arcEnd.x
          slot.positions[si * 3 + 1] = inv * inv * arcStart.y + 2 * inv * u * arcCtrl.y + u * u * arcEnd.y
          slot.positions[si * 3 + 2] = inv * inv * arcStart.z + 2 * inv * u * arcCtrl.z + u * u * arcEnd.z
        }
        slot.geo.attributes.position.needsUpdate = true
        const col = ARC_COLORS[edge.kind] ?? ARC_COLORS.trust
        slot.mat.color.setHex(col)
        slot.mat.opacity = 0.54 + 0.26 * Math.sin(t * 2.6 + used * 0.8)
        slot.line.visible = true

        // Traveling luminous pulse bead flowing from -> to
        const bu = (t * (edge.kind === 'gossip' ? 0.58 : 0.36) + used * 0.19) % 1
        const bi = 1 - bu
        slot.bead.position.set(
          bi * bi * arcStart.x + 2 * bi * bu * arcCtrl.x + bu * bu * arcEnd.x,
          bi * bi * arcStart.y + 2 * bi * bu * arcCtrl.y + bu * bu * arcEnd.y,
          bi * bi * arcStart.z + 2 * bi * bu * arcCtrl.z + bu * bu * arcEnd.z,
        )
        slot.bead.material.color.setHex(col)
        slot.bead.scale.setScalar(0.42 + 0.18 * Math.sin(t * 5 + used))
        slot.bead.visible = true
        used++
      }
      for (let j = used; j < MAX_ARCS; j++) {
        arcPool[j].line.visible = false
        arcPool[j].bead.visible = false
      }
    }

    sun.position.copy(camTarget).add(sunWay)
    sun.target.position.copy(camTarget)
    rimLight.position.copy(camTarget).add(rimWay)
    rimLight.target.position.copy(camTarget)

    const radius = s.player.inside ? 7 : zoom * (width / height < 0.75 ? 1.26 : 1),
      angle = s.player.inside ? 0.51 : Math.min(1.4, pitch + Math.max(0, zoom - 14) * 0.021)
    camCenter.copy(camTarget)
    camCenter.y += 1.3
    // When focusing a resident with the Mind Drawer open on the right, shift framing slightly right-of-target so the character stands cleanly in the unobstructed left viewport
    if (focusState.active && cues.drawerOpen && !s.player.inside) {
      camRight.set(Math.cos(yaw), 0, -Math.sin(yaw)).multiplyScalar(radius * 0.14)
      camCenter.add(camRight)
    }
    camOffset.set(
      Math.sin(yaw) * Math.cos(angle) * radius,
      Math.sin(angle) * radius,
      Math.cos(yaw) * Math.cos(angle) * radius,
    )
    camera.position.copy(camCenter).add(camOffset)
    if (!s.player.inside) {
      const eye = camera.position
      for (let i = 1; i <= 16; i++) {
        const f = i / 16,
          x = camCenter.x + (eye.x - camCenter.x) * f,
          z = camCenter.z + (eye.z - camCenter.z) * f
        const roof = clear({ x, z }, initial.structures) ? 0 : 7.8
        eye.y = Math.max(eye.y, camCenter.y + (ground(x, z) + roof + 0.45 - camCenter.y) / f)
      }
      eye.y = Math.min(eye.y, camCenter.y + radius * 2.7)
    }
    camera.lookAt(camCenter)
    const range = camera.position.distanceTo(camCenter)
    sightline.value.set(
      canvas.width / 2,
      canvas.height / 2,
      (canvas.height * camera.projectionMatrix.elements[5] * 0.99) / range,
      range,
    )

    // Thought clouds keep a readable size from afar; names rise above them smoothly.
    for (const m of actorMap.values()) {
      const c = m.cloud,
        k = Math.max(1, camera.position.distanceTo(m.root.position) / 14)
      m.rise =
        (m.rise ?? 0.3) + ((m.thinking ? 0.3 + 0.36 * k : 0.3) - (m.rise ?? 0.3)) * (1 - Math.exp(-dt * 8))
      c.g.visible = m.root.visible && m.thinking
      if (!c.g.visible) continue
      c.g.position.copy(m.root.position)
      c.g.position.y += m.top + 0.2 * k
      c.g.scale.setScalar(k)
      c.g.quaternion.copy(camera.quaternion)
      c.pulse(t)
    }
    renderer.render(scene, camera)
  }

  const spot = new T.Vector3()
  const view = (v) => {
    v.project(camera)
    return { x: (1 + v.x) * 50, y: (1 - v.y) * 50, show: v.z > -1 && v.z < 1 }
  }
  function focus(target) {
    if (!target || !Number.isFinite(target.x) || !Number.isFinite(target.z)) return
    focusState.active = true
    focusState.id = target.id ?? null
    focusState.x = target.x
    focusState.z = target.z
    const cmd = actorMap.get('commander')?.root.position
    if (cmd) {
      const dx = target.x - cmd.x
      const dz = target.z - cmd.z
      if (Math.hypot(dx, dz) > 0.6) {
        // Angle camera smoothly behind the commander looking toward the resident (or slightly angled if distant)
        focusState.desiredYaw = Math.atan2(-dx, -dz) + 0.28
      }
    }
    if (zoom > 19) zoom = 14
  }

  function clearFocus() {
    focusState.active = false
    focusState.id = null
    focusState.desiredYaw = null
    focusRing.visible = false
  }

  function dispose() {
    canvas.removeEventListener('pointerdown', onPointerDown)
    canvas.removeEventListener('pointermove', onPointerMove)
    canvas.removeEventListener('pointerup', onPointerUp)
    canvas.removeEventListener('lostpointercapture', onPointerCancel)
    canvas.removeEventListener('pointercancel', onPointerCancel)
    canvas.removeEventListener('wheel', onWheel)
    const disposedMats = new Set()
    const disposedGeos = new Set()
    scene.traverse((obj) => {
      if (obj.geometry && !sharedGeometries.has(obj.geometry) && !disposedGeos.has(obj.geometry)) {
        obj.geometry.dispose()
        disposedGeos.add(obj.geometry)
      }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
        for (const mat of mats) {
          if (!mat || sharedMaterials.has(mat) || disposedMats.has(mat)) continue
          mat.dispose()
          disposedMats.add(mat)
        }
      }
    })
    dot.dispose()
    shadowTex.dispose()
    actorMap.clear()
    beacons.clear()
    tiles.length = 0
    smokeWisps.length = 0
    swayingBanners.length = 0
    renderer.dispose()
  }

  return {
    frame,
    focus,
    clearFocus,
    isFocused: () => focusState.active,
    dispose,
    heading: () => yaw,
    zoom: () => {
      zoom = zoom < 20 ? 34 : 13
    },
    project(x, z, h = 2.6) {
      return view(spot.set(x, ground(x, z) + h, z))
    },
    // Screen position just above a rendered person's head, following their animated body.
    over(id) {
      const m = actorMap.get(id)
      if (!m?.root.visible) return null
      return view(spot.copy(m.root.position).setY(m.root.position.y + m.top + (m.rise ?? 0.3)))
    },
  }
}
