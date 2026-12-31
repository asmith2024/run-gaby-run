import { readFileTags } from './metadata'
import type { Track } from './player'

/** Low enough to keep decoded songs small, and still well above what beats need. */
const SAMPLE_RATE = 22050
const FRAME = 256
/** Longer files, such as DJ mixes, would take too much memory to decode on a phone. */
const MAX_DECODE_SECONDS = 15 * 60
const DURATION_TIMEOUT_MS = 10_000
const MAX_ANALYSED_SECONDS = 120
const MIN_BPM = 70
const MAX_BPM = 190
const BPM_STEP = 0.1
const BEATS_COMPARED = 8
/** Half and double tempo fit the same beats, so prefer the one nearer to a typical tempo. */
const TYPICAL_BPM = 125
/** Below this the "beat" is no stronger than chance. */
const MIN_STRENGTH = 0.05

/** Smaller rises in log energy are ripples in a steady sound, not beats. */
const MIN_RISE = 0.1

/** How sharply the sound gets louder in each frame, added up over low, middle and high frequencies. */
function onsets(samples: Float32Array, sampleRate: number): Float32Array {
  const lowPass = (hz: number) => 1 - Math.exp((-2 * Math.PI * hz) / sampleRate)
  const [a, b] = [lowPass(150), lowPass(2000)]
  const result = new Float32Array(Math.floor(samples.length / FRAME))
  let [low, mid] = [0, 0]
  let previous: number[] | undefined
  for (let i = 0; i < result.length; i++) {
    const energy = [0, 0, 0]
    for (let j = i * FRAME; j < (i + 1) * FRAME; j++) {
      low += a * (samples[j] - low)
      mid += b * (samples[j] - mid)
      energy[0] += low ** 2
      energy[1] += (mid - low) ** 2
      energy[2] += (samples[j] - mid) ** 2
    }
    const levels = energy.map((e) => Math.log(1e-4 + e / FRAME))
    if (previous) for (let k = 0; k < 3; k++) result[i] += Math.max(0, levels[k] - previous[k] - MIN_RISE)
    previous = levels
  }
  return result
}

/** Estimates the tempo by finding the beat spacing at which the song best lines up with itself. */
export function detectBpm(samples: Float32Array, sampleRate: number): number | undefined {
  // The middle of a song is more likely to have a steady beat than its intro or ending.
  const length = Math.min(samples.length, MAX_ANALYSED_SECONDS * sampleRate)
  const start = Math.floor((samples.length - length) / 2)
  const raw = onsets(samples.subarray(start, start + length), sampleRate)
  const mean = raw.reduce((sum, v) => sum + v, 0) / raw.length
  const envelope = raw.map((v, i) => ((raw[i - 1] ?? v) + 2 * v + (raw[i + 1] ?? v)) / 4 - mean)

  const framesPerMinute = (60 * sampleRate) / FRAME
  const maxLag = Math.ceil((BEATS_COMPARED * framesPerMinute) / MIN_BPM) + 1
  if (envelope.length < 2 * maxLag) return undefined
  const similarity = Array.from({ length: maxLag + 1 }, (_, lag) => {
    let sum = 0
    for (let i = lag; i < envelope.length; i++) sum += envelope[i] * envelope[i - lag]
    return sum / (envelope.length - lag)
  })

  let best = { bpm: 0, score: 0, strength: 0 }
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm += BPM_STEP) {
    let strength = 0
    for (let beat = 1; beat <= BEATS_COMPARED; beat++) {
      const lag = (beat * framesPerMinute) / bpm
      const whole = Math.floor(lag)
      strength += similarity[whole] + (lag - whole) * (similarity[whole + 1] - similarity[whole])
    }
    strength /= BEATS_COMPARED * similarity[0]
    const score = strength * Math.exp(-0.5 * Math.log2(bpm / TYPICAL_BPM) ** 2)
    if (score > best.score) best = { bpm, score, strength }
  }
  return best.strength >= MIN_STRENGTH ? Math.round(best.bpm * 10) / 10 : undefined
}

/** Speed at which a song's beat fits the target BPM, or half or double it, whichever changes the song least. */
export function lockRate(base: number, target: number): number {
  let rate = target / base
  while (rate > Math.SQRT2) rate /= 2
  while (rate < Math.SQRT1_2) rate *= 2
  return rate
}

/**
 * Speed for a song: the playlist's locked BPM comes first, then the song's own shift.
 * Without allowHalf, a locked song plays at exactly the locked BPM, never at half or double it.
 */
export function playbackRate(
  { bpm, shiftBpm }: Pick<Track, 'bpm' | 'shiftBpm'>,
  lockedBpm?: number,
  allowHalf = true,
): number {
  if (!bpm) return 1
  if (lockedBpm) return allowHalf ? lockRate(bpm, lockedBpm) : lockedBpm / bpm
  return shiftBpm ? shiftBpm / bpm : 1
}

/** Length of a song in seconds, read without decoding it. */
function readDuration(song: Blob): Promise<number> {
  const audio = document.createElement('audio')
  const url = URL.createObjectURL(song)
  return new Promise<number>((resolve, reject) => {
    setTimeout(() => reject(new Error('timed out reading the length')), DURATION_TIMEOUT_MS)
    audio.onloadedmetadata = () => resolve(audio.duration)
    audio.onerror = () => reject(new Error('could not read the length'))
    audio.preload = 'metadata'
    audio.src = url
    audio.load()
  }).finally(() => {
    audio.removeAttribute('src')
    URL.revokeObjectURL(url)
  })
}

/**
 * The song's BPM from its tags or, failing that, estimated from its audio. Null if neither gives one.
 * Throws if it could not be checked this time. Pass the song's length if it is already known.
 */
export async function findBpm(song: Blob, knownSeconds?: number): Promise<number | null> {
  const { bpm } = await readFileTags(song)
  if (bpm) return bpm
  if ((knownSeconds ?? (await readDuration(song))) > MAX_DECODE_SECONDS) return null
  // Only decodes: playback stays with the <audio> element.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE)
  try {
    const audio = await context.decodeAudioData(await song.arrayBuffer())
    return detectBpm(audio.getChannelData(0), audio.sampleRate) ?? null
  } catch (error) {
    // The browser cannot decode this format, and trying again would not help.
    if (error instanceof DOMException && error.name === 'EncodingError') return null
    throw error
  }
}
