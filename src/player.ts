export interface Track {
  /** Set once the song has been saved on the device. */
  id?: number
  artist: string
  title: string
  /** From the file's tags or worked out from its audio. Null when neither gave an answer; unset until then. */
  bpm?: number | null
  /** BPM chosen for this song, if it should not play at its own. */
  shiftBpm?: number
  blob: Blob
}

/** Index to move to, or null when that would run off either end of the playlist. */
export function stepIndex(current: number, delta: number, length: number): number | null {
  const next = current + delta
  return next >= 0 && next < length ? next : null
}

/** Copy of the list with one item moved by delta places. */
export function moveItem<T>(items: T[], from: number, delta: number): T[] {
  const moved = [...items]
  moved.splice(from + delta, 0, ...moved.splice(from, 1))
  return moved
}

/** Formats seconds as m:ss, or h:mm:ss from an hour up. Unknown durations show as 0:00. */
export function formatTime(seconds: number): string {
  const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0
  const pad = (n: number) => String(n).padStart(2, '0')
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`
}

/** Seeking stops just short of the end, so a paused track is never marked as ended. */
const END_MARGIN_SECONDS = 0.1

/** Previous restarts the current track once it is this far in, like most players. */
const RESTART_AFTER_SECONDS = 3

/**
 * Playlist playback through one plain <audio> element. Web Audio is avoided on
 * purpose: iOS may suspend it when the screen locks.
 */
export class Player {
  tracks: Track[] = []
  index = 0
  private url: string | null = null

  constructor(
    readonly audio: HTMLAudioElement,
    private readonly onChange: () => void,
    private readonly log: (message: string) => void,
    private readonly rateFor: (track: Track) => number,
  ) {
    audio.addEventListener('ended', () => {
      this.log('track ended')
      if (!this.goTo(1)) this.stop()
    })
    audio.addEventListener('play', () => this.sync('playing'))
    audio.addEventListener('pause', () => this.sync('paused'))
    audio.addEventListener('error', () => {
      if (audio.hasAttribute('src')) this.log(`audio error: ${audio.error?.message || audio.error?.code}`)
    })
    this.registerMediaSession()
  }

  get current(): Track | undefined {
    return this.tracks[this.index]
  }

  get next(): Track | undefined {
    return this.tracks[this.index + 1]
  }

  load(tracks: Track[]): void {
    this.audio.pause()
    this.tracks = tracks
    this.select(0)
  }

  /** Swaps in an edited version of the playlist without interrupting the current song, if it is still there. */
  update(tracks: Track[]): void {
    const index = this.current ? tracks.indexOf(this.current) : -1
    this.tracks = tracks
    if (index >= 0) {
      this.index = index
      this.onChange()
      return
    }
    // The current song was removed, so the one after it takes its place.
    const keepPlaying = !this.audio.paused && this.index < tracks.length
    this.audio.pause()
    this.select(Math.max(0, Math.min(this.index, tracks.length - 1)))
    if (keepPlaying) this.play()
  }

  /** Call when the speed that the current song should play at may have changed. */
  refreshRate(): void {
    const rate = this.current ? this.rateFor(this.current) : 1
    this.audio.preservesPitch = true
    // Changing src resets playbackRate to defaultPlaybackRate, so set both.
    this.audio.defaultPlaybackRate = rate
    this.audio.playbackRate = rate
  }

  play(): void {
    if (!this.current) return
    this.audio.play().catch((e: Error) => this.log(`play blocked: ${e.name} ${e.message}`))
  }

  pause(): void {
    this.audio.pause()
  }

  stop(): void {
    this.audio.pause()
    if (this.current) this.audio.currentTime = 0
    this.onChange()
  }

  seek(seconds: number): void {
    const { duration } = this.audio
    if (!Number.isFinite(duration)) return
    this.audio.currentTime = Math.max(0, Math.min(seconds, duration - END_MARGIN_SECONDS))
  }

  skip(seconds: number): void {
    this.seek(this.audio.currentTime + seconds)
  }

  playAt(index: number): void {
    this.select(index)
    this.play()
  }

  /** Moves by delta tracks, keeping the play/pause state. False at either end. */
  goTo(delta: number): boolean {
    const target = stepIndex(this.index, delta, this.tracks.length)
    if (target === null) return false
    const keepPlaying = !this.audio.paused || this.audio.ended
    this.select(target)
    if (keepPlaying) this.play()
    return true
  }

  previous(): void {
    if (this.audio.currentTime > RESTART_AFTER_SECONDS || !this.goTo(-1)) this.audio.currentTime = 0
  }

  private select(index: number): void {
    this.index = index
    const track = this.current
    const oldUrl = this.url
    if (track) {
      this.url = URL.createObjectURL(track.blob)
      this.audio.src = this.url
      this.refreshRate()
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: track.artist })
      }
    } else {
      this.url = null
      this.audio.removeAttribute('src')
      this.audio.load()
      if ('mediaSession' in navigator) navigator.mediaSession.metadata = null
    }
    if (oldUrl) URL.revokeObjectURL(oldUrl)
    this.onChange()
  }

  private sync(state: MediaSessionPlaybackState): void {
    this.log(state === 'playing' ? `playing: ${this.current?.title}` : 'paused')
    if ('mediaSession' in navigator) navigator.mediaSession.playbackState = state
    this.onChange()
  }

  private registerMediaSession(): void {
    if (!('mediaSession' in navigator)) return
    const on = (action: MediaSessionAction, run: () => void) =>
      navigator.mediaSession.setActionHandler(action, () => {
        this.log(`remote control: ${action}`)
        run()
      })
    // No seek handlers: iOS would show ±10s buttons in place of the track buttons.
    on('play', () => this.play())
    on('pause', () => this.pause())
    on('nexttrack', () => this.goTo(1))
    on('previoustrack', () => this.previous())
  }
}
