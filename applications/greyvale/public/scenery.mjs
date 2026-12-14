import * as T from './three.module.min.js'
import { centers, ground, river, gap, clear } from './paths.mjs'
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
function body(scene, a) {
  const root = group(scene),
    torso = group(root, 0, 0.84)
  const hero = a.id === 'commander',
    mira = a.id === 'mira'
  const elf = a.appearance?.elf
  const cloak =
    a.appearance?.cloak ?? (hero ? 0x285379 : mira ? 0x9a4335 : a.side === 'red' ? 0x85353a : 0x287067)
  const hair = elf ? 0xe0d5af : mira ? 0x81321c : 0x392937,
    skin = 0xd99462,
    boot = 0x39262a,
    gold = 0xf5bd59
  const legs = [],
    arms = []
  for (const side of [-1, 1]) {
    const leg = group(root, side * 0.138, 0.81, 0)
    legs.push(leg)
    part(leg, 'pole', boot, 0, -0.34, 0, 0.116, 0.63)
    part(leg, 'taper', 0x65402d, 0, -0.53, 0, 0.14, 0.37)
    part(leg, 'box', boot, 0, -0.725, 0.045, 0.243, 0.15, 0.37)
    const arm = group(torso, side * 0.303, 0.52, 0)
    arms.push(arm)
    part(arm, 'taper', cloak, 0, -0.245, 0, 0.113, 0.48)
    part(arm, 'pole', gold, 0, -0.415, 0, 0.119, 0.046)
    part(arm, 'round', boot, 0, -0.525, 0, 0.094, 0.12)
    part(torso, 'round', hero ? 0xbc863b : cloak, side * 0.282, 0.504, 0, 0.154, 0.103, 0.188)
  }
  part(torso, 'taper', cloak, 0, 0.19, 0, 0.344, 0.86, 0.237)
  part(torso, 'pole', boot, 0, 0.13, 0, 0.32, 0.113, 0.229)
  part(torso, 'box', gold, 0, 0.135, 0.231, 0.128, 0.1, 0.036)
  part(torso, 'round', skin, 0, 0.92, 0, 0.265, 0.32, 0.267)
  for (const x of [-0.094, 0.094]) part(torso, 'round', 0x271c29, x, 0.93, 0.248, 0.021, 0.036, 0.023)
  part(torso, 'round', hair, 0, 1.055, -0.05, 0.293, 0.255, 0.29)
  part(torso, 'round', hair, 0, 0.923, -0.164, 0.286, mira || elf ? 0.45 : 0.211, 0.18)
  part(torso, 'taper', hero ? 0x173557 : cloak, 0, 0.29, -0.19, 0.394, 0.69, 0.223)
  const cape = part(torso, 'taper', cloak, 0, -0.118, -0.277, 0.441, 0.91, 0.16)
  cape.rotation.x = 0.21
  part(torso, 'taper', gold, 0, -0.545, -0.37, 0.437, 0.052, 0.154)
  const scarf = part(torso, 'pole', hero ? 0xf0ad3b : 0xf9dfaa, 0, 0.676, 0, 0.328, 0.132, 0.307)
  scarf.rotation.z = 0.09
  if (hero) {
    part(torso, 'pole', gold, 0, 1.146, -0.03, 0.295, 0.088)
    for (let n = 0; n < 6; n++)
      part(
        torso,
        'cone',
        gold,
        0.268 * Math.sin((n * pi) / 3),
        1.244,
        0.268 * Math.cos((n * pi) / 3) - 0.03,
        0.073,
        0.16,
      )
    part(torso, 'gem', gold, 0, 0.17, -0.428, 0.121, 0.19, 0.037)
    part(torso, 'gem', 0x95fff8, 0, 0.17, -0.464, 0.063, 0.104, 0.018, true)
    part(arms[0], 'pole', boot, 0, 0, 0.13, 0.033, 1.78)
    part(arms[0], 'gem', 0x9bfff2, 0, 0.96, 0.13, 0.122, 0.215, 0.122, true)
    part(arms[0], 'ring', gold, 0, 0.95, 0.13, 0.197, 0.26, 0.197)
  } else if (elf) {
    root.scale.y = 1.09
    for (const sign of [-1, 1]) {
      part(torso, 'cone', skin, sign * 0.314, 0.97, 0, 0.082, 0.29).rotation.z = -sign * 1.04
      part(torso, 'gem', gold, sign * 0.27, 0.86, 0.025, 0.025, 0.09, 0.03)
      for (let i = 0; i < 4; i++)
        part(
          torso,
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
    part(torso, 'gem', 0xb7ffe0, 0, 1.17, 0.26, 0.039, 0.079, 0.03, true)
  } else if (mira) {
    for (let i = 0; i < 5; i++)
      part(torso, 'stone', hair, 0.054 * (i % 2), 0.73 - i * 0.13, -0.376, 0.134 - i * 0.013, 0.136, 0.105)
  } else part(torso, 'taper', cloak, 0, 1.19, -0.026, 0.321, 0.24)
  const book = group(torso, 0.31, 0.06, -0.21)
  book.rotation.z = 0.14
  part(book, 'box', 0x773032, 0, 0, 0, 0.29, 0.36, 0.1)
  part(book, 'box', 0xffda8b, 0, 0, -0.055, 0.23, 0.3, 0.018)
  part(book, 'box', 0x743334, 0, 0, -0.069, 0.214, 0.284, 0.012)
  part(book, 'gem', gold, 0, 0, -0.083, 0.055, 0.086, 0.022)
  return {
    book,
    root,
    pose(time, speed) {
      const swing = Math.sin(time * 10) * speed
      legs[0].rotation.x = swing * 0.57
      legs[1].rotation.x = -swing * 0.57
      arms[0].rotation.x = hero ? -0.17 : -swing * 0.38
      arms[1].rotation.x = swing * 0.38
      torso.position.y = 0.84 + 0.016 * Math.sin(time * 2.7) + 0.043 * Math.abs(swing)
      cape.rotation.x = 0.21 + speed * 0.28 + Math.sin(time * 3) * 0.035
    },
  }
}

export function paint(canvas, initial) {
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
    tiles = []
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
  function flush() {
    for (const { type, light, list } of batches.values()) {
      const mesh = new T.InstancedMesh(shapes[type], light ? glow : matte, list.length)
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
  function strip(points, color) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(points, 3))
    const indices = []
    for (let i = 0; i < points.length / 3 - 2; i += 2) indices.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
    g.setIndex(indices)
    g.computeVertexNormals()
    const m = new T.Mesh(g, new T.MeshStandardMaterial({ color, side: T.DoubleSide, roughness: 0.8 }))
    m.receiveShadow = true
    world.add(m)
  }
  const water = []
  for (let z = 0; z <= 400; z += 2)
    for (const side of [-1, 1]) {
      const x = river(z) + side * 6.3
      water.push(x, ground(x, z) + 0.26, z)
    }
  strip(water, 0x488b99)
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
    tree(x, z, rand() * 8 + 4, rand() < 0.22)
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
  const ripples = group(world)
  for (let i = 0; i < 65; i++) {
    const z = rand() * 400,
      x = river(z) + rand() * 10 - 5
    part(ripples, 'box', 0x9adde2, x, ground(x, z) + 0.38, z, rand() * 1.7 + 0.3, 0.018, 0.12, true)
  }
  const actorMap = new Map(),
    beacons = new Map()
  const rainPts = []
  for (let i = 0; i < 630; i++) {
    const x = rand() * 24 - 12,
      z = rand() * 24 - 12,
      y = rand() * 18
    rainPts.push(x, y, z, x + 0.08, y + 0.44, z)
  }
  const rainGeometry = new T.BufferGeometry()
  rainGeometry.setAttribute('position', new T.Float32BufferAttribute(rainPts, 3))
  const rain = new T.LineSegments(
    rainGeometry,
    new T.LineBasicMaterial({ color: 0xc2ecff, transparent: true, opacity: 0.46 }),
  )
  world.add(rain)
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
  canvas.onpointerdown = (e) => {
    drag = e
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (drag) {
      yaw -= (e.clientX - drag.clientX) * 0.006
      pitch = Math.max(0.14, Math.min(1.31, pitch + (e.clientY - drag.clientY) * 0.005))
      drag = e
    }
  }
  canvas.onpointerup = canvas.onpointercancel = () => (drag = null)
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoom = Math.max(4, Math.min(50, zoom * Math.exp(e.deltaY * 0.001)))
  }
  let last = 0
  function frame(s, t) {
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
    const night = s.t % 4 === 0
    sun.intensity = night ? 0.28 : 2.4
    daylight.intensity = night ? 0.72 : 1.75
    scene.background.set(
      s.player.inside ? 0x231e21 : night ? 0x29354e : s.weather === 'Rain' ? 0xacc5cb : 0xf7dfb3,
    )
    scene.fog.color.copy(scene.background)
    scene.fog.density = s.weather === 'Mist' ? 0.033 : 0.011
    const live = [s.player, ...s.people]
    for (const [id, m] of actorMap) m.root.visible = live.some((a) => a.id === id)
    for (const a of live) {
      const y = ground(a.x, a.z) + (Math.abs(a.x - river(a.z)) < 9 && Math.abs(a.z - 188) < 3 ? 0.43 : 0)
      if (!actorMap.has(a.id)) {
        const m = body(scene, a)
        actorMap.set(a.id, m)
        m.root.position.set(a.x, y, a.z)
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
      r.position.lerp(new T.Vector3(a.x, y, a.z), d > 40 ? 1 : 1 - Math.exp(-dt * 13))
      m.pose(t, Math.min(d * 3, 1))
    }
    const p = actorMap.get('commander').root.position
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
    lamp.intensity = night || s.lights.length === 3 ? 15 : 2
    for (const b of s.objects.filter((o) => o.kind === 'light')) {
      if (!beacons.has(b.id)) {
        const g = group(world, b.x, ground(b.x, b.z), b.z)
        part(g, 'taper', 0x5d6663, 0, 0.44, 0, 0.52, 0.9)
        part(g, 'pole', brass, 0, 0.94, 0, 0.45, 0.16)
        const gem = part(g, 'gem', 0xa0fffb, 0, 1.55, 0, 0.23, 0.44, 0.23, true)
        part(g, 'ring', brass, 0, 1.56, 0, 0.43, 0.59, 0.43)
        beacons.set(b.id, gem)
      }
      const gem = beacons.get(b.id)
      gem.material.color.set(s.lights.includes(b.id) ? 0xffc749 : 0x8dffee)
      gem.rotation.y = t
      gem.position.y = 1.58 + 0.09 * Math.sin(t * 2)
    }
    ripples.position.z = 0.29 * Math.sin(t * 1.5)
    rain.visible = s.weather === 'Rain'
    rain.position.set(p.x, p.y - 2 - ((t * 12) % 6), p.z)
    motes.position.set(p.x, p.y - 2, p.z)
    motes.rotation.y = t * 0.024
    sun.position.copy(p).add(new T.Vector3(-28, 44, 21))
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
    renderer.render(scene, camera)
  }
  return {
    frame,
    heading: () => yaw,
    zoom: () => {
      zoom = zoom < 20 ? 34 : 13
    },
    project(x, z, h = 2.6) {
      const v = new T.Vector3(x, ground(x, z) + h, z).project(camera)
      return { x: (1 + v.x) * 50, y: (1 - v.y) * 50, show: v.z > -1 && v.z < 1 }
    },
  }
}
