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
function crackTexture() {
  const c = document.createElement('canvas')
  c.width = c.height = 128
  const g = c.getContext('2d')
  g.clearRect(0, 0, 128, 128)
  g.lineCap = 'round'
  g.lineJoin = 'round'
  // Soft amber hazard glow under fractures
  const rad = g.createRadialGradient(64, 64, 4, 64, 64, 58)
  rad.addColorStop(0, 'rgba(255, 165, 40, 0.42)')
  rad.addColorStop(0.6, 'rgba(255, 110, 20, 0.16)')
  rad.addColorStop(1, 'rgba(255, 80, 10, 0)')
  g.fillStyle = rad
  g.fillRect(0, 0, 128, 128)
  // Jagged glowing roof fracture lines
  const paths = [
    [[14, 24], [42, 48], [64, 62], [92, 44], [116, 26]],
    [[64, 62], [54, 88], [32, 112]],
    [[64, 62], [86, 86], [108, 108]],
    [[42, 48], [18, 68]],
    [[92, 44], [112, 72]],
  ]
  for (const [width, color] of [[7, 'rgba(255, 120, 20, 0.55)'], [2.8, 'rgba(255, 224, 120, 0.98)']]) {
    g.strokeStyle = color
    g.lineWidth = width
    for (const pts of paths) {
      g.beginPath()
      pts.forEach(([px, py], i) => (i === 0 ? g.moveTo(px, py) : g.lineTo(px, py)))
      g.stroke()
    }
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
  // Cyan mutex lock floor halo (shown when holding an active ctx.locks mutex)
  const lockHalo = new THREE.Mesh(
    new THREE.RingGeometry(0.26, 0.31, 24),
    new THREE.MeshBasicMaterial({ color: glow('#3cf2ff', 2.4), toneMapped: false, transparent: true, opacity: 0.78, side: THREE.DoubleSide }),
  )
  lockHalo.rotation.x = -Math.PI / 2
  lockHalo.position.y = 0.045
  lockHalo.visible = false
  g.add(lockHalo)
  // Floating cyan Lock / Gear holographic glyph (shown when live-synthesizing or rewriting code)
  const codeGlyph = new THREE.Group()
  codeGlyph.position.set(0, 1.38, 0)
  const glyphCyan = new THREE.MeshBasicMaterial({ color: glow('#42f5ff', 3.8), toneMapped: false })
  const glyphCoreMat = new THREE.MeshBasicMaterial({ color: glow('#9efaff', 4.4), toneMapped: false })
  const gearGroup = new THREE.Group()
  gearGroup.add(new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.024, 8, 24), glyphCyan))
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.055, 0.035), glyphCyan)
    tooth.position.set(Math.cos(a) * 0.195, Math.sin(a) * 0.195, 0)
    tooth.rotation.z = a
    gearGroup.add(tooth)
  }
  const lockBody = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.05), glyphCoreMat)
  lockBody.position.set(0, -0.02, 0)
  const lockShackle = new THREE.Mesh(new THREE.TorusGeometry(0.045, 0.015, 6, 14, Math.PI), glyphCoreMat)
  lockShackle.position.set(0, 0.035, 0)
  codeGlyph.add(gearGroup, lockBody, lockShackle)
  codeGlyph.visible = false
  g.add(codeGlyph)
  g.userData = { body, head, armR, armL, pick, carry, ring, lockHalo, codeGlyph, gearGroup, lantern, carrying: null, phase: hash(d.id.charCodeAt(1)) * 10 }
  g.traverse((o) => (o.userData.dwarf = d.id))
  return g
}
function makeEnemy(kind = 'crawler') {
  const g = new THREE.Group()
  const segs = []
  if (kind === 'stalker') {
    // Stone Stalker: armored granite brute with glowing amber crystal spines
    const armor = mat('#322e30', { roughness: 0.75, metalness: 0.25 })
    const core = new THREE.Mesh(new THREE.DodecahedronGeometry(0.32, 0), armor)
    core.position.set(0, 0.34, 0)
    core.scale.set(1.1, 0.9, 1.3)
    segs.push(core)
    g.add(core)
    const spineMat = new THREE.MeshBasicMaterial({ color: glow('#ffaa28', 2.8), toneMapped: false })
    for (const [sx, sy, sz, rz] of [[-0.18, 0.56, -0.05, 0.35], [0.18, 0.56, -0.05, -0.35], [0, 0.62, -0.18, 0]]) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 5), spineMat)
      sp.position.set(sx, sy, sz)
      sp.rotation.z = rz
      g.add(sp)
    }
    for (const side of [-1, 1]) {
      for (const z of [-0.18, 0.14]) {
        const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.26, 0.14), armor)
        leg.position.set(side * 0.32, 0.14, z)
        g.add(leg)
      }
    }
    const eye = new THREE.MeshBasicMaterial({ color: glow('#ffaa18', 5), toneMapped: false })
    for (const x of [-0.1, 0.1]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), eye)
      e.position.set(x, 0.38, 0.36)
      g.add(e)
    }
  } else if (kind === 'skitterer') {
    // Shadow Skitterer: sleek low spider-fiend with vivid violet eyes
    const bodyMat = mat('#120c1c', { roughness: 0.25, metalness: 0.5 })
    const abdomen = new THREE.Mesh(new THREE.SphereGeometry(0.16, 10, 8), bodyMat)
    abdomen.position.set(0, 0.15, -0.12)
    abdomen.scale.set(0.9, 0.65, 1.25)
    const thorax = new THREE.Mesh(new THREE.SphereGeometry(0.11, 10, 8), bodyMat)
    thorax.position.set(0, 0.14, 0.1)
    segs.push(abdomen, thorax)
    g.add(abdomen, thorax)
    for (const side of [-1, 1]) {
      for (const [z, rot] of [[-0.16, -0.4], [0, 0], [0.14, 0.45]]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.01, 0.38, 4), bodyMat)
        leg.position.set(side * 0.22, 0.12, z)
        leg.rotation.z = side * 1.15
        leg.rotation.y = side * rot
        g.add(leg)
      }
    }
    const eye = new THREE.MeshBasicMaterial({ color: glow('#c84cff', 5.5), toneMapped: false })
    for (const x of [-0.05, 0, 0.05]) {
      const e = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 6), eye)
      e.position.set(x, 0.18, 0.19)
      g.add(e)
    }
  } else {
    // Classic Crawler
    const shell = mat('#1b1418', { roughness: 0.35, metalness: 0.3 })
    for (let k = 0; k < 5; k++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.16 - k * 0.018, 12, 10), shell)
      s.position.set(0, 0.16, -k * 0.2)
      s.scale.y = 0.7
      segs.push(s)
      g.add(s)
      for (const side of [-1, 1]) {
        const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.28, 4), shell)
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
  }
  g.userData = { segs, kind, flash: 0 }
  return g
}
const planned = new THREE.MeshBasicMaterial({ color: glow('#7fd8ff', 0.9), toneMapped: false, transparent: true, opacity: 0.32, depthWrite: false })
planned.userData.shared = true
const plannedFoot = new THREE.MeshBasicMaterial({ color: glow('#7fd8ff', 1.1), toneMapped: false, transparent: true, opacity: 0.5, depthWrite: false })
plannedFoot.userData.shared = true

function disposeObject(root) {
  if (!root) return
  root.traverse((obj) => {
    if (obj.geometry && !obj.geometry.userData?.shared) obj.geometry.dispose()
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) if (m && !m.userData?.shared) m.dispose()
    }
  })
}

