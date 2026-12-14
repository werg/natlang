// The hold drawn in three.js: lantern-lit rock, glinting veins, glowing moss and a lake, small dwarves
// at work, bloom over everything bright. The scene only draws what the server sends.
import * as THREE from 'three'
import { OrbitControls } from 'three/addons/controls/OrbitControls.js'
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js'
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

const WALL = 1.4
const hash = (n) => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b)
  h ^= h >>> 13
  h = Math.imul(h, 0xc2b2ae35)
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296
}
// Smooth value noise for the mountain's unexplored relief, 0 to about 1.6.
function smooth(x, y, scale, seed) {
  const fx = x / scale,
    fy = y / scale
  const x0 = Math.floor(fx),
    y0 = Math.floor(fy)
  const tx = fx - x0,
    ty = fy - y0
  const v = (a, b) => hash(a * 7919 + b * 104729 + seed)
  const sx = tx * tx * (3 - 2 * tx),
    sy = ty * ty * (3 - 2 * ty)
  return (v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx) * (1 - sy) + (v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx) * sy
}
const ridge = (x, y) => 0.15 + smooth(x, y, 7, 11) * 0.9 + smooth(x, y, 3, 5) * 0.35 + Math.max(0, (20 - y) / 20) * 0.5
const glow = (hex, k) => new THREE.Color(hex).multiplyScalar(k)

// --- procedural textures --------------------------------------------------------------------------------
function noiseTexture(size, paint) {
  const c = document.createElement('canvas')
  c.width = c.height = size
  const g = c.getContext('2d')
  paint(g, size)
  const t = new THREE.CanvasTexture(c)
  t.wrapS = t.wrapT = THREE.RepeatWrapping
  t.colorSpace = THREE.SRGBColorSpace
  t.anisotropy = 4
  return t
}
function rockTexture() {
  // Fractal value noise, tileable, with a few dark fissures: rough-hewn stone.
  return noiseTexture(256, (g, n) => {
    const img = g.createImageData(n, n)
    const lattice = (x, y, p) => hash(((x % p) + p) % p * 7919 + (((y % p) + p) % p) * 104729 + p)
    const value = (x, y, p) => {
      const x0 = Math.floor(x),
        y0 = Math.floor(y)
      const tx = x - x0,
        ty = y - y0
      const sx = tx * tx * (3 - 2 * tx),
        sy = ty * ty * (3 - 2 * ty)
      return (lattice(x0, y0, p) * (1 - sx) + lattice(x0 + 1, y0, p) * sx) * (1 - sy) + (lattice(x0, y0 + 1, p) * (1 - sx) + lattice(x0 + 1, y0 + 1, p) * sx) * sy
    }
    for (let y = 0; y < n; y++)
      for (let x = 0; x < n; x++) {
        let v = 0,
          amp = 0.5
        for (const p of [4, 8, 16, 32, 64]) {
          v += value((x / n) * p, (y / n) * p, p) * amp
          amp *= 0.55
        }
        const ridged = 1 - Math.abs(value((x / n) * 6, (y / n) * 6, 6) * 2 - 1)
        v = v * 0.9 + 0.25 - Math.pow(ridged, 12) * 0.35
        const i = (y * n + x) * 4
        img.data[i] = img.data[i + 1] = img.data[i + 2] = Math.max(0, Math.min(255, v * 230))
        img.data[i + 3] = 255
      }
    g.putImageData(img, 0, 0)
  })
}
function flagstoneTexture() {
  return noiseTexture(256, (g, n) => {
    g.fillStyle = '#3a3430'
    g.fillRect(0, 0, n, n)
    const cells = 4
    for (let cy = 0; cy < cells; cy++)
      for (let cx = 0; cx < cells; cx++) {
        const l = 38 + hash(cx * 17 + cy * 3) * 22
        g.fillStyle = `hsl(28, 8%, ${l}%)`
        const s = n / cells
        g.fillRect(cx * s + 3, cy * s + 3, s - 6, s - 6)
        for (let k = 0; k < 60; k++) {
          g.fillStyle = `rgba(0,0,0,${hash(k + cx * 100 + cy * 1000) * 0.12})`
          g.fillRect(cx * s + hash(k * 3 + cx) * s, cy * s + hash(k * 5 + cy) * s, 3, 3)
        }
      }
  })
}
function hatchTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  g.strokeStyle = 'rgba(255,255,255,0.9)'
  g.lineWidth = 4
  g.strokeRect(3, 3, 58, 58)
  g.lineWidth = 3
  g.globalAlpha = 0.45
  for (let k = -64; k < 128; k += 16) {
    g.beginPath()
    g.moveTo(k, 64)
    g.lineTo(k + 64, 0)
    g.stroke()
  }
  const t = new THREE.CanvasTexture(c)
  t.anisotropy = 4
  return t
}
function softDot() {
  const c = document.createElement('canvas')
  c.width = c.height = 64
  const g = c.getContext('2d')
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32)
  grad.addColorStop(0, 'rgba(255,255,255,1)')
  grad.addColorStop(0.3, 'rgba(255,255,255,.6)')
  grad.addColorStop(1, 'rgba(255,255,255,0)')
  g.fillStyle = grad
  g.fillRect(0, 0, 64, 64)
  return new THREE.CanvasTexture(c)
}

