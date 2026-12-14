import * as T from './three.module.min.js'
import { cargo, wind } from './flight.js'

const pi = Math.PI
const terrain = [
  [0x93d852, 0x207e62, 0x39b56c],
  [0xffc64b, 0xf17325, 0xff9834],
  [0xa6dd62, 0xf05e84, 0xff99b4],
  [0xe3fbff, 0x398aa4, 0x79ccd8],
  [0x95d850, 0x15846a, 0x5bc451],
]
const white = 0xfff9e5,
  ink = 0x203052,
  red = 0xff5034,
  gold = 0xffb521
const material = new Map()
const sphere = new T.SphereGeometry(1, 16, 12),
  gem = new T.DodecahedronGeometry(1),
  cube = new T.BoxGeometry()
function group(parent, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  parent.add(g)
  g.position.set(x, y, z)
  return g
}
function mesh(g, geometry, color, x, y, z, w = 1, h = 1, d = 1) {
  const key = color + '-' + (geometry === gem)
  if (!material.has(key)) material.set(key, new T.MeshStandardMaterial({ color, flatShading: geometry === gem }))
  const o = new T.Mesh(geometry, material.get(key))
  o.position.set(x, y, z)
  o.scale.set(w, h, d)
  g.add(o)
  return o
}
const ball = (g, c, x, y, z, w, h = w, d = w) => mesh(g, sphere, c, x, y, z, w, h, d)
const rock = (g, c, x, y, z, w, h = w, d = w) => mesh(g, gem, c, x, y, z, w, h, d)
const box = (g, c, x, y, z, w, h, d) => mesh(g, cube, c, x, y, z, w, h, d)
function drum(g, c, x, y, z, r, b, h, n = 12) {
  return mesh(g, new T.CylinderGeometry(r, b, h, n), c, x, y, z)
}
function shade(g, x, z, size) {
  const shadow = ball(g, 0x342839, x, 0.025, z, size, 0.02, size * 0.68)
  shadow.material = new T.MeshBasicMaterial({ transparent: true, opacity: 0.19, color: 0x372445, depthWrite: false })
}
function tree(g, i, x, z, size) {
  const t = group(g, x, 0, z)
  t.scale.setScalar(size)
  shade(t, 0.1, 0, 0.49)
  drum(t, 0x794439, 0, 0.36, 0, 0.1, 0.15, 0.72)
  const [, a, b] = terrain[i]
  if (i === 2 || i === 1) {
    rock(t, a, 0, 0.96, 0, 0.6, 0.73, 0.58)
    rock(t, b, -0.19, 1.21, 0.06, 0.5, 0.5, 0.48)
    rock(t, b, 0.33, 0.94, 0.13, 0.36)
  } else {
    for (let k = 0; k < 3; k++)
      drum(t, i === 3 && k === 2 ? white : k === 0 ? a : b, 0, 0.77 + k * 0.39, 0, 0.025, 0.59 - k * 0.09, 1, 8)
  }
}
function island(root, i) {
  const g = group(root)
  const [grass] = terrain[i]
  drum(g, 0x855047, 0, -0.55, 0, 2.4, 1.82, 0.8)
  drum(g, 0x584358, 0, -1.15, 0, 1.97, 0.94, 0.87)
  drum(g, grass, 0, -0.14, 0, 2.32, 2.44, 0.32)
  for (let k = 0; k < 12; k++) {
    const a = (pi * k) / 6,
      x = Math.cos(a),
      z = Math.sin(a)
    const length = 0.55 + 0.65 * (0.5 + 0.5 * Math.sin(13 * k + 4 * i))
    rock(g, k % 3 ? 0x875551 : 0xaa6951, x * 1.6, -1.06, z * 1.6, 0.59, length * 0.88, 0.58)
    rock(g, i === 3 ? 0xa3e4ee : 0x65b23f, x * 2.08, -0.24, z * 2.08, 0.39, 0.27, 0.39)
    if (k % 4 === 0) rock(g, 0x655065, x * 2.14, -1.15 - length, z * 2.14, 0.095 + k * 0.014)
    const stalk = group(g, x * 1.99, 0, z * 1.99)
    box(stalk, 0x55a841, 0, 0.11, 0, 0.055, 0.23, 0.055)
    ball(stalk, k % 4 === 0 ? red : k % 2 ? white : gold, 0, 0.25, 0, 0.12)
  }
  tree(g, i, -1.38, -0.55, 1.14)
  tree(g, i, 1.38, -0.62, 0.92)
  tree(g, i, -1.83, 0.24, 0.64)
  for (let j = 0; j < 8; j++) {
    const x = (j % 2 ? 1 : -1) * (1.43 + j * 0.046)
    rock(g, j % 3 ? terrain[i][2] : 0x68ad43, x, 0.14, 0.53 + Math.sin(j) * 0.42, 0.34, 0.36, 0.33)
  }
  if (i === 4) {
    // Beacon tower, striped masonry, lantern gallery and windsock.
    shade(g, 0, -0.4, 1.15)
    for (let j = 0; j < 4; j++)
      drum(g, j % 2 ? red : white, 0, 0.265 + 0.53 * j, -0.55, 0.74 - 0.08 * (j + 1), 0.74 - 0.08 * j, 0.53)
    for (let j = 0; j < 2; j++) box(g, ink, 0, 0.34 + j * 1.03, 0.145 - j * 0.16, 0.23, 0.45, 0.12)
    drum(g, ink, 0, 2.18, -0.55, 0.72, 0.64, 0.18)
    drum(g, gold, 0, 2.54, -0.55, 0.46, 0.46, 0.62)
    for (let j of [-1, 1]) box(g, ink, j * 0.39, 2.54, -0.29, 0.08, 0.64, 0.08)
    drum(g, red, 0, 3, -0.55, 0.09, 0.76, 0.45)
    ball(g, gold, 0, 3.28, -0.55, 0.14)
    box(g, ink, 0.94, 0.94, -0.4, 0.05, 1.88, 0.05)
    for (let j = 0; j < 4; j++)
      drum(g, j % 2 ? white : red, 1.06 + j * 0.19, 1.79, -0.4, 0.18 - 0.025 * j, 0.155 - 0.025 * j, 0.19).rotation.z =
        pi / 2
  } else {
    // A small wooden landing deck.
    for (let j = -3; j <= 3; j++) box(g, j % 2 ? 0xe7a359 : 0xf9bd70, j * 0.354, 0.055, 0.36, 0.337, 0.1, 1.21)
  }
  return g
}

