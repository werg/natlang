// Subtle procedural Web Audio soundscape for Greyvale:
// alpine wind, distant river murmur, Crown Bridge bell tolls, lantern-kindle chime, and parchment seal rustle.
import { river } from './paths.mjs'

export function createSoundscape() {
  let ctx = null
  let master = null
  let windGain = null
  let windFilter = null
  let riverGain = null
  let enabled = localStorage.getItem('greyvale.ambient') !== 'off'
  let started = false

  function noiseBuffer(audioCtx, seconds = 3, brown = false) {
    const length = Math.floor(audioCtx.sampleRate * seconds)
    const buf = audioCtx.createBuffer(1, length, audioCtx.sampleRate)
    const data = buf.getChannelData(0)
    let last = 0
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1
      if (brown) {
        last = (last + 0.03 * white) / 1.03
        data[i] = last * 3.1
      } else {
        last = 0.72 * last + 0.28 * white
        data[i] = last * 0.9
      }
    }
    return buf
  }

  function ensure() {
    if (!enabled || typeof window === 'undefined' || !window.AudioContext) return null
    if (!ctx) {
      ctx = new AudioContext()
      master = ctx.createGain()
      master.gain.value = 0.001
      master.connect(ctx.destination)

      // Gentle alpine wind (bandpass noise modulated by a slow LFO)
      const windSrc = ctx.createBufferSource()
      windSrc.buffer = noiseBuffer(ctx, 4, false)
      windSrc.loop = true
      windFilter = ctx.createBiquadFilter()
      windFilter.type = 'bandpass'
      windFilter.frequency.value = 340
      windFilter.Q.value = 2.4
      windGain = ctx.createGain()
      windGain.gain.value = 0.045

      const lfo = ctx.createOscillator()
      lfo.type = 'sine'
      lfo.frequency.value = 0.11
      const lfoGain = ctx.createGain()
      lfoGain.gain.value = 110
      lfo.connect(lfoGain).connect(windFilter.frequency)
      lfo.start()

      windSrc.connect(windFilter).connect(windGain).connect(master)
      windSrc.start()

      // Distant river murmur (lowpass brown noise scaled by distance to river)
      const riverSrc = ctx.createBufferSource()
      riverSrc.buffer = noiseBuffer(ctx, 4, true)
      riverSrc.loop = true
      const riverFilter = ctx.createBiquadFilter()
      riverFilter.type = 'lowpass'
      riverFilter.frequency.value = 520
      riverGain = ctx.createGain()
      riverGain.gain.value = 0.015
      riverSrc.connect(riverFilter).connect(riverGain).connect(master)
      riverSrc.start()

      master.gain.setTargetAtTime(0.45, ctx.currentTime, 0.8)
      started = true
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {})
    return ctx
  }

  function setEnabled(next) {
    enabled = Boolean(next)
    localStorage.setItem('greyvale.ambient', enabled ? 'on' : 'off')
    if (!enabled && ctx && master) {
      master.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.18)
    } else if (enabled) {
      const a = ensure()
      if (a && master) master.gain.setTargetAtTime(0.45, a.currentTime, 0.35)
    }
    return enabled
  }

  function update(s) {
    if (!enabled || !started || !ctx || ctx.state !== 'running' || !s?.player) return
    const now = ctx.currentTime
    const inside = Boolean(s.player.inside)
    const weatherBoost = s.weather === 'Rain' ? 1.55 : s.weather === 'Mist' ? 1.15 : 1.0
    const distRiver = Math.abs(s.player.x - river(s.player.z))
    const riverProx = Math.max(0, 1 - distRiver / 72)
    windGain.gain.setTargetAtTime((inside ? 0.012 : 0.042) * weatherBoost, now, 0.6)
    windFilter.frequency.setTargetAtTime(s.weather === 'Rain' ? 490 : 320, now, 0.7)
    riverGain.gain.setTargetAtTime((inside ? 0.004 : 0.012 + riverProx * riverProx * 0.13), now, 0.45)
  }

  // Resonant bronze Crown Bridge bell toll at the turn of each hour
  function bellToll() {
    const a = ensure()
    if (!a || a.state !== 'running') return
    const now = a.currentTime
    const partials = [
      [196.0, 0.24, 3.8],
      [392.0, 0.14, 2.8],
      [466.16, 0.09, 2.2],
      [587.33, 0.06, 1.7],
      [784.0, 0.035, 1.2],
    ]
    for (const [freq, amp, dur] of partials) {
      const osc = a.createOscillator()
      const gain = a.createGain()
      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, now)
      osc.frequency.exponentialRampToValueAtTime(freq * 0.996, now + dur)
      gain.gain.setValueAtTime(0.0001, now)
      gain.gain.linearRampToValueAtTime(amp, now + 0.015)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + dur)
      osc.connect(gain).connect(master)
      osc.start(now)
      osc.stop(now + dur + 0.05)
    }
  }

  // Crystalline lantern-kindle chime
  function lanternChime() {
    const a = ensure()
    if (!a || a.state !== 'running') return
    const now = a.currentTime
    const notes = [523.25, 659.25, 783.99, 1046.5]
    notes.forEach((freq, i) => {
      const t = now + i * 0.095
      const osc = a.createOscillator()
      const gain = a.createGain()
      osc.type = 'triangle'
      osc.frequency.setValueAtTime(freq, t)
      gain.gain.setValueAtTime(0.0001, t)
      gain.gain.linearRampToValueAtTime(0.11 - i * 0.015, t + 0.02)
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.35)
      osc.connect(gain).connect(master)
      osc.start(t)
      osc.stop(t + 1.4)
    })
  }

  // Subtle parchment rustle + wax seal thump on council seal
  function parchmentSeal() {
    const a = ensure()
    if (!a || a.state !== 'running') return
    const now = a.currentTime
    const src = a.createBufferSource()
    src.buffer = noiseBuffer(a, 0.32, false)
    const bp = a.createBiquadFilter()
    bp.type = 'bandpass'
    bp.frequency.setValueAtTime(1650, now)
    bp.Q.value = 1.6
    const g = a.createGain()
    g.gain.setValueAtTime(0.001, now)
    g.gain.linearRampToValueAtTime(0.14, now + 0.04)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.28)
    src.connect(bp).connect(g).connect(master)
    src.start(now)
    src.stop(now + 0.3)

    // Warm wax-stamp thump
    const thump = a.createOscillator()
    const tg = a.createGain()
    thump.type = 'sine'
    thump.frequency.setValueAtTime(118, now + 0.14)
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.32)
    tg.gain.setValueAtTime(0.001, now + 0.14)
    tg.gain.linearRampToValueAtTime(0.18, now + 0.155)
    tg.gain.exponentialRampToValueAtTime(0.0001, now + 0.34)
    thump.connect(tg).connect(master)
    thump.start(now + 0.14)
    thump.stop(now + 0.36)
  }

  // Gentle soft pulse when toggling Mind Lens
  function lensToggle(on) {
    const a = ensure()
    if (!a || a.state !== 'running') return
    const now = a.currentTime
    const osc = a.createOscillator()
    const g = a.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(on ? 440 : 587, now)
    osc.frequency.exponentialRampToValueAtTime(on ? 660 : 392, now + 0.14)
    g.gain.setValueAtTime(0.0001, now)
    g.gain.linearRampToValueAtTime(0.06, now + 0.02)
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.19)
    osc.connect(g).connect(master)
    osc.start(now)
    osc.stop(now + 0.22)
  }

  return {
    isEnabled: () => enabled,
    toggle: () => setEnabled(!enabled),
    unlock: () => {
      if (enabled) ensure()
    },
    update,
    bellToll,
    lanternChime,
    parchmentSeal,
    lensToggle,
  }
}
