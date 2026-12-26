// Procedural Web Audio engine for Emberdeep: zero external assets, crisp subterranean tactile feedback.
// Lazy-initializes on the first user gesture and persists mute preference in localStorage.
export function createAudio() {
  let ctx = null
  let master = null
  let ambGain = null
  let ambStarted = false
  let enabled = true
  try {
    const saved = localStorage.getItem('emberdeep:audio')
    if (saved !== null) enabled = JSON.parse(saved)
  } catch {
    // ignore storage errors
  }

  function ensure() {
    if (!enabled) return null
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext
      if (!AC) return null
      ctx = new AC()
      master = ctx.createGain()
      master.gain.value = 0.42
      master.connect(ctx.destination)
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    if (!ambStarted && ctx) startAmbience()
    return ctx
  }

  function startAmbience() {
    if (!ctx || ambStarted) return
    ambStarted = true
    // Soft warm subterranean cavern rumble using filtered brown noise.
    const len = ctx.sampleRate * 3
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1
      data[i] = (last + 0.025 * white) / 1.025
      last = data[i]
      data[i] *= 2.4
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    src.loop = true
    const filter = ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 95
    filter.Q.value = 0.8
    ambGain = ctx.createGain()
    ambGain.gain.value = enabled ? 0.09 : 0
    src.connect(filter)
    filter.connect(ambGain)
    ambGain.connect(master)
    src.start()
  }

  function noiseBurst(c, { duration = 0.08, freq = 1200, q = 1.2, type = 'bandpass', gain = 0.14, freqEnd = null } = {}) {
    const t = c.currentTime
    const len = Math.max(1, Math.floor(c.sampleRate * duration))
    const buf = c.createBuffer(1, len, c.sampleRate)
    const d = buf.getChannelData(0)
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1
    const src = c.createBufferSource()
    src.buffer = buf
    const filt = c.createBiquadFilter()
    filt.type = type
    filt.frequency.setValueAtTime(freq, t)
    if (freqEnd) filt.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), t + duration)
    filt.Q.value = q
    const g = c.createGain()
    g.gain.setValueAtTime(gain, t)
    g.gain.exponentialRampToValueAtTime(0.001, t + duration)
    src.connect(filt)
    filt.connect(g)
    g.connect(master)
    src.start(t)
    src.stop(t + duration + 0.01)
  }

  function tone(c, { freq = 440, freqEnd = null, type = 'sine', duration = 0.15, gain = 0.12, delay = 0, attack = 0.004 } = {}) {
    const t = c.currentTime + delay
    const osc = c.createOscillator()
    osc.type = type
    osc.frequency.setValueAtTime(freq, t)
    if (freqEnd) osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t + duration)
    const g = c.createGain()
    g.gain.setValueAtTime(0.0001, t)
    g.gain.linearRampToValueAtTime(gain, t + attack)
    g.gain.exponentialRampToValueAtTime(0.0008, t + duration)
    osc.connect(g)
    g.connect(master)
    osc.start(t)
    osc.stop(t + duration + 0.02)
  }

  const lastPlayed = new Map()
  function play(kind, vol = 1) {
    if (!enabled) return
    const now = performance.now()
    const minGap = kind === 'pick' || kind === 'chisel' ? 90 : 50
    if (now - (lastPlayed.get(kind) ?? 0) < minGap) return
    lastPlayed.set(kind, now)
    const c = ensure()
    if (!c) return
    const v = Math.max(0.1, Math.min(1.4, vol))
    const jitter = 0.92 + Math.random() * 0.16

    switch (kind) {
      case 'pick':
        tone(c, { freq: 1620 * jitter, freqEnd: 1180 * jitter, type: 'triangle', duration: 0.075, gain: 0.09 * v })
        noiseBurst(c, { duration: 0.045, freq: 2800 * jitter, q: 2.2, gain: 0.08 * v })
        break
      case 'rubble':
        noiseBurst(c, { duration: 0.22, freq: 240, freqEnd: 85, type: 'lowpass', q: 0.9, gain: 0.2 * v })
        tone(c, { freq: 115 * jitter, freqEnd: 48, type: 'sine', duration: 0.18, gain: 0.16 * v })
        break
      case 'anvil':
        tone(c, { freq: 720 * jitter, type: 'triangle', duration: 0.42, gain: 0.14 * v })
        tone(c, { freq: 1445 * jitter, type: 'sine', duration: 0.34, gain: 0.09 * v })
        tone(c, { freq: 2290 * jitter, type: 'sine', duration: 0.22, gain: 0.05 * v })
        noiseBurst(c, { duration: 0.03, freq: 4200, q: 3, gain: 0.06 * v })
        break
      case 'chisel':
        tone(c, { freq: 980 * jitter, freqEnd: 650, type: 'triangle', duration: 0.06, gain: 0.08 * v })
        noiseBurst(c, { duration: 0.035, freq: 1900, q: 2, gain: 0.07 * v })
        break
      case 'sizzle':
        noiseBurst(c, { duration: 0.24, freq: 3200, freqEnd: 2200, q: 1.4, gain: 0.055 * v })
        break
      case 'timber':
        tone(c, { freq: 210 * jitter, freqEnd: 85, type: 'triangle', duration: 0.12, gain: 0.14 * v })
        noiseBurst(c, { duration: 0.08, freq: 520, type: 'lowpass', gain: 0.11 * v })
        break
      case 'clash':
        tone(c, { freq: 920 * jitter, freqEnd: 540, type: 'sawtooth', duration: 0.12, gain: 0.11 * v })
        tone(c, { freq: 1380 * jitter, freqEnd: 880, type: 'square', duration: 0.09, gain: 0.06 * v })
        noiseBurst(c, { duration: 0.07, freq: 3400, q: 2.5, gain: 0.1 * v })
        break
      case 'hiss':
        noiseBurst(c, { duration: 0.26, freq: 3400, freqEnd: 1200, q: 3.5, gain: 0.14 * v })
        break
      case 'ballista':
        tone(c, { freq: 260, freqEnd: 110, type: 'sawtooth', duration: 0.14, gain: 0.16 * v })
        noiseBurst(c, { duration: 0.16, freq: 2600, freqEnd: 900, q: 2, gain: 0.12 * v })
        break
      case 'load':
        tone(c, { freq: 440, type: 'square', duration: 0.035, gain: 0.07 * v })
        tone(c, { freq: 580, type: 'square', duration: 0.04, gain: 0.07 * v, delay: 0.06 })
        break
      case 'relic':
        ;[784, 1046.5, 1318.5, 1568].forEach((f, idx) =>
          tone(c, { freq: f, type: 'sine', duration: 0.55, gain: 0.11 * v, delay: idx * 0.07 }),
        )
        break
      case 'relic_secured':
        ;[523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, idx) =>
          tone(c, { freq: f, type: 'triangle', duration: 0.85, gain: 0.12 * v, delay: idx * 0.08 }),
        )
        break
      case 'horn':
        tone(c, { freq: 130.8, freqEnd: 123, type: 'sawtooth', duration: 0.9, gain: 0.12 * v, attack: 0.06 })
        tone(c, { freq: 196.0, freqEnd: 185, type: 'triangle', duration: 0.85, gain: 0.09 * v, attack: 0.08 })
        break
      case 'signal':
        tone(c, { freq: 523.25, type: 'triangle', duration: 0.13, gain: 0.1 * v })
        tone(c, { freq: 698.46, type: 'triangle', duration: 0.18, gain: 0.1 * v, delay: 0.11 })
        break
      case 'brew':
        tone(c, { freq: 340 * jitter, freqEnd: 520 * jitter, type: 'sine', duration: 0.12, gain: 0.09 * v })
        tone(c, { freq: 880 * jitter, type: 'triangle', duration: 0.14, gain: 0.08 * v, delay: 0.08 })
        noiseBurst(c, { duration: 0.16, freq: 1800, freqEnd: 900, q: 1.8, gain: 0.05 * v })
        break
      case 'enchant':
        ;[587.33, 880, 1174.66, 1760].forEach((f, idx) =>
          tone(c, { freq: f, type: 'sine', duration: 0.65, gain: 0.09 * v, delay: idx * 0.06 }),
        )
        break
      case 'barter':
        tone(c, { freq: 1318.5, type: 'triangle', duration: 0.14, gain: 0.1 * v })
        tone(c, { freq: 1568, type: 'triangle', duration: 0.18, gain: 0.1 * v, delay: 0.07 })
        tone(c, { freq: 2093, type: 'sine', duration: 0.25, gain: 0.08 * v, delay: 0.15 })
        break
      case 'dilemma':
        tone(c, { freq: 146.83, freqEnd: 138.6, type: 'triangle', duration: 1.2, gain: 0.14 * v, attack: 0.03 })
        tone(c, { freq: 293.66, type: 'sine', duration: 1.0, gain: 0.08 * v, delay: 0.04 })
        tone(c, { freq: 440, type: 'sine', duration: 0.8, gain: 0.05 * v, delay: 0.08 })
        break
      case 'bond':
        tone(c, { freq: 523.25, type: 'sine', duration: 0.24, gain: 0.08 * v })
        tone(c, { freq: 659.25, type: 'sine', duration: 0.3, gain: 0.08 * v, delay: 0.09 })
        break
      case 'rival':
        tone(c, { freq: 175, freqEnd: 130, type: 'sawtooth', duration: 0.16, gain: 0.08 * v })
        tone(c, { freq: 145, freqEnd: 112, type: 'triangle', duration: 0.16, gain: 0.07 * v, delay: 0.08 })
        break
      case 'cavein':
        noiseBurst(c, { duration: 0.55, freq: 190, freqEnd: 55, type: 'lowpass', q: 1.1, gain: 0.28 * v })
        tone(c, { freq: 92, freqEnd: 34, type: 'sawtooth', duration: 0.48, gain: 0.18 * v })
        break
      case 'flood':
        noiseBurst(c, { duration: 0.42, freq: 900, freqEnd: 380, type: 'bandpass', q: 1.8, gain: 0.16 * v })
        tone(c, { freq: 290, freqEnd: 180, type: 'sine', duration: 0.28, gain: 0.08 * v })
        break
      case 'pillar':
        tone(c, { freq: 330, type: 'triangle', duration: 0.22, gain: 0.12 * v })
        tone(c, { freq: 495, type: 'sine', duration: 0.28, gain: 0.1 * v, delay: 0.07 })
        tone(c, { freq: 660, type: 'sine', duration: 0.34, gain: 0.09 * v, delay: 0.14 })
        break
      case 'mentor':
        ;[523.25, 659.25, 783.99, 1046.5].forEach((f, idx) =>
          tone(c, { freq: f, type: 'triangle', duration: 0.42, gain: 0.1 * v, delay: idx * 0.065 }),
        )
        break
      case 'siren':
        tone(c, { freq: 620, freqEnd: 460, type: 'triangle', duration: 0.28, gain: 0.1 * v })
        tone(c, { freq: 460, freqEnd: 620, type: 'triangle', duration: 0.28, gain: 0.1 * v, delay: 0.28 })
        break
      case 'ui':
        tone(c, { freq: 640, freqEnd: 780, type: 'sine', duration: 0.045, gain: 0.06 * v })
        break
    }
  }

  function setEnabled(next) {
    enabled = Boolean(next)
    try {
      localStorage.setItem('emberdeep:audio', JSON.stringify(enabled))
    } catch {
      // ignore
    }
    if (enabled) {
      ensure()
      if (ambGain && ctx) ambGain.gain.setTargetAtTime(0.09, ctx.currentTime, 0.25)
    } else if (ambGain && ctx) {
      ambGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.15)
    }
    return enabled
  }

  return {
    play,
    unlock: () => ensure(),
    isEnabled: () => enabled,
    toggle: () => setEnabled(!enabled),
    setEnabled,
  }
}
