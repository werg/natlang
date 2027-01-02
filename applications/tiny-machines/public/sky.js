// Cloudlift: Skyward Rescue — Lush 3D Sky Archipelago Renderer (Three.js, zero CDN deps).
// Features: gliding Cloud-Whales, spinning windmills, cascading cliff waterfalls, golden thermal updraft rings,
// Cyclone funnels, Relic Crates & Fuel Canisters, biome weather particles (rain/snow/embers),
// slow-mo launch camera glide, and 3D victory confetti!
import * as T from './three.module.min.js'
import {
  ISLANDS,
  ISLAND_COORDS,
  PILOTS,
  cargo,
  normalizeOrders,
  shieldedIsland,
  weatherAt,
  jetStreamAt,
  islandPosOf,
  windVectorAtPoint,
  computeAeroVector,
  computeFuelIntegral,
} from './flight.js'

const PI = Math.PI

const SKY_THEMES = {
  morning: {
    zenith: 0x3898e8,
    mid: 0x86d8ff,
    horizon: 0xffe9c7,
    sun: 0xfff3d4,
    sunIntensity: 2.35,
    hemiSky: 0xdff5ff,
    hemiGround: 0xffd2b8,
  },
  golden: {
    zenith: 0x2b6cb0,
    mid: 0x80b8e8,
    horizon: 0xffc987,
    sun: 0xffd89b,
    sunIntensity: 2.5,
    hemiSky: 0xfff0d4,
    hemiGround: 0xf4a261,
  },
  indigo: {
    zenith: 0x192356,
    mid: 0x3b4d8c,
    horizon: 0x8c8fd4,
    sun: 0xc9d6ff,
    sunIntensity: 2.0,
    hemiSky: 0xaabaff,
    hemiGround: 0x4b4276,
  },
  amber: {
    zenith: 0x3d2c5e,
    mid: 0xb85866,
    horizon: 0xffb86c,
    sun: 0xffcb80,
    sunIntensity: 2.4,
    hemiSky: 0xffd3b6,
    hemiGround: 0x8c4a5e,
  },
  storm: {
    zenith: 0x172a3a,
    mid: 0x365b6d,
    horizon: 0x8ca6b8,
    sun: 0xd2e8f5,
    sunIntensity: 1.85,
    hemiSky: 0x9ec5d8,
    hemiGround: 0x364958,
  },
  crimson: {
    zenith: 0x221436,
    mid: 0x73264d,
    horizon: 0xf26b5e,
    sun: 0xff9f80,
    sunIntensity: 2.25,
    hemiSky: 0xffb3b3,
    hemiGround: 0x52213b,
  },
  volcanic: {
    zenith: 0x1a1118,
    mid: 0x5c231c,
    horizon: 0xf57c38,
    sun: 0xffa04d,
    sunIntensity: 2.45,
    hemiSky: 0xffb184,
    hemiGround: 0x4a1d19,
  },
  blizzard: {
    zenith: 0x1e3a5f,
    mid: 0x6b9ec2,
    horizon: 0xe3f4ff,
    sun: 0xebf8ff,
    sunIntensity: 2.15,
    hemiSky: 0xe6f7ff,
    hemiGround: 0x6a8dad,
  },
}

// [topGrass, treePrimary, treeSecondary, cliffMid, cliffDeep]
// Tuned for crisp sunlit archipelago color contrast across morning, storm, volcanic & blizzard skies.
const BIOMES = [
  [0x74dc43, 0x167855, 0x2ec468, 0x8a5143, 0x4b354b], // 0 Pine Peak
  [0xffca42, 0xe8641c, 0xff9e38, 0x9c5a3c, 0x573a42], // 1 Honey Hill
  [0x8fe053, 0xeb4c7c, 0xff99b8, 0x8f5262, 0x4e324a], // 2 Rose Rock
  [0xe8fcff, 0x2982a3, 0x73d4e8, 0x6286a6, 0x394d66], // 3 Frost Point
  [0x3ce0c8, 0xff624d, 0xffb366, 0x7d6180, 0x433859], // 4 Coral Spire
  [0xf59d47, 0x3f9654, 0xd95b2e, 0xbd5630, 0x612f29], // 5 Amber Mesa
  [0x82df4b, 0x168062, 0x4ec74a, 0x8a4d42, 0x4d374e], // 6 Home Beacon Base
]

const WHITE = 0xfff9e6
const INK = 0x1d2e4e
const RED = 0xff4e33
const GOLD = 0xffbd2e
const CYAN = 0x3cf0ff
const VIOLET = 0x845ef7
const TEAL = 0x0ec4be
const ORANGE = 0xff751a
const EMERALD = 0x2ae89a

const sphereGeo = new T.SphereGeometry(1, 16, 12)
const rockGeo = new T.DodecahedronGeometry(1)
const boxGeo = new T.BoxGeometry()
const coneGeo = new T.ConeGeometry(1, 1, 8)
const torusGeo = new T.TorusGeometry(1, 0.12, 8, 24)
const materialCache = new Map()

function getMat(color, flat = false, extra = null) {
  if (extra) return new T.MeshStandardMaterial({ color, flatShading: flat, ...extra })
  const key = `${color}-${flat}`
  if (!materialCache.has(key)) {
    materialCache.set(key, new T.MeshStandardMaterial({ color, flatShading: flat, roughness: 0.72, metalness: 0.06 }))
  }
  return materialCache.get(key)
}

function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}

function addMesh(g, geo, color, x, y, z, w = 1, h = 1, d = 1, flat = false, extra = null) {
  const m = new T.Mesh(geo, getMat(color, flat, extra))
  m.position.set(x, y, z)
  m.scale.set(w, h, d)
  g.add(m)
  return m
}

const ball = (g, c, x, y, z, w, h = w, d = w, extra = null) => addMesh(g, sphereGeo, c, x, y, z, w, h, d, false, extra)
const rock = (g, c, x, y, z, w, h = w, d = w, extra = null) => addMesh(g, rockGeo, c, x, y, z, w, h, d, true, extra)
const box = (g, c, x, y, z, w, h, d, extra = null) => addMesh(g, boxGeo, c, x, y, z, w, h, d, false, extra)
const drum = (g, c, x, y, z, rt, rb, h, n = 12, extra = null) =>
  addMesh(g, new T.CylinderGeometry(rt, rb, h, n), c, x, y, z, 1, 1, 1, false, extra)

function shade(g, x, z, size) {
  const s = new T.Mesh(
    sphereGeo,
    new T.MeshBasicMaterial({ transparent: true, opacity: 0.18, color: 0x251a36, depthWrite: false }),
  )
  s.position.set(x, 0.03, z)
  s.scale.set(size, 0.02, size * 0.72)
  g.add(s)
  return s
}

function buildSkyDome(scene) {
  const mat = new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new T.Color(SKY_THEMES.morning.zenith) },
      uMid: { value: new T.Color(SKY_THEMES.morning.mid) },
      uHorizon: { value: new T.Color(SKY_THEMES.morning.horizon) },
      uSunDir: { value: new T.Vector3(-0.45, 0.55, -0.7).normalize() },
      uSunColor: { value: new T.Color(SKY_THEMES.morning.sun) },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uMid;
      uniform vec3 uHorizon;
      uniform vec3 uSunDir;
      uniform vec3 uSunColor;
      varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y * 0.5 + 0.5, 0.0, 1.0);
        vec3 col = mix(uHorizon, uMid, smoothstep(0.32, 0.62, h));
        col = mix(col, uZenith, smoothstep(0.58, 0.94, h));
        float sunDot = max(dot(normalize(vDir), uSunDir), 0.0);
        col += uSunColor * pow(sunDot, 18.0) * 0.32;
        col += uSunColor * smoothstep(0.992, 0.998, sunDot) * 0.55;
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  })
  const mesh = new T.Mesh(new T.SphereGeometry(95, 24, 16), mat)
  scene.add(mesh)
  return { mesh, mat }
}

function buildTree(parent, biomeIdx, x, z, size) {
  const t = group(parent, x, 0, z)
  t.scale.setScalar(size)
  shade(t, 0.08, 0, 0.48)
  drum(t, 0x794439, 0, 0.36, 0, 0.1, 0.15, 0.72, 8)
  const [, a, b] = BIOMES[biomeIdx]
  if (biomeIdx === 1 || biomeIdx === 2) {
    rock(t, a, 0, 0.98, 0, 0.58, 0.7, 0.56)
    rock(t, b, -0.2, 1.22, 0.08, 0.48, 0.48, 0.46)
    rock(t, b, 0.31, 0.92, 0.12, 0.35)
  } else if (biomeIdx === 4) {
    rock(t, a, 0, 0.96, 0, 0.62, 0.32, 0.52)
    rock(t, b, 0.25, 1.15, -0.1, 0.4, 0.28, 0.38)
    rock(t, 0x62f2df, -0.26, 0.84, 0.18, 0.28, 0.42, 0.28)
  } else if (biomeIdx === 5) {
    drum(t, a, 0, 0.95, 0, 0.22, 0.28, 0.92, 7)
    drum(t, a, 0.26, 1.05, 0, 0.12, 0.14, 0.42, 6).rotation.z = -0.45
    ball(t, b, 0, 1.45, 0, 0.16)
  } else {
    for (let k = 0; k < 3; k++) {
      const col = biomeIdx === 3 && k === 2 ? WHITE : k === 0 ? a : b
      drum(t, col, 0, 0.76 + k * 0.39, 0, 0.03, 0.58 - k * 0.09, 0.96, 8)
    }
  }
  return t
}

/** Spinning rustic wooden windmill mounted on select islands! */
function buildWindmill(parent, x, z) {
  const wm = group(parent, x, 0.02, z)
  shade(wm, 0, 0, 0.55)
  drum(wm, 0xe8d5b7, 0, 0.62, 0, 0.24, 0.38, 1.24, 8)
  drum(wm, 0xa84a2a, 0, 1.38, 0, 0.05, 0.34, 0.36, 8)
  const hub = group(wm, 0, 1.14, 0.28)
  ball(hub, 0x5c3621, 0, 0, 0, 0.09)
  for (let k = 0; k < 4; k++) {
    const arm = group(hub)
    arm.rotation.z = (PI / 2) * k
    box(arm, 0x6b3e26, 0, 0.42, 0.02, 0.05, 0.82, 0.04)
    box(arm, WHITE, 0.12, 0.46, 0.03, 0.2, 0.64, 0.025)
  }
  return { root: wm, hub }
}

/** Cascading cliff waterfall with animated tumbling foam droplets! */
function buildWaterfall(parent, x, z, rotY = 0) {
  const wf = group(parent, x, -0.05, z)
  wf.rotation.y = rotY
  // Spring pool lip
  ball(wf, 0x5ee7ff, 0, 0.04, -0.15, 0.42, 0.08, 0.32, { emissive: 0x22b8cf, emissiveIntensity: 0.25 })
  // Translucent cascading water sheet
  const sheet = new T.Mesh(
    new T.BoxGeometry(0.46, 3.2, 0.12),
    new T.MeshStandardMaterial({
      color: 0x6ef0ff,
      emissive: 0x22b8cf,
      emissiveIntensity: 0.25,
      transparent: true,
      opacity: 0.72,
      roughness: 0.18,
    }),
  )
  sheet.position.set(0, -1.55, 0.12)
  wf.add(sheet)

  // Animated white foam drops plunging off the cliff
  const drops = []
  for (let k = 0; k < 7; k++) {
    const d = new T.Mesh(
      sphereGeo,
      new T.MeshBasicMaterial({ color: 0xeaffff, transparent: true, opacity: 0.82 }),
    )
    d.scale.set(0.11 + (k % 2) * 0.05, 0.16, 0.11)
    d.position.set(((k % 3) - 1) * 0.14, -k * 0.45, 0.2 + (k % 2) * 0.06)
    wf.add(d)
    drops.push(d)
  }
  return { root: wf, drops }
}