function trimSet(set, max, keep) {
  if (set.size <= max) return
  const drop = set.size - keep
  let n = 0
  for (const key of set) {
    set.delete(key)
    if (++n >= drop) break
  }
}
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
  } else if (st.kind === 'brazier') {
    // Brazier Beacon: carved pedestal, wrought iron firebowl, flickering ember flame
    add(new THREE.CylinderGeometry(0.24, 0.34, 0.26, 8), stone, 0, 0.13, 0)
    add(new THREE.CylinderGeometry(0.14, 0.2, 0.36, 8), iron, 0, 0.44, 0)
    add(new THREE.CylinderGeometry(0.32, 0.18, 0.18, 8), iron, 0, 0.68, 0)
    add(new THREE.CircleGeometry(0.26, 10), new THREE.MeshBasicMaterial({ color: glow('#ff6a18', 3.5), toneMapped: false }), 0, 0.77, 0).rotation.x = -Math.PI / 2
    const flame = add(new THREE.ConeGeometry(0.2, 0.46, 7), new THREE.MeshBasicMaterial({ color: glow('#ffb038', 4.5), toneMapped: false }), 0, 0.96, 0)
    g.userData.flame = flame
    g.userData.kind = 'brazier'
  } else if (st.kind === 'ballista') {
    // Runic Ballista Turret: stone base + rotating crossbow head with cyan rune glow
    add(new THREE.CylinderGeometry(0.34, 0.42, 0.3, 8), stone, 0, 0.15, 0)
    const head = new THREE.Group()
    head.position.set(0, 0.46, 0)
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.86), wood)
    const bowL = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.08), iron)
    bowL.position.set(-0.24, 0.02, 0.24)
    bowL.rotation.y = 0.35
    const bowR = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.07, 0.08), iron)
    bowR.position.set(0.24, 0.02, 0.24)
    bowR.rotation.y = -0.35
    const rune = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.72), new THREE.MeshBasicMaterial({ color: glow('#5ff0ff', 3.4), toneMapped: false }))
    rune.position.set(0, 0.08, 0.04)
    const bolt = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.76, 6).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#9cf8ff', 2.8), toneMapped: false }))
    bolt.position.set(0, 0.12, 0.14)
    head.add(rail, bowL, bowR, rune, bolt)
    g.add(head)
    g.userData.turretHead = head
    g.userData.turretBolt = bolt
    g.userData.kind = 'ballista'
  } else if (st.kind === 'tavern') {
    // Tavern / Brewery: stone hearth fireplace with warm glow, oak bar counter, fermentation cask, foaming ale mugs
    add(new THREE.BoxGeometry(0.84, 0.56, 0.28), stone, 0, 0.28, -0.3)
    add(new THREE.BoxGeometry(0.28, 0.45, 0.22), stone, 0, 0.78, -0.32)
    const hearthFlame = add(new THREE.ConeGeometry(0.16, 0.34, 7), new THREE.MeshBasicMaterial({ color: glow('#ff9a2e', 4.6), toneMapped: false }), 0, 0.22, -0.14)
    add(new THREE.BoxGeometry(0.86, 0.34, 0.26), wood, 0, 0.17, 0.24)
    add(new THREE.BoxGeometry(0.92, 0.06, 0.32), mat('#9a6a3a', { roughness: 0.5 }), 0, 0.36, 0.24)
    // Foaming golden ale mugs on the bar
    for (const mx of [-0.22, 0.12]) {
      add(new THREE.CylinderGeometry(0.055, 0.06, 0.13, 8), mat('#d98a2b', { roughness: 0.4 }), mx, 0.45, 0.24)
      add(new THREE.SphereGeometry(0.055, 8, 6), new THREE.MeshBasicMaterial({ color: glow('#e8fff3', 1.8), toneMapped: false }), mx, 0.52, 0.24)
    }
    // Fermentation barrel beside the hearth
    const cask = add(new THREE.CylinderGeometry(0.16, 0.16, 0.36, 10), mat('#6e4423'), 0.34, 0.2, -0.02)
    cask.rotation.z = Math.PI / 2
    g.userData.hearthFlame = hearthFlame
    g.userData.kind = 'tavern'
  } else if (st.kind === 'enchanter') {
    // Rune Enchanter: obsidian arcane altar, levitating violet crystal, two counter-rotating glowing violet rune rings
    add(new THREE.CylinderGeometry(0.32, 0.42, 0.34, 6), mat('#1b1626', { roughness: 0.45, metalness: 0.4 }), 0, 0.17, 0)
    add(new THREE.CylinderGeometry(0.36, 0.36, 0.05, 6), mat('#c9a25a', { metalness: 0.85, roughness: 0.3 }), 0, 0.36, 0)
    const runeCrystal = add(new THREE.OctahedronGeometry(0.16), new THREE.MeshBasicMaterial({ color: glow('#d978ff', 3.8), toneMapped: false }), 0, 0.78, 0)
    const runeRingA = add(
      new THREE.TorusGeometry(0.34, 0.024, 8, 28),
      new THREE.MeshBasicMaterial({ color: glow('#b84dff', 3.4), toneMapped: false }),
      0,
      0.78,
      0,
    )
    runeRingA.rotation.x = Math.PI / 2.6
    const runeRingB = add(
      new THREE.TorusGeometry(0.45, 0.018, 8, 32),
      new THREE.MeshBasicMaterial({ color: glow('#74b8ff', 2.8), toneMapped: false }),
      0,
      0.55,
      0,
    )
    runeRingB.rotation.x = Math.PI / 2
    g.userData.runeCrystal = runeCrystal
    g.userData.runeRingA = runeRingA
    g.userData.runeRingB = runeRingB
    g.userData.kind = 'enchanter'
  } else if (st.kind === 'pillar') {
    // Support Pillar: carved dwarven stone column, timber cross-braces, brass bands & sparkling stabilization rune ring
    const brass = mat('#d9b25a', { metalness: 0.85, roughness: 0.3 })
    add(new THREE.CylinderGeometry(0.32, 0.38, 0.16, 8), stone, 0, 0.08, 0)
    add(new THREE.CylinderGeometry(0.22, 0.25, 1.32, 8), mat('#8a8278', { roughness: 0.88 }), 0, 0.78, 0)
    add(new THREE.CylinderGeometry(0.36, 0.28, 0.18, 8), stone, 0, 1.46, 0)
    // Timber reinforcement braces & brass clamping bands
    add(new THREE.BoxGeometry(0.56, 0.08, 0.12), wood, 0, 1.32, 0)
    add(new THREE.BoxGeometry(0.12, 0.08, 0.56), wood, 0, 1.32, 0)
    add(new THREE.TorusGeometry(0.245, 0.025, 6, 16).rotateX(Math.PI / 2), brass, 0, 0.46, 0)
    add(new THREE.TorusGeometry(0.235, 0.025, 6, 16).rotateX(Math.PI / 2), brass, 0, 1.08, 0)
    const pillarRing = add(
      new THREE.TorusGeometry(0.34, 0.02, 8, 24).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: glow('#ffe27a', 3.0), toneMapped: false }),
      0,
      1.42,
      0,
    )
    const pillarGem = add(
      new THREE.OctahedronGeometry(0.08),
      new THREE.MeshBasicMaterial({ color: glow('#7cf8ff', 3.4), toneMapped: false }),
      0,
      1.64,
      0,
    )
    g.userData.pillarRing = pillarRing
    g.userData.pillarGem = pillarGem
    g.userData.kind = 'pillar'
  }
  if (!st.built) {
    g.traverse((o) => o.isMesh && (o.material = planned))
    const foot = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.94).rotateX(-Math.PI / 2), plannedFoot)
    foot.position.y = 0.02
    g.add(foot)
  }
  g.userData.kind = st.kind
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
  ale: [() => new THREE.CylinderGeometry(0.07, 0.075, 0.16, 10), new THREE.MeshBasicMaterial({ color: glow('#ffbe55', 2.1), toneMapped: false })],
  ingot: [() => new THREE.BoxGeometry(0.22, 0.07, 0.1), mat('#e0b25a', { metalness: 1, roughness: 0.25, emissive: '#3a2400' })],
  block: [() => new THREE.BoxGeometry(0.16, 0.16, 0.16), mat('#cfc6b4', { roughness: 0.9 })],
  jewel: [() => new THREE.OctahedronGeometry(0.11), new THREE.MeshBasicMaterial({ color: glow('#ff5fd2', 3), toneMapped: false })],
  runegear: [() => new THREE.OctahedronGeometry(0.15), new THREE.MeshBasicMaterial({ color: glow('#c864ff', 3.8), toneMapped: false })],
  relic: [() => new THREE.OctahedronGeometry(0.17), new THREE.MeshBasicMaterial({ color: glow('#ffd854', 3.8), toneMapped: false })],
}
const ITEM_COLORS = { stone: '#8a837a', ore: '#c8743a', gem: '#6ff0ff', wood: '#a06a3a', mushroom: '#5fffc8', meal: '#e0a060', ale: '#ffbe55', ingot: '#e0b25a', block: '#cfc6b4', jewel: '#ff5fd2', runegear: '#c864ff', relic: '#ffd854' }