function puff(g) {
  const p = group(g)
  shade(p, 0, 0, 0.44)
  ball(p, white, 0, 0.4, 0, 0.46, 0.44, 0.44)
  for (let k of [-1, 1]) {
    ball(p, white, 0.37 * k, 0.37, 0.025, 0.17, 0.22, 0.21)
    ball(p, ink, 0.145 * k, 0.46, 0.41, 0.054, 0.084, 0.043)
    ball(p, 0xff8976, 0.24 * k, 0.35, 0.37, 0.069, 0.043, 0.045)
    ball(p, gold, 0.17 * k, 0.095, 0.15, 0.118, 0.074, 0.13)
  }
  ball(p, gold, 0, 0.37, 0.45, 0.078, 0.057, 0.05)
  ball(p, white, -0.04, 0.81, 0, 0.12, 0.17, 0.1).rotation.z = 0.6
  return p
}
function drone(root, i) {
  const g = group(root),
    c = i ? 0x0cc1be : 0xff781a
  ball(g, c, 0, 0, 0, 0.68, 0.57, 0.53)
  ball(g, ink, 0, 0.01, 0.23, 0.591, 0.405, 0.42)
  for (const k of [-1, 1]) {
    ball(g, 0xb6ffff, k * 0.2, 0.04, 0.624, 0.064, 0.125, 0.043)
    ball(g, gold, k * 0.67, 0, 0, 0.1, 0.2, 0.2)
    box(g, ink, k * 0.32, -0.51, 0, 0.11, 0.21, 0.33)
  }
  drum(g, ink, 0, 0.62, 0, 0.08, 0.08, 0.27)
  const rotor = group(g, 0, 0.76, 0)
  ball(rotor, ink, 0, 0, 0, 0.89, 0.036, 0.089)
  ball(rotor, gold, 0, 0.04, 0, 0.135, 0.11, 0.135)
  return { g, rotor }
}

