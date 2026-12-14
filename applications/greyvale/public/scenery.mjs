import * as T from './three.module.min.js'
import { centers, ground, river, gap, clear, shrines } from './paths.mjs'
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
const matte = new T.MeshStandardMaterial({ roughness: 1, flatShading: true })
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
const household = { blue: 0x3f7bff, red: 0xff4a3a }
const ringShape = new T.RingGeometry(0.46, 0.62, 40).rotateX(-pi / 2)
function body(scene, a) {
  const r = seeded(a.id),
    pick = (list) => list[Math.floor(r() * list.length)]
  const root = group(scene),
    torso = group(root, 0, 0.84),
    head = group(torso)
  const hero = a.id === 'commander',
    mira = a.id === 'mira'
  const elf = a.appearance?.elf,
    soldier = a.side === 'blue' || a.side === 'red'
  const tone = new T.Color(
    a.appearance?.cloak ?? (hero ? 0x285379 : mira ? 0x9a4335 : a.side === 'red' ? 0x85353a : 0x287067),
  )
  if (!hero && !mira) tone.offsetHSL((r() - 0.5) * 0.04, (r() - 0.5) * 0.12, (r() - 0.5) * 0.09)
  const cloak = tone.getHex()
  const hair = elf ? 0xe0d5af : mira ? 0x81321c : hero ? 0x392937 : pick(hairs),
    skin = hero || mira || elf ? 0xd99462 : pick(skins),
    boot = 0x39262a,
    cloth = hero || mira ? boot : pick(trousers),
    gold = 0xf5bd59
  const style =
    hero || mira || elf
      ? 'plain'
      : pick(
          soldier
            ? ['hood', 'cap', 'helm', 'bare', 'hood']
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
    part(arm, 'pole', gold, 0, -0.415, 0, 0.119, 0.046)
    part(arm, 'round', hero || mira ? boot : skin, 0, -0.525, 0, 0.094, 0.12)
    part(torso, 'round', hero ? 0xbc863b : cloak, side * 0.282, 0.504, 0, 0.154, 0.103, 0.188)
  }
  part(torso, 'taper', cloak, 0, 0.19, 0, 0.344, 0.86, 0.237)
  part(torso, 'pole', boot, 0, 0.13, 0, 0.32, 0.113, 0.229)
  part(torso, 'box', gold, 0, 0.135, 0.231, 0.128, 0.1, 0.036)
  part(head, 'round', skin, 0, 0.92, 0, 0.265, 0.32, 0.267)
  for (const x of [-0.094, 0.094]) part(head, 'round', 0x271c29, x, 0.93, 0.248, 0.021, 0.036, 0.023)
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
    const steel = pick([0x8d9497, 0x9b8f7c, 0x6f7b80])
    part(head, 'round', steel, 0, 1.08, -0.02, 0.29, 0.2, 0.29)
    part(head, 'pole', steel, 0, 1.08, -0.02, 0.4, 0.035)
    part(head, 'cone', steel, 0, 1.3, -0.02, 0.045, 0.09)
    top = 1.345
  } else if (style === 'hat') {
    const felt = pick([0xc9a35c, 0x5b4632, 0x7b5a3a, 0x40505a])
    part(head, 'pole', felt, 0, 1.15, -0.02, 0.45, 0.035)
    part(head, 'taper', felt, 0, 1.26, -0.02, 0.21, 0.2)
    part(head, 'pole', pick(scarves), 0, 1.185, -0.02, 0.222, 0.05)
    top = 1.36
  } else if (style === 'kerchief') {
    const cloth = pick([0xb3473a, 0xd9a441, 0x5d8a74, 0xe8dcc0, 0x7f5a86])
    part(head, 'round', cloth, 0, 1.07, -0.06, 0.305, 0.22, 0.3)
    part(head, 'stone', cloth, 0, 1.0, -0.3, 0.07, 0.07)
  } else if (style === 'bun') part(head, 'round', hair, 0, 1.2, -0.17, 0.12, 0.12)
  part(torso, 'taper', hero ? 0x173557 : cloak, 0, 0.29, -0.19, 0.394, 0.69, 0.223)
  const cape = part(torso, 'taper', cloak, 0, -0.118, -0.277, 0.441, 0.91, 0.16)
  cape.rotation.x = 0.21
  part(torso, 'taper', gold, 0, -0.545, -0.37, 0.437, 0.052, 0.154)
  const scarf = part(
    torso,
    'pole',
    hero ? 0xf0ad3b : mira ? 0xf9dfaa : pick(scarves),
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
    part(arms[0], 'gem', 0x9bfff2, 0, 0.96, 0.13, 0.122, 0.215, 0.122, true)
    part(arms[0], 'ring', gold, 0, 0.95, 0.13, 0.197, 0.26, 0.197)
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
  halo.position.y = 0.04
  root.add(halo)
  const phase = r() * 20
  let look = 0,
    nextLook = phase % 5,
    sway = 0
  return {
    book,
    root,
    top: (0.84 + top) * tall,
    claim(side) {
      banner.visible = halo.visible = !!household[side]
      if (!banner.visible) return
      flag.material.color.set(side === 'red' ? 0xb33a33 : 0x2f5fa8)
      halo.material.color.set(household[side])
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
    },
  }
}