function makeMerchantCaravan() {
  const g = new THREE.Group()
  const wood = mat('#6e4828', { roughness: 0.85 })
  const canvasMat = mat('#dfd1b2', { roughness: 0.92 })
  const brass = mat('#d9a84c', { metalness: 0.7, roughness: 0.35 })
  const muleMat = mat('#7c6048', { roughness: 0.9 })
  const packMat = mat('#4f311b', { roughness: 0.85 })
  const add = (geo, m, x, y, z, parent = g) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    parent.add(mesh)
    return mesh
  }
  // Covered Merchant Wagon
  const wagon = new THREE.Group()
  wagon.position.set(-0.45, 0, 0)
  add(new THREE.BoxGeometry(1.15, 0.26, 0.78), wood, 0, 0.36, 0, wagon)
  const canopy = add(new THREE.CylinderGeometry(0.42, 0.44, 1.12, 12, 1, false, 0, Math.PI), canvasMat, 0, 0.5, 0, wagon)
  canopy.rotation.z = Math.PI / 2
  canopy.rotation.y = Math.PI / 2
  for (const [wx, wz] of [[-0.4, -0.44], [0.4, -0.44], [-0.4, 0.44], [0.4, 0.44]]) {
    const wh = add(new THREE.TorusGeometry(0.2, 0.04, 6, 12), wood, wx, 0.21, wz, wagon)
    wh.rotation.y = 0
  }
  // Stacked cargo & glowing gem chest at rear
  add(new THREE.BoxGeometry(0.26, 0.22, 0.26), brass, -0.35, 0.54, 0.14, wagon)
  add(new THREE.OctahedronGeometry(0.08), new THREE.MeshBasicMaterial({ color: glow('#6ff0ff', 2.8), toneMapped: false }), -0.35, 0.72, 0.14, wagon)
  g.add(wagon)

  // Pack-Mule hitched beside the wagon
  const mule = new THREE.Group()
  mule.position.set(0.68, 0, 0.12)
  add(new THREE.BoxGeometry(0.56, 0.28, 0.28), muleMat, 0, 0.38, 0, mule)
  // Saddlebags
  add(new THREE.BoxGeometry(0.24, 0.22, 0.12), packMat, -0.04, 0.36, -0.18, mule)
  add(new THREE.BoxGeometry(0.24, 0.22, 0.12), packMat, -0.04, 0.36, 0.18, mule)
  for (const [lx, lz] of [[-0.2, -0.09], [-0.2, 0.09], [0.2, -0.09], [0.2, 0.09]]) {
    add(new THREE.CylinderGeometry(0.035, 0.03, 0.26, 6), muleMat, lx, 0.13, lz, mule)
  }
  const muleHead = new THREE.Group()
  muleHead.position.set(0.32, 0.5, 0)
  add(new THREE.BoxGeometry(0.22, 0.15, 0.16), muleMat, 0.06, 0.04, 0, muleHead)
  for (const ez of [-0.055, 0.055]) {
    const ear = add(new THREE.ConeGeometry(0.028, 0.16, 5), muleMat, 0, 0.17, ez, muleHead)
    ear.rotation.z = -0.25
  }
  mule.add(muleHead)
  g.add(mule)

  // Warm Lantern Beacon Pole
  add(new THREE.CylinderGeometry(0.03, 0.04, 1.55, 6), mat('#2a2420', { metalness: 0.7 }), 0.15, 0.78, -0.42)
  const beaconOrb = add(new THREE.SphereGeometry(0.14, 12, 10), new THREE.MeshBasicMaterial({ color: glow('#ffd25a', 4.6), toneMapped: false }), 0.15, 1.56, -0.42)
  const beaconRing = add(
    new THREE.RingGeometry(1.05, 1.18, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: glow('#ffbf48', 2.0), toneMapped: false, transparent: true, opacity: 0.75, side: THREE.DoubleSide }),
    0.05,
    0.04,
    0,
  )
  g.userData = { muleHead, beaconOrb, beaconRing, merchant: true }
  g.traverse((o) => (o.userData.merchant = true))
  return g
}
export { ITEM_COLORS }