// --- figures --------------------------------------------------------------------------------------------
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0, ...extra })
function makeDwarf(d) {
  const g = new THREE.Group()
  const body = new THREE.Group()
  g.add(body)
  const tunic = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.24, 0.42, 12), mat(d.color))
  tunic.position.y = 0.36
  const belt = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.21, 0.05, 12), mat('#3a2616', { roughness: 0.5 }))
  belt.position.y = 0.3
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.02), mat('#d9b25a', { metalness: 0.8, roughness: 0.3 }))
  buckle.position.set(0, 0.3, 0.205)
  const legs = [-0.08, 0.08].map((x) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.16, 8), mat('#2b211b'))
    leg.position.set(x, 0.08, 0)
    return leg
  })
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 16, 12), mat('#e0ad86', { roughness: 0.6 }))
  head.position.y = 0.66
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), mat('#d38f6b'))
  nose.position.set(0, 0.65, 0.125)
  const beard = new THREE.Mesh(new THREE.ConeGeometry(0.14, 0.36, 10), mat(d.beard, { roughness: 1 }))
  beard.rotation.x = Math.PI
  beard.position.set(0, 0.5, 0.07)
  const hat = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.34, 12), mat(new THREE.Color(d.color).multiplyScalar(0.55)))
  hat.position.y = 0.87
  hat.rotation.z = 0.12
  const arm = (side) => {
    const pivot = new THREE.Group()
    pivot.position.set(side * 0.21, 0.5, 0)
    const a = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.2, 4, 8), mat(d.color))
    a.position.y = -0.13
    pivot.add(a)
    return pivot
  }
  const armR = arm(1),
    armL = arm(-1)
  const pick = new THREE.Group()
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.42, 6), mat('#6b4a2b'))
  handle.position.y = -0.2
  const blade = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.04, 0.04), mat('#aab0b8', { metalness: 0.9, roughness: 0.35 }))
  blade.position.y = -0.4
  pick.add(handle, blade)
  pick.rotation.x = -0.4
  armR.add(pick)
  const lantern = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: glow('#ffb35a', 4), toneMapped: false }))
  lantern.position.set(0, -0.3, 0.05)
  armL.add(lantern)
  const carry = new THREE.Group()
  carry.position.set(0, 1.08, 0)
  body.add(tunic, belt, buckle, ...legs, head, nose, beard, hat, armR, armL, carry)
  body.scale.setScalar(1.05)
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.32, 0.4, 32), new THREE.MeshBasicMaterial({ color: glow('#ff9a3c', 2.2), toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }))
  ring.rotation.x = -Math.PI / 2
  ring.position.y = 0.03
  ring.visible = false
  g.add(ring)
  g.userData = { body, head, armR, armL, pick, carry, ring, lantern, carrying: null, phase: hash(d.id.charCodeAt(1)) * 10 }
  g.traverse((o) => (o.userData.dwarf = d.id))
  return g
}
function makeCrawler() {
  const g = new THREE.Group()
  const shell = mat('#1b1418', { roughness: 0.35, metalness: 0.3 })
  const segs = []
  for (let k = 0; k < 5; k++) {
    const s = new THREE.Mesh(new THREE.SphereGeometry(0.16 - k * 0.018, 12, 10), shell)
    s.position.set(0, 0.16, -k * 0.2)
    s.scale.y = 0.7
    segs.push(s)
    g.add(s)
    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 4), shell)
      leg.position.set(side * 0.17, 0.1, -k * 0.2)
      leg.rotation.z = side * 1.1
      s.add(leg)
      leg.position.set(side * 0.15, -0.05, 0)
    }
  }
  const eye = new THREE.MeshBasicMaterial({ color: glow('#ff2a1a', 5), toneMapped: false })
  for (const x of [-0.06, 0.06]) {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), eye)
    e.position.set(x, 0.22, 0.13)
    g.add(e)
  }
  g.userData = { segs }
  return g
}
const planned = new THREE.MeshBasicMaterial({ color: glow('#7fd8ff', 0.9), toneMapped: false, transparent: true, opacity: 0.32, depthWrite: false })
const plannedFoot = new THREE.MeshBasicMaterial({ color: glow('#7fd8ff', 1.1), toneMapped: false, transparent: true, opacity: 0.5, depthWrite: false })
function makeStation(st) {
  const g = new THREE.Group()
  const wood = mat('#7a5232'),
    stone = mat('#6c6660', { roughness: 0.95 }),
    iron = mat('#2c2c30', { metalness: 0.7, roughness: 0.4 })
  const add = (geo, m, x, y, z) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    g.add(mesh)
    return mesh
  }
  if (st.kind === 'bed') {
    add(new THREE.BoxGeometry(0.62, 0.16, 0.92), wood, 0, 0.1, 0)
    add(new THREE.BoxGeometry(0.54, 0.08, 0.6), mat('#8a2f2f'), 0, 0.22, 0.1)
    add(new THREE.BoxGeometry(0.4, 0.08, 0.2), mat('#e8e0cc'), 0, 0.22, -0.3)
  } else if (st.kind === 'kitchen') {
    const pot = add(new THREE.SphereGeometry(0.26, 16, 10, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), iron, 0, 0.42, 0)
    pot.rotation.x = Math.PI
    pot.position.y = 0.42
    add(new THREE.CircleGeometry(0.22, 16), new THREE.MeshBasicMaterial({ color: glow('#9be27a', 1.3), toneMapped: false }), 0, 0.41, 0).rotation.x = -Math.PI / 2
    add(new THREE.ConeGeometry(0.16, 0.22, 8), new THREE.MeshBasicMaterial({ color: glow('#ff7a1a', 4), toneMapped: false }), 0, 0.12, 0)
    for (const [x, z] of [[-0.2, -0.2], [0.2, -0.2], [0, 0.25]]) add(new THREE.BoxGeometry(0.06, 0.12, 0.06), stone, x, 0.06, z)
  } else if (st.kind === 'forge') {
    add(new THREE.BoxGeometry(0.86, 0.66, 0.7), stone, 0, 0.33, -0.05)
    add(new THREE.PlaneGeometry(0.36, 0.24), new THREE.MeshBasicMaterial({ color: glow('#ff6a10', 6), toneMapped: false }), 0, 0.3, 0.31)
    add(new THREE.CylinderGeometry(0.07, 0.1, 0.5, 8), stone, 0.25, 0.9, -0.15)
    add(new THREE.BoxGeometry(0.3, 0.12, 0.14), iron, -0.35, 0.36, 0.42)
    add(new THREE.BoxGeometry(0.12, 0.3, 0.1), iron, -0.35, 0.15, 0.42)
  } else if (st.kind === 'mason') {
    add(new THREE.BoxGeometry(0.8, 0.08, 0.5), wood, 0, 0.42, 0)
    for (const [x, z] of [[-0.32, -0.18], [0.32, -0.18], [-0.32, 0.18], [0.32, 0.18]]) add(new THREE.BoxGeometry(0.06, 0.4, 0.06), wood, x, 0.2, z)
    add(new THREE.BoxGeometry(0.26, 0.22, 0.26), mat('#b9b2a6'), 0.1, 0.57, 0)
  }
  if (!st.built) {
    g.traverse((o) => o.isMesh && (o.material = planned))
    const foot = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), plannedFoot)
    foot.position.y = 0.02
    g.add(foot)
  }
  return g
}