export function createSky(canvas, onPick) {
  const scene = new T.Scene(),
    camera = new T.OrthographicCamera(-10, 10, 7, -7, 0.1, 120)
  const renderer = new T.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(2, devicePixelRatio))
  camera.position.set(0, 27, 42)
  camera.lookAt(0, 0, 0)
  const sunlight = new T.DirectionalLight(0xffedc8, 2.45)
  sunlight.position.set(-6, 10, 5)
  scene.add(sunlight, new T.HemisphereLight(0xfffaff, 0xffc3e6, 1.96))
  const rim = new T.DirectionalLight(0xbdefff, 1.35)
  rim.position.set(2, 4, -6)
  scene.add(rim)
  const isles = terrain.map((_, i) => island(scene, i))
  // The islands never move relative to their own trees. Bake the repeated
  // rocks, foliage and blossoms into a few instanced draws for each island.
  for (const g of isles) {
    g.updateMatrixWorld()
    for (const shape of [sphere, gem, cube]) {
      const parts = []
      g.traverse((o) => {
        if (o.geometry === shape && !o.material.transparent) parts.push(o)
      })
      const batch = new T.InstancedMesh(shape, new T.MeshStandardMaterial({ flatShading: shape === gem }), parts.length)
      parts.forEach((o, j) => {
        batch.setMatrixAt(j, o.matrixWorld)
        batch.setColorAt(j, o.material.color)
        o.removeFromParent()
      })
      g.add(batch)
    }
  }
  const crew = [drone(scene, 0), drone(scene, 1)]
  const passengers = isles.map((g) => Array.from({ length: 4 }, () => puff(g)))
  const clouds = Array.from({ length: 10 }, (_, j) => {
    const g = group(scene, 0, -7, -19 + (j % 5) * 6)
    g.scale.setScalar(0.52 + (j % 4) * 0.12)
    for (let k = -2; k <= 2; k++)
      ball(g, 0xf5ffff, k * 0.84, -Math.abs(k) * 0.35, 0, 1.19, 1.3 - 0.22 * Math.abs(k), 1.2)
    return g
  })
  const paths = crew.map((_, i) => {
    const g = group(scene)
    for (let j = 0; j < 11; j++) ball(g, i ? 0x007088 : 0xee4e14, 0, 0, 0, 0.097)
    return g
  })
  const weather = isles.slice(0, 4).map((g, i) => {
    const storm = group(g, i % 2 ? -2.28 : 2.28, 2.52, -0.96)
    ball(storm, 0x605e89, 0, 0, 0, 0.81, 0.39, 0.45)
    ball(storm, 0x8077ab, -0.25, 0.25, 0, 0.45)
    ball(storm, 0x76709d, 0.23, 0.17, 0, 0.38)
    const bolt = group(storm, 0, -0.52, 0.38)
    box(bolt, gold, 0, 0, 0, 0.15, 0.57, 0.1).rotation.z = -0.42
    box(bolt, gold, 0.14, -0.23, 0, 0.4, 0.14, 0.12)
    box(bolt, gold, 0.24, -0.44, 0, 0.14, 0.53, 0.1).rotation.z = -0.45
    const gust = group(g, 0, 1.52, 1.1)
    for (let k = 0; k < 4; k++) box(gust, white, 0, k * 0.16, 0, k % 2 ? 0.54 : 1, 0.046, 0.048)
    return { storm, bolt, gust }
  })
  let state, orders, loads, flight, aspect
  const homes = [-1, 1].map((x) => new T.Vector3(x * 0.97, 1.22, 1.36))
  function destination(p) {
    const same = orders[0] === orders[1]
    return isles[orders[p]].position.clone().add(new T.Vector3(same ? (p ? 1 : -1) * 0.84 : 0, 1.83, 0.43))
  }
  function point(p, f) {
    const v = homes[p].clone().lerp(destination(p), f)
    v.y += Math.sin(pi * f) * 1.24
    return v
  }
  function layout() {
    const w = canvas.clientWidth,
      h = canvas.clientHeight
    aspect = w / h
    const width = Math.max(18.9, aspect * 14.8)
    Object.assign(camera, { left: -width / 2, right: width / 2, top: width / aspect / 2, bottom: -width / aspect / 2 })
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    renderer.setSize(w, h, false)
    const x = Math.min(width * 0.311, 7.25),
      z = Math.min((width / aspect) * 0.33, 6.6)
    isles.forEach((g, i) => {
      if (i === 4) return
      g.position.set(i % 2 ? x : -x, i < 2 ? 0.53 : -0.37, i < 2 ? -z : z)
      const v = g.position
        .clone()
        .add(new T.Vector3(0, 2.26, 0))
        .project(camera)
      const label = document.getElementById('site' + i)
      label.style.left = (v.x + 1) * 50 + '%'
      label.style.top = (1 - v.y) * 50 + '%'
    })
  }
  new ResizeObserver(layout).observe(canvas)
  layout()
  const ray = new T.Raycaster()
  canvas.onclick = (e) => {
    const r = canvas.getBoundingClientRect()
    ray.setFromCamera(
      new T.Vector2(((e.clientX - r.left) * 2) / r.width - 1, 1 - ((e.clientY - r.top) * 2) / r.height),
      camera,
    )
    const hit = ray.intersectObjects(isles.slice(0, 4))[0]
    if (hit) {
      let o = hit.object
      for (; o.parent !== scene; o = o.parent) {}
      onPick(isles.indexOf(o))
    }
  }
  function update(s, targets) {
    state = s
    orders = targets.slice()
    loads = cargo(s, orders)
    passengers.forEach((list, i) => {
      const count = i === 4 ? Math.min(s.saved, 4) : s.islands[i].left
      list.forEach((o, j) => {
        o.visible = j < count
        o.children[0].visible = true
        isles[i].add(o)
        o.position.set(
          ((j % 3) - (Math.min(count, 3) - 1) / 2) * 0.85,
          i === 4 ? 0.02 : 0.12,
          i === 4 ? 1.18 : j === 3 ? -0.46 : 0.43,
        )
        if (j === 3) o.position.x = 0
        o.scale.setScalar(i === 4 ? 0.74 : 1)
      })
    })
  }
  function lift(o, g, j, n, f) {
    // Move from the actual deck point into the sling during the hover.
    if (o.parent !== g) {
      o.userData.deck = o.getWorldPosition(new T.Vector3())
      g.add(o)
    }
    const alpha = T.MathUtils.smoothstep(f, 0.415, 0.565)
    const source = g.worldToLocal(o.userData.deck.clone())
    o.position.copy(source).lerp(new T.Vector3((j - (n - 1) / 2) * 0.73, -1.12, 0), alpha)
    o.children[0].visible = false
    o.scale.setScalar(1 - 0.22 * alpha)
  }
  function frame(ms) {
    const t = ms * 0.001
    clouds.forEach((g, j) => (g.position.x = ((j * 13.8 + t * 0.28) % 40) - 20))
    weather.forEach(({ storm, bolt, gust }, i) => {
      const a = state.islands[i]
      storm.visible = a.left > 0 && a.end === state.turn
      storm.position.y = 2.42 + 0.15 * Math.sin(t * 2)
      bolt.visible = Math.sin(6 * t) > 0.1
      gust.visible = a.left > 0 && wind(state) === i
      gust.children.forEach((v, j) => (v.position.x = ((t * 4 + j * 1.29) % 4) - 2))
    })
    const f = flight ? Math.min(1, (ms - flight.time) / flight.duration) : 0
    const progress = 0.5 - 0.5 * Math.cos(pi * Math.min(1, Math.min(f, 1 - f) * 2.34))
    const counts = state.islands.map((a) => a.left)
    crew.forEach(({ g, rotor }, p) => {
      rotor.rotation.y = t * 22
      g.position.copy(homes[p])
      paths[p].visible = !!loads[p]
      if (loads[p]) {
        paths[p].children.forEach((dot, j) => dot.position.copy(point(p, ((j + t * 2) % 11) / 11)))
        g.position.copy(point(p, progress))
        g.rotation.z = Math.sin(f * 2 * pi) * Math.sign(-g.position.x) * 0.22
        if (f >= 0.415) {
          for (let j = 0; j < loads[p]; j++) {
            const i = orders[p],
              o = passengers[i][--counts[i]]
            lift(o, g, j, loads[p], f)
          }
        }
      }
      g.position.y += Math.sin(t * 3 + p * 2) * 0.09
    })
    for (let i = 0; i < 4; i++) {
      passengers[i].forEach((o, j) => (o.rotation.z = 0.09 * Math.sin(t * 3 + i + j)))
    }
    renderer.render(scene, camera)
    if (f === 1) {
      const done = flight.done
      flight = null
      done()
    }
    requestAnimationFrame(frame)
  }
  requestAnimationFrame(frame)
  return {
    update,
    fly: () =>
      new Promise(
        (done) =>
          (flight = {
            time: performance.now(),
            duration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 500 : 3900,
            done,
          }),
      ),
  }
}