// --- the scene ------------------------------------------------------------------------------------------
export function createScene(canvas, { onSound = null } = {}) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' })
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.34
  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#09080b')
  const fog = new THREE.FogExp2('#0b090e', 0.0082)
  scene.fog = fog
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
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.84, 0.5, 0.84)
  composer.addPass(bloom)
  composer.addPass(new OutputPass())

  const hemi = new THREE.HemisphereLight('#7a8fb8', '#3c2618', 0.72)
  const moon = new THREE.DirectionalLight('#9ab2e0', 0.38)
  moon.position.set(-20, 40, 30)
  const rim = new THREE.DirectionalLight('#ffb878', 0.28)
  rim.position.set(18, 22, -18)
  const sun = new THREE.DirectionalLight('#ffe2b0', 0)
  sun.position.set(40, 30, 80)
  sun.target.position.set(28, 0, 36)
  scene.add(hemi, moon, rim, sun, sun.target)
  const pool = []
  for (let k = 0; k < 20; k++) {
    const l = new THREE.PointLight('#ffb060', 0, 10, 1.55)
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
  // Pulsing faceted crystal clusters on gem & relic tiles
  const crystalMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0.95 })
  const crystals = new THREE.InstancedMesh(new THREE.ConeGeometry(0.1, 0.38, 5), crystalMat, 500)
  // Diegetic glowing intent path dots on the floor
  const pathDotMat = new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false, transparent: true, opacity: 0.72, depthWrite: false })
  const pathDots = new THREE.InstancedMesh(new THREE.CircleGeometry(0.11, 10).rotateX(-Math.PI / 2), pathDotMat, 200)
  const hatch = hatchTexture()
  const markMat = new THREE.MeshBasicMaterial({ color: glow('#ffa030', 1.15), map: hatch, toneMapped: false, transparent: true, opacity: 0.7, depthWrite: false })
  const marks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.86, 0.86).rotateX(-Math.PI / 2), markMat, cap)
  const dragMarks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.92, 0.92).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: glow('#ffc060', 1.3), map: hatch, toneMapped: false, transparent: true, opacity: 0.95, depthWrite: false }), cap)
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.08, 0.12, 0.5, 6), mat('#4a3020'), 400)
  const crown = new THREE.InstancedMesh(new THREE.ConeGeometry(0.5, 1.3, 7), mat('#1f4a2c', { roughness: 0.9 }), 400)
  const stem = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.03, 0.04, 0.2, 6), mat('#cfe8d8'), cap)
  const capMesh = new THREE.InstancedMesh(new THREE.SphereGeometry(0.12, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }), cap)
  // Ambient basalt cavern stalagmites framing the subterranean perimeter
  const stalagmites = new THREE.InstancedMesh(new THREE.ConeGeometry(0.36, 1.7, 5), mat('#1a1619', { roughness: 0.95 }), 120)
  // Glowing amber roof stress cracks hovering over unstable wide chambers
  const crackTex = crackTexture()
  const stressCrackMat = new THREE.MeshBasicMaterial({ color: glow('#ffaa28', 2.0), map: crackTex, toneMapped: false, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide })
  const stressCracks = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.96, 0.96).rotateX(-Math.PI / 2), stressCrackMat, 220)
  for (const m of [rocks, ground, sparkles, crystals, pathDots, marks, dragMarks, trunk, crown, stem, capMesh, stalagmites, stressCracks]) {
    m.count = 0
    m.frustumCulled = false
    scene.add(m)
  }
  const caravanMesh = makeMerchantCaravan()
  caravanMesh.visible = false
  scene.add(caravanMesh)
  const seenBondEvents = new Set()
  // Active ballista runic bolt tracers (shared geometry & material — zero leak per shot)
  const boltGeo = new THREE.CylinderGeometry(0.03, 0.03, 0.65, 6).rotateX(Math.PI / 2)
  boltGeo.userData.shared = true
  const boltMat = new THREE.MeshBasicMaterial({ color: glow('#70f8ff', 4.5), toneMapped: false })
  boltMat.userData.shared = true
  const activeBolts = []
  const seenBolts = new Set()
  let shakeMag = 0
  let shakeOff = new THREE.Vector3()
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
  const magmaMat = new THREE.ShaderMaterial({
    transparent: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 vXZ; void main(){ vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float time; varying vec2 vXZ;
      void main(){
        float f1 = sin(vXZ.x*2.4 + time*0.75) * cos(vXZ.y*2.1 - time*0.6);
        float f2 = sin((vXZ.x - vXZ.y)*3.5 + time*1.1);
        float heat = smoothstep(-0.35, 0.85, f1*0.6 + f2*0.45);
        vec3 crust = vec3(0.16, 0.03, 0.02);
        vec3 lava = vec3(1.6, 0.34, 0.04);
        vec3 core = vec3(2.5, 1.15, 0.18);
        vec3 col = mix(crust, lava, smoothstep(0.15, 0.68, heat));
        col = mix(col, core, smoothstep(0.68, 0.98, heat));
        gl_FragColor = vec4(col, 1.0);
      }`,
  })
  const floodMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 } },
    vertexShader: `varying vec2 vXZ; void main(){ vXZ = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `uniform float time; varying vec2 vXZ;
      void main(){
        float r1 = sin(length(fract(vXZ * 0.5) - 0.5) * 18.0 - time * 3.4);
        float r2 = sin((vXZ.x * 3.1 - vXZ.y * 2.7) + time * 2.2);
        float shimmer = smoothstep(0.35, 0.98, r1 * 0.5 + r2 * 0.5);
        vec3 base = vec3(0.06, 0.34, 0.48);
        vec3 hi = vec3(0.55, 0.95, 1.25);
        gl_FragColor = vec4(mix(base, hi, shimmer * 0.72), 0.62 + shimmer * 0.22);
      }`,
  })
  let water = null
  let floodMesh = null
  let floodKey = ''
  let unstableCoords = []
  let steamVentCoords = []
  let magma = null
  let magmaCenters = []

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
  const itemGeos = {}
  for (const [kind, [geo, m]] of Object.entries(ITEM)) {
    const g = geo()
    g.userData.shared = true
    m.userData.shared = true
    itemGeos[kind] = g
    items[kind] = new THREE.InstancedMesh(g, m, 800)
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
  let camTween = null
  let state = null
  let version = -1
  let selected = null
  const heard = new Set()
  const m4 = new THREE.Matrix4(),
    q = new THREE.Quaternion(),
    v = new THREE.Vector3(),
    _pos = new THREE.Vector3(),
    _delta = new THREE.Vector3(),
    _off = new THREE.Vector3(),
    sc = new THREE.Vector3(1, 1, 1),
    col = new THREE.Color()
  const place = (mesh, n, x, y, z, s = 1, ry = 0, sy = s) => {
    q.setFromAxisAngle(v.set(0, 1, 0), ry)
    m4.compose(_pos.set(x, y, z), q, sc.set(s, sy, s))
    mesh.setMatrixAt(n, m4)
  }
  // Any manual camera orbit/zoom/pan immediately cancels automated flight so we never fight the user.
  const onControlStart = () => {
    camTween = null
  }
  controls.addEventListener('start', onControlStart)

  function rebuildMap(s) {
    const { tiles, seen, marks: marked } = s.map
    W = s.W
    H = s.H
    let r = 0,
      gr = 0,
      sp = 0,
      cy = 0,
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
        cy2 = (i / W) | 0
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx,
          ny = cy2 + dy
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
    const solid = (x, y) => x < 0 || y < 0 || x >= W || y >= H || ['rock', 'copper', 'iron', 'gem', 'relic', 'bedrock'].includes(tiles[y * W + x]) || !seen[y * W + x]
    const waterTiles = []
    const magmaTiles = []
    let stal = 0
    const euler = new THREE.Euler()
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const i = y * W + x
        const t = tiles[i]
        const h = hash(i)
        if (!seen[i] || ['rock', 'copper', 'iron', 'gem', 'relic', 'bedrock'].includes(t)) {
          const relief = seen[i] ? 1 + (h - 0.5) * 0.08 : 1 + ridge(x, y) * Math.min(1, Math.max(0, (34 - y) / 8)) * 0.6
          place(rocks, r, x, (WALL * relief) / 2, y, 1, 0, relief)
          top[i] = WALL * relief
          const vein = ['copper', 'iron', 'gem', 'relic'].includes(t)
          // Veins & buried relics show crisply through rock so the overseer reads the geology at a glance.
          if (!seen[i] && vein) col.setHSL(t === 'copper' ? 0.07 : t === 'iron' ? 0.6 : t === 'relic' ? 0.13 : 0.8, 0.58, t === 'relic' ? 0.24 : 0.18 + h * 0.04)
          else if (!seen[i]) col.setHSL(0.62, 0.09, 0.115 + ridge(x, y) * 0.045 + h * 0.025)
          else if (t === 'copper') col.setHSL(0.06, 0.52, 0.34 + h * 0.06)
          else if (t === 'iron') col.setHSL(0.6, 0.18, 0.34 + h * 0.06)
          else if (t === 'gem') col.setHSL(0.78, 0.42, 0.3 + h * 0.05)
          else if (t === 'relic') col.setHSL(0.12, 0.62, 0.37 + h * 0.05)
          else if (t === 'bedrock') col.setHSL(0.68, 0.06, 0.1)
          else col.setHSL(0.08, 0.11, 0.35 + h * 0.1)
          rocks.setColorAt(r, col)
          tileOfRock[r++] = i
          if (!seen[i] && vein)
            for (let k = 0; k < 2; k++) {
              place(sparkles, sp, x + (hash(i * 3 + k) - 0.5) * 0.7, WALL * relief + 0.02, y + (hash(i * 5 + k) - 0.5) * 0.7, 0.45 + hash(i + k) * 0.35, h * 6)
              sparkles.setColorAt(
                sp++,
                t === 'copper' ? glow('#ff9a40', 0.9) : t === 'iron' ? glow('#b8d4ff', 0.75) : t === 'relic' ? glow('#ffd854', 1.6) : glow('#e070ff', 1.1),
              )
            }
          if (seen[i] && vein) {
            const c = t === 'copper' ? glow('#ff9a40', 2.4) : t === 'iron' ? glow('#b8d4ff', 2) : t === 'relic' ? glow('#ffd854', 3.6) : glow('#e070ff', 3.2)
            for (let k = 0; k < 3; k++) {
              const side = Math.floor(hash(i * 3 + k) * 5)
              const a = (hash(i * 7 + k) - 0.5) * 0.7,
                b = (hash(i * 11 + k) - 0.5) * 0.7
              const [px, py, pz] = side === 0 ? [x + a, WALL + 0.02 + (h - 0.5) * 0.12, y + b] : side === 1 ? [x + 0.51, 0.3 + (b + 0.35) * 1.4, y + a] : side === 2 ? [x - 0.51, 0.3 + (b + 0.35) * 1.4, y + a] : side === 3 ? [x + a, 0.3 + (b + 0.35) * 1.4, y + 0.51] : [x + a, 0.3 + (b + 0.35) * 1.4, y - 0.51]
              place(sparkles, sp, px, py, pz, 0.6 + hash(i + k) * 0.8, h * 6)
              sparkles.setColorAt(sp++, c)
            }
            // Faceted crystal clusters sprouting from gem & relic tiles!
            if ((t === 'gem' || t === 'relic') && cy + 3 < 500) {
              const isEmerald = t === 'gem' && hash(i * 19) > 0.55
              const clCol = t === 'relic' ? glow('#ffe066', 3.4) : isEmerald ? glow('#42f5aa', 2.9) : glow('#df68ff', 3.1)
              for (let k = 0; k < 3; k++) {
                const ang = (k / 3) * Math.PI * 2 + h * 6
                const ox = Math.cos(ang) * 0.18
                const oz = Math.sin(ang) * 0.18
                const scl = (t === 'relic' ? 1.15 : 0.85) * (0.75 + hash(i + k * 7) * 0.55)
                euler.set((hash(i + k) - 0.5) * 0.5, ang, (hash(i * 2 + k) - 0.5) * 0.5)
                q.setFromEuler(euler)
                m4.compose(new THREE.Vector3(x + ox, WALL * relief + 0.12 * scl, y + oz), q, sc.set(scl, scl * 1.2, scl))
                crystals.setMatrixAt(cy, m4)
                crystals.setColorAt(cy++, k === 2 && t === 'relic' ? glow('#6ff8ff', 3.5) : clCol)
              }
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
        if (t === 'magma') {
          magmaTiles.push([x, y])
          place(ground, gr, x, -0.25, y)
          ground.setColorAt(gr++, col.set('#220402'))
          continue
        }
        place(ground, gr, x, -0.05 + (t === 'grass' || t === 'tree' || t === 'stump' ? 0.02 + h * 0.04 : 0), y)
        // Floor beside walls is darker: a cheap ambient occlusion.
        let walls = 0
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && solid(x + dx, y + dy)) walls++
        const ao = 1 - walls * 0.07
        if (t === 'grass' || t === 'tree' || t === 'stump') col.setHSL(0.26 + h * 0.04, 0.42, 0.27 + h * 0.08)
        else if (t === 'moss') col.setHSL(0.42, 0.45, 0.14 + h * 0.04)
        else if (t === 'crack') col.copy(glow('#ff4212', 2.2 + h * 1.4))
        else col.setHSL(0.08, 0.08, 0.36 + h * 0.08)
        ground.setColorAt(gr++, col.multiplyScalar(t === 'crack' ? 1 : ao))
        if (t === 'tree') {
          place(trunk, tr++, x, 0.25, y, 1)
          place(crown, cr++, x, 1.05 + h * 0.2, y, 0.8 + h * 0.4, h * 6)
        }
        if (t === 'stump') place(trunk, tr++, x, 0.1, y, 1.2, 0, 0.3)
      }
    // Place dramatic dark basalt stalagmite spires along bedrock rims & entrance cliffs
    for (let x = 2; x < W - 2 && stal < 120; x += 3) {
      if (hash(x * 13) < 0.75) {
        const s0 = 0.7 + hash(x * 7) * 0.9
        place(stalagmites, stal++, x, WALL * 1.15 + s0 * 0.65, 0.6 + hash(x * 19) * 0.8, s0, hash(x) * 6, s0 * 1.35)
      }
      if (Math.abs(x - 28) > 3 && hash(x * 29) < 0.55) {
        const s1 = 0.55 + hash(x * 31) * 0.7
        place(stalagmites, stal++, x, WALL * 0.85 + s1 * 0.45, 33.4, s1, hash(x * 3) * 6, s1 * 1.1)
      }
    }
    rocks.count = r
    ground.count = gr
    sparkles.count = sp
    crystals.count = cy
    marks.count = mk
    trunk.count = tr
    crown.count = cr
    stalagmites.count = stal
    for (const m of [rocks, ground, sparkles, crystals, marks, trunk, crown, stalagmites]) {
      m.instanceMatrix.needsUpdate = true
      if (m.instanceColor) m.instanceColor.needsUpdate = true
    }
    if (water) (scene.remove(water), water.geometry.dispose(), (water = null))
    if (waterTiles.length) {
      const pos = []
      for (const [x, y] of waterTiles) pos.push(x - 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y + 0.5, x - 0.5, -0.12, y - 0.5, x + 0.5, -0.12, y + 0.5, x - 0.5, -0.12, y + 0.5)
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      water = new THREE.Mesh(g, waterMat)
      scene.add(water)
    }
    if (magma) (scene.remove(magma), magma.geometry.dispose(), (magma = null))
    magmaCenters = magmaTiles
    if (magmaTiles.length) {
      const pos = []
      for (const [x, y] of magmaTiles) pos.push(x - 0.5, -0.09, y - 0.5, x + 0.5, -0.09, y - 0.5, x + 0.5, -0.09, y + 0.5, x - 0.5, -0.09, y - 0.5, x + 0.5, -0.09, y + 0.5, x - 0.5, -0.09, y + 0.5)
      const g = new THREE.BufferGeometry()
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
      magma = new THREE.Mesh(g, magmaMat)
      scene.add(magma)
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
      let g = stations.get(key)
      if (!g) {
        g = makeStation(st)
        g.position.set(st.x, 0, st.y)
        g.rotation.y = st.kind === 'ballista' ? 0 : hash(st.x * 31 + st.y) > 0.5 ? 0 : Math.PI / 2
        scene.add(g)
        stations.set(key, g)
        if (st.built) emit(st.x, 0.5, st.y, st.kind === 'brazier' ? '#ff9838' : st.kind === 'ballista' ? '#6ff8ff' : '#ffe0a0', 32, { speed: 2, up: 1.5, grav: 3, life: 1.2, spread: 0.8 })
      }
      g.userData.info = st
      if (g.userData.turretBolt) g.userData.turretBolt.visible = (st.ammo ?? 0) > 0
    }
    for (const [key, g] of stations) if (!live.has(key)) (scene.remove(g), disposeObject(g), stations.delete(key))
  }

  function syncDwarves(s) {
    const live = new Set()
    let pd = 0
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
      const prevHp = g.userData.info?.health
      if (prevHp != null && d.health < prevHp - 0.15) {
        g.userData.flash = 0.3
        shakeMag = Math.max(shakeMag, 0.22)
      }
      g.userData.info = d
      if (!g.userData.goal) g.userData.goal = new THREE.Vector3(d.x, 0, d.y)
      else g.userData.goal.set(d.x, 0, d.y)
      const ud = g.userData
      if (ud.carrying !== d.carrying) {
        ud.carry.clear()
        if (d.carrying && ITEM[d.carrying] && itemGeos[d.carrying]) {
          ud.carry.add(new THREE.Mesh(itemGeos[d.carrying], ITEM[d.carrying][1]))
        }
        ud.carrying = d.carrying
      }
      // Diegetic intent path dots on the floor
      if (d.path?.length) {
        const isSel = selected === d.id
        const dotCol = isSel ? glow('#ffb84d', 2.2) : glow(d.color || '#d0b080', 0.9)
        const stride = isSel ? 1 : 2
        for (let k = 0; k < d.path.length && pd < 200; k += stride) {
          const [px, py] = d.path[k]
          place(pathDots, pd, px, 0.055, py, isSel ? 1.15 : 0.65)
          pathDots.setColorAt(pd++, dotCol)
        }
      }
    }
    pathDots.count = pd
    pathDots.instanceMatrix.needsUpdate = true
    if (pathDots.instanceColor) pathDots.instanceColor.needsUpdate = true

    for (const [id, g] of dwarves) if (!live.has(id)) (scene.remove(g), disposeObject(g), dwarves.delete(id))
    const liveC = new Set()
    for (const c of s.crawlers) {
      liveC.add(c.id)
      let g = crawlers.get(c.id)
      if (!g) {
        g = makeEnemy(c.kind)
        g.position.set(c.x, 0, c.y)
        scene.add(g)
        crawlers.set(c.id, g)
      }
      const prevHp = g.userData.info?.health
      if (prevHp != null && c.health < prevHp - 0.1) {
        g.userData.flash = 0.25
        shakeMag = Math.max(shakeMag, 0.14)
      }
      g.userData.info = c
      if (!g.userData.goal) g.userData.goal = new THREE.Vector3(c.x, 0, c.y)
      else g.userData.goal.set(c.x, 0, c.y)
    }
    for (const [id, g] of crawlers) if (!liveC.has(id)) (emit(g.position.x, 0.35, g.position.z, g.userData.kind === 'stalker' ? '#ffaa28' : g.userData.kind === 'skitterer' ? '#c84cff' : '#ff4020', 46, { speed: 2.6, up: 1.4, life: 1.0 }), scene.remove(g), disposeObject(g), crawlers.delete(id))
    // Spawn visual runic ballista bolt tracers (reusing shared boltGeo/boltMat)
    for (const b of s.bolts ?? []) {
      if (seenBolts.has(b.id)) continue
      seenBolts.add(b.id)
      const from = new THREE.Vector3(b.x0, 0.62, b.y0)
      const to = new THREE.Vector3(b.x1, 0.35, b.y1)
      const mesh = new THREE.Mesh(boltGeo, boltMat)
      mesh.position.copy(from)
      mesh.lookAt(to)
      scene.add(mesh)
      activeBolts.push({ mesh, from, to, age: 0, dur: 0.22 })
      emit(b.x0, 0.6, b.y0, '#70f8ff', 10, { speed: 1.4, up: 0.5, grav: 0.5, life: 0.35 })
    }
    trimSet(seenBolts, 120, 60)
  }

  function sounds(s) {
    for (const snd of s.sounds) {
      const key = snd.kind + snd.x + ',' + snd.y + '@' + snd.t
      if (heard.has(key)) continue
      heard.add(key)
      onSound?.(snd.kind, snd)
      const g = [...dwarves.values()].find((d) => d.userData.info.x === snd.x && d.userData.info.y === snd.y)
      const tx = g?.userData.info.target
      const [x, z] = tx != null ? [tx % W, Math.floor(tx / W)] : [snd.x, snd.y]
      if (snd.kind === 'pick') emit((x + snd.x) / 2, 0.6, (z + snd.y) / 2, '#ffd088', 8, { speed: 1.8, up: 1.4, grav: 5.5, life: 0.55 })
      if (snd.kind === 'rubble') emit(x, 0.5, z, '#a89070', 40, { speed: 2, up: 1.6, life: 1.2, spread: 0.9 })
      if (snd.kind === 'anvil') emit(snd.x, 0.6, snd.y, '#ffb040', 18, { speed: 3, up: 2.2, grav: 7.5, life: 0.65 })
      if (snd.kind === 'sizzle') emit(snd.x, 0.6, snd.y, '#cfe8ff', 4, { speed: 0.3, up: 0.6, grav: -0.3, life: 1.5 })
      if (snd.kind === 'clash') {
        emit(snd.x, 0.6, snd.y, '#ffffff', 12, { speed: 2.5, up: 1.6, grav: 6, life: 0.45 })
        shakeMag = Math.max(shakeMag, 0.14)
      }
      if (snd.kind === 'timber') emit(snd.x, 0.8, snd.y, '#6fbf5a', 20, { speed: 1.6, up: 1.2, grav: 2, life: 1.3 })
      if (snd.kind === 'hiss') emit(snd.x, 0.6, snd.y, '#ff3020', 10, { speed: 1.2, up: 1, life: 0.6 })
      if (snd.kind === 'relic' || snd.kind === 'relic_secured') {
        emit(snd.x, 0.7, snd.y, '#ffd854', 55, { speed: 2.6, up: 2.4, grav: 1.2, life: 1.6, spread: 0.9 })
        emit(snd.x, 0.7, snd.y, '#6ff8ff', 30, { speed: 2.2, up: 2.0, grav: 0.8, life: 1.4, spread: 0.7 })
        shakeMag = Math.max(shakeMag, 0.35)
      }
      if (snd.kind === 'signal') emit(snd.x, 0.9, snd.y, '#7fd8ff', 22, { speed: 2.2, up: 1.5, grav: 0.4, life: 1.0 })
      if (snd.kind === 'brew') emit(snd.x, 0.7, snd.y, '#ffbe55', 16, { speed: 1.3, up: 1.4, grav: -0.15, life: 1.1 })
      if (snd.kind === 'enchant') {
        emit(snd.x, 0.85, snd.y, '#d978ff', 36, { speed: 2.2, up: 2.0, grav: 0.4, life: 1.4, spread: 0.7 })
        emit(snd.x, 0.85, snd.y, '#74b8ff', 20, { speed: 1.8, up: 1.6, grav: 0.2, life: 1.2 })
      }
      if (snd.kind === 'barter') emit(snd.x, 0.9, snd.y, '#ffd854', 28, { speed: 2.0, up: 1.8, grav: 1.6, life: 1.2 })
      if (snd.kind === 'cavein') {
        emit(snd.x, 1.25, snd.y, '#c89b6e', 65, { speed: 2.6, up: 0.8, grav: 6.5, life: 1.4, spread: 1.1 })
        emit(snd.x, 1.1, snd.y, '#ff9838', 24, { speed: 1.8, up: 0.9, grav: 3.5, life: 1.0, spread: 0.9 })
        shakeMag = Math.max(shakeMag, 0.42)
      }
      if (snd.kind === 'flood') {
        emit(snd.x, 0.35, snd.y, '#7cf6ff', 36, { speed: 2.0, up: 1.7, grav: 3.2, life: 1.1, spread: 0.9 })
        emit(snd.x, 0.5, snd.y, '#e8fbff', 18, { speed: 0.8, up: 1.6, grav: -0.25, life: 1.6, spread: 0.8 })
      }
      if (snd.kind === 'pillar') {
        emit(snd.x, 1.25, snd.y, '#ffe27a', 32, { speed: 1.8, up: 1.2, grav: 0.4, life: 1.2, spread: 0.7 })
        emit(snd.x, 1.35, snd.y, '#7cf8ff', 18, { speed: 1.4, up: 1.0, grav: 0.2, life: 1.1, spread: 0.6 })
      }
      if (snd.kind === 'horn') shakeMag = Math.max(shakeMag, 0.25)
    }
    trimSet(heard, 400, 200)
  }

  function syncExtras(s) {
    // Visiting merchant caravan wagon & pack-mule
    if (s.merchant) {
      caravanMesh.visible = true
      caravanMesh.position.set(s.merchant.x, 0, s.merchant.y)
    } else {
      caravanMesh.visible = false
    }
    // Bond heart / rivalry spark bursts
    for (const ev of s.bondEvents ?? []) {
      if (seenBondEvents.has(ev.id)) continue
      seenBondEvents.add(ev.id)
      if (ev.kind === 'heart') {
        emit(ev.x, 0.9, ev.y, '#ff7aa8', 16, { speed: 1.4, up: 1.5, grav: -0.1, life: 1.2, spread: 0.5 })
        emit(ev.x, 0.95, ev.y, '#ffd880', 10, { speed: 1.2, up: 1.4, grav: -0.05, life: 1.0, spread: 0.4 })
      } else {
        emit(ev.x, 0.9, ev.y, '#ff5a36', 18, { speed: 2.2, up: 1.2, grav: 2.2, life: 0.75, spread: 0.4 })
      }
    }
    trimSet(seenBondEvents, 150, 75)
    // Glowing amber Roof Stress Cracks over unstable excavated ceilings
    const unst = s.unstableTiles ?? []
    unstableCoords = unst
    let scN = 0
    for (const [ux, uy, stress] of unst) {
      if (scN >= 220) break
      const scale = 0.78 + stress * 0.28
      place(stressCracks, scN, ux, 1.22 + (hash(ux * 17 + uy * 31) - 0.5) * 0.08, uy, scale, hash(ux * 7 + uy * 13) * Math.PI * 2)
      stressCracks.setColorAt(scN++, stress >= 0.75 ? glow('#ff4a18', 2.8) : glow('#ffaa28', 2.0))
    }
    stressCracks.count = scN
    stressCracks.instanceMatrix.needsUpdate = true
    if (stressCracks.instanceColor) stressCracks.instanceColor.needsUpdate = true
    // Shimmering shallow flood ripples over aquifer-flooded tunnel tiles
    const fl = s.floodTiles ?? []
    steamVentCoords = s.steamVents ?? []
    const nextFloodKey = fl.map((f) => f[0] + ',' + f[1]).join(';')
    if (nextFloodKey !== floodKey) {
      floodKey = nextFloodKey
      if (floodMesh) (scene.remove(floodMesh), floodMesh.geometry.dispose(), (floodMesh = null))
      if (fl.length) {
        const pos = []
        for (const [fx, fy] of fl) {
          pos.push(
            fx - 0.5, 0.045, fy - 0.5,
            fx + 0.5, 0.045, fy - 0.5,
            fx + 0.5, 0.045, fy + 0.5,
            fx - 0.5, 0.045, fy - 0.5,
            fx + 0.5, 0.045, fy + 0.5,
            fx - 0.5, 0.045, fy + 0.5,
          )
        }
        const g = new THREE.BufferGeometry()
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
        floodMesh = new THREE.Mesh(g, floodMat)
        scene.add(floodMesh)
      }
    }
  }

  // --- per-frame ----------------------------------------------------------------------------------------
  let time = 0
  function lights() {
    const candidates = []
    for (const g of dwarves.values()) {
      const info = g.userData.info
      const isCoding = Boolean(info?.liveCoding || info?.writing)
      candidates.push({
        x: g.position.x,
        y: 1.15,
        z: g.position.z,
        color: isCoding ? '#52f0ff' : '#ffba68',
        i: isCoding ? 7.2 + Math.sin(time * 7 + g.position.x) * 1.1 : 6.4,
        d: isCoding ? 9.5 : 9.8,
      })
    }
    for (const [key, g] of stations) {
      if (!key.endsWith(':b')) continue
      const k = g.userData.kind
      if (k === 'brazier') {
        candidates.push({ x: g.position.x, y: 1.2, z: g.position.z, color: '#ff9c38', i: 10.5 * (0.9 + 0.12 * Math.sin(time * 15 + g.position.x * 2) * Math.sin(time * 8.1)), d: 12 })
      } else if (k === 'ballista') {
        candidates.push({ x: g.position.x, y: 0.85, z: g.position.z, color: '#5ff0ff', i: 3.6 + Math.sin(time * 4 + g.position.x) * 0.6, d: 6.5 })
      } else if (k === 'tavern') {
        candidates.push({ x: g.position.x, y: 1.05, z: g.position.z, color: '#ffa242', i: 7.8 * (0.9 + 0.1 * Math.sin(time * 11 + g.position.x)), d: 10 })
      } else if (k === 'enchanter') {
        candidates.push({ x: g.position.x, y: 1.1, z: g.position.z, color: '#cc68ff', i: 8.2 + Math.sin(time * 3.5 + g.position.x) * 1.4, d: 10.5 })
      } else if (k === 'pillar') {
        candidates.push({ x: g.position.x, y: 1.42, z: g.position.z, color: '#ffe492', i: 3.8 + Math.sin(time * 3.8 + g.position.x) * 0.6, d: 7 })
      } else if (k === 'forge' || k === 'kitchen') {
        candidates.push({ x: g.position.x, y: 0.85, z: g.position.z, color: k === 'forge' ? '#ff7c2c' : '#ffa252', i: (k === 'forge' ? 8.2 : 4.8) * (0.88 + 0.12 * Math.sin(time * 13 + g.position.x) * Math.sin(time * 7.3)), d: 8.5 })
      }
    }
    if (caravanMesh.visible) {
      candidates.push({ x: caravanMesh.position.x, y: 1.65, z: caravanMesh.position.z, color: '#ffd45e', i: 9.0 + Math.sin(time * 5) * 1.0, d: 11.5 })
    }
    if (magmaCenters.length) {
      const m0 = magmaCenters[0]
      const m1 = magmaCenters[magmaCenters.length - 1]
      candidates.push({ x: m0[0], y: 0.7, z: m0[1], color: '#ff4e16', i: 8.6 + Math.sin(time * 3.1) * 1.6, d: 11.5 })
      if (m1 !== m0) candidates.push({ x: m1[0], y: 0.7, z: m1[1], color: '#ff4e16', i: 8.6 + Math.cos(time * 2.7) * 1.6, d: 11.5 })
    }
    if (state?.mapCache?.seen?.[3 * W + 28]) candidates.push({ x: 28, y: 0.75, z: 3, color: '#ff3a14', i: 9.6 + Math.sin(time * 2.8) * 2.2, d: 13 })
    candidates.push({ x: 28, y: 1.4, z: 26, color: '#ffd290', i: 4.2, d: 12 })
    candidates.push({ x: 28, y: 1.2, z: 30, color: '#ffcf8a', i: 3.4, d: 10 })
    const fx = controls.target.x, fz = controls.target.z
    candidates.sort((a, b) => (a.x - fx) ** 2 + (a.z - fz) ** 2 - ((b.x - fx) ** 2 + (b.z - fz) ** 2))
    pool.forEach((l, k) => {
      const c = candidates[k]
      if (!c) return void (l.intensity = 0)
      l.position.set(c.x, c.y, c.z)
      l.color.set(c.color)
      l.intensity = c.i
      l.distance = c.d
    })
  }
  function animate(dt) {
    time += dt
    waterMat.uniforms.time.value = time
    floodMat.uniforms.time.value = time
    magmaMat.uniforms.time.value = time
    markMat.opacity = 0.6 + 0.2 * Math.sin(time * 3)
    stressCrackMat.opacity = 0.62 + 0.34 * Math.sin(time * 5.2)
    crystalMat.opacity = 0.8 + 0.2 * Math.sin(time * 2.8)
    pathDotMat.opacity = 0.55 + 0.25 * Math.sin(time * 5)
    const speed = state?.speed ?? 1
    // Animate stations (brazier flames, tavern hearth, enchanter violet rune rings, ballista turret aiming)
    for (const [key, g] of stations) {
      if (!key.endsWith(':b')) continue
      if (g.userData.flame) {
        const f = g.userData.flame
        f.scale.set(1 + Math.sin(time * 18 + g.position.x) * 0.12, 0.85 + Math.sin(time * 13 + g.position.z) * 0.22, 1 + Math.cos(time * 16) * 0.12)
        if (Math.random() < dt * 4.5) emit(g.position.x, 1.0, g.position.z, '#ffaa44', 1, { speed: 0.25, up: 1.1, grav: -0.2, life: 1.2, spread: 0.2 })
      }
      if (g.userData.hearthFlame) {
        const hf = g.userData.hearthFlame
        hf.scale.set(1 + Math.sin(time * 15 + g.position.x) * 0.1, 0.85 + Math.sin(time * 11 + g.position.z) * 0.2, 1)
        if (Math.random() < dt * 3.5) emit(g.position.x, 0.9, g.position.z - 0.25, '#ffb84d', 1, { speed: 0.22, up: 0.85, grav: -0.18, life: 1.3, spread: 0.25 })
      }
      if (g.userData.runeCrystal) {
        g.userData.runeCrystal.position.y = 0.78 + Math.sin(time * 3 + g.position.x) * 0.08
        g.userData.runeCrystal.rotation.y = time * 1.4
        g.userData.runeRingA.rotation.z = time * 1.8
        g.userData.runeRingA.rotation.y = time * 0.9
        g.userData.runeRingB.rotation.z = -time * 1.3
        if (Math.random() < dt * 4.5) emit(g.position.x, 0.8, g.position.z, Math.random() < 0.65 ? '#c864ff' : '#74b8ff', 1, { speed: 0.35, up: 0.9, grav: -0.15, life: 1.4, spread: 0.5 })
      }
      if (g.userData.pillarRing) {
        g.userData.pillarRing.rotation.z = time * 1.1
        g.userData.pillarGem.rotation.y = time * 1.8
        g.userData.pillarGem.position.y = 1.64 + Math.sin(time * 3.2 + g.position.x) * 0.05
        if (Math.random() < dt * 2.4) emit(g.position.x, 1.45, g.position.z, Math.random() < 0.6 ? '#ffe27a' : '#7cf8ff', 1, { speed: 0.25, up: 0.35, grav: 0.1, life: 0.95, spread: 0.45 })
      }
      if (g.userData.turretHead && crawlers.size > 0) {
        let nearest = null, bestD = 85
        for (const cg of crawlers.values()) {
          const d2 = cg.position.distanceToSquared(g.position)
          if (d2 < bestD) ((nearest = cg), (bestD = d2))
        }
        if (nearest) {
          const aim = Math.atan2(nearest.position.x - g.position.x, nearest.position.z - g.position.z)
          let da = aim - g.userData.turretHead.rotation.y
          da = Math.atan2(Math.sin(da), Math.cos(da))
          g.userData.turretHead.rotation.y += da * Math.min(1, dt * 8)
        }
      }
    }
    // Animate runic ballista bolts
    for (let i = activeBolts.length - 1; i >= 0; i--) {
      const b = activeBolts[i]
      b.age += dt
      const p = Math.min(1, b.age / b.dur)
      b.mesh.position.lerpVectors(b.from, b.to, p)
      emit(b.mesh.position.x, b.mesh.position.y, b.mesh.position.z, '#70f8ff', 1, { speed: 0.3, up: 0.2, grav: 0.2, life: 0.25 })
      if (p >= 1) {
        emit(b.to.x, b.to.y, b.to.z, '#70f8ff', 18, { speed: 2.2, up: 1.2, grav: 3, life: 0.5 })
        scene.remove(b.mesh)
        activeBolts.splice(i, 1)
      }
    }
    for (const g of dwarves.values()) {
      const ud = g.userData,
        d = ud.info
      if (ud.flash > 0) {
        ud.flash = Math.max(0, ud.flash - dt)
        ud.body.scale.setScalar(1.05 + ud.flash * 0.45)
      } else {
        ud.body.scale.setScalar(1.05)
      }
      const before = g.position.clone()
      g.position.lerp(ud.goal, Math.min(1, dt * 4.5 * speed))
      const moving = before.distanceTo(g.position) > 0.002
      const t = time + ud.phase
      const face = moving ? Math.atan2(g.position.x - before.x, g.position.z - before.z) : d.target != null ? Math.atan2((d.target % W) - g.position.x, Math.floor(d.target / W) - g.position.z) : ud.face ?? 0
      ud.face = face
      let dr = face - g.rotation.y
      dr = Math.atan2(Math.sin(dr), Math.cos(dr))
      g.rotation.y += dr * Math.min(1, dt * 10)
      const { body, armR, armL, head, pick, ring, lockHalo, codeGlyph, gearGroup } = ud
      body.rotation.set(0, 0, 0)
      body.position.set(0, 0, 0)
      armL.rotation.set(0, 0, 0)
      armR.rotation.set(0, 0, 0)
      head.rotation.set(0, 0, 0)
      pick.visible = ['dig', 'chop', 'build', 'fight', 'harvest', 'craft'].includes(d.doing)
      ring.visible = selected === d.id
      ring.scale.setScalar(1 + Math.sin(time * 4) * 0.06)
      const isCoding = Boolean(d.liveCoding || d.writing)
      if (codeGlyph) {
        codeGlyph.visible = isCoding
        if (isCoding) {
          codeGlyph.position.y = 1.42 + Math.sin(time * 4.5 + ud.phase) * 0.07
          codeGlyph.rotation.y = time * 1.4
          if (gearGroup) gearGroup.rotation.z = -time * 3.2
          if (Math.random() < dt * 6) emit(g.position.x, 1.42, g.position.z, '#52f6ff', 1, { speed: 0.45, up: 0.65, grav: -0.1, life: 0.75, spread: 0.35 })
        }
      }
      if (lockHalo) {
        const hasLock = Array.isArray(d.lockKeys) && d.lockKeys.length > 0
        lockHalo.visible = hasLock || isCoding
        if (lockHalo.visible) lockHalo.scale.setScalar(1 + Math.sin(time * 5 + ud.phase) * 0.07)
      }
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
      } else if (d.doing === 'ponder' || d.writing || d.liveCoding) {
        head.rotation.z = Math.sin(t * 1.5) * 0.15
        armR.rotation.x = -1.6
        armR.rotation.z = 0.5
      } else {
        body.position.y = Math.sin(t * 2) * 0.01
        armL.rotation.x = Math.sin(t * 1.3) * 0.05
      }
    }
    for (const g of crawlers.values()) {
      const rate = g.userData.kind === 'skitterer' ? 5.5 : g.userData.kind === 'stalker' ? 2.2 : 3
      g.position.lerp(g.userData.goal, Math.min(1, dt * rate * speed))
      const dir = v.copy(g.userData.goal).sub(g.position)
      if (dir.lengthSq() > 0.0004) g.rotation.y = Math.atan2(dir.x, dir.z)
      if (g.userData.flash > 0) {
        g.userData.flash = Math.max(0, g.userData.flash - dt)
        g.scale.setScalar(1 + g.userData.flash * 0.5)
      } else g.scale.setScalar(1)
      if (g.userData.kind === 'crawler') g.userData.segs.forEach((s, k) => (s.position.x = Math.sin(time * 9 - k * 0.9) * 0.05))
      else if (g.userData.kind === 'skitterer') g.position.y = Math.abs(Math.sin(time * 18)) * 0.05
      else g.position.y = Math.abs(Math.sin(time * 5)) * 0.03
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
    // Animate visiting merchant caravan pack-mule & warm lantern beacon
    if (caravanMesh.visible) {
      const ud = caravanMesh.userData
      ud.muleHead.rotation.z = Math.sin(time * 2.2) * 0.14 - 0.1
      ud.beaconOrb.scale.setScalar(1 + Math.sin(time * 5) * 0.08)
      ud.beaconRing.rotation.z = time * 0.6
      ud.beaconRing.scale.setScalar(1 + Math.sin(time * 2.5) * 0.06)
      if (Math.random() < dt * 5) emit(caravanMesh.position.x + 0.15, 1.55, caravanMesh.position.z - 0.42, '#ffd86b', 1, { speed: 0.35, up: 0.55, grav: -0.08, life: 1.8, spread: 0.4 })
    }
    // Ambient falling ceiling grit under unstable cavern roofs & steam wisps from aquifer vents
    if (unstableCoords.length && Math.random() < dt * Math.min(10, unstableCoords.length * 1.4)) {
      const u = unstableCoords[Math.floor(Math.random() * unstableCoords.length)]
      emit(u[0] + (Math.random() - 0.5) * 0.7, 1.25, u[1] + (Math.random() - 0.5) * 0.7, u[2] >= 0.75 ? '#ff9438' : '#b89f82', 1, { speed: 0.25, up: -0.15, grav: 3.6, life: 0.85, spread: 0.35 })
    }
    if (steamVentCoords.length && Math.random() < dt * 8) {
      const sv = steamVentCoords[Math.floor(Math.random() * steamVentCoords.length)]
      emit(sv.x + (Math.random() - 0.5) * 0.6, 0.14, sv.y + (Math.random() - 0.5) * 0.6, Math.random() < 0.55 ? '#d8f8ff' : '#6eeeff', 1, { speed: 0.28, up: 1.15, grav: -0.22, life: 1.7, spread: 0.5 })
    }
    // Ambient magma pool embers in the deep north
    if (magmaCenters.length && Math.random() < dt * 10) {
      const m = magmaCenters[Math.floor(Math.random() * magmaCenters.length)]
      emit(m[0] + (Math.random() - 0.5) * 0.8, 0.08, m[1] + (Math.random() - 0.5) * 0.8, Math.random() < 0.6 ? '#ff5818' : '#ffc240', 1, { speed: 0.28, up: 1.1, grav: -0.16, life: 2.2 })
    }
    // Ambient emitters: cavern dust motes, moss spores, glowing magma crack embers, forge sparks.
    if (state?.mapCache) {
      const seen = state.mapCache.seen
      if (Math.random() < dt * 7 && seen[19 * W + 46]) emit(40 + Math.random() * 12, 0.2, 14 + Math.random() * 10, Math.random() < 0.5 ? '#5fffc8' : '#7fd8ff', 1, { speed: 0.15, up: 0.25, grav: -0.02, life: 6 })
      if (Math.random() < dt * 9 && seen[3 * W + 28]) emit(25 + Math.random() * 7, 0.12, 3, Math.random() < 0.6 ? '#ff5020' : '#ffaa30', 1, { speed: 0.28, up: 0.95, grav: -0.15, life: 2.6 })
      for (const [key, g] of stations) if (key.endsWith(':b') && g.userData.kind === 'forge' && Math.random() < dt * 4) emit(g.position.x, 0.9, g.position.z, '#ffa040', 1, { speed: 0.35, up: 1.3, grav: 0.4, life: 1.4 })
      // Floating subterranean dust motes around the camera focus
      if (Math.random() < dt * 8) {
        const dx = controls.target.x + (Math.random() - 0.5) * 20
        const dz = controls.target.z + (Math.random() - 0.5) * 16
        emit(dx, 0.3 + Math.random() * 1.8, dz, Math.random() < 0.7 ? '#ffe2b0' : '#9ce8ff', 1, { speed: 0.08, up: 0.04, grav: -0.015, life: 4.5 })
      }
    }
    if (Math.random() < dt * 4) emit(20 + Math.random() * 16, 0.4 + Math.random() * 2, 34 + Math.random() * 6, '#fff0c8', 1, { speed: 0.1, up: 0.05, grav: -0.02, life: 4 })
    if (camTween) {
      camTween.elapsed += dt
      const t = Math.min(1, camTween.elapsed / camTween.duration)
      const ease = 1 - (1 - t) ** 3
      _pos.lerpVectors(camTween.fromTarget, camTween.toTarget, ease)
      if (camTween.toOffset) {
        _off.lerpVectors(camTween.fromOffset, camTween.toOffset, ease)
        controls.target.copy(_pos)
        camera.position.copy(_pos).add(_off)
      } else {
        _delta.copy(_pos).sub(controls.target)
        controls.target.copy(_pos)
        camera.position.add(_delta)
      }
      if (t >= 1) camTween = null
    } else if (following) {
      const g = dwarves.get(following)
      if (g) {
        _delta.set(g.position.x - controls.target.x, 0, g.position.z - controls.target.z)
        const k = 1 - Math.exp(-5.5 * dt)
        _delta.multiplyScalar(k)
        controls.target.add(_delta)
        camera.position.add(_delta)
      } else following = null
    }
    // Keep the view over the mountain rather than the void beyond the map.
    const cx = Math.max(4, Math.min(W - 4, controls.target.x)),
      cz = Math.max(3, Math.min(H - 9, controls.target.z))
    if (cx !== controls.target.x || cz !== controls.target.z) {
      const d = v.set(cx - controls.target.x, 0, cz - controls.target.z)
      controls.target.add(d)
      camera.position.add(d)
    }
    // Smooth damped camera shake
    camera.position.sub(shakeOff)
    if (shakeMag > 0.004) {
      shakeOff.set((Math.random() - 0.5) * shakeMag, (Math.random() - 0.5) * shakeMag * 0.5, (Math.random() - 0.5) * shakeMag)
      shakeMag *= Math.pow(0.008, dt)
    } else {
      shakeMag = 0
      shakeOff.set(0, 0, 0)
    }
    camera.position.add(shakeOff)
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
    hemi.intensity = 0.68 + day * 0.24
    moon.intensity = 0.38 + (1 - day) * 0.2
    fog.color.setRGB(0.043 + day * 0.015, 0.036 + day * 0.012, 0.052 + (1 - day) * 0.014)
    fog.density = 0.0076 + (1 - day) * 0.0014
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
      syncExtras(s)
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
    /** Smoothly glide the camera to a tile with cubic ease-out. */
    focus(x, y, duration = 0.55) {
      following = null
      const tx = Math.max(4, Math.min(W - 4, x))
      const tz = Math.max(3, Math.min(H - 9, y))
      camTween = {
        fromTarget: controls.target.clone(),
        toTarget: new THREE.Vector3(tx, 0, tz),
        fromOffset: null,
        toOffset: null,
        elapsed: 0,
        duration,
      }
    },
    /** Smoothly fly the camera to a cinematic preset target & vantage angle. */
    flyTo(x, y, { distance = null, elevation = null, azimuth = null, duration = 0.72 } = {}) {
      following = null
      const tx = Math.max(4, Math.min(W - 4, x))
      const tz = Math.max(3, Math.min(H - 9, y))
      const curOff = camera.position.clone().sub(controls.target)
      let toOffset = null
      if (distance != null || elevation != null || azimuth != null) {
        const curDist = curOff.length() || 24
        const d = distance ?? curDist
        const elev = elevation ?? Math.asin(Math.max(-0.95, Math.min(0.95, curOff.y / curDist)))
        const az = azimuth ?? Math.atan2(curOff.x, curOff.z)
        const horiz = d * Math.cos(elev)
        toOffset = new THREE.Vector3(Math.sin(az) * horiz, d * Math.sin(elev), Math.cos(az) * horiz)
      }
      camTween = {
        fromTarget: controls.target.clone(),
        toTarget: new THREE.Vector3(tx, 0, tz),
        fromOffset: curOff,
        toOffset,
        elapsed: 0,
        duration,
      }
    },
    /** Keep the camera on a dwarf until the overseer pans away. */
    follow(id) {
      following = id
      if (id) camTween = null
    },
    get following() {
      return following
    },
    pan(dx, dz) {
      following = null
      camTween = null
      const forward = _pos.subVectors(controls.target, camera.position).setY(0).normalize()
      const right = _off.crossVectors(forward, v.set(0, 1, 0))
      _delta.copy(right).multiplyScalar(dx).addScaledVector(forward, dz)
      controls.target.add(_delta)
      camera.position.add(_delta)
    },
    setTool(tool) {
      controls.mouseButtons.LEFT = tool === 'look' ? THREE.MOUSE.PAN : null
      hover.material.color.copy(tool === 'dig' ? glow('#ffa030', 1.6) : glow('#ffe0a0', 1.5))
      if (!['bed', 'kitchen', 'forge', 'mason', 'brazier', 'ballista', 'tavern', 'enchanter', 'pillar'].includes(tool)) this.preview(null)
    },
    shake(amount = 0.2) {
      shakeMag = Math.max(shakeMag, amount)
    },
    cameraBox() {
      const dist = camera.position.distanceTo(controls.target)
      return { x: controls.target.x, y: controls.target.z, span: Math.max(8, dist * 0.55) }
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
      const hitM = caravanMesh.visible ? ray.intersectObject(caravanMesh, true)[0] : null
      const merchant = Boolean(hitM)
      const hitR = ray.intersectObject(rocks)[0]
      const ground = ray.ray.intersectPlane(new THREE.Plane(new THREE.Vector3(0, 1, 0), 0), new THREE.Vector3())
      let tile = null
      if (hitR && hitR.instanceId != null) tile = tileOfRock[hitR.instanceId]
      else if (ground) {
        const x = Math.round(ground.x),
          y = Math.round(ground.z)
        if (x >= 0 && y >= 0 && x < W && y < H) tile = y * W + x
      }
      return { dwarf, merchant, tile, x: tile == null ? null : tile % W, y: tile == null ? null : Math.floor(tile / W) }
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
          if (!['rock', 'copper', 'iron', 'gem', 'relic'].includes(lastTiles.tiles[i])) continue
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
        _pos.set(g.position.x, g.userData.info.doing === 'sleep' ? 0.6 : 1.3, g.position.z).project(camera)
        if (_pos.z > 1) continue
        out.push({ d: g.userData.info, x: ((_pos.x + 1) / 2) * innerWidth, y: ((1 - _pos.y) / 2) * innerHeight, far: camera.position.distanceTo(g.position) })
      }
      return out
    },
    /** Cleanly release GPU buffers, textures, and transient meshes. */
    dispose() {
      controls.removeEventListener('start', onControlStart)
      controls.dispose()
      for (const g of dwarves.values()) (scene.remove(g), disposeObject(g))
      dwarves.clear()
      for (const g of crawlers.values()) (scene.remove(g), disposeObject(g))
      crawlers.clear()
      for (const g of stations.values()) (scene.remove(g), disposeObject(g))
      stations.clear()
      for (const b of activeBolts.splice(0)) scene.remove(b.mesh)
      if (water) (scene.remove(water), water.geometry.dispose(), (water = null))
      if (floodMesh) (scene.remove(floodMesh), floodMesh.geometry.dispose(), (floodMesh = null))
      if (magma) (scene.remove(magma), magma.geometry.dispose(), (magma = null))
      for (const geo of Object.values(itemGeos)) geo.dispose()
      boltGeo.dispose()
      boltMat.dispose()
      rockTex.dispose()
      floorTex.dispose()
      hatch.dispose()
      crackTex.dispose()
      pgeo.dispose()
      composer.dispose()
      renderer.dispose()
    },
  }
}