// Item meshes, one instanced mesh per kind.
const ITEM = {
  stone: [() => new THREE.DodecahedronGeometry(0.11), mat('#8a837a', { roughness: 1 })],
  ore: [() => new THREE.DodecahedronGeometry(0.12), mat('#9a5a2e', { metalness: 0.5, roughness: 0.5, emissive: '#5a2200', emissiveIntensity: 0.4 })],
  gem: [() => new THREE.OctahedronGeometry(0.1), new THREE.MeshBasicMaterial({ color: glow('#6ff0ff', 2.2), toneMapped: false })],
  wood: [() => new THREE.CylinderGeometry(0.06, 0.06, 0.34, 8).rotateZ(Math.PI / 2), mat('#8a5a32')],
  mushroom: [() => new THREE.SphereGeometry(0.09, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#5fffc8', 1.6), toneMapped: false })],
  meal: [() => new THREE.CylinderGeometry(0.11, 0.07, 0.07, 12), mat('#c98b4a', { emissive: '#6a2a00', emissiveIntensity: 0.5 })],
  ingot: [() => new THREE.BoxGeometry(0.22, 0.07, 0.1), mat('#e0b25a', { metalness: 1, roughness: 0.25, emissive: '#3a2400' })],
  block: [() => new THREE.BoxGeometry(0.16, 0.16, 0.16), mat('#cfc6b4', { roughness: 0.9 })],
  jewel: [() => new THREE.OctahedronGeometry(0.11), new THREE.MeshBasicMaterial({ color: glow('#ff5fd2', 3), toneMapped: false })],
}
const ITEM_COLORS = { stone: '#8a837a', ore: '#c8743a', gem: '#6ff0ff', wood: '#a06a3a', mushroom: '#5fffc8', meal: '#e0a060', ingot: '#e0b25a', block: '#cfc6b4', jewel: '#ff5fd2' }
export { ITEM_COLORS }

// --- the scene ------------------------------------------------------------------------------------------
export function createScene(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.3
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#060506')
  scene.fog = new THREE.FogExp2('#070607', 0.011)
  const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 400)
  camera.position.set(25.5, 23, 43)
  const controls = new OrbitControls(camera, canvas)
  controls.target.set(25.5, 0, 24.5)
  controls.enableDamping = true
  controls.dampingFactor = 0.08
  controls.maxPolarAngle = 1.2
  controls.minDistance = 8
  controls.maxDistance = 80
  controls.screenSpacePanning = false
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }

  const composer = new EffectComposer(renderer)
  composer.addPass(new RenderPass(scene, camera))
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.9, 0.55, 0.82)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())

  const hemi = new THREE.HemisphereLight('#5a6a8a', '#1a1210', 0.55)
  const moon = new THREE.DirectionalLight('#8aa0d0', 0.35)
  moon.position.set(-20, 40, 30)
  const sun = new THREE.DirectionalLight('#ffe2b0', 0)
  sun.position.set(40, 30, 80)
  sun.target.position.set(28, 0, 36)
  scene.add(hemi, moon, sun, sun.target)
  const pool = []
  for (let k = 0; k < 14; k++) {
    const l = new THREE.PointLight('#ffb060', 0, 8, 1.6)
    scene.add(l)
    pool.push(l)
  }

  const rockTex = rockTexture()
  const floorTex = flagstoneTexture()
  let W = 56,
    H = 40
  const cap = 56 * 40
  const rocks = new THREE.InstancedMesh(new RoundedBoxGeometry(1, WALL, 1, 2, 0.09), new THREE.MeshStandardMaterial({ map: rockTex, bumpMap: rockTex, bumpScale: 2.5, roughness: 0.92 }), cap)
  const ground = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.1, 1), new THREE.MeshStandardMaterial({ map: floorTex, roughness: 0.85 }), cap)
  const sparkles = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.07), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), cap * 3)
  const hatch = hatchTexture()
  const markMat = new THREE.MeshBasicMaterial({ color: glow('#ffa030', 1.15), map: hatch, toneMapped: false, transparent: true, opacity: 0.7, depthWrite: false })
  const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2), markMat, cap)
  const dragMarks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#ffc060', 1.3), map: hatch, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false }), cap)
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.12, 0.5, 6), mat('#4a3020'), 400)
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1.3, 7), mat('#1f4a2c', { roughness: 0.9 }), 400)
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 6), mat('#cfe8d8'), cap)
  const capMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), cap)
  for (const m of [rocks, ground, sparkles, marks, dragMarks, trunk, crown, stem, capMesh]) {
    m.count = 0
    m.frustumCulled = false
    scene.add(m)
  }
  const waterMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 vXZ; void main(){ vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float time; varying vec2 vXZ;
      void main(){
        float a = sin(vXZ.x*2.1 + time*0.9) * sin(vXZ.y*1.7 - time*0.7);
        float b = sin((vXZ.x+vXZ.y)*3.3 - time*1.3);
        float c = smoothstep(0.55, 1.0, a*0.6 + b*0.5);
        vec3 deep = vec3(0.02, 0.10, 0.14);
        vec3 lit = vec3(0.25, 0.85, 1.0);
        gl_FragColor = vec4(deep + lit*c*0.9, 0.86);
      }`,
  })
  let water = null

  // Particles: dust, sparks, embers and spores share one buffer.
  const MAXP = 1400
  const ppos = new Float32Array(MAXP * 3),
    pcol = new Float32Array(MAXP * 3),
    pvel = new Float32Array(MAXP * 3),
    plife = new Float32Array(MAXP),
    pgrav = new Float32Array(MAXP)
  const pgeo = new THREE.BufferGeometry()
  pgeo.setAttribute('position', new THREE.BufferAttribute(ppos, 3))
  pgeo.setAttribute('color', new THREE.BufferAttribute(pcol, 3))
  const points = new THREE.Points(pgeo, new THREE.PointsMaterial({ size: 0.13, map: softDot(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }))
  points.frustumCulled = false
  scene.add(points)
  let pnext = 0
  function emit(x, y, z, color, n, { speed = 1, up = 1, grav = 4, life = 1, spread = 0.3 } = {}) {
    const c = new THREE.Color(color)
    for (let k = 0; k < n; k++) {
      const i = pnext++ % MAXP
      ppos.set([x + (Math.random() - 0.5) * spread, y, z + (Math.random() - 0.5) * spread], i * 3)
      pvel.set([(Math.random() - 0.5) * speed, Math.random() * up * speed + up * 0.3, (Math.random() - 0.5) * speed], i * 3)
      pcol.set([c.r, c.g, c.b], i * 3)
      plife[i] = life * (0.6 + Math.random() * 0.6)
      pgrav[i] = grav
    }
  }

  // Selection and hover.
  const hover = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(1.02, WALL + 0.04, 1.02)), new THREE.LineBasicMaterial({ color: glow('#ffe0a0', 1.5), toneMapped: false }))
  hover.visible = false
  const drag = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#ffa030', 1.2), toneMapped: false, transparent: true, opacity: 0.25, depthWrite: false }))
  drag.visible = false
  const cursor = new THREE.Mesh(new THREE.TorusGeometry(0.35, 0.04, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#7fd8ff', 2), toneMapped: false }))
  cursor.visible = false
  const pile = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#e8d8b0', transparent: true, opacity: 0.07, depthWrite: false }))
  const pileEdge = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), new THREE.LineBasicMaterial({ color: '#e8d8b0', transparent: true, opacity: 0.35 }))
  scene.add(hover, drag, cursor, pile, pileEdge)
  // A ghost of the station under the pointer while a build tool is held.
  const ghosts = {}
  const ghostMat = { ok: glow('#7fd8ff', 1.8), short: glow('#ffb347', 1.6), bad: glow('#ff4a3a', 1.6) }
  const ghostMaterial = new THREE.MeshBasicMaterial({ color: ghostMat.ok, toneMapped: false, transparent: true, opacity: 0.35, depthWrite: false })
  const ghostRing = new THREE.Mesh(new THREE.RingGeometry(0.46, 0.54, 4, 1).rotateX(-Math.PI / 2).rotateY(Math.PI / 4), new THREE.MeshBasicMaterial({ color: ghostMat.ok, toneMapped: false, transparent: true, opacity: 0.9, side: THREE.DoubleSide }))
  ghostRing.visible = false
  scene.add(ghostRing)
  function ghost(kind) {
    if (ghosts[kind]) return ghosts[kind]
    const g = makeStation({ kind, built: true, x: 0, y: 0 })
    g.traverse((o) => o.isMesh && (o.material = ghostMaterial))
    g.visible = false
    scene.add(g)
    return (ghosts[kind] = g)
  }

  const items = {}
  for (const [kind, [geo, m]] of Object.entries(ITEM)) {
    items[kind] = new THREE.InstancedMesh(geo(), m, 800)
    items[kind].count = 0
    items[kind].frustumCulled = false
    scene.add(items[kind])
  }
  const dwarves = new Map(),
    crawlers = new Map(),
    stations = new Map()
  let tileOfRock = []
  let top = new Float32Array(56 * 40)
  let lastTiles = null,
    reached = null,
    cutoff = 0
  let following = null
  let focusGoal = null
  let state = null
  let version = -1
  let selected = null
  const heard = new Set()
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    sc = new THREE.Vector3(1, 1, 1),
    col = new THREE.Color()
  const place = (mesh, n, x, y, z, s = 1, ry = 0, sy = s) => {
    q.setFromAxisAngle(v.set(0, 1, 0), ry)
    m4.compose(new THREE.Vector3(x, y, z), q, sc.set(s, sy, s))
    mesh.setMatrixAt(n, m4)
  }

  function rebuildMap(s) {
    const { tiles, seen, marks: marked } = s.map
    W = s.W
    H = s.H
    let r = 0,
      gr = 0,
      sp = 0,
      tr = 0,
      cr = 0,
      mk = 0
    tileOfRock = []
    lastTiles = s.map
    top = new Float32Array(W * H)
    // Which marked rock a dwarf can reach: open floor joined to the hall, then marked rock touching it, and so on.
    const reach = (reached = new Uint8Array(W * H))
    const open = (t) => ['floor', 'moss', 'grass', 'stump', 'crack'].includes(t)
    const queue = [26 * W + 28]
    reach[queue[0]] = 1
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q],
        cx = i % W,
        cy = (i / W) | 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx,
          ny = cy + dy
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue
        const n = ny * W + nx
        if (reach[n]) continue
        if (open(tiles[n]) || (marked[n] && open(tiles[i])) || (marked[n] && marked[i])) {
          reach[n] = 1
          queue.push(n)
        }
      }
    }
    cutoff = 0
    const solid = (x, y) => x < 0 || y < 0 || x >= W || y >= H || ['rock', 'copper', 'iron', 'gem', 'bedrock'].includes(tiles[y * W + x]) || !seen[y * W + x]
    const waterTiles = []
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const t = tiles[i]
        const h = hash(i)
        if (!seen[i] || ['rock', 'copper', 'iron', 'gem', 'bedrock'].includes(t)) {
          const relief = seen[i] ? 1 + (h - 0.5) * 0.08 : 1 + ridge(x, y) * Math.min(1, Math.max(0, (34 - y) / 8)) * 0.6
          place(rocks, r, x, (WALL * relief) / 2, y, 1, 0, relief)
          top[i] = WALL * relief
          const vein = ['copper', 'iron', 'gem'].includes(t)
          // Veins show faintly through the unexplored rock, so the overseer knows where digging pays.
          if (!seen[i] && vein) col.setHSL(t === 'copper' ? 0.07 : t === 'iron' ? 0.6 : 0.8, 0.5, 0.15 + h * 0.04)
          else if (!seen[i]) col.setHSL(0.62, 0.08, 0.09 + ridge(x, y) * 0.04 + h * 0.025)
          else if (t === 'copper') col.setHSL(0.06, 0.45, 0.3 + h * 0.06)
          else if (t === 'iron') col.setHSL(0.6, 0.12, 0.3 + h * 0.06)
          else if (t === 'gem') col.setHSL(0.78, 0.3, 0.25 + h * 0.05)
          else if (t === 'bedrock') col.setHSL(0.7, 0.05, 0.08)
          else col.setHSL(0.08, 0.1, 0.32 + h * 0.1)
          rocks.setColorAt(r, col)
          tileOfRock[r++] = i
          if (!seen[i] && vein)
            for (let k = 0; k < 2; k++) {
              place(sparkles, sp, x + (hash(i * 3 + k) - 0.5) * 0.7, WALL * relief + 0.02, y + (hash(i * 5 + k) - 0.5) * 0.7, 0.45 + hash(i + k) * 0.35, h * 6)
              sparkles.setColorAt(sp++, t === 'copper' ? glow('#ff9a40', 0.9) : t === 'iron' ? glow('#b8d4ff', 0.75) : glow('#e070ff', 1.1))
            }
          if (seen[i] && vein) {
            const c = t === 'copper' ? glow('#ff9a40', 2.4) : t === 'iron' ? glow('#b8d4ff', 2) : glow('#e070ff', 3.2)
            for (let k = 0; k < 3; k++) {
              const side = Math.floor(hash(i * 3 + k) * 5)
              const a = (hash(i * 7 + k) - 0.5) * 0.7,
                b = (hash(i * 11 + k) - 0.5) * 0.7
              const [px, py, pz] = side === 0 ? [x + a, WALL + 0.02 + (h - 0.5) * 0.12, y + b] : side === 1 ? [x + 0.51, 0.3 + (b + 0.35) * 1.4, y + a] : side === 2 ? [x - 0.51, 0.3 + (b + 0.35) * 1.4, y + a] : side === 3 ? [x + a, 0.3 + (b + 0.35) * 1.4, y + 0.51] : [x + a, 0.3 + (b + 0.35) * 1.4, y - 0.51]
              place(sparkles, sp, px, py, pz, 0.6 + hash(i + k) * 0.8, h * 6)
              sparkles.setColorAt(sp++, c)
            }
          }
          if (marked[i]) {
            place(marks, mk, x, WALL * relief + 0.04, y)
            marks.setColorAt(mk++, reach[i] ? col.setRGB(1, 1, 1) : col.setRGB(0.25, 0.3, 0.4))
            if (!reach[i]) cutoff++
          }
          continue
        }
        if (t === 'water') {
          waterTiles.push([x, y])
          place(ground, gr, x, -0.25, y)
          ground.setColorAt(gr++, col.set('#05080a'))
          continue
        }
        place(ground, gr, x, -0.05 + (t === 'grass' || t === 'tree' || t === 'stump' ? 0.02 + h * 0.04 : 0), y)
        // Floor beside walls is darker: a cheap ambient occlusion.
        let walls = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && solid(x + dx, y + dy)) walls++
        const ao = 1 - walls * 0.07
        if (t === 'grass' || t === 'tree' || t === 'stump') col.setHSL(0.26 + h * 0.04, 0.42, 0.27 + h * 0.08)
        else if (t === 'moss') col.setHSL(0.42, 0.45, 0.14 + h * 0.04)
        else if (t === 'crack') col.copy(glow('#ff3a10', 1.4 + h))
        else col.setHSL(0.08, 0.08, 0.36 + h * 0.08)
        ground.setColorAt(gr++, col.multiplyScalar(t === 'crack' ? 1 : ao))
        if (t === 'tree') {
          place(trunk, tr++, x, 0.25, y, 1)
          place(crown, cr++, x, 1.05 + h * 0.2, y, 0.8 + h * 0.4, h * 6)
        }
        if (t === 'stump') place(trunk, tr++, x, 0.1, y, 1.2, 0, 0.3)
      }
    rocks.count = r
    ground.count = gr
    sparkles.count = sp
    marks.count = mk
    trunk.count = tr
    crown.count = cr
    for (const m of [rocks, ground, sparkles, marks, trunk, crown]) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    if (water) (scene.remove(water), water.geometry.dispose())
    if (waterTiles.length) {
      const geos = []
      const pos = []
      for (const [x, y] of waterTiles) pos.push(x - 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y + 0.5, x - 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y + 0.5, x - 0.5, -0.12, y + 0.5)
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      water = new THREE.Mesh(g, waterMat)
      scene.add(water)
      void geos
    }
  }

  function rebuildRipe(s) {
    let n = 0
    for (const i of s.ripe) {
      if (!state?.mapCache?.seen?.[i]) continue
      const x = i % W,
        y = Math.floor(i / W)
      for (let k = 0; k < 2; k++) {
        const ox = (hash(i * 5 + k) - 0.5) * 0.6,
          oz = (hash(i * 9 + k) - 0.5) * 0.6
        const s2 = 0.7 + hash(i + k * 3) * 0.6
        place(stem, n, x + ox, 0.1 * s2, y + oz, s2)
        place(capMesh, n, x + ox, 0.2 * s2, y + oz, s2)
        capMesh.setColorAt(n, col.copy(glow(k ? '#5fffc8' : '#7fd8ff', 1.4 + hash(i) * 1.2)))
        n++
      }
    }
    stem.count = capMesh.count = n
    stem.instanceMatrix.needsUpdate = capMesh.instanceMatrix.needsUpdate = true
    if (capMesh.instanceColor) capMesh.instanceColor.needsUpdate = true
  }

  function rebuildItems(s) {
    const counts = {}
    const perTile = {}
    for (const [, kind, x, y, held] of s.items) {
      if (held || !items[kind]) continue
      const key = y * W + x
      const k = (perTile[key] = (perTile[key] ?? -1) + 1)
      const n = (counts[kind] = (counts[kind] ?? -1) + 1)
      if (n >= 800) continue
      const ox = ((k % 3) - 1) * 0.26,
        oz = ((Math.floor(k / 3) % 3) - 1) * 0.26,
        oy = Math.floor(k / 9) * 0.14
      place(items[kind], n, x + ox, 0.1 + oy, y + oz, 1, hash(key + k) * 6)
    }
    for (const [kind, mesh] of Object.entries(items)) {
      mesh.count = Math.min(800, (counts[kind] ?? -1) + 1)
      mesh.instanceMatrix.needsUpdate = true
    }
  }

  function syncStations(s) {
    const live = new Set()
    for (const st of s.stations) {
      const key = st.id + (st.built ? ':b' : ':s')
      live.add(key)
      if (!stations.has(key)) {
        const g = makeStation(st)
        g.position.set(st.x, 0, st.y)
        g.rotation.y = hash(st.x * 31 + st.y) > 0.5 ? 0 : Math.PI / 2
        scene.add(g)
        stations.set(key, g)
        if (st.built) emit(st.x, 0.5, st.y, '#ffe0a0', 30, { speed: 2, up: 1.5, grav: 3, life: 1.2, spread: 0.8 })
      }
    }
    for (const [key, g] of stations) if (!live.has(key)) (scene.remove(g), stations.delete(key))
  }

  function syncDwarves(s) {
    const live = new Set()
    for (const d of s.dwarves) {
      if (d.dead) continue
      live.add(d.id)
      let g = dwarves.get(d.id)
      if (!g) {
        g = makeDwarf(d)
        g.position.set(d.x, 0, d.y)
        scene.add(g)
        dwarves.set(d.id, g)
      }
      g.userData.info = d
      g.userData.goal = new THREE.Vector3(d.x, 0, d.y)
      const ud = g.userData
      if (ud.carrying !== d.carrying) {
        ud.carry.clear()
        if (d.carrying && ITEM[d.carrying]) {
          const [geo, m] = ITEM[d.carrying]
          ud.carry.add(new THREE.Mesh(geo(), m))
        }
        ud.carrying = d.carrying
      }
    }
    for (const [id, g] of dwarves) if (!live.has(id)) (scene.remove(g), dwarves.delete(id))
    const liveC = new Set()
    for (const c of s.crawlers) {
      liveC.add(c.id)
      let g = crawlers.get(c.id)
      if (!g) {
        g = makeCrawler()
        g.position.set(c.x, 0, c.y)
        scene.add(g)
        crawlers.set(c.id, g)
      }
      g.userData.goal = new THREE.Vector3(c.x, 0, c.y)
    }
    for (const [id, g] of crawlers) if (!liveC.has(id)) (emit(g.position.x, 0.3, g.position.z, '#ff4020', 40, { speed: 2.4, up: 1.2, life: 0.9 }), scene.remove(g), crawlers.delete(id))
  }

  function sounds(s) {
    for (const snd of s.sounds) {
      const key = snd.kind + snd.x + ',' + snd.y + '@' + snd.t
      if (heard.has(key)) continue
      heard.add(key)
      const g = [...dwarves.values()].find((d) => d.userData.info.x === snd.x && d.userData.info.y === snd.y)
      const tx = g?.userData.info.target
      const [x, z] = tx != null ? [tx % W, Math.floor(tx / W)] : [snd.x, snd.y]
      if (snd.kind === 'pick') emit((x + snd.x) / 2, 0.6, (z + snd.y) / 2, '#c8a882', 6, { speed: 1.2, up: 1, life: 0.7 })
      if (snd.kind === 'rubble') emit(x, 0.5, z, '#a89070', 40, { speed: 2, up: 1.6, life: 1.2, spread: 0.9 })
      if (snd.kind === 'anvil') emit(snd.x, 0.6, snd.y, '#ffb040', 14, { speed: 2.6, up: 2, grav: 7, life: 0.6 })
      if (snd.kind === 'sizzle') emit(snd.x, 0.6, snd.y, '#cfe8ff', 4, { speed: 0.3, up: 0.6, grav: -0.3, life: 1.5 })
      if (snd.kind === 'clash') emit(snd.x, 0.6, snd.y, '#ffffff', 10, { speed: 2.2, up: 1.5, grav: 6, life: 0.4 })
      if (snd.kind === 'timber') emit(snd.x, 0.8, snd.y, '#6fbf5a', 20, { speed: 1.6, up: 1.2, grav: 2, life: 1.3 })
      if (snd.kind === 'hiss') emit(snd.x, 0.6, snd.y, '#ff3020', 8, { speed: 1, up: 1, life: 0.6 })
    }
    if (heard.size > 400) heard.clear()
  }

  // --- per-frame ----------------------------------------------------------------------------------------
  let time = 0
  function lights() {
    const candidates = []
    for (const g of dwarves.values()) candidates.push({ pos: v.clone().copy(g.position).setY(1.1), color: '#ffb060', i: 5.5, d: 8.5 })
    for (const [key, g] of stations) {
      if (!key.endsWith(':b')) continue
      const forge = g.children.length > 4 && g.children.some((c) => c.geometry?.type === 'PlaneGeometry')
      const kitchen = !forge && g.children.some((c) => c.geometry?.type === 'ConeGeometry')
      if (forge || kitchen) candidates.push({ pos: g.position.clone().setY(0.8), color: forge ? '#ff7a2a' : '#ff9a4a', i: (forge ? 7 : 4) * (0.85 + 0.15 * Math.sin(time * 13 + g.position.x) * Math.sin(time * 7.3)), d: 7 })
    }
    if (state?.mapCache?.seen?.[3 * W + 28]) candidates.push({ pos: new THREE.Vector3(28, 0.6, 3), color: '#ff3010', i: 6 + Math.sin(time * 2) * 1.5, d: 10 })
    candidates.push({ pos: new THREE.Vector3(28, 1.2, 30), color: '#ffcf8a', i: 3, d: 9 })
    const focus = controls.target
    candidates.sort((a, b) => a.pos.distanceTo(focus) - b.pos.distanceTo(focus))
    pool.forEach((l, k) => {
      const c = candidates[k]
      if (!c) return void (l.intensity = 0)
      l.position.copy(c.pos)
      l.color.set(c.color)
      l.intensity = c.i
      l.distance = c.d
    })
  }
  function animate(dt) {
    time += dt
    waterMat.uniforms.time.value = time
    markMat.opacity = 0.6 + 0.2 * Math.sin(time * 3)
    const speed = state?.speed ?? 1
    for (const g of dwarves.values()) {
      const ud = g.userData,
        d = ud.info
      const before = g.position.clone()
      g.position.lerp(ud.goal, Math.min(1, dt * 4.5 * speed))
      const moving = before.distanceTo(g.position) > 0.002
      const t = time * (moving ? 1 : 1) + ud.phase
      const face = moving ? Math.atan2(g.position.x - before.x, g.position.z - before.z) : d.target != null ? Math.atan2((d.target % W) - g.position.x, Math.floor(d.target / W) - g.position.z) : ud.face ?? 0
      ud.face = face
      let dr = face - g.rotation.y
      dr = Math.atan2(Math.sin(dr), Math.cos(dr))
      g.rotation.y += dr * Math.min(1, dt * 10)
      const { body, armR, armL, head, pick, ring } = ud
      body.rotation.set(0, 0, 0)
      body.position.set(0, 0, 0)
      armL.rotation.set(0, 0, 0)
      armR.rotation.set(0, 0, 0)
      head.rotation.set(0, 0, 0)
      pick.visible = ['dig', 'chop', 'build', 'fight', 'harvest', 'craft'].includes(d.doing)
      ring.visible = selected === d.id
      ring.scale.setScalar(1 + Math.sin(time * 4) * 0.06)
      if (moving) {
        body.position.y = Math.abs(Math.sin(t * 11)) * 0.05
        armR.rotation.x = Math.sin(t * 11) * 0.6
        armL.rotation.x = -Math.sin(t * 11) * 0.6
      } else if (d.doing === 'sleep') {
        body.rotation.x = -Math.PI / 2
        body.position.set(0, 0.15, 0.35)
      } else if (['dig', 'chop', 'fight', 'build', 'craft'].includes(d.doing) && d.working) {
        const rate = d.doing === 'fight' ? 16 : 8
        armR.rotation.x = -2.2 + (Math.sin(t * rate) * 0.5 + 0.5) * 2.0
        body.rotation.x = Math.sin(t * rate) * 0.08
      } else if (d.doing === 'harvest' && d.working) {
        body.rotation.x = 0.45
        armR.rotation.x = -0.9 + Math.sin(t * 6) * 0.3
      } else if (d.doing === 'eat' && d.working) {
        armR.rotation.x = -2.1 + Math.sin(t * 9) * 0.25
      } else if (d.doing === 'ponder' || d.writing) {
        head.rotation.z = Math.sin(t * 1.5) * 0.15
        armR.rotation.x = -1.6
        armR.rotation.z = 0.5
      } else {
        body.position.y = Math.sin(t * 2) * 0.01
        armL.rotation.x = Math.sin(t * 1.3) * 0.05
      }
    }
    for (const g of crawlers.values()) {
      g.position.lerp(g.userData.goal, Math.min(1, dt * 3 * speed))
      const dir = v.copy(g.userData.goal).sub(g.position)
      if (dir.lengthSq() > 0.0004) g.rotation.y = Math.atan2(dir.x, dir.z)
      g.userData.segs.forEach((s, k) => (s.position.x = Math.sin(time * 9 - k * 0.9) * 0.05))
    }
    // Particles.
    for (let i = 0; i < MAXP; i++) {
      if (plife[i] <= 0) continue
      plife[i] -= dt
      pvel[i * 3 + 1] -= pgrav[i] * dt
      ppos[i * 3] += pvel[i * 3] * dt
      ppos[i * 3 + 1] += pvel[i * 3 + 1] * dt
      ppos[i * 3 + 2] += pvel[i * 3 + 2] * dt
      if (ppos[i * 3 + 1] < 0.02) ((ppos[i * 3 + 1] = 0.02), (pvel[i * 3 + 1] *= -0.3))
      if (plife[i] <= 0) ppos[i * 3 + 1] = -999
      else if (plife[i] < 0.3) for (let c = 0; c < 3; c++) pcol[i * 3 + c] *= 0.92
    }
    pgeo.attributes.position.needsUpdate = true
    pgeo.attributes.color.needsUpdate = true
    // Ambient emitters: spores over seen moss, embers at the crack, forge sparks.
    if (state?.mapCache) {
      const seen = state.mapCache.seen
      if (Math.random() < dt * 6 && seen[19 * W + 46]) emit(40 + Math.random() * 12, 0.2, 14 + Math.random() * 10, Math.random() < 0.5 ? '#5fffc8' : '#7fd8ff', 1, { speed: 0.15, up: 0.25, grav: -0.02, life: 6 })
      if (Math.random() < dt * 5 && seen[3 * W + 28]) emit(25 + Math.random() * 7, 0.1, 3, '#ff5020', 1, { speed: 0.2, up: 0.7, grav: -0.1, life: 2.5 })
      for (const [key, g] of stations) if (key.endsWith(':b') && g.children.some((c) => c.geometry?.type === 'PlaneGeometry') && Math.random() < dt * 3) emit(g.position.x, 0.9, g.position.z, '#ffa040', 1, { speed: 0.3, up: 1.2, grav: 0.4, life: 1.4 })
    }
    if (Math.random() < dt * 4) emit(20 + Math.random() * 16, 0.4 + Math.random() * 2, 34 + Math.random() * 6, '#fff0c8', 1, { speed: 0.1, up: 0.05, grav: -0.02, life: 4 })
    if (following) {
      const g = dwarves.get(following)
      if (g) focusGoal = g.position.clone().setY(0)
      else following = null
    }
    if (focusGoal) {
      const delta = v.copy(focusGoal).sub(controls.target).setY(0)
      const k = Math.min(1, dt * (following ? 3 : 6))
      if (delta.lengthSq() < 0.0004 && !following) focusGoal = null
      delta.multiplyScalar(k)
      controls.target.add(delta)
      camera.position.add(delta)
    }
    // Keep the view over the mountain rather than the void beyond the map.
    const cx = Math.max(4, Math.min(W - 4, controls.target.x)),
      cz = Math.max(3, Math.min(H - 9, controls.target.z))
    if (cx !== controls.target.x || cz !== controls.target.z) {
      const d = v.set(cx - controls.target.x, 0, cz - controls.target.z)
      controls.target.add(d)
      camera.position.add(d)
    }
    ghostRing.rotation.y = time * 0.8
    lights()
    controls.update()
    composer.render()
  }

  function setSky(s) {
    const hour = s.hour + (s.t % 15) / 15
    const day = Math.max(0, Math.sin(((hour - 5) / 15) * Math.PI))
    sun.intensity = 2.2 * day
    sun.color.setHSL(0.09, 0.6, 0.55 + day * 0.3)
    hemi.intensity = 0.55 + day * 0.25
    moon.intensity = 0.4 + (1 - day) * 0.2
    crown.material.emissive = crown.material.emissive ?? new THREE.Color()
    crown.material.emissive.setHSL(0.3, 0.5, 0.02 + day * 0.05)
  }

  return {
    camera,
    renderer,
    resize() {
      const w = innerWidth,
        h = innerHeight
      renderer.setSize(w, h, false)
      composer.setSize(w, h)
      bloom.setSize(w, h)
      camera.aspect = w / h
      camera.updateProjectionMatrix()
    },
    update(s) {
      if (s.map) ((state = { ...(state ?? {}), mapCache: s.map }), rebuildMap(s))
      state = { ...s, mapCache: s.map ?? state?.mapCache }
      if (s.version !== version || !this._ripe || this._ripe !== s.ripe.join(',')) {
        this._ripe = s.ripe.join(',')
        rebuildRipe(s)
      }
      version = s.version
      rebuildItems(s)
      syncStations(s)
      syncDwarves(s)
      sounds(s)
      setSky(s)
      const p = s.stockpile
      pile.position.set((p.x0 + p.x1) / 2, 0.02, (p.y0 + p.y1) / 2)
      pile.scale.set(p.x1 - p.x0 + 1, 1, p.y1 - p.y0 + 1)
      pileEdge.position.copy(pile.position)
      pileEdge.scale.copy(pile.scale)
    },
    frame: animate,
    select(id) {
      selected = id
    },
    /** Glide the camera to a tile. */
    focus(x, y) {
      following = null
      focusGoal = new THREE.Vector3(x, 0, y)
    },
    /** Keep the camera on a dwarf until the overseer pans away. */
    follow(id) {
      following = id
    },
    get following() {
      return following
    },
    pan(dx, dz) {
      following = null
      focusGoal = null
      const forward = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0).normalize()
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0))
      const delta = right.multiplyScalar(dx).add(forward.multiplyScalar(dz))
      controls.target.add(delta)
      camera.position.add(delta)
    },
    setTool(tool) {
      controls.mouseButtons.LEFT = tool === 'look' ? THREE.MOUSE.PAN : null
      hover.material.color.copy(tool === 'dig' ? glow('#ffa030', 1.6) : glow('#ffe0a0', 1.5))
      if (!['bed', 'kitchen', 'forge', 'mason'].includes(tool)) this.preview(null)
    },
    /** Show the station a build tool would place at a tile: ok, short of materials, or bad (no floor). */
    preview(kind, x, y, look = 'ok') {
      for (const g of Object.values(ghosts)) g.visible = false
      ghostRing.visible = false
      if (!kind || x == null) return
      const g = ghost(kind)
      g.visible = look !== 'bad'
      g.position.set(x, 0, y)
      ghostMaterial.color.copy(ghostMat[look])
      ghostRing.material.color.copy(ghostMat[look])
      ghostRing.position.set(x, 0.05, y)
      ghostRing.visible = true
    },
    /** A burst of light where something was placed or happened. */
    burst(x, y, color = '#ffd27a', n = 40) {
      emit(x, 0.4, y, color, n, { speed: 2.2, up: 1.6, grav: 3, life: 1.1, spread: 0.8 })
    },
    /** Screen position of a world point (tile x, height, tile y), or null when behind the camera. */
    project(x, h, y) {
      const p = new THREE.Vector3(x, h, y).project(camera)
      if (p.z > 1) return null
      return { x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, far: camera.position.distanceTo(new THREE.Vector3(x, 0, y)) }
    },
    /** The tile and dwarf under a pointer event. */
    pick(event) {
      const ray = new THREE.Raycaster()
      ray.setFromCamera(new THREE.Vector2((event.clientX / innerWidth) * 2 - 1, -(event.clientY / innerHeight) * 2 + 1), camera)
      const hitD = ray.intersectObjects([...dwarves.values()], true)[0]
      const dwarf = hitD?.object.userData.dwarf ?? null
      const hitR = ray.intersectObject(rocks)[0]
      const ground = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      let tile = null
      if (hitR && hitR.instanceId != null) tile = tileOfRock[hitR.instanceId]
      else if (ground) {
        const x = Math.round(ground.x),
          y = Math.round(ground.z)
        if (x >= 0 && y >= 0 && x < W && y < H) tile = y * W + x
      }
      return { dwarf, tile, x: tile == null ? null : tile % W, y: tile == null ? null : Math.floor(tile / W) }
    },
    hover(tile, show = true) {
      hover.visible = tile != null && show
      if (tile != null) {
        const h = top[tile] || 0.12
        hover.scale.set(1, h / (WALL + 0.04), 1)
        hover.position.set(tile % W, h / 2, Math.floor(tile / W))
      }
    },
    drag(rect) {
      dragMarks.count = 0
      if (!rect || !lastTiles) return
      let n = 0
      for (let y = Math.min(rect.y0, rect.y1); y <= Math.max(rect.y0, rect.y1); y++)
        for (let x = Math.min(rect.x0, rect.x1); x <= Math.max(rect.x0, rect.x1); x++) {
          const i = y * W + x
          if (!['rock', 'copper', 'iron', 'gem'].includes(lastTiles.tiles[i])) continue
          place(dragMarks, n++, x, top[i] + 0.07, y)
        }
      dragMarks.count = n
      dragMarks.instanceMatrix.needsUpdate = true
      dragMarks.material.color.copy(rect.off ? glow('#7fd8ff', 1.3) : glow('#ffa030', 1.3))
    },
    /** Whether a dwarf can reach a tile (open floor joined to the hall, or marked rock leading from it). */
    reached(i) {
      return !!reached?.[i]
    },
    /** How many marked tiles no dwarf can reach yet. */
    get cutoff() {
      return cutoff
    },
    cursor(at) {
      cursor.visible = !!at
      if (at) cursor.position.set(at[0], 0.08, at[1])
    },
    /** Screen positions of the dwarves' heads, for labels. */
    heads() {
      const out = []
      for (const g of dwarves.values()) {
        const p = g.position.clone().setY(g.userData.info.doing === 'sleep' ? 0.6 : 1.3).project(camera)
        if (p.z > 1) continue
        out.push({ d: g.userData.info, x: ((p.x + 1) / 2) * innerWidth, y: ((1 - p.y) / 2) * innerHeight, far: camera.position.distanceTo(g.position) })
      }
      return out
    },
  }
}