// The day follows the hour: Dawn, Noon, Dusk and Night, moving smoothly through each.
// Each row: position in the day (0..4), sky, hemisphere sky, hemisphere ground, hemisphere
// intensity, sun colour, sun intensity, darkness (0 day, 1 night).
const day = [
  [0, 0xedc0a2, 0xf8dcc4, 0x7d6c70, 1.35, 0xffa983, 1.45, 0.35],
  [0.5, 0xf6d4a8, 0xffe9c8, 0xa39478, 1.55, 0xffc68a, 2.05, 0],
  [1, 0xf8dfb0, 0xfff4da, 0xac9f87, 1.76, 0xffdfad, 2.32, 0],
  [2, 0xf8dfb0, 0xfff4da, 0xac9f87, 1.76, 0xffdfad, 2.32, 0],
  [2.55, 0xf0a77f, 0xffc49c, 0x7d6066, 1.3, 0xff9150, 1.8, 0.08],
  [3.0, 0x575a80, 0x9a8fc0, 0x3c3442, 0.9, 0xb48ab6, 0.6, 0.72],
  [3.3, 0x1c2742, 0x6a82b8, 0x2a2834, 0.72, 0x9db4ff, 0.45, 1],
  [3.85, 0x1f2945, 0x6a82b8, 0x2a2834, 0.72, 0x9db4ff, 0.45, 1],
  [4, 0xedc0a2, 0xf8dcc4, 0x7d6c70, 1.35, 0xffa983, 1.45, 0.35],
].map(([at, bg, hi, lo, hemi, sun, power, night]) => ({
  at,
  bg: new T.Color(bg),
  hi: new T.Color(hi),
  lo: new T.Color(lo),
  hemi,
  sun: new T.Color(sun),
  power,
  night,
}))
const rainGrey = new T.Color(0x93a5ad),
  mistGrey = new T.Color(0xd8dad2)
