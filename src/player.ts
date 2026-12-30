export interface Track {
  title: string
  blob: Blob
}

/** Index to move to, or null when that would run off either end of the playlist. */
export function stepIndex(current: number, delta: number, length: number): number | null {
  const next = current + delta
  return next >= 0 && next < length ? next : null
}

/** Previous restarts the current track once it is this far in, like most players. */
const RESTART_AFTER_SECONDS = 3

/**
 * Playlist playback through one plain <audio> element. Web Audio is avoided on
 * purpose: iOS may suspend it when the screen locks.
 */
export class Player {
  tracks: Track[] = []
  index = 0
  private rate = 1
  private url: string | null = null

  constructor(
    readonly audio: HTMLAudioElement,
    private readonly onChange: () => void,
    private readonly log: (message: string) => void,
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

  setRate(rate: number): void {
    this.rate = rate
    this.applyRate()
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
      this.applyRate()
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: track.title, artist: 'Run Gaby Run' })
      }
    }
    if (oldUrl) URL.revokeObjectURL(oldUrl)
    this.onChange()
  }

  private applyRate(): void {
    this.audio.preservesPitch = true
    // Changing src resets playbackRate to defaultPlaybackRate, so set both.
    this.audio.defaultPlaybackRate = this.rate
    this.audio.playbackRate = this.rate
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