/** Graceful animated gliding Cloud-Whale drifting beneath the archipelago! */
function buildCloudWhale(scene, seedIdx) {
  const whale = group(scene)
  const scale = 1.05 + (seedIdx % 2) * 0.35
  whale.scale.setScalar(scale)

  const bodyCol = seedIdx % 2 === 0 ? 0xd9f3ff : 0xe9e4ff
  const bellyCol = 0xfffdf5
  const glowCol = seedIdx % 2 === 0 ? CYAN : 0xffd166

  // Sculpted streamlined torso & belly
  ball(whale, bodyCol, 0, 0, 0.35, 0.95, 0.72, 1.85)
  ball(whale, bellyCol, 0, -0.26, 0.35, 0.76, 0.44, 1.52)
  // Glowing dorsal & flank bioluminescent spots
  for (const k of [-1, 1]) {
    ball(whale, glowCol, k * 0.76, 0.06, 0.65, 0.12, 0.08, 0.26, { emissive: glowCol, emissiveIntensity: 0.95 })
    ball(whale, glowCol, k * 0.66, 0.04, -0.2, 0.1, 0.07, 0.22, { emissive: glowCol, emissiveIntensity: 0.85 })
    ball(whale, INK, k * 0.68, 0.02, 1.48, 0.09, 0.09, 0.09)
  }

  // Sweeping pectoral sky-wings (animated flap!)
  const leftFin = group(whale, -0.78, -0.1, 0.45)
  ball(leftFin, bodyCol, -0.92, 0, -0.15, 1.15, 0.12, 0.56)
  const rightFin = group(whale, 0.78, -0.1, 0.45)
  ball(rightFin, bodyCol, 0.92, 0, -0.15, 1.15, 0.12, 0.56)

  // Articulated tail stalk + broad fluke
  const tail = group(whale, 0, 0.04, -1.25)
  ball(tail, bodyCol, 0, 0, -0.55, 0.52, 0.42, 0.95)
  ball(tail, bodyCol, 0, 0.04, -1.28, 1.38, 0.12, 0.55)
  ball(tail, glowCol, 0, 0.08, -1.3, 0.95, 0.06, 0.22, { emissive: glowCol, emissiveIntensity: 0.75 })

  // Vapor trail puffs drifting behind
  const vapors = []
  for (let k = 0; k < 4; k++) {
    const v = new T.Mesh(
      sphereGeo,
      new T.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.32, depthWrite: false }),
    )
    v.position.set((k % 2 ? 0.3 : -0.3), 0.1, -2.1 - k * 0.85)
    v.scale.setScalar(0.32 - k * 0.05)
    whale.add(v)
    vapors.push(v)
  }

  return {
    g: whale,
    leftFin,
    rightFin,
    tail,
    vapors,
    phase: seedIdx * 2.15,
    radiusX: 16 + seedIdx * 5.2,
    radiusZ: 12 + seedIdx * 4.1,
    altitude: -4.4 - seedIdx * 1.45,
    speed: 0.11 + seedIdx * 0.025,
  }
}

/** Fragile Relic Crate & Emergency Fuel Canister 3D island props */
function buildIslandProps(body) {
  // Golden-banded Fragile Relic Crate
  const relic = group(body, -1.08, 0.22, 0.78)
  box(relic, 0x9c5a2b, 0, 0.16, 0, 0.42, 0.34, 0.36)
  box(relic, GOLD, 0, 0.16, 0, 0.45, 0.08, 0.39, { emissive: GOLD, emissiveIntensity: 0.55 })
  box(relic, GOLD, 0, 0.16, 0, 0.08, 0.37, 0.39, { emissive: GOLD, emissiveIntensity: 0.55 })
  const relicGlow = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.72, depthWrite: false }),
  )
  relicGlow.rotation.x = PI / 2
  relicGlow.position.y = 0.02
  relicGlow.scale.setScalar(0.42)
  relic.add(relicGlow)
  relic.visible = false

  // Emergency Fuel Canister Drop (glowing emerald/amber cell)
  const fuelDrop = group(body, 1.05, 0.18, 0.88)
  drum(fuelDrop, EMERALD, 0, 0.22, 0, 0.16, 0.16, 0.42, 10, { emissive: EMERALD, emissiveIntensity: 0.45 })
  drum(fuelDrop, GOLD, 0, 0.45, 0, 0.1, 0.12, 0.08, 8)
  const fuelHalo = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({ color: EMERALD, transparent: true, opacity: 0.7, depthWrite: false }),
  )
  fuelHalo.rotation.x = PI / 2
  fuelHalo.position.y = 0.04
  fuelHalo.scale.setScalar(0.36)
  fuelDrop.add(fuelHalo)
  fuelDrop.visible = false

  return { relic, relicGlow, fuelDrop, fuelHalo }
}

function buildIsland(scene, i) {
  const root = group(scene)
  const [grass, , accent, cliffMid, cliffDeep] = BIOMES[i]
  const isBase = i === 6
  const scale = isBase ? 1.12 : 0.94

  const body = group(root)
  body.scale.setScalar(scale)

  // Floating island earth & cliff cone
  drum(body, cliffMid, 0, -0.55, 0, 2.38, 1.78, 0.82, 12)
  drum(body, cliffDeep, 0, -1.18, 0, 1.92, 0.82, 0.92, 10)
  drum(body, grass, 0, -0.12, 0, 2.32, 2.42, 0.3, 14)

  // Rim crags & flowers
  for (let k = 0; k < 10; k++) {
    const a = (PI * 2 * k) / 10
    const x = Math.cos(a)
    const z = Math.sin(a)
    const len = 0.52 + 0.55 * (0.5 + 0.5 * Math.sin(11 * k + 3 * i))
    rock(body, k % 2 ? cliffMid : cliffDeep, x * 1.58, -1.04, z * 1.58, 0.55, len * 0.85, 0.54)
    rock(body, i === 3 ? 0xa9ebf5 : i === 5 ? 0xd97d48 : 0x62b040, x * 2.02, -0.22, z * 2.02, 0.36, 0.25, 0.36)
    if (k % 3 === 0) rock(body, cliffDeep, x * 2.1, -1.2 - len * 0.7, z * 2.1, 0.14)
    if (!isBase && k % 2 === 0) {
      const stalk = group(body, x * 1.92, 0.02, z * 1.92)
      box(stalk, 0x52a842, 0, 0.1, 0, 0.05, 0.2, 0.05)
      ball(stalk, k % 4 === 0 ? RED : GOLD, 0, 0.22, 0, 0.11)
    }
  }

  // Biome landmarks
  if (i === 3) {
    for (const [cx, cz, ch] of [[-1.1, 1.1, 0.95], [1.25, 0.9, 0.72]]) {
      const crystal = drum(body, 0xb8f8ff, cx, ch * 0.45, cz, 0.04, 0.26, ch, 6, {
        emissive: 0x3bc9db,
        emissiveIntensity: 0.28,
        roughness: 0.2,
      })
      crystal.rotation.z = cx < 0 ? 0.18 : -0.15
    }
  } else if (i === 4) {
    rock(body, 0xff7b6b, 1.25, 0.22, 1.0, 0.42, 0.52, 0.35)
    rock(body, 0x45e5d5, -1.2, 0.2, 1.05, 0.38, 0.46, 0.32)
  } else if (i === 5) {
    drum(body, 0xd46a42, -1.15, 0.26, -0.7, 0.68, 0.85, 0.52, 7)
  }

  const trees = [
    buildTree(body, i, -1.35, -0.58, 1.08),
    buildTree(body, i, 1.32, -0.62, 0.88),
    buildTree(body, i, -1.72, 0.25, 0.62),
  ]

  // Spinning wooden windmills on Pine Peak (0), Honey Hill (1), and Amber Mesa (5)
  let windmill = null
  if (i === 0 || i === 1 || i === 5) {
    windmill = buildWindmill(body, 0.85, -1.08)
  }

  // Cascading cliff waterfalls on Pine Peak (0), Rose Rock (2), Coral Spire (4), and Home Base (6)
  let waterfall = null
  if (i === 0) waterfall = buildWaterfall(body, 1.52, 1.55, 0.7)
  else if (i === 2) waterfall = buildWaterfall(body, -1.45, 1.55, -0.72)
  else if (i === 4) waterfall = buildWaterfall(body, -1.55, 1.48, -0.82)
  else if (i === 6) waterfall = buildWaterfall(body, -1.75, 1.25, -0.95)

  let searchlight = null
  let windsock = null
  let props = null

  if (isBase) {
    shade(body, 0, -0.45, 1.15)
    for (let j = 0; j < 4; j++) {
      drum(body, j % 2 ? RED : WHITE, 0, 0.26 + 0.52 * j, -0.48, 0.72 - 0.08 * (j + 1), 0.72 - 0.08 * j, 0.52, 14)
    }
    drum(body, INK, 0, 2.16, -0.48, 0.7, 0.62, 0.16, 14)
    drum(body, GOLD, 0, 2.52, -0.48, 0.44, 0.44, 0.58, 14, { emissive: 0xffb703, emissiveIntensity: 0.75 })
    drum(body, RED, 0, 2.98, -0.48, 0.09, 0.74, 0.44, 14)
    ball(body, GOLD, 0, 3.26, -0.48, 0.14, 0.14, 0.14, { emissive: 0xffd166, emissiveIntensity: 0.6 })

    searchlight = group(body, 0, 2.52, -0.48)
    const beamMat = new T.MeshBasicMaterial({
      color: 0xffe89e,
      transparent: true,
      opacity: 0.18,
      depthWrite: false,
      side: T.DoubleSide,
      blending: T.AdditiveBlending,
    })
    for (const dir of [-1, 1]) {
      const cone = new T.Mesh(new T.ConeGeometry(1.5, 9.5, 16, 1, true), beamMat)
      cone.rotation.z = (dir * PI) / 2
      cone.position.x = dir * 4.9
      searchlight.add(cone)
    }

    box(body, INK, 1.0, 0.9, -0.35, 0.05, 1.8, 0.05)
    windsock = group(body, 1.0, 1.72, -0.35)
    for (let j = 0; j < 4; j++) {
      const seg = drum(windsock, j % 2 ? WHITE : RED, 0.14 + j * 0.18, 0, 0, 0.16 - 0.024 * j, 0.14 - 0.024 * j, 0.18, 10)
      seg.rotation.z = PI / 2
    }

    const padOffsets = [
      [-1.15, 0.95, ORANGE],
      [0, 1.32, TEAL],
      [1.15, 0.95, VIOLET],
    ]
    for (const [px, pz, col] of padOffsets) {
      const ring = new T.Mesh(
        torusGeo,
        new T.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.75 }),
      )
      ring.rotation.x = PI / 2
      ring.position.set(px, 0.06, pz)
      ring.scale.setScalar(0.38)
      body.add(ring)
    }
  } else {
    for (let j = -3; j <= 3; j++) {
      box(body, j % 2 ? 0xe6a158 : 0xf9be72, j * 0.34, 0.055, 0.42, 0.32, 0.1, 1.18)
    }
    rock(body, accent, 1.35, 0.16, 0.72, 0.32, 0.3, 0.32)
    props = buildIslandProps(body)
  }

  return { root, body, trees, windmill, waterfall, searchlight, windsock, props }
}