function softDot() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d'),
    r = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  r.addColorStop(0, 'rgba(255,255,255,1)')
  r.addColorStop(0.22, 'rgba(255,255,255,0.6)')
  r.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = r
  g.fillRect(0, 0, 64, 64)
  return new T.CanvasTexture(c)
}
// A thought cloud with three pulsing dots, drawn facing the camera above a person who is thinking.
function cloud(scene, tint) {
  const g = group(scene),
    ink = new T.MeshBasicMaterial({ color: 0x10262f, transparent: true, opacity: 0.9 })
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
    new T.MeshBasicMaterial({ color: tint, transparent: true, opacity: 0.45 }),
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
  const scene = new T.Scene(),
    camera = new T.PerspectiveCamera(47, 1, 0.08, 360)
  const daylight = new T.HemisphereLight(0xfff4da, 0xac9f87, 1.76)
  scene.add(daylight)
  const sun = new T.DirectionalLight(0xffdfad, 2.32)
  sun.castShadow = true
  sun.shadow.mapSize.set(1536, 1536)
  Object.assign(sun.shadow.camera, { left: -33, right: 33, bottom: -33, top: 33, near: 0.5, far: 155 })
  sun.shadow.normalBias = 0.025
  sun.shadow.bias = -0.0002
  scene.add(sun, sun.target)
  scene.background = new T.Color(0xf8dfb0)
  scene.fog = new T.FogExp2(0xf8dfb0, 0.012)
  let seed = 2133
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const pick = (a) => a[Math.floor(rand() * a.length)]
  const world = group(scene),
    interior = group(scene)
  const wheels = [],
    tiles = [],
    windows = []
  const batches = new Map(),
    dummy = new T.Object3D()
  function add(type, color, x, y, z, w, h, d = w, ry = 0, rz = 0, light = false) {
    const key = type + Number(light) + '/' + Math.floor(x / 54) + '/' + Math.floor(z / 54)
    if (!batches.has(key)) batches.set(key, { type, light, list: [] })
    dummy.position.set(x, y, z)
    dummy.scale.set(w, h, d)
    dummy.rotation.set(0, ry, rz)
    dummy.updateMatrix()
    batches.get(key).list.push([dummy.matrix.clone(), new T.Color(color)])
  }
  // Soften only foreground scenery over the commander. Keep trees in the landscape,
  // keep their shadows, and leave the visibility simulation alone.
  const sightline = { value: new T.Vector4() }
  const scenery = [matte.clone(), glow.clone()]
  for (const material of scenery)
    material.onBeforeCompile = (shader) => {
      shader.uniforms.sightline = sightline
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
  function flush() {
    for (const { type, light, list } of batches.values()) {
      const mesh = new T.InstancedMesh(shapes[type], scenery[Number(light)], list.length)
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
  function strip(points, color, roughness = 0.8) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    const indices = []
    for (let i = 0; i < points.length / 3 - 2; i += 2) indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
    g.setIndex(indices)
    g.computeVertexNormals()
    const m = new T.Mesh(
      g,
      new T.MeshStandardMaterial({ color, side: T.DoubleSide, roughness, metalness: 0.08 }),
    )
    m.receiveShadow = true
    world.add(m)
  }
  const water = []
  for (let z = 0; z <= 400; z += 2)
    for (const side of [-1, 1]) {
      const x = river(z) + side * 6.3
      water.push(x, ground(x, z) + 0.26, z)
    }
  strip(water, 0x488b99, 0.32)
  const land = new T.PlaneGeometry(520, 420, 260, 210).rotateX(-pi / 2).translate(250, 0, 200)
  const pos = land.attributes.position,
    colors = []
  const towns = Object.values(centers)
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i),
      z = pos.getZ(i),
      h = ground(x, z)
    pos.setY(i, h - (Math.abs(x - river(z)) < 5 ? 1 : 0))
    const square = towns.some((p) => Math.hypot(p.x - x, p.z - z) < 8)
    const trail = road.some((p) => Math.abs(p.x - x) < 1.9 && Math.abs(p.z - z) < 1.9)
    const c = new T.Color(square ? 0xc1a478 : trail ? 0xcea979 : 0x88a258)
    c.multiplyScalar(0.87 + 0.16 * rand() + 0.085 * Math.sin(x * 0.55) * Math.cos(0.34 * z))
    colors.push(c.r, c.g, c.b)
  }
  land.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  land.computeVertexNormals()
  const earth = new T.Mesh(land, new T.MeshStandardMaterial({ vertexColors: true, flatShading: true }))
  earth.receiveShadow = true
  world.add(earth)
  const oak = 0x674430,
    trim = 0x422f2b,
    cream = 0xe6bf83,
    brass = 0xe4ae4f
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
        )
    } else {
      const green = pick([
        [0x27483f, 0x355d49, 0x568155],
        [0x254942, 0x376451, 0x52886c],
      ])
      for (let k = 0; k < 3; k++)
        add('cone', green[k], x, h + size * (0.43 + 0.195 * k), z, size * (0.244 - k * 0.037), size * 0.55)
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
      add('box', 0xffc257, x + a, h + 1.99, z + 3.22, 0.91, 1.14, 0.085, 0, 0, true)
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
    box(brass, 0, 3.68, 3.22, 1.9, 0.56, 0.14)
  }
  function tower(x, z, r) {
    const h = ground(x, z)
    add('pole', 0xb7a58b, x, h + 4.4, z, r, 11)
    for (let i = 0; i < 10; i++) {
      const a = (i * pi) / 5
      add('box', trim, x + Math.sin(a) * r, h + 7.6, z + Math.cos(a) * r, 0.38, 1.48, 0.14, a)
      add('box', 0xd3c2a8, x + Math.sin(a) * r, h + 10.55, z + Math.cos(a) * r, 0.88, 1.28, 0.68, a)
    }
    for (let i = 0; i < 3; i++) add('pole', 0x80756b, x, h + 3 + i * 3.35, z, r + 0.23, 0.34)
    add('cone', 0x304966, x, h + 13.41, z, r + 1, 6.5)
    add('pole', oak, x, h + 17.36, z, 0.072, 2.8)
    add('box', 0xaf3b27, x + 1, h + 18, z, 2, 1.03, 0.06)
    add('stone', brass, x, h + 16.58, z, 0.25, 0.36)
  }
  for (const c of towns) {
    const { x, z } = c
    if (c.id === 'keep' || c.id === 'red') {
      for (const side of [-1, 1]) tower(x + side * 12, z - 19, 3.1)
      tower(x - 4, z - 27, 4.2)
      tower(x + 4, z - 29, 3.25)
      for (const side of [-1, 1]) {
        const h = ground(x + side * 7, z - 17)
        add('box', 0xb6a48e, x + side * 7, h + 2, z - 17, 9, 7, 1.5)
        for (let i = 0; i < 6; i++)
          add('box', 0xcdbca3, x + side * (3 + i * 1.52), h + 5.97, z - 17, 0.88, 1.12, 1.35)
        add('box', 0x24496a, x + side * 5, h + 4, z - 16.15, 1.55, 3, 0.1)
        add('gem', brass, x + side * 5, h + 4, z - 16, 0.46, 0.88, 0.13)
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
    aura.scale.setScalar(5)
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
    add('cone', 0x65818a, x, h * 0.27, z, 57, h)
    add('cone', 0xe8ecde, x, h * 0.65, z, 15, h * 0.26)
  }
  for (let i = -10; i <= 10; i++) add('box', oak, 255 + i, ground(255 + i, 188) + 0.29, 188, 0.974, 0.34, 6.3)
  flush()
  const sparks = new T.BufferGeometry(),
    pts = []
  for (let i = 0; i < 350; i++) pts.push(rand() * 38 - 19, rand() * 13, rand() * 38 - 19)
  sparks.setAttribute('position', new T.Float32BufferAttribute(pts, 3))
  const motes = new T.Points(
    sparks,
    new T.PointsMaterial({ color: 0xffe595, size: 0.052, transparent: true, opacity: 0.85 }),
  )
  world.add(motes)
  // Glints on the river: thin additive streaks that drift with the current near the commander.
  const glint = seeded('river'),
    flecks = Array.from({ length: 170 }, () => ({
      z: glint() * 140,
      off: glint() * 10.6 - 5.3,
      len: glint() * 1.5 + 0.3,
      ph: glint() * 7,
      speed: 0.5 + glint() * 0.9,
    }))
  const shimmer = new T.InstancedMesh(
    shapes.box,
    new T.MeshBasicMaterial({ transparent: true, blending: T.AdditiveBlending, depthWrite: false }),
    flecks.length,
  )
  shimmer.frustumCulled = false
  shimmer.setColorAt(0, new T.Color())
  world.add(shimmer)
  const surface = (z) => (ground(river(z) - 6.3, z) + ground(river(z) + 6.3, z)) / 2 + 0.29,
    fleckColor = new T.Color()
  const actorMap = new Map(),
    beacons = new Map(),
    clouds = new Map()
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
  // Night: warm haloes on every lit window, a few real lights near the commander and stars.
  const haloGeometry = new T.BufferGeometry().setFromPoints(windows)
  const haloMaterial = new T.PointsMaterial({
    map: dot,
    color: 0xffb257,
    size: 2.6,
    transparent: true,
    opacity: 0,
    blending: T.AdditiveBlending,
    depthWrite: false,
  })
  const haloes = new T.Points(haloGeometry, haloMaterial)
  world.add(haloes)
  const hearths = [0, 1, 2].map(() => {
    const l = new T.PointLight(0xffa850, 0, 11, 1.4)
    scene.add(l)
    return l
  })
  const twinkle = seeded('stars'),
    starPts = []
  for (let i = 0; i < 700; i++) {
    const a = twinkle() * pi * 2,
      e = Math.asin(0.08 + twinkle() * 0.92)
    starPts.push(Math.cos(a) * Math.cos(e) * 300, Math.sin(e) * 300, Math.sin(a) * Math.cos(e) * 300)
  }
  const starGeometry = new T.BufferGeometry()
  starGeometry.setAttribute('position', new T.Float32BufferAttribute(starPts, 3))
  const starMaterial = new T.PointsMaterial({
    color: 0xe4ecff,
    size: 1.7,
    sizeAttenuation: false,
    transparent: true,
    opacity: 0,
    fog: false,
    depthWrite: false,
  })
  const stars = new T.Points(starGeometry, starMaterial)
  stars.frustumCulled = false
  scene.add(stars)
  const lamp = new T.PointLight(0x5effed, 4, 6)
  scene.add(lamp)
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
  const ray = new T.Raycaster()
  canvas.onpointerdown = (e) => {
    if (!e.isPrimary || e.button !== 0) return
    drag = { x: e.clientX, y: e.clientY, moved: false }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (!drag || !e.isPrimary) return
    const dx = e.clientX - drag.x,
      dy = e.clientY - drag.y
    if (!drag.moved && Math.hypot(dx, dy) < 6) return
    yaw -= dx * 0.006
    pitch = Math.max(0.14, Math.min(1.31, pitch + dy * 0.005))
    drag = { x: e.clientX, y: e.clientY, moved: true }
  }
  canvas.onpointerup = (e) => {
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
  canvas.onlostpointercapture = canvas.onpointercancel = (e) => {
    if (e.isPrimary) drag = null
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom = Math.max(4, Math.min(50, zoom * Math.exp(e.deltaY * 0.001)))
  }
  let last = 0,
    clock = null,
    wet = 0,
    misty = 0
  const sky = { bg: new T.Color(), hi: new T.Color(), lo: new T.Color(), sun: new T.Color() },
    tint = new T.Color(),
    sunWay = new T.Vector3(),
    moonWay = new T.Vector3(18, 42, -20),
    lift = new T.Vector3()
  // Blend the day's keyframes at a continuous position, then weather on top.
  function light(at, s) {
    const i = day.findIndex((k, n) => n + 1 < day.length && at >= k.at && at <= day[n + 1].at),
      a = day[Math.max(0, i)],
      b = day[Math.max(0, i) + 1],
      f = (at - a.at) / (b.at - a.at || 1)
    for (const key of ['bg', 'hi', 'lo', 'sun']) sky[key].copy(a[key]).lerp(b[key], f)
    const night = a.night + (b.night - a.night) * f
    tint.copy(rainGrey).multiplyScalar(1 - 0.78 * night)
    sky.bg.lerp(tint, wet * 0.62)
    sky.hi.lerp(tint, wet * 0.4)
    tint.copy(mistGrey).multiplyScalar(1 - 0.75 * night)
    sky.bg.lerp(tint, misty * 0.7)
    daylight.color.copy(sky.hi)
    daylight.groundColor.copy(sky.lo)
    daylight.intensity = (a.hemi + (b.hemi - a.hemi) * f) * (1 - 0.12 * wet)
    sun.color.copy(sky.sun)
    sun.intensity = (a.power + (b.power - a.power) * f) * (1 - 0.55 * wet - 0.4 * misty)
    const u = Math.min(1, Math.max(0, (at - 0.1) / 2.8))
    sunWay.set(Math.cos(u * pi) * 40, 9 + Math.sin(u * pi) * 38, 22).lerp(moonWay, night)
    if (s.player.inside) {
      sky.bg.set(0x231e21)
      daylight.intensity = Math.max(daylight.intensity, 1.3)
      sun.intensity = Math.max(sun.intensity, 1.2)
    }
    scene.background.copy(sky.bg)
    scene.fog.color.copy(sky.bg)
    scene.fog.density = 0.011 + 0.023 * misty + 0.005 * wet + 0.006 * night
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
    for (const wheel of wheels) wheel.rotation.x -= dt * (s.weather === 'Rain' ? 0.78 : 0.38)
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
    const live = [s.player, ...s.people]
    for (const [id, m] of actorMap) m.root.visible = live.some((a) => a.id === id)
    for (const a of live) {
      const y = ground(a.x, a.z) + (Math.abs(a.x - river(a.z)) < 9 && Math.abs(a.z - 188) < 3 ? 0.43 : 0)
      if (!actorMap.has(a.id)) {
        const m = body(scene, a)
        actorMap.set(a.id, m)
        m.root.position.set(a.x, y, a.z)
        m.cloud = cloud(scene, a.id === s.player.id ? 0x9cf4df : 0xffd98a)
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
      m.thinking = a.id === s.player.id ? !!s.thinking : !!a.thinking
      m.pose(t, Math.min(d * 3, 1), dt, cues.talking?.has(a.id) ? 1 : 0, m.thinking)
    }
    const p = actorMap.get('commander').root.position
    showTrail(s, t, p)
    for (const { ring, jewel, aura } of reliquaries) {
      aura.material.opacity = 0.42 + night * 0.33 + Math.sin(t * 2) * 0.08
      ring.rotation.z = t * 0.16
      jewel.rotation.y = t
      jewel.position.y = Math.sin(t * 1.6) * 0.17
    }
    for (const tile of tiles) {
      const b = tile.boundingSphere,
        range = b.center.distanceTo(p) - b.radius
      tile.visible = range < 135
      tile.castShadow = tile.receiveShadow && range < 32
    }
    world.visible = !s.player.inside
    interior.visible = !world.visible
    interior.position.copy(p)
    interior.rotation.y = yaw
    lamp.position.copy(p)
    lamp.position.y += 1.8
    lamp.intensity = s.lights.length === 3 ? 15 : 2 + 13 * night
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
        gem.userData.halo.scale.setScalar(2.4)
        g.add(gem.userData.halo)
        beacons.set(b.id, gem)
      }
      const gem = beacons.get(b.id),
        lit = s.lights.includes(b.id)
      gem.material.color.set(lit ? 0xffc749 : 0x8dffee)
      gem.userData.halo.material.color.set(lit ? 0xffb340 : 0x6fffe8)
      gem.userData.halo.material.opacity = (0.22 + 0.6 * night) * (0.85 + 0.15 * Math.sin(t * 2.3))
      gem.rotation.y = t
      gem.position.y = 1.58 + 0.09 * Math.sin(t * 2)
    }
    // Windows glow at night; the three nearest also cast warm light on the street.
    haloMaterial.opacity = Math.min(1, night * 1.25) * (s.player.inside ? 0 : 0.85)
    const near = windows
      .map((w) => [w.distanceToSquared(p), w])
      .sort((x, y) => x[0] - y[0])
      .slice(0, hearths.length)
    hearths.forEach((l, i) => {
      if (near[i]) l.position.copy(near[i][1]).add(lift.set(0, 0.3, 1.1))
      l.intensity = s.player.inside ? 0 : night * 14
    })
    starMaterial.opacity = Math.max(0, night - 0.25) * 1.2 * (1 - wet) * (1 - misty * 0.85)
    stars.position.copy(p)
    // The river glints, softer at night and in rain.
    const shine = (1 - 0.65 * night) * (1 - 0.5 * wet)
    flecks.forEach((f, i) => {
      const z = p.z - 70 + ((((f.z + t * f.speed) % 140) + 140) % 140),
        k = Math.max(0, Math.sin(t * 1.6 + f.ph))
      dummy.position.set(river(z) + f.off, surface(z), z)
      dummy.scale.set(f.len * (0.35 + 0.65 * k), 0.012, 0.11)
      dummy.rotation.set(0, -Math.atan(0.5 * Math.cos((z - 188) * 0.028)), 0)
      dummy.updateMatrix()
      shimmer.setMatrixAt(i, dummy.matrix)
      shimmer.setColorAt(i, fleckColor.setRGB(0.62, 0.86, 0.9).multiplyScalar(k * k * shine))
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
    motes.material.color.setHex(night > 0.5 ? 0xb8ffe8 : 0xffe595)
    sun.position.copy(p).add(sunWay)
    sun.target.position.copy(p)
    const radius = s.player.inside ? 7 : zoom * (width / height < 0.75 ? 1.26 : 1),
      angle = s.player.inside ? 0.51 : Math.min(1.4, pitch + Math.max(0, zoom - 14) * 0.021)
    const center = p.clone().add(new T.Vector3(0, 1.3, 0))
    camera.position
      .copy(center)
      .add(
        new T.Vector3(
          Math.sin(yaw) * Math.cos(angle) * radius,
          Math.sin(angle) * radius,
          Math.cos(yaw) * Math.cos(angle) * radius,
        ),
      )
    if (!s.player.inside) {
      const eye = camera.position
      for (let i = 1; i <= 16; i++) {
        const f = i / 16,
          x = center.x + (eye.x - center.x) * f,
          z = center.z + (eye.z - center.z) * f
        const roof = clear({ x, z }, initial.structures) ? 0 : 7.8
        eye.y = Math.max(eye.y, center.y + (ground(x, z) + roof + 0.45 - center.y) / f)
      }
      eye.y = Math.min(eye.y, center.y + radius * 2.7)
    }
    camera.lookAt(center)
    const range = camera.position.distanceTo(center)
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
  return {
    frame,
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
