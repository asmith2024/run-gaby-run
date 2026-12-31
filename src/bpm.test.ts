import { describe, expect, it } from 'vitest'
import { detectBpm, lockRate, playbackRate } from './bpm'

const RATE = 22050

/** A decaying kick on every beat with a quieter noise hit between beats. */
function drums(bpm: number, seconds = 40): Float32Array {
  const samples = new Float32Array(RATE * seconds)
  const beat = (60 * RATE) / bpm
  for (let i = 0; i < samples.length; i++) {
    const kick = (i % beat) / RATE
    const hat = ((i + beat / 2) % beat) / RATE
    samples[i] = 0.8 * Math.sin(2 * Math.PI * 60 * kick) * Math.exp(-kick * 25) + 0.1 * (Math.sin(i * i) * Math.exp(-hat * 60))
  }
  return samples
}

describe('detectBpm', () => {
  it.each([85, 100, 120, 128, 150, 172])('finds a steady beat at %i BPM', (bpm) => {
    expect(Math.abs(detectBpm(drums(bpm), RATE)! - bpm)).toBeLessThan(0.5)
  })

  it('gives no answer for silence, a steady tone or a very short clip', () => {
    expect(detectBpm(new Float32Array(RATE * 40), RATE)).toBeUndefined()
    expect(detectBpm(new Float32Array(RATE * 40).map((_, i) => Math.sin(i / 10)), RATE)).toBeUndefined()
    expect(detectBpm(drums(120, 2), RATE)).toBeUndefined()
    expect(detectBpm(new Float32Array(0), RATE)).toBeUndefined()
  })
})

describe('lockRate', () => {
  it('matches the target, or half or double it, with the smallest change', () => {
    expect(lockRate(160, 170)).toBeCloseTo(170 / 160)
    expect(lockRate(88, 170)).toBeCloseTo(85 / 88)
    expect(lockRate(170, 80)).toBeCloseTo(160 / 170)
    expect(lockRate(120, 170)).toBeCloseTo(85 / 120)
  })
})

describe('playbackRate', () => {
  it('uses the lock, then the shift, then normal speed', () => {
    expect(playbackRate({ bpm: 100 })).toBe(1)
    expect(playbackRate({ bpm: 100, shiftBpm: 110 })).toBeCloseTo(1.1)
    expect(playbackRate({ bpm: 100, shiftBpm: 110 }, 90)).toBeCloseTo(0.9)
  })

  it('matches the lock exactly when half speed is not allowed', () => {
    expect(playbackRate({ bpm: 88 }, 170, true)).toBeCloseTo(85 / 88)
    expect(playbackRate({ bpm: 88 }, 170, false)).toBeCloseTo(170 / 88)
    expect(playbackRate({ bpm: 170 }, 80, false)).toBeCloseTo(80 / 170)
  })

  it('leaves songs without a known BPM alone', () => {
    expect(playbackRate({}, 170)).toBe(1)
    expect(playbackRate({ bpm: null }, 170)).toBe(1)
  })
})