function buildPuff(parent) {
  const p = group(parent)
  shade(p, 0, 0, 0.42)
  ball(p, WHITE, 0, 0.4, 0, 0.45, 0.43, 0.43)
  for (const k of [-1, 1]) {
    ball(p, WHITE, 0.35 * k, 0.37, 0.02, 0.16, 0.21, 0.2)
    ball(p, INK, 0.14 * k, 0.46, 0.4, 0.052, 0.08, 0.04)
    ball(p, 0xff8976, 0.23 * k, 0.35, 0.36, 0.066, 0.042, 0.042)
    ball(p, GOLD, 0.16 * k, 0.09, 0.15, 0.11, 0.07, 0.12)
  }
  ball(p, GOLD, 0, 0.37, 0.44, 0.075, 0.055, 0.05)
  ball(p, WHITE, -0.04, 0.8, 0, 0.11, 0.16, 0.1).rotation.z = 0.6

  const vipCrown = group(p, 0, 0.98, 0)
  const halo = new T.Mesh(
    torusGeo,
    new T.MeshStandardMaterial({ color: GOLD, emissive: GOLD, emissiveIntensity: 0.75, roughness: 0.2 }),
  )
  halo.rotation.x = PI / 2
  halo.scale.setScalar(0.36)
  vipCrown.add(halo)
  box(vipCrown, RED, 0, -0.58, 0.48, 0.22, 0.07, 0.06, { emissive: RED, emissiveIntensity: 0.35 })
  box(vipCrown, RED, 0, -0.58, 0.48, 0.07, 0.22, 0.06, { emissive: RED, emissiveIntensity: 0.35 })
  vipCrown.visible = false

  return { g: p, vipCrown }
}

function buildAircraft(scene, p) {
  const g = group(scene)
  const rotors = []
  const blurDiscMat = new T.MeshBasicMaterial({
    color: p === 2 ? CYAN : WHITE,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
    side: T.DoubleSide,
  })
  const addBlurDisc = (r, radius) => {
    const disc = new T.Mesh(new T.RingGeometry(radius * 0.28, radius, 18), blurDiscMat)
    disc.rotation.x = -PI / 2
    disc.position.y = 0.01
    r.add(disc)
  }

  if (p === 0) {
    ball(g, ORANGE, 0, 0, 0, 0.56, 0.46, 0.56)
    ball(g, INK, 0, 0.02, 0.22, 0.48, 0.34, 0.38)
    for (const k of [-1, 1]) {
      ball(g, 0xc4ffff, k * 0.16, 0.05, 0.55, 0.055, 0.105, 0.04, { emissive: 0x7ff6ff, emissiveIntensity: 0.55 })
      box(g, INK, k * 0.26, -0.44, 0, 0.08, 0.16, 0.32)
    }
    box(g, GOLD, 0, 0.06, -0.56, 0.1, 0.26, 0.34)
    drum(g, GOLD, 0.46, -0.1, 0.05, 0.08, 0.08, 0.34, 8, { emissive: ORANGE, emissiveIntensity: 0.4 }).rotation.x = PI / 2
    drum(g, INK, 0, 0.52, 0, 0.065, 0.065, 0.24, 8)
    const r = group(g, 0, 0.65, 0)
    box(r, INK, 0, 0, 0, 1.55, 0.04, 0.13)
    ball(r, GOLD, 0, 0.04, 0, 0.12)
    addBlurDisc(r, 0.78)
    rotors.push(r)
  } else if (p === 1) {
    ball(g, TEAL, 0, 0, 0, 0.82, 0.6, 0.64)
    ball(g, INK, 0, 0.02, 0.28, 0.66, 0.4, 0.46)
    for (const k of [-1, 1]) {
      ball(g, 0xb6ffff, k * 0.22, 0.05, 0.69, 0.068, 0.125, 0.04, { emissive: 0x7ff6ff, emissiveIntensity: 0.55 })
      box(g, GOLD, k * 0.78, 0.22, 0, 0.52, 0.12, 0.18)
      drum(g, INK, k * 0.96, 0.38, 0, 0.07, 0.07, 0.28, 8)
      const r = group(g, k * 0.96, 0.54, 0)
      box(r, INK, 0, 0, 0, 1.22, 0.04, 0.12)
      box(r, INK, 0, 0, 0, 0.12, 0.04, 1.22)
      ball(r, GOLD, 0, 0.04, 0, 0.11)
      addBlurDisc(r, 0.62)
      rotors.push(r)
      box(g, INK, k * 0.42, -0.56, 0, 0.12, 0.18, 0.52)
    }
  } else {
    drum(g, VIOLET, 0, 0, 0, 0.68, 0.58, 0.42, 6)
    ball(g, INK, 0, 0.06, 0.26, 0.46, 0.28, 0.38)
    for (const k of [-1, 1]) {
      ball(g, CYAN, k * 0.15, 0.08, 0.6, 0.06, 0.09, 0.04, { emissive: CYAN, emissiveIntensity: 0.85 })
    }
    ball(g, CYAN, 0, -0.26, 0, 0.3, 0.18, 0.3, { emissive: CYAN, emissiveIntensity: 0.95 })
    for (const [qx, qz] of [[-0.68, -0.52], [0.68, -0.52], [-0.68, 0.52], [0.68, 0.52]]) {
      box(g, 0x4c2f96, qx * 0.55, 0.12, qz * 0.55, 0.5, 0.07, 0.09)
      const r = group(g, qx, 0.22, qz)
      box(r, INK, 0, 0, 0, 0.68, 0.035, 0.08)
      ball(r, CYAN, 0, 0.03, 0, 0.08, 0.08, 0.08, { emissive: CYAN, emissiveIntensity: 0.6 })
      addBlurDisc(r, 0.35)
      rotors.push(r)
    }
  }

  const wash = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({
      color: p === 2 ? CYAN : WHITE,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
    }),
  )
  wash.rotation.x = PI / 2
  wash.position.y = -0.82
  wash.scale.setScalar(0.7)
  g.add(wash)

  return { g, rotors, wash }
}

function buildWeatherFX(islandRoot) {
  // Storm vortex cloud + lightning + rain
  const storm = group(islandRoot, 0, 2.75, -0.3)
  const cloudRing = group(storm)
  const stormColors = [0x3b385c, 0x4e4976, 0x2c2947, 0x5c558a]
  for (let k = 0; k < 6; k++) {
    const a = (PI * 2 * k) / 6
    ball(cloudRing, stormColors[k % stormColors.length], Math.cos(a) * 0.92, (k % 2) * 0.22, Math.sin(a) * 0.72, 0.68, 0.42, 0.58)
  }
  ball(cloudRing, 0x363252, 0, 0.34, 0, 0.95, 0.48, 0.75)

  const bolt = group(storm, 0, -0.65, 0.25)
  const boltMat = { emissive: 0xffe066, emissiveIntensity: 1.2 }
  box(bolt, 0xfff3a3, -0.1, -0.15, 0, 0.14, 0.78, 0.1, boltMat).rotation.z = -0.38
  box(bolt, 0xfff3a3, 0.12, -0.52, 0, 0.45, 0.13, 0.1, boltMat)
  box(bolt, 0xfff3a3, 0.22, -0.95, 0, 0.13, 0.85, 0.1, boltMat).rotation.z = -0.42
  box(bolt, CYAN, -0.35, -0.7, 0.1, 0.08, 0.62, 0.08, { emissive: CYAN, emissiveIntensity: 1.1 }).rotation.z = 0.28

  const rain = group(storm, 0, -1.25, 0)
  for (let k = 0; k < 10; k++) {
    const drop = new T.Mesh(
      boxGeo,
      new T.MeshBasicMaterial({ color: 0xa8d8ff, transparent: true, opacity: 0.65 }),
    )
    drop.position.set(((k % 5) - 2) * 0.62, ((k * 0.37) % 1.8) - 0.9, (Math.floor(k / 5) - 0.5) * 0.9)
    drop.scale.set(0.035, 0.48, 0.035)
    drop.rotation.z = -0.18
    rain.add(drop)
  }

  // Towering Cyclone Cell Funnel Vortex
  const cyclone = group(islandRoot, 0, 0.35, 0)
  for (let k = 0; k < 5; k++) {
    const ring = new T.Mesh(
      torusGeo,
      new T.MeshBasicMaterial({
        color: k % 2 ? 0xff4d6d : 0xa855f7,
        transparent: true,
        opacity: 0.68 - k * 0.08,
        depthWrite: false,
      }),
    )
    ring.rotation.x = PI / 2
    ring.position.y = k * 0.58
    ring.scale.setScalar(1.05 + k * 0.36)
    cyclone.add(ring)
  }
  cyclone.visible = false

  // Heavy wind gust ribbons
  const gust = group(islandRoot, 0, 1.45, 0.65)
  for (let k = 0; k < 5; k++) {
    const ribbon = new T.Mesh(
      boxGeo,
      new T.MeshBasicMaterial({ color: WHITE, transparent: true, opacity: 0.78 }),
    )
    ribbon.position.set(0, k * 0.22, k % 2 ? 0.35 : -0.25)
    ribbon.scale.set(k % 2 ? 0.75 : 1.25, 0.055, 0.055)
    gust.add(ribbon)
  }

  // Tailwind emerald slipstream rings
  const tailwind = group(islandRoot, 0, 0.95, 0)
  for (let k = 0; k < 3; k++) {
    const ring = new T.Mesh(
      torusGeo,
      new T.MeshBasicMaterial({ color: 0x38f2af, transparent: true, opacity: 0.55, depthWrite: false }),
    )
    ring.rotation.x = PI / 2
    ring.position.y = k * 0.42
    ring.scale.setScalar(2.35 - k * 0.22)
    tailwind.add(ring)
  }

  // Golden Thermal Updraft Rings (rising warm golden spirals!)
  const thermal = group(islandRoot, 0, 0.2, 0)
  for (let k = 0; k < 4; k++) {
    const ring = new T.Mesh(
      torusGeo,
      new T.MeshBasicMaterial({
        color: k % 2 ? 0xffd43b : 0xffa94d,
        transparent: true,
        opacity: 0.78,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    ring.rotation.x = PI / 2
    ring.position.y = k * 0.62
    ring.scale.setScalar(1.65 + k * 0.24)
    thermal.add(ring)
  }
  thermal.visible = false

  // Translucent glowing cyan Aegis Weather Dome
  const dome = group(islandRoot, 0, 0.1, 0)
  const domeShell = new T.Mesh(
    new T.SphereGeometry(2.65, 22, 14, 0, PI * 2, 0, PI * 0.58),
    new T.MeshBasicMaterial({
      color: CYAN,
      transparent: true,
      opacity: 0.22,
      side: T.DoubleSide,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  const domeWire = new T.Mesh(
    new T.IcosahedronGeometry(2.68, 1),
    new T.MeshBasicMaterial({
      color: 0x8ef9ff,
      wireframe: true,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    }),
  )
  const domeBase = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({ color: CYAN, transparent: true, opacity: 0.78 }),
  )
  domeBase.rotation.x = PI / 2
  domeBase.scale.setScalar(2.52)
  dome.add(domeShell, domeWire, domeBase)
  dome.visible = false

  // Rescue Flare orb + starburst ring
  const flare = group(islandRoot, 0, 3.2, 0)
  ball(flare, 0xffd166, 0, 0, 0, 0.34, 0.34, 0.34, { emissive: 0xff7b00, emissiveIntensity: 1.4 })
  const flareRing = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({ color: 0xffa94d, transparent: true, opacity: 0.75, depthWrite: false }),
  )
  flareRing.rotation.x = PI / 2
  flare.add(flareRing)
  flare.visible = false

  // Volcanic Ash-Cloud Visibility Mask (billowing charcoal plume + glowing embers)
  const ashCloud = group(islandRoot, 0, 1.55, 0)
  for (let k = 0; k < 6; k++) {
    const a = (PI * 2 * k) / 6
    const puff = new T.Mesh(
      sphereGeo,
      new T.MeshStandardMaterial({
        color: k % 2 ? 0x2f2933 : 0x453b47,
        transparent: true,
        opacity: 0.72,
        roughness: 0.95,
      }),
    )
    puff.position.set(Math.cos(a) * 1.18, (k % 2) * 0.35, Math.sin(a) * 1.05)
    puff.scale.set(0.95, 0.58, 0.88)
    ashCloud.add(puff)
  }
  for (let k = 0; k < 4; k++) {
    ball(ashCloud, 0xff6b2b, (k - 1.5) * 0.45, 0.35 + (k % 2) * 0.3, ((k % 2) - 0.5) * 0.6, 0.09, 0.09, 0.09, {
      emissive: 0xff5400,
      emissiveIntensity: 1.2,
    })
  }
  ashCloud.visible = false

  // Mayday Distress Drift pulsing beacon ring
  const driftWake = group(islandRoot, 0, 0.14, 0)
  const driftRing = new T.Mesh(
    torusGeo,
    new T.MeshBasicMaterial({
      color: 0xff9f1c,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      blending: T.AdditiveBlending,
    }),
  )
  driftRing.rotation.x = PI / 2
  driftRing.scale.setScalar(2.45)
  driftWake.add(driftRing)
  driftWake.visible = false

  return {
    storm,
    cloudRing,
    bolt,
    rain,
    cyclone,
    gust,
    tailwind,
    thermal,
    dome,
    domeShell,
    domeWire,
    flare,
    flareRing,
    ashCloud,
    driftWake,
    driftRing,
  }
}

export function createSky(canvas, onPick) {
  const scene = new T.Scene()
  const camera = new T.PerspectiveCamera(34, 1, 0.5, 220)
  const renderer = new T.WebGLRenderer({ canvas, alpha: false, antialias: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  renderer.toneMapping = T.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.12

  const skyDome = buildSkyDome(scene)

  const sunlight = new T.DirectionalLight(0xffedc8, 2.48)
  sunlight.position.set(-12, 22, 14)
  const hemi = new T.HemisphereLight(0xdff5ff, 0xffd2b8, 1.48)
  const rim = new T.DirectionalLight(0xbdefff, 1.25)
  rim.position.set(10, 8, -15)
  const stormFlashLight = new T.PointLight(0xd8f4ff, 0, 68, 1.4)
  stormFlashLight.position.set(0, 12, 0)
  scene.add(sunlight, hemi, rim, stormFlashLight)

  const stormStrike = { flash: 0, kick: 0, nextAutoAt: 0 }
  function triggerStormStrike(islandIdx = null, intensity = 1) {
    const idx =
      Number.isInteger(islandIdx) && islandIdx >= 0 && islandIdx < islandCoords.length
        ? islandIdx
        : null
    if (idx !== null) {
      stormFlashLight.position.set(islandCoords[idx].x, islandCoords[idx].y + 6.5, islandCoords[idx].z)
    } else {
      stormFlashLight.position.set(0, 12, 0)
    }
    stormStrike.flash = Math.min(1.35, Math.max(stormStrike.flash, 1.0 * intensity))
    stormStrike.kick = Math.min(1.2, Math.max(stormStrike.kick, 0.72 * intensity))
  }

  let cameraPreset = 'overview' // 'overview' | 'follow'
  const camState = {
    yaw: 0,
    pitch: 0.62,
    dist: 35,
    targetYaw: 0,
    targetPitch: 0.62,
    targetDist: 35,
    lookCur: new T.Vector3(0, 0.2, -0.4),
    lookGoal: new T.Vector3(0, 0.2, -0.4),
  }

  // Reusable scratch math objects so the 60fps render loop allocates zero temporary Vectors/Quaternions!
  const _v1 = new T.Vector3()
  const _v2 = new T.Vector3()
  const _v3 = new T.Vector3()
  const _v4 = new T.Vector3()
  const _v5 = new T.Vector3()
  const _upAxis = new T.Vector3(0, 1, 0)
  const _q1 = new T.Quaternion()
  const _destCache = [new T.Vector3(), new T.Vector3(), new T.Vector3()]

  // 7 floating islands (positions shared verbatim with flight.js ISLAND_COORDS)
  const islands = BIOMES.map((_, i) => buildIsland(scene, i))
  const islandCoords = ISLAND_COORDS.map((c) => new T.Vector3(c.x, c.y, c.z))
  islands.forEach((isl, i) => isl.root.position.copy(islandCoords[i]))

  // Gliding Cloud-Whales beneath the archipelago!
  const whales = [0, 1, 2].map((idx) => buildCloudWhale(scene, idx))

  // Volumetric drifting cloud deck beneath archipelago
  const cloudDeck = Array.from({ length: 16 }, (_, j) => {
    const g = group(scene, ((j * 9.3) % 52) - 26, -6.5 - (j % 3) * 2.2, -22 + (j % 7) * 6.8)
    g.scale.setScalar(0.68 + (j % 4) * 0.2)
    for (let k = -2; k <= 2; k++) {
      ball(g, 0xf7ffff, k * 0.92, -Math.abs(k) * 0.32, (k % 2) * 0.25, 1.25, 1.1 - 0.18 * Math.abs(k), 1.15)
    }
    return { g, speed: 0.22 + (j % 4) * 0.08, offset: j * 7.1 }
  })

  // Biome-specific ambient weather particle system (rain / snow flurries / glowing volcanic embers / clear motes)
  const weatherCount = 110
  const weatherPos = new Float32Array(weatherCount * 3)
  for (let i = 0; i < weatherCount; i++) {
    weatherPos[i * 3] = (Math.random() - 0.5) * 38
    weatherPos[i * 3 + 1] = Math.random() * 16 - 4
    weatherPos[i * 3 + 2] = (Math.random() - 0.5) * 32
  }
  const weatherGeo = new T.BufferGeometry()
  weatherGeo.setAttribute('position', new T.BufferAttribute(weatherPos, 3))
  const weatherMat = new T.PointsMaterial({
    color: 0xfff8d6,
    size: 0.28,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  })
  const weatherParticles = new T.Points(weatherGeo, weatherMat)
  scene.add(weatherParticles)

  // Rescue burst + 3D Victory Confetti pool (strictly bounded & disposed on mission switch!)
  const MAX_BURST_PARTICLES = 160
  const burstParticles = []
  const confettiColors = [0xffd43b, 0xff6b6b, 0x38d9a9, 0x4dabf7, 0x9775fa, 0xffa94d]

  function clearBursts() {
    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const bp = burstParticles[i]
      scene.remove(bp.mesh)
      bp.mesh.material.dispose()
    }
    burstParticles.length = 0
  }

  function evictOldestBurstIfFull() {
    while (burstParticles.length >= MAX_BURST_PARTICLES) {
      const old = burstParticles.shift()
      if (old) {
        scene.remove(old.mesh)
        old.mesh.material.dispose()
      }
    }
  }

  function spawnBurst(pos, color = GOLD, count = 14) {
    for (let i = 0; i < count; i++) {
      evictOldestBurstIfFull()
      const m = new T.Mesh(
        sphereGeo,
        new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.95 }),
      )
      m.position.copy(pos)
      m.scale.setScalar(0.16)
      const angle = (PI * 2 * i) / count + Math.random() * 0.3
      const speed = 1.6 + Math.random() * 2.4
      scene.add(m)
      burstParticles.push({
        mesh: m,
        vel: new T.Vector3(Math.cos(angle) * speed, 1.8 + Math.random() * 2.4, Math.sin(angle) * speed),
        spin: 0,
        gravity: 5.2,
        life: 0,
        maxLife: 0.75 + Math.random() * 0.35,
      })
    }
  }

  function celebrate() {
    for (let i = 0; i < 64; i++) {
      evictOldestBurstIfFull()
      const col = confettiColors[i % confettiColors.length]
      const m = new T.Mesh(
        boxGeo,
        new T.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.96, side: T.DoubleSide }),
      )
      m.position.set((Math.random() - 0.5) * 6, 3.2 + Math.random() * 2.2, (Math.random() - 0.5) * 6)
      m.scale.set(0.24, 0.04, 0.14)
      scene.add(m)
      burstParticles.push({
        mesh: m,
        vel: new T.Vector3((Math.random() - 0.5) * 7.5, 3.6 + Math.random() * 4.5, (Math.random() - 0.5) * 7.5),
        spin: 5 + Math.random() * 6,
        gravity: 3.1,
        life: 0,
        maxLife: 2.3 + Math.random() * 1.1,
        confetti: true,
      })
    }
    spawnBurst(_v1.set(0, 3.2, 0), GOLD, 22)
    spawnBurst(_v1.set(-2.4, 2.8, -1.2), CYAN, 16)
    spawnBurst(_v1.set(2.4, 2.8, -1.2), ORANGE, 16)
  }

  // 3 aircraft + home pads
  const crew = [buildAircraft(scene, 0), buildAircraft(scene, 1), buildAircraft(scene, 2)]
  const homes = [
    new T.Vector3(-1.28, 1.25, 1.08),
    new T.Vector3(0.0, 1.38, 1.48),
    new T.Vector3(1.28, 1.25, 1.08),
  ]

  const passengers = islands.map((isl, idx) => Array.from({ length: idx === 6 ? 6 : 4 }, () => buildPuff(isl.root)))

  const pathColors = [ORANGE, TEAL, CYAN]
  const paths = crew.map((_, p) => {
    const g = group(scene)
    const chevrons = []
    for (let j = 0; j < 13; j++) {
      const m = new T.Mesh(
        coneGeo,
        new T.MeshBasicMaterial({ color: pathColors[p], transparent: true, opacity: 0.85 }),
      )
      m.scale.set(0.14, 0.28, 0.14)
      g.add(m)
      chevrons.push(m)
    }
    return { g, chevrons }
  })

  const weatherFX = islands.slice(0, 6).map((isl) => buildWeatherFX(isl.root))

  // --- Glowing Translucent Sky Jet-Stream Ribbon & High-Speed Wind Streaks ---
  const jetStreamGroup = group(scene)
  jetStreamGroup.visible = false
  let jetCurve = null
  let jetKey = ''
  const jetOuterMat = new T.MeshBasicMaterial({
    color: 0x00f5d4,
    transparent: true,
    opacity: 0.24,
    side: T.DoubleSide,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  const jetCoreMat = new T.MeshBasicMaterial({
    color: 0xb8fff5,
    transparent: true,
    opacity: 0.56,
    depthWrite: false,
    blending: T.AdditiveBlending,
  })
  let jetOuterMesh = null
  let jetCoreMesh = null
  const jetPortals = [0, 1].map((idx) => {
    const ring = new T.Mesh(
      torusGeo,
      new T.MeshBasicMaterial({
        color: idx === 1 ? 0x2ae89a : 0x00f5d4,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    ring.scale.setScalar(idx === 1 ? 1.55 : 1.2)
    jetStreamGroup.add(ring)
    return ring
  })
  const jetStreakGeo = new T.BoxGeometry(0.075, 0.06, 1.38)
  const jetStreaks = Array.from({ length: 24 }, (_, k) => {
    const mat = new T.MeshBasicMaterial({
      color: k % 3 === 0 ? 0xe6fffc : k % 2 === 0 ? 0x00f5d4 : 0x38f2af,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const m = new T.Mesh(jetStreakGeo, mat)
    jetStreamGroup.add(m)
    return {
      mesh: m,
      offset: k / 24,
      speed: 0.58 + (k % 4) * 0.14,
      radialX: ((k % 5) - 2) * 0.24,
      radialY: (Math.floor(k / 5) % 3 - 1) * 0.22,
    }
  })

  function disposeJetStreamGeometry() {
    if (jetOuterMesh) {
      jetStreamGroup.remove(jetOuterMesh)
      jetOuterMesh.geometry.dispose()
      jetOuterMesh = null
    }
    if (jetCoreMesh) {
      jetStreamGroup.remove(jetCoreMesh)
      jetCoreMesh.geometry.dispose()
      jetCoreMesh = null
    }
    jetCurve = null
    jetKey = ''
  }

  function rebuildJetStreamGeometry(fromVec, toVec) {
    disposeJetStreamGeometry()
    const mid = fromVec.clone().lerp(toVec, 0.5)
    mid.y += 1.9
    const p0 = fromVec.clone().add(new T.Vector3(0, 2.25, 0))
    const p3 = toVec.clone().add(new T.Vector3(0, 2.25, 0))
    const p1 = p0.clone().lerp(mid, 0.55)
    p1.y += 0.55
    const p2 = p3.clone().lerp(mid, 0.55)
    p2.y += 0.55
    jetCurve = new T.CatmullRomCurve3([p0, p1, p2, p3])

    jetOuterMesh = new T.Mesh(new T.TubeGeometry(jetCurve, 36, 0.44, 10, false), jetOuterMat)
    jetCoreMesh = new T.Mesh(new T.TubeGeometry(jetCurve, 36, 0.11, 8, false), jetCoreMat)
    jetStreamGroup.add(jetOuterMesh, jetCoreMesh)

    const tan0 = jetCurve.getTangent(0.02)
    const tan1 = jetCurve.getTangent(0.98)
    jetPortals[0].position.copy(p0)
    jetPortals[0].lookAt(p0.clone().add(tan0))
    jetPortals[1].position.copy(p3)
    jetPortals[1].lookAt(p3.clone().add(tan1))
  }

  // --- Glowing Golden Mid-Air Fuel Transfer Tethers ---
  const tetherCylGeo = new T.CylinderGeometry(1, 1, 1, 8)
  const fuelTethers = [0, 1].map(() => {
    const g = group(scene)
    const beamMat = new T.MeshBasicMaterial({
      color: 0xffd43b,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const sheathMat = new T.MeshBasicMaterial({
      color: 0xff9f1c,
      transparent: true,
      opacity: 0.3,
      depthWrite: false,
      blending: T.AdditiveBlending,
    })
    const beam = new T.Mesh(tetherCylGeo, beamMat)
    const sheath = new T.Mesh(tetherCylGeo, sheathMat)
    g.add(beam, sheath)
    const orbs = Array.from({ length: 8 }, (_, k) => {
      const orb = new T.Mesh(
        sphereGeo,
        new T.MeshBasicMaterial({
          color: k % 2 ? 0xfff3a3 : 0xffbe0b,
          transparent: true,
          opacity: 0.95,
          depthWrite: false,
          blending: T.AdditiveBlending,
        }),
      )
      orb.scale.setScalar(0.14)
      g.add(orb)
      return orb
    })
    g.visible = false
    return { g, beam, beamMat, sheath, sheathMat, orbs }
  })

  // --- 3D Wind-Field Streamline Overlay & Aero Vector Layer (toggled via Aero Vectors button) ---
  const aeroGroup = group(scene)
  aeroGroup.visible = false
  let aeroOverlay = false

  const windShaftGeo = new T.CylinderGeometry(0.035, 0.035, 0.9, 6)
  windShaftGeo.rotateZ(-PI / 2)
  const windTipGeo = new T.ConeGeometry(0.11, 0.3, 6)
  windTipGeo.rotateZ(-PI / 2)
  const windRegimeColors = {
    jetstream: 0x00ffd5,
    cyclone: 0xff4d6d,
    gust: 0xffbe2e,
    tailwind: 0x2ae89a,
    thermal: 0xffd43b,
    trade: 0x66d9ff,
  }

  const windArrows = []
  for (let gx = -3; gx <= 3; gx++) {
    for (let gz = -2; gz <= 2; gz++) {
      const bx = gx * 4.1
      const bz = gz * 4.4 - 0.6
      const holder = group(aeroGroup, bx, 1.65, bz)
      const mat = new T.MeshBasicMaterial({ color: 0x66d9ff, transparent: true, opacity: 0.72, depthWrite: false })
      const shaft = new T.Mesh(windShaftGeo, mat)
      const tip = new T.Mesh(windTipGeo, mat)
      tip.position.x = 0.56
      holder.add(shaft, tip)
      windArrows.push({ holder, mat, bx, bz, phase: (gx * 1.7 + gz * 2.3) })
    }
  }

  // Direct flight bearing vector ribbons for active pilots
  const vectorRibbons = [0, 1, 2].map((p) => {
    const mat = new T.MeshBasicMaterial({ color: pathColors[p], transparent: true, opacity: 0.45, depthWrite: false })
    const mesh = new T.Mesh(boxGeo, mat)
    mesh.visible = false
    aeroGroup.add(mesh)
    return mesh
  })

  let state = null
  let orders = normalizeOrders([null, null, null])
  let loads = [0, 0, 0]
  let flight = null
  let aeroBadgesDirty = true
  let pilotAeroCache = [null, null, null]
  let currentTheme = SKY_THEMES.morning
  let currentParticleMode = 'clear'
  const themeGoal = {
    zenith: new T.Color(SKY_THEMES.morning.zenith),
    mid: new T.Color(SKY_THEMES.morning.mid),
    horizon: new T.Color(SKY_THEMES.morning.horizon),
    sun: new T.Color(SKY_THEMES.morning.sun),
    hemiSky: new T.Color(SKY_THEMES.morning.hemiSky),
    hemiGround: new T.Color(SKY_THEMES.morning.hemiGround),
  }

  function computePilotDestinationInto(p, out) {
    const ord = orders[p]
    if (!ord || ord.action === 'refuel') return out.copy(homes[p])
    if (ord.action === 'transfer' && ord.island === null) {
      const recipIdx = PILOTS.findIndex((m) => m.name.toLowerCase() === String(ord.transferTo || '').toLowerCase())
      if (recipIdx !== -1 && orders[recipIdx]?.island !== null) {
        out.copy(homes[recipIdx]).lerp(islands[orders[recipIdx].island].root.position, 0.48)
        out.y += 2.35
        return out
      }
      return out.copy(homes[p]).setY(homes[p].y + 1.4)
    }
    if (ord.island === null) return out.copy(homes[p])
    const targetIdx = ord.island
    let sharersCount = 0
    let slot = 0
    for (let k = 0; k < orders.length; k++) {
      if (orders[k].island === targetIdx && orders[k].action !== 'refuel') {
        if (k === p) slot = sharersCount
        sharersCount++
      }
    }
    const spread = sharersCount > 1 ? (slot - (sharersCount - 1) / 2) * 1.15 : 0
    const yLift =
      ord.action === 'shield' ? 2.85 : ord.action === 'flare' ? 2.65 : ord.action === 'transfer' ? 2.55 : 1.95
    const pos = islands[targetIdx].root.position
    return out.set(pos.x + spread, pos.y + yLift, pos.z + 0.35)
  }

  function arcPointInto(p, f, out) {
    out.copy(homes[p]).lerp(_destCache[p], f)
    out.y += Math.sin(PI * f) * 2.8
    return out
  }

  let dragging = false
  let moved = 0
  let lastX = 0
  let lastY = 0
  const ray = new T.Raycaster()

  canvas.addEventListener('pointerdown', (e) => {
    dragging = true
    moved = 0
    lastX = e.clientX
    lastY = e.clientY
    canvas.setPointerCapture?.(e.pointerId)
  })
  canvas.addEventListener('pointermove', (e) => {
    if (!dragging) return
    const dx = e.clientX - lastX
    const dy = e.clientY - lastY
    lastX = e.clientX
    lastY = e.clientY
    moved += Math.hypot(dx, dy)
    camState.targetYaw = T.MathUtils.clamp(camState.targetYaw - dx * 0.0055, -0.85, 0.85)
    camState.targetPitch = T.MathUtils.clamp(camState.targetPitch + dy * 0.0045, 0.34, 1.02)
  })
  canvas.addEventListener('pointerup', (e) => {
    const wasClick = dragging && moved < 6
    dragging = false
    if (wasClick) {
      const r = canvas.getBoundingClientRect()
      ray.setFromCamera(
        new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
        camera,
      )
      const targets = islands.slice(0, 6).map((x) => x.root)
      const hit = ray.intersectObjects(targets, true)[0]
      if (hit) {
        let obj = hit.object
        while (obj && obj.parent !== scene) obj = obj.parent
        const idx = islands.findIndex((x) => x.root === obj)
        if (idx >= 0 && idx < 6) onPick(idx)
      }
    }
  })
  canvas.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault()
      camState.targetDist = T.MathUtils.clamp(camState.targetDist + e.deltaY * 0.02, 24, 48)
    },
    { passive: false },
  )

  function resize() {
    const w = Math.max(1, canvas.clientWidth)
    const h = Math.max(1, canvas.clientHeight)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    renderer.setSize(w, h, false)
  }
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(canvas)
  resize()

  function projectMarkers() {
    if (!state) return
    for (let i = 0; i < 6; i++) {
      const el = document.getElementById('site' + i)
      if (!el) continue
      const pos = islands[i].root.position
      _v1.set(pos.x, pos.y + 2.35, pos.z).project(camera)
      const pctX = T.MathUtils.clamp((_v1.x + 1) * 50, 7, 93)
      const pctY = T.MathUtils.clamp((1 - _v1.y) * 50, 11, 84)
      el.style.left = `${pctX.toFixed(2)}%`
      el.style.top = `${pctY.toFixed(2)}%`
    }

    // Project live Aero Fuel-Integral efficiency badges along active parabolic flight paths
    const badgeHost = document.getElementById('aero-badges')
    if (!badgeHost) return
    badgeHost.hidden = !aeroOverlay || Boolean(flight)
    if (!aeroOverlay || flight) return
    for (let p = 0; p < 3; p++) {
      let badge = document.getElementById('aero-badge-' + p)
      if (!badge) {
        badge = document.createElement('div')
        badge.id = 'aero-badge-' + p
        badge.className = 'aero-badge'
        badgeHost.append(badge)
      }
      const ord = orders[p]
      const info = pilotAeroCache[p]
      if (!ord || ord.action === 'refuel' || ord.island === null || !info) {
        badge.hidden = true
        continue
      }
      badge.hidden = false
      arcPointInto(p, 0.52, _v1).project(camera)
      const bx = T.MathUtils.clamp((_v1.x + 1) * 50, 10, 90)
      const by = T.MathUtils.clamp((1 - _v1.y) * 50, 14, 83)
      badge.style.left = `${bx.toFixed(2)}%`
      badge.style.top = `${by.toFixed(2)}%`
      badge.style.setProperty('--pc', PILOTS[p].color)
      if (aeroBadgesDirty) {
        const { vec, fi } = info
        const windSign = vec.windDot >= 0 ? '+' : ''
        const turbPct = Math.round(vec.turbulenceRisk * 100)
        const feasCls = fi.feasible && turbPct < 55 ? 'good' : fi.feasible ? 'warn' : 'tight'
        badge.className = `aero-badge ${feasCls}`
        badge.innerHTML = `
          <strong>${PILOTS[p].name}</strong>
          <span>🔋−${vec.projectedFuel}</span>
          <span>${fi.legs.length}-leg ${fi.feasible ? '✓' : '⚠'} (min ${fi.minReserve})</span>
          <span>wind ${windSign}${vec.windDot.toFixed(2)}</span>
          <span>turb ${turbPct}%</span>`
      }
    }
    aeroBadgesDirty = false
  }

  function refreshAeroCache() {
    if (!state) return
    const sh = shieldedIsland(state, orders)
    const urgentIds = state.islands
      .filter((a) => a.left > 0)
      .sort((a, b) => a.end - b.end)
      .map((a) => a.id)
    pilotAeroCache = [0, 1, 2].map((p) => {
      const ord = orders[p]
      if (!ord || ord.action === 'refuel' || !Number.isInteger(ord.island)) return null
      const targetId = ISLANDS[ord.island].id
      const vec = computeAeroVector(state, p, 'base', targetId, sh)
      const secondId = urgentIds.find((id) => id !== targetId)
      const fi = computeFuelIntegral(state, p, secondId ? [targetId, secondId] : [targetId], sh)
      return { vec, fi }
    })
    aeroBadgesDirty = true
  }

  function setAeroOverlay(enabled) {
    aeroOverlay = Boolean(enabled)
    aeroGroup.visible = aeroOverlay
    aeroBadgesDirty = true
    if (aeroOverlay && state) refreshAeroCache()
  }

  function update(s, rawOrders) {
    state = s
    orders = normalizeOrders(rawOrders)
    loads = cargo(s, orders)
    refreshAeroCache()

    const themeName = s.mission?.theme || 'morning'
    currentTheme = SKY_THEMES[themeName] || SKY_THEMES.morning
    themeGoal.zenith.setHex(currentTheme.zenith)
    themeGoal.mid.setHex(currentTheme.mid)
    themeGoal.horizon.setHex(currentTheme.horizon)
    themeGoal.sun.setHex(currentTheme.sun)
    themeGoal.hemiSky.setHex(currentTheme.hemiSky)
    themeGoal.hemiGround.setHex(currentTheme.hemiGround)

    currentParticleMode =
      s.mission?.weatherParticle ||
      (themeName === 'volcanic' || themeName === 'crimson'
        ? 'embers'
        : themeName === 'blizzard'
          ? 'snow'
          : themeName === 'indigo' || themeName === 'storm' || themeName === 'amber'
            ? 'rain'
            : 'clear')

    if (currentParticleMode === 'embers') {
      weatherMat.color.setHex(0xff6b2b)
      weatherMat.size = 0.34
      weatherMat.opacity = 0.88
    } else if (currentParticleMode === 'snow') {
      weatherMat.color.setHex(0xf2fbff)
      weatherMat.size = 0.32
      weatherMat.opacity = 0.85
    } else if (currentParticleMode === 'rain') {
      weatherMat.color.setHex(0x9bd6ff)
      weatherMat.size = 0.24
      weatherMat.opacity = 0.65
    } else {
      weatherMat.color.setHex(0xfff8d6)
      weatherMat.size = 0.26
      weatherMat.opacity = 0.65
    }

    // Update island dynamic coordinates (for Mayday Distress Drift!) & Relic/FuelDrop props
    for (let i = 0; i < 6; i++) {
      const pos = islandPosOf(s, i)
      islandCoords[i].set(pos.x, pos.y, pos.z)
      const props = islands[i].props
      if (props) {
        props.relic.visible = Boolean(s.islands[i].relic && s.islands[i].left > 0)
        props.fuelDrop.visible = Boolean(s.islands[i].fuelDrop && s.islands[i].left > 0)
      }
    }

    // Update Jet-Stream Corridor 3D ribbon geometry when active endpoints change (dispose cleanly when off!)
    const js = jetStreamAt(s, 0)
    if (js.active && js.from !== null && js.to !== null) {
      const fp = islandCoords[js.from]
      const tp = islandCoords[js.to]
      const nextKey = `${js.from}-${js.to}-${fp.x.toFixed(2)},${fp.z.toFixed(2)}-${tp.x.toFixed(2)},${tp.z.toFixed(2)}`
      if (nextKey !== jetKey) {
        rebuildJetStreamGeometry(fp, tp)
        jetKey = nextKey
      }
      jetStreamGroup.visible = true
    } else {
      if (jetOuterMesh || jetCoreMesh) disposeJetStreamGeometry()
      jetStreamGroup.visible = false
    }

    passengers.forEach((list, i) => {
      const isBase = i === 6
      const count = isBase ? Math.min(s.saved, 6) : s.islands[i].left
      const hasVip = !isBase && Boolean(s.islands[i].vip)
      list.forEach(({ g, vipCrown }, j) => {
        g.visible = j < count
        g.children[0].visible = true
        vipCrown.visible = hasVip && j === 0
        islands[i].root.add(g)
        if (isBase) {
          const angle = (PI * 2 * j) / Math.max(1, count)
          g.position.set(Math.cos(angle) * 0.95, 0.04, 0.72 + Math.sin(angle) * 0.45)
          g.scale.setScalar(0.68)
        } else {
          g.position.set(((j % 3) - (Math.min(count, 3) - 1) / 2) * 0.82, 0.12, j === 3 ? -0.35 : 0.44)
          if (j === 3) g.position.x = 0
          g.scale.setScalar(0.95)
        }
      })
    })
  }

  function liftPuff(puffObj, droneGroup, j, n, f) {
    const o = puffObj.g
    if (o.parent !== droneGroup) {
      o.userData.deck = o.getWorldPosition(new T.Vector3())
      droneGroup.add(o)
    }
    const alpha = T.MathUtils.smoothstep(f, 0.4, 0.56)
    const src = droneGroup.worldToLocal(o.userData.deck.clone())
    o.position.copy(src).lerp(new T.Vector3((j - (n - 1) / 2) * 0.72, -1.08, 0), alpha)
    o.children[0].visible = false
    o.scale.setScalar(0.95 - 0.22 * alpha)
  }

  let prevMs = performance.now()
  let rafId = 0
  let disposed = false
  function frame(ms) {
    if (disposed) return
    const dt = Math.min(0.05, Math.max(0.001, (ms - prevMs) * 0.001))
    prevMs = ms
    const t = ms * 0.001
    const themeDamp = 1 - Math.exp(-2.8 * dt)
    const camDamp = 1 - Math.exp(-5.4 * dt)

    // Smooth sky theme transitions
    skyDome.mat.uniforms.uZenith.value.lerp(themeGoal.zenith, themeDamp)
    skyDome.mat.uniforms.uMid.value.lerp(themeGoal.mid, themeDamp)
    skyDome.mat.uniforms.uHorizon.value.lerp(themeGoal.horizon, themeDamp)
    skyDome.mat.uniforms.uSunColor.value.lerp(themeGoal.sun, themeDamp)
    sunlight.color.lerp(themeGoal.sun, themeDamp)
    sunlight.intensity = T.MathUtils.lerp(sunlight.intensity, currentTheme.sunIntensity, themeDamp)
    hemi.color.lerp(themeGoal.hemiSky, themeDamp)
    hemi.groundColor.lerp(themeGoal.hemiGround, themeDamp)

    // Refresh cached pilot destinations once per frame (zero per-chevron allocation!)
    for (let p = 0; p < 3; p++) computePilotDestinationInto(p, _destCache[p])

    // Flight progress with subtle slow-mo apex glide around the midpoint (f ~ 0.42..0.58)
    let rawF = flight ? Math.min(1, (ms - flight.time) / flight.duration) : 0
    const f = flight ? rawF - 0.065 * Math.sin(rawF * 2 * PI) : 0

    // Smooth eased camera presets: Overview vs Follow Launch
    const glideEnvelope = flight ? Math.sin(PI * rawF) : 0
    let goalYaw = camState.targetYaw
    let goalPitch = camState.targetPitch
    let goalDist = camState.targetDist
    camState.lookGoal.set(0, 0.2, -0.4)

    if (cameraPreset === 'follow') {
      if (flight) {
        let activeCount = 0
        _v5.set(0, 0, 0)
        for (let p = 0; p < 3; p++) {
          const ord = orders[p]
          if (ord && ord.action !== 'refuel' && (ord.island !== null || ord.action === 'transfer')) {
            const w = p === 1 ? 1.35 : 1.0
            _v5.addScaledVector(crew[p].g.position, w)
            activeCount += w
          }
        }
        if (activeCount > 0) {
          _v5.divideScalar(activeCount)
          camState.lookGoal.set(_v5.x * 0.65, Math.max(0.5, _v5.y * 0.55), _v5.z * 0.65)
        }
        goalYaw = camState.targetYaw + Math.sin(PI * rawF) * 0.28
        goalPitch = Math.max(0.36, camState.targetPitch - glideEnvelope * 0.14)
        goalDist = Math.max(20.5, camState.targetDist - glideEnvelope * 9.5)
      } else {
        goalYaw = camState.targetYaw
        goalPitch = camState.targetPitch
        goalDist = camState.targetDist
      }
    } else {
      // Overview: steady wide archipelago diorama with gentle zoom during sortie
      goalYaw = camState.targetYaw + glideEnvelope * 0.08
      goalPitch = camState.targetPitch - glideEnvelope * 0.04
      goalDist = camState.targetDist - glideEnvelope * 2.2
    }

    camState.yaw = T.MathUtils.lerp(camState.yaw, goalYaw, camDamp)
    camState.pitch = T.MathUtils.lerp(camState.pitch, goalPitch, camDamp)
    camState.dist = T.MathUtils.lerp(camState.dist, goalDist, camDamp)
    camState.lookCur.lerp(camState.lookGoal, camDamp)
    // Subtle storm-strike camera kick & sky lightning flash decay
    if (stormStrike.flash > 0.002) stormStrike.flash = Math.max(0, stormStrike.flash - dt * 3.8)
    else stormStrike.flash = 0
    if (stormStrike.kick > 0.002) stormStrike.kick = Math.max(0, stormStrike.kick - dt * 4.4)
    else stormStrike.kick = 0
    stormFlashLight.intensity = stormStrike.flash * 7.5
    renderer.toneMappingExposure = 1.12 + stormStrike.flash * 0.24
    const kickAmp = stormStrike.kick * 0.34
    const kickX = kickAmp ? Math.sin(t * 62) * kickAmp : 0
    const kickY = kickAmp ? Math.cos(t * 49) * kickAmp * 0.75 : 0

    const breathYaw = camState.yaw + Math.sin(t * 0.25) * 0.022
    const horiz = Math.cos(camState.pitch) * camState.dist
    camera.position.set(
      camState.lookCur.x + Math.sin(breathYaw) * horiz + kickX,
      camState.lookCur.y + Math.sin(camState.pitch) * camState.dist + kickY,
      camState.lookCur.z + Math.cos(breathYaw) * horiz,
    )
    camera.lookAt(camState.lookCur)

    // Drifting cloud deck
    for (const c of cloudDeck) {
      c.g.position.x = ((c.offset + t * c.speed) % 56) - 28
      c.g.position.y += Math.sin(t * 0.7 + c.offset) * 0.002
    }

    // Gliding Cloud-Whales drifting gracefully beneath the archipelago!
    for (const w of whales) {
      const ang = t * w.speed + w.phase
      const x = Math.cos(ang) * w.radiusX
      const z = Math.sin(ang * 0.7) * w.radiusZ
      const y = w.altitude + Math.sin(ang * 1.6) * 0.85
      const nextAng = ang + 0.04
      const nx = Math.cos(nextAng) * w.radiusX
      const nz = Math.sin(nextAng * 0.7) * w.radiusZ
      w.g.position.set(x, y, z)
      w.g.rotation.y = Math.atan2(nx - x, nz - z)
      w.g.rotation.z = Math.sin(ang * 0.7) * 0.09
      w.leftFin.rotation.z = Math.sin(t * 1.45 + w.phase) * 0.24
      w.rightFin.rotation.z = -Math.sin(t * 1.45 + w.phase) * 0.24
      w.tail.rotation.x = Math.sin(t * 1.9 + w.phase) * 0.16
      w.vapors.forEach((v, k) => {
        v.position.y = 0.08 + Math.sin(t * 2.2 + k + w.phase) * 0.12
      })
    }

    // Biome-specific ambient weather particles (rain / snow flurries / glowing volcanic embers / clear motes)
    const posAttr = weatherGeo.attributes.position
    for (let i = 0; i < weatherCount; i++) {
      let px = posAttr.getX(i)
      let py = posAttr.getY(i)
      let pz = posAttr.getZ(i)
      if (currentParticleMode === 'embers') {
        py += dt * (2.6 + (i % 4) * 0.45)
        px += Math.sin(t * 1.8 + i) * dt * 0.9
        if (py > 12) py = -4.5
      } else if (currentParticleMode === 'snow') {
        py -= dt * (1.2 + (i % 3) * 0.35)
        px += Math.sin(t * 1.3 + i) * dt * 1.1
        pz += Math.cos(t * 1.1 + i) * dt * 0.5
        if (py < -4.5) py = 12
      } else if (currentParticleMode === 'rain') {
        py -= dt * (8.5 + (i % 3) * 1.5)
        px -= dt * 1.8
        if (py < -4.5) {
          py = 12
          px = (Math.random() - 0.5) * 38
        }
      } else {
        py += Math.sin(t * 0.8 + i) * dt * 0.22
        px += dt * 0.18
        if (px > 19) px = -19
      }
      posAttr.setXYZ(i, px, py, pz)
    }
    posAttr.needsUpdate = true

    // Island bobbing, dynamic drift coordinate smoothing, swaying trees, spinning windmills, waterfalls & lighthouse
    const wInfo = state
      ? weatherAt(state)
      : { gust: null, lightning: null, tailwind: null, thermal: null, cyclone: null, ashCloud: null, jetStream: null }
    const shieldedIdx = state ? shieldedIsland(state, orders) : null
    const flaredIdx = orders[0]?.action === 'flare' ? orders[0].island : null

    islands.forEach((isl, i) => {
      isl.root.position.x = T.MathUtils.lerp(isl.root.position.x, islandCoords[i].x, Math.min(1, dt * 4.2))
      isl.root.position.z = T.MathUtils.lerp(isl.root.position.z, islandCoords[i].z, Math.min(1, dt * 4.2))
      isl.root.position.y = islandCoords[i].y + Math.sin(t * 1.15 + i * 1.3) * 0.12
      const windy = wInfo.gust === i || wInfo.lightning === i || wInfo.cyclone === i
      const swayAmp = windy ? 0.15 : 0.045
      const swaySpd = windy ? 6.5 : 2.1
      isl.trees.forEach((tr, ti) => {
        tr.rotation.z = Math.sin(t * swaySpd + i + ti * 1.7) * swayAmp
      })
      if (isl.windmill) {
        const spinRate = windy ? 4.4 : wInfo.tailwind === i ? 3.2 : 1.45
        isl.windmill.hub.rotation.z -= dt * spinRate
      }
      if (isl.waterfall) {
        isl.waterfall.drops.forEach((d, k) => {
          d.position.y = -((t * 3.1 + k * 0.45) % 3.15)
        })
      }
      if (isl.props) {
        if (isl.props.relic.visible) {
          isl.props.relic.position.y = 0.22 + Math.sin(t * 2.6 + i) * 0.05
          isl.props.relicGlow.rotation.z = t * 1.4
        }
        if (isl.props.fuelDrop.visible) {
          isl.props.fuelDrop.position.y = 0.18 + Math.sin(t * 3.1 + i) * 0.05
          isl.props.fuelHalo.rotation.z = -t * 1.8
        }
      }
      if (isl.searchlight) isl.searchlight.rotation.y = t * 0.65
      if (isl.windsock) isl.windsock.rotation.y = Math.sin(t * 3.5) * 0.22
    })

    // Weather & tactical FX per rescue island
    if (state) {
      weatherFX.forEach((fx, i) => {
        const a = state.islands[i]
        const active = a.left > 0
        const isLightning = wInfo.lightning === i
        const isCyclone = wInfo.cyclone === i
        const isClosing = active && a.end === state.turn
        const isGust = wInfo.gust === i
        const isTail = wInfo.tailwind === i && active
        const isThermal = wInfo.thermal === i && active
        const isShielded = shieldedIdx === i
        const isFlared = flaredIdx === i

        fx.storm.visible = active && (isLightning || isCyclone || isClosing)
        fx.cloudRing.rotation.y = t * (isCyclone ? 2.4 : isLightning ? 1.4 : 0.7)
        fx.storm.position.y = 2.7 + Math.sin(t * 2.2 + i) * 0.14
        fx.bolt.visible = (isLightning || isCyclone) && Math.sin(t * 11 + i * 3) > -0.1
        if (active && (isLightning || isCyclone) && !isShielded && fx.bolt.visible && t > stormStrike.nextAutoAt) {
          triggerStormStrike(i, isCyclone ? 0.95 : 0.72)
          stormStrike.nextAutoAt = t + 3.4 + ((i * 1.17) % 2.1)
        }
        fx.rain.visible = isLightning || isCyclone || isClosing
        fx.rain.children.forEach((drop, k) => {
          drop.position.y = 0.7 - ((t * 4.5 + k * 0.29) % 2.2)
        })

        // Towering Cyclone Cell funnel
        fx.cyclone.visible = active && isCyclone && !isShielded
        if (fx.cyclone.visible) {
          fx.cyclone.rotation.y = t * 4.2
          fx.cyclone.children.forEach((ring, k) => {
            ring.position.x = Math.sin(t * 5 + k) * 0.12
            ring.position.z = Math.cos(t * 5 + k) * 0.12
          })
        }

        fx.gust.visible = active && isGust && !isShielded
        fx.gust.children.forEach((rib, k) => {
          rib.position.x = ((t * 5.2 + k * 0.95) % 4.6) - 2.3
        })

        fx.tailwind.visible = isTail
        fx.tailwind.children.forEach((ring, k) => {
          ring.position.y = 0.2 + ((t * 1.2 + k * 0.48) % 1.45)
          ring.material.opacity = 0.55 * (1 - ring.position.y / 1.8)
        })

        // Golden Thermal Updraft Rings!
        fx.thermal.visible = isThermal
        if (fx.thermal.visible) {
          fx.thermal.rotation.y = t * 1.6
          fx.thermal.children.forEach((ring, k) => {
            const h = (t * 1.55 + k * 0.65) % 2.6
            ring.position.y = 0.15 + h
            ring.scale.setScalar(1.5 + h * 0.36)
            ring.material.opacity = 0.8 * (1 - h / 2.6)
          })
        }

        fx.dome.visible = isShielded
        if (isShielded) {
          fx.domeWire.rotation.y = t * 0.45
          const pulse = flight ? 0.34 + 0.1 * Math.sin(t * 8) : 0.16 + 0.06 * Math.sin(t * 3.5)
          fx.domeShell.material.opacity = pulse
        }

        fx.flare.visible = isFlared && (!flight || rawF > 0.36)
        if (fx.flare.visible) {
          const sScale = 0.7 + ((t * 2.4) % 1.8)
          fx.flareRing.scale.setScalar(sScale)
          fx.flareRing.material.opacity = Math.max(0, 0.85 - (sScale - 0.7) * 0.45)
          fx.flare.position.y = 3.1 + Math.sin(t * 4) * 0.22
        }

        // Volcanic Ash-Cloud Visibility Mask plume
        fx.ashCloud.visible = active && wInfo.ashCloud === i && !isShielded
        if (fx.ashCloud.visible) {
          fx.ashCloud.rotation.y = t * 0.55
          fx.ashCloud.position.y = 1.45 + Math.sin(t * 1.8 + i) * 0.14
        }

        // Mayday Distress Drift pulsing wake ring
        fx.driftWake.visible = active && Boolean(a.driftedFrom)
        if (fx.driftWake.visible) {
          const dScale = 2.25 + ((t * 1.4) % 1.1)
          fx.driftRing.scale.setScalar(dScale)
          fx.driftRing.material.opacity = Math.max(0.08, 0.78 * (1 - (dScale - 2.25) / 1.15))
        }
      })
    }

    // Animate Glowing Translucent Sky Jet-Stream Ribbon & High-Speed Wind Streaks
    if (jetStreamGroup.visible && jetCurve) {
      jetOuterMat.opacity = 0.2 + 0.08 * Math.sin(t * 3.8)
      jetCoreMat.opacity = 0.48 + 0.16 * Math.sin(t * 5.2)
      jetPortals.forEach((ring, idx) => {
        const s = (idx === 1 ? 1.48 : 1.16) + 0.14 * Math.sin(t * 4.2 + idx * PI)
        ring.scale.setScalar(s)
      })
      for (const st of jetStreaks) {
        const u = (st.offset + t * st.speed) % 1
        jetCurve.getPoint(u, _v1)
        jetCurve.getTangent(u, _v2)
        // Compute perpendicular horizontal & vertical offset inside the ribbon tube
        const sideX = -_v2.z
        const sideZ = _v2.x
        const sideLen = Math.hypot(sideX, sideZ) || 1
        st.mesh.position.set(
          _v1.x + (sideX / sideLen) * st.radialX,
          _v1.y + st.radialY + Math.sin(t * 4 + st.offset * 12) * 0.06,
          _v1.z + (sideZ / sideLen) * st.radialX,
        )
        _v3.copy(st.mesh.position).add(_v2)
        st.mesh.lookAt(_v3)
        st.mesh.material.opacity = Math.sin(u * PI) * 0.9
      }
    }

    // Flight animation + parabolic glowing path chevrons (zero per-frame Vector3 allocations!)
    const progress = 0.5 - 0.5 * Math.cos(PI * Math.min(1, Math.min(f, 1 - f) * 2.35))
    const remainingCounts = state ? state.islands.map((a) => a.left) : [0, 0, 0, 0, 0, 0]

    crew.forEach(({ g, rotors, wash }, p) => {
      rotors.forEach((r, ri) => (r.rotation.y = t * (ri % 2 ? -28 : 28)))
      const ord = orders[p]
      const flyingMission = ord && ord.action !== 'refuel' && (ord.island !== null || ord.action === 'transfer')
      paths[p].g.visible = Boolean(flyingMission)

      if (flyingMission) {
        paths[p].chevrons.forEach((ch, j) => {
          const u = ((j + t * 2.6) % 13) / 13
          arcPointInto(p, u, _v1)
          arcPointInto(p, Math.min(1, u + 0.04), _v2)
          ch.position.copy(_v1)
          ch.lookAt(_v2)
          ch.rotateX(PI / 2)
        })
        arcPointInto(p, progress, _v1)
        g.position.copy(_v1)
        arcPointInto(p, Math.min(1, progress + 0.03), _v2)
        if (flight) {
          g.rotation.y = Math.atan2(_v2.x - _v1.x, _v2.z - _v1.z)
          g.rotation.z = Math.sin(f * 2 * PI) * 0.2
          g.rotation.x = T.MathUtils.clamp((_v1.y - _v2.y) * 0.35, -0.18, 0.18)
        } else {
          g.rotation.set(0, 0, 0)
        }

        if (flight && f >= 0.41) {
          if (ord.action === 'pickup' && loads[p] > 0) {
            if (!flight.lifted[p]) {
              flight.lifted[p] = true
              const isJet = Boolean(wInfo.jetStream && wInfo.jetStream.to === ord.island)
              const burstCol = isJet ? 0x00ffd5 : wInfo.thermal === ord.island ? 0xffd43b : GOLD
              _v3.copy(islands[ord.island].root.position).setY(islands[ord.island].root.position.y + 1.1)
              spawnBurst(_v3, burstCol, isJet ? 20 : 14)
            }
            for (let j = 0; j < loads[p]; j++) {
              const idx = ord.island
              const puffObj = passengers[idx][--remainingCounts[idx]]
              if (puffObj) liftPuff(puffObj, g, j, loads[p], f)
            }
          } else if (ord.action === 'shield' && !flight.lifted[p]) {
            flight.lifted[p] = true
            _v3.copy(islands[ord.island].root.position).setY(islands[ord.island].root.position.y + 1.8)
            spawnBurst(_v3, CYAN, 18)
          } else if (ord.action === 'flare' && !flight.lifted[p]) {
            flight.lifted[p] = true
            _v3.copy(islands[ord.island].root.position).setY(islands[ord.island].root.position.y + 2.8)
            spawnBurst(_v3, 0xffa94d, 18)
          } else if (ord.action === 'transfer' && !flight.lifted[p]) {
            flight.lifted[p] = true
            const recipIdx = PILOTS.findIndex((m) => m.name.toLowerCase() === String(ord.transferTo || '').toLowerCase())
            const burstPos = recipIdx !== -1 ? crew[recipIdx].g.position : g.position
            spawnBurst(burstPos, 0xffd43b, 20)
          }
        }
      } else {
        g.position.copy(homes[p])
        g.rotation.set(0, 0, 0)
      }

      g.position.y += Math.sin(t * 3.1 + p * 2.1) * 0.08
      const washPulse = 0.65 + 0.25 * Math.sin(t * 7 + p)
      wash.scale.setScalar(washPulse)
      wash.material.opacity = flight ? 0.45 : 0.22
    })

    // Animate Glowing Golden Mid-Air Fuel Transfer Tethers (zero per-frame allocations!)
    const activeTransfers = []
    for (let p = 0; p < 3; p++) {
      const ord = orders[p]
      if (ord && ord.action === 'transfer') {
        const recipIdx = PILOTS.findIndex((m) => m.name.toLowerCase() === String(ord.transferTo || '').toLowerCase())
        if (recipIdx !== -1 && recipIdx !== p) {
          activeTransfers.push({ donor: p, recip: recipIdx })
        }
      }
    }
    fuelTethers.forEach((tether, idx) => {
      const tr = activeTransfers[idx]
      if (!tr) {
        tether.g.visible = false
        return
      }
      tether.g.visible = true
      if (flight) _v1.copy(crew[tr.donor].g.position)
      else arcPointInto(tr.donor, 0.5, _v1)

      if (flight) {
        _v2.copy(crew[tr.recip].g.position)
      } else if (orders[tr.recip]?.action !== 'refuel' && orders[tr.recip]?.island !== null) {
        arcPointInto(tr.recip, 0.5, _v2)
      } else {
        _v2.copy(homes[tr.recip])
        _v2.y += 0.6
      }

      _v3.copy(_v2).sub(_v1)
      const len = Math.max(0.1, _v3.length())
      _v4.copy(_v1).lerp(_v2, 0.5)
      _v3.divideScalar(len)
      _q1.setFromUnitVectors(_upAxis, _v3)

      tether.beam.position.copy(_v4)
      tether.beam.quaternion.copy(_q1)
      tether.beam.scale.set(0.075, len, 0.075)
      tether.beamMat.opacity = flight ? 0.85 + 0.12 * Math.sin(t * 14) : 0.58 + 0.16 * Math.sin(t * 6)

      tether.sheath.position.copy(_v4)
      tether.sheath.quaternion.copy(_q1)
      tether.sheath.scale.set(0.22 + 0.04 * Math.sin(t * 10), len, 0.22 + 0.04 * Math.sin(t * 10))
      tether.sheathMat.opacity = flight ? 0.34 : 0.2

      tether.orbs.forEach((orb, k) => {
        const u = (t * 1.45 + k / tether.orbs.length) % 1
        orb.position.copy(_v1).lerp(_v2, u)
        orb.scale.setScalar(0.11 + 0.06 * Math.sin(u * PI))
      })
    })

    for (let i = 0; i < 6; i++) {
      passengers[i].forEach(({ g, vipCrown }, j) => {
        g.rotation.z = 0.08 * Math.sin(t * 3.2 + i + j)
        if (vipCrown.visible) vipCrown.rotation.y = t * 2.2
      })
    }

    // Animate 3D Wind-Field Streamline Arrows & Flight Vector Bearing Ribbons when Aero Overlay is ON
    if (aeroOverlay && state) {
      for (const arr of windArrows) {
        const wv = windVectorAtPoint(state, arr.bx, arr.bz, 0)
        const drift = ((t * (0.65 + wv.speed * 0.8) + arr.phase) % 1.4) - 0.7
        const len = Math.max(0.45, Math.min(1.85, 0.55 + wv.speed * 0.75))
        arr.holder.position.set(
          arr.bx + Math.cos(wv.headingRad) * drift * 0.85,
          1.65 + Math.sin(t * 1.6 + arr.phase) * 0.12,
          arr.bz + Math.sin(wv.headingRad) * drift * 0.85,
        )
        arr.holder.rotation.y = -wv.headingRad
        arr.holder.scale.set(len, 1, 1)
        arr.mat.color.setHex(windRegimeColors[wv.regime] ?? 0x66d9ff)
        arr.mat.opacity = 0.42 + 0.35 * (1 - Math.abs(drift) / 0.75)
      }
      for (let p = 0; p < 3; p++) {
        const ord = orders[p]
        const rib = vectorRibbons[p]
        if (!ord || ord.action === 'refuel' || !Number.isInteger(ord.island)) {
          rib.visible = false
          continue
        }
        rib.visible = true
        const startPos = homes[p]
        const endPos = islands[ord.island].root.position
        const dx = endPos.x - startPos.x
        const dz = endPos.z - startPos.z
        const dist = Math.hypot(dx, dz)
        rib.position.set((startPos.x + endPos.x) * 0.5, 0.9, (startPos.z + endPos.z) * 0.5)
        rib.scale.set(dist, 0.05, 0.08)
        rib.rotation.y = -Math.atan2(dz, dx)
      }
    }

    // Update burst & 3D confetti particles
    for (let i = burstParticles.length - 1; i >= 0; i--) {
      const bp = burstParticles[i]
      bp.life += dt
      if (bp.life >= bp.maxLife) {
        scene.remove(bp.mesh)
        bp.mesh.material.dispose()
        burstParticles.splice(i, 1)
        continue
      }
      bp.vel.y -= bp.gravity * dt
      if (bp.confetti) {
        bp.vel.x *= 0.985
        bp.vel.z *= 0.985
        bp.mesh.rotation.x += bp.spin * dt
        bp.mesh.rotation.y += bp.spin * 0.7 * dt
      }
      bp.mesh.position.addScaledVector(bp.vel, dt)
      const ratio = 1 - bp.life / bp.maxLife
      if (!bp.confetti) bp.mesh.scale.setScalar(0.18 * ratio)
      bp.mesh.material.opacity = ratio
    }

    projectMarkers()
    renderer.render(scene, camera)

    if (flight && rawF >= 1) {
      spawnBurst(_v1.set(0, 1.4, 0.8), GOLD, 16)
      const done = flight.done
      flight = null
      done()
    }
    rafId = requestAnimationFrame(frame)
  }

  rafId = requestAnimationFrame(frame)

  function setCameraPreset(preset) {
    cameraPreset = preset === 'follow' ? 'follow' : 'overview'
    if (cameraPreset === 'follow') {
      camState.targetYaw = 0.08
      camState.targetPitch = 0.5
      camState.targetDist = 29.5
    } else {
      camState.targetYaw = 0
      camState.targetPitch = 0.62
      camState.targetDist = 35
    }
    return cameraPreset
  }

  function resetMissionEffects() {
    clearBursts()
    disposeJetStreamGeometry()
    jetStreamGroup.visible = false
    if (flight) {
      const done = flight.done
      flight = null
      done?.()
    }
    for (let i = 0; i < 6; i++) {
      const c = ISLAND_COORDS[i]
      islandCoords[i].set(c.x, c.y, c.z)
      islands[i].root.position.set(c.x, c.y, c.z)
    }
    aeroBadgesDirty = true
  }

  function dispose() {
    disposed = true
    cancelAnimationFrame(rafId)
    resizeObserver.disconnect()
    clearBursts()
    disposeJetStreamGeometry()
    weatherGeo.dispose()
    weatherMat.dispose()
    jetOuterMat.dispose()
    jetCoreMat.dispose()
    jetStreakGeo.dispose()
    tetherCylGeo.dispose()
    windShaftGeo.dispose()
    windTipGeo.dispose()
    renderer.dispose()
  }

  return {
    update,
    celebrate,
    triggerStormStrike,
    setAeroOverlay,
    setCameraPreset,
    getCameraPreset: () => cameraPreset,
    resetMissionEffects,
    dispose,
    resetCamera() {
      setCameraPreset(cameraPreset)
    },
    fly: () =>
      new Promise((done) => {
        flight = {
          time: performance.now(),
          duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 480 : 3500,
          lifted: [false, false, false],
          done,
        }
      }),
  }
}
