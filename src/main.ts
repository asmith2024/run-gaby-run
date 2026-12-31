import './styles.css'
import { findBpm, playbackRate } from './bpm'
import { makeDraggable } from './drag'
import { acceptedFormats } from './formats'
import { readTags } from './metadata'
import { formatTime, moveItem, Player, type Track } from './player'
import { deletePlaylist, loadPlaylists, savePlaylist, updateSong, type Playlist } from './storage'

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T

const LOG_KEY = 'test-log'
const HALF_SPEED_KEY = 'half-speed'
const MAX_LOG_LINES = 200
const SKIP_SECONDS = 10
const PLAY_GLYPH = 'M7 4v16l13-8z'
const PAUSE_GLYPH = 'M6 5h4v14H6zM14 5h4v14h-4z'

const logBox = $('log')
logBox.textContent = localStorage.getItem(LOG_KEY) ?? ''

// Saved on every line so the log survives iOS closing the page while locked.
function log(message: string): void {
  const line = `${new Date().toLocaleTimeString()} ${document.hidden ? '[hidden] ' : ''}${message}`
  const lines = [line, ...(logBox.textContent ?? '').split('\n')].slice(0, MAX_LOG_LINES)
  logBox.textContent = lines.join('\n')
  localStorage.setItem(LOG_KEY, logBox.textContent)
}

// Tabs

const tabs = [...document.querySelectorAll<HTMLButtonElement>('[role=tab]')]

function showTab(selected: HTMLButtonElement): void {
  for (const tab of tabs) {
    const active = tab === selected
    tab.setAttribute('aria-selected', String(active))
    tab.tabIndex = active ? 0 : -1
    $(tab.getAttribute('aria-controls')!).hidden = !active
  }
}

tabs.forEach((tab, i) => {
  tab.onclick = () => showTab(tab)
  tab.onkeydown = (event) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
    if (!step) return
    const target = tabs[(i + step + tabs.length) % tabs.length]
    showTab(target)
    target.focus()
  }
})

// Playlists

const playlists: Playlist[] = []
let selected = -1
const playlistSelect = $<HTMLSelectElement>('playlist-select')

// On unless it has been turned off.
const halfSpeed = $<HTMLInputElement>('half-speed')
halfSpeed.checked = localStorage.getItem(HALF_SPEED_KEY) !== 'off'

const rateFor = (track: Track) => playbackRate(track, playlists[selected]?.lockedBpm, halfSpeed.checked)

const player = new Player($<HTMLAudioElement>('audio'), render, log, rateFor)
const { audio } = player

/** Loads a playlist from its first song, carrying on playing if music was playing. */
function selectPlaylist(index: number): void {
  const wasPlaying = !audio.paused
  selected = index
  player.load(playlists[index].tracks)
  log(`playlist: ${playlists[index].name}`)
  if (wasPlaying) player.play()
}

function playTrack(playlist: number, track: number): void {
  if (playlist !== selected) {
    selected = playlist
    player.load(playlists[playlist].tracks)
  }
  player.playAt(track)
}

/** Shows a storage problem in the Playlists tab and records it in the log. */
function reportStorage(message: string, error?: unknown): void {
  $('storage-message').textContent = message
  if (message) log(`${message} (${error})`)
}

function unusedName(): string {
  let n = 1
  while (playlists.some((p) => p.name === `Playlist ${n}`)) n++
  return `Playlist ${n}`
}

async function removePlaylist(playlist: Playlist): Promise<void> {
  if (!confirm(`Delete "${playlist.name}"? Your original files are not affected.`)) return
  try {
    // The id is read when its turn comes, as an earlier save may still be setting it.
    await queueStorage(async () => {
      if (playlist.id !== undefined) await deletePlaylist(playlist.id)
    })
  } catch (error) {
    reportStorage(`Could not delete "${playlist.name}".`, error)
    return
  }
  reportStorage('')
  const index = playlists.indexOf(playlist)
  if (index < 0) return
  playlists.splice(index, 1)
  log(`deleted playlist: ${playlist.name}`)
  if (index === selected) {
    // Stop rather than start playing a different playlist.
    selected = Math.min(index, playlists.length - 1)
    player.load(playlists[selected]?.tracks ?? [])
  } else {
    if (index < selected) selected--
    render()
  }
}

playlistSelect.onchange = () => selectPlaylist(Number(playlistSelect.value))

// Saves and deletes run one at a time, so quick edits cannot overlap.
let storageQueue: Promise<unknown> = Promise.resolve()

function queueStorage(work: () => Promise<void>): Promise<void> {
  const result = storageQueue.then(work)
  storageQueue = result.catch(() => {})
  return result
}

async function save(playlist: Playlist): Promise<void> {
  try {
    // It may have been deleted while waiting its turn.
    await queueStorage(async () => {
      if (playlists.includes(playlist)) await savePlaylist(playlist)
    })
    reportStorage('')
  } catch (error) {
    reportStorage(`Could not save changes to "${playlist.name}" on this device. They will be lost when the page closes.`, error)
  }
}

/** Replaces a playlist's tracks on screen, in the player and on the device. */
function setTracks(playlist: Playlist, tracks: Track[]): Promise<void> {
  playlist.tracks = tracks
  if (playlists[selected] === playlist) player.update(tracks)
  else render()
  return save(playlist)
}

const filesInput = $<HTMLInputElement>('files')
const addSongButton = $<HTMLButtonElement>('add-song')
filesInput.accept = acceptedFormats((type) => audio.canPlayType(type) !== '')

/** Playlist that the chosen files will go into, or null to make a new one. */
let addTarget: Playlist | null = null

function chooseFiles(target: Playlist | null): void {
  addTarget = target
  filesInput.click()
}

addSongButton.onclick = () => chooseFiles(null)

filesInput.onchange = async () => {
  const nameInput = $<HTMLInputElement>('playlist-name')
  const target = addTarget
  const files = [...(filesInput.files ?? [])]
  if (!files.length) return
  const name = nameInput.value.trim()
  // Cleared so that choosing the same files again still fires a change event.
  filesInput.value = ''
  if (!target) nameInput.value = ''

  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const tracks: Track[] = await Promise.all(files.map(async (file) => ({ ...(await readTags(file)), blob: file })))
  log(`loaded ${tracks.length} song(s)`)
  if (target) {
    // It may have been deleted while the files were being read.
    if (!playlists.includes(target)) return
    await setTracks(target, [...target.tracks, ...tracks])
  } else {
    const playlist: Playlist = { name: name || unusedName(), tracks }
    playlists.push(playlist)
    // Adding a playlist should not interrupt the one that is playing.
    if (audio.paused) selectPlaylist(playlists.length - 1)
    else render()
    await save(playlist)
  }
  // Ask the browser not to clear the songs when space runs low.
  await navigator.storage?.persist?.().catch(() => false)
}

async function restorePlaylists(): Promise<void> {
  try {
    playlists.push(...(await loadPlaylists()))
    if (playlists.length) selectPlaylist(0)
  } catch (error) {
    reportStorage('Could not load saved playlists.', error)
  }
  addSongButton.disabled = false
}

// Display

const describe = (track: Track) => `${track.artist} – ${track.title}`

function trackButton(text: string, label: string, onclick: () => void): HTMLButtonElement {
  const button = document.createElement('button')
  button.textContent = text
  button.title = label
  button.setAttribute('aria-label', label)
  button.onclick = onclick
  return button
}

/** True while a song is being dragged, when redrawing the list would drop it. */
let dragging = false

/** Moves a song with the arrow keys. */
function moveTrack(playlist: Playlist, from: number, delta: number): void {
  if (!playlist.tracks[from + delta]) return
  void setTracks(playlist, moveItem(playlist.tracks, from, delta))
  // The list was redrawn, so put keyboard focus back on the song that moved.
  const row = $('playlists').querySelectorAll('ol')[playlists.indexOf(playlist)].children[from + delta]
  row.querySelector<HTMLButtonElement>('.handle')!.focus()
}

function trackRow(playlist: Playlist, track: Track, p: number, t: number): HTMLLIElement {
  const name = describe(track)
  const play = document.createElement('button')
  play.className = 'track'
  play.textContent = name
  if (p === selected && t === player.index) play.setAttribute('aria-current', 'true')
  play.onclick = () => playTrack(p, t)

  const number = document.createElement('span')
  number.className = 'number muted'
  number.textContent = String(t + 1)
  const remove = trackButton('✕', `Remove ${name}`, () => {
    log(`removed: ${track.title}`)
    void setTracks(playlist, playlist.tracks.filter((other) => other !== track))
  })
  remove.className = 'remove'

  const item = document.createElement('li')
  const handle = trackButton('≡', `Move ${name}: drag, or use the up and down arrow keys`, () => {})
  handle.className = 'handle'
  handle.onkeydown = (event) => {
    const delta = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!delta) return
    event.preventDefault()
    moveTrack(playlist, t, delta)
  }
  item.append(number, play, remove, handle)
  makeDraggable(item, handle, {
    onStart: () => (dragging = true),
    onEnd: (from, to) => {
      dragging = false
      if (from === to) render()
      else void setTracks(playlist, moveItem(playlist.tracks, from, to - from))
    },
  })
  return item
}

function renderPlaylists(): void {
  if (dragging) return
  playlistSelect.replaceChildren(
    ...(playlists.length ? playlists.map((p, i) => new Option(p.name, String(i))) : [new Option('No playlists yet', '')]),
  )
  playlistSelect.disabled = !playlists.length
  if (selected >= 0) playlistSelect.value = String(selected)

  $('playlists').replaceChildren(
    ...playlists.flatMap((playlist, p) => {
      const heading = document.createElement('h2')
      heading.textContent = playlist.name
      const remove = document.createElement('button')
      remove.textContent = 'Delete'
      remove.setAttribute('aria-label', `Delete ${playlist.name}`)
      remove.onclick = () => removePlaylist(playlist)
      const header = document.createElement('div')
      header.className = 'playlist-header'
      header.append(heading, remove)
      const list = document.createElement('ol')
      list.append(
        ...playlist.tracks.map((track, t) => trackRow(playlist, track, p, t)),
      )
      const add = document.createElement('button')
      add.className = 'wide'
      add.textContent = 'Add a Song'
      add.setAttribute('aria-label', `Add a Song to ${playlist.name}`)
      add.onclick = () => chooseFiles(playlist)
      return [header, list, add]
    }),
  )
}

function render(): void {
  const { current, next } = player
  $('artist').textContent = current?.artist ?? ''
  $('now').textContent = current?.title ?? 'Add a song in the Playlists tab'
  $('up-next').textContent = current ? `Up Next: ${next ? describe(next) : 'End of playlist'}` : ''

  const playLabel = audio.paused ? 'Play' : 'Pause'
  $('play').setAttribute('aria-label', playLabel)
  $('play').title = playLabel
  $('play-glyph').setAttribute('d', audio.paused ? PLAY_GLYPH : PAUSE_GLYPH)
  for (const id of ['back', 'skip-back', 'play', 'stop', 'skip-ahead']) $<HTMLButtonElement>(id).disabled = !current
  $<HTMLButtonElement>('forward').disabled = !next

  renderPlaylists()
  renderProgress()
  renderBpm()
  void findMissingBpms()
}

const seek = $<HTMLInputElement>('seek')

function renderProgress(): void {
  const duration = Number.isFinite(audio.duration) ? audio.duration : 0
  const time = `${formatTime(audio.currentTime)} / ${formatTime(duration)}`
  $('time').textContent = time
  seek.disabled = !duration
  seek.max = String(duration)
  seek.value = String(audio.currentTime)
  seek.setAttribute('aria-valuetext', time)
}

for (const event of ['timeupdate', 'durationchange', 'seeking', 'emptied']) audio.addEventListener(event, renderProgress)

// Controls

$('play').onclick = () => (audio.paused ? player.play() : player.pause())
$('stop').onclick = () => player.stop()
$('forward').onclick = () => player.goTo(1)
$('back').onclick = () => player.previous()
$('skip-back').onclick = () => player.skip(-SKIP_SECONDS)
$('skip-ahead').onclick = () => player.skip(SKIP_SECONDS)
seek.oninput = () => player.seek(Number(seek.value))
seek.onchange = () => log(`jumped to ${formatTime(audio.currentTime)}`)

$('clear').onclick = () => {
  logBox.textContent = ''
  localStorage.removeItem(LOG_KEY)
}

// BPM

/** How far a song can be shifted either way, as a share of its own BPM. */
const SHIFT_RANGE = 0.25
/** Slider range while a playlist is locked. It stays the same from song to song. */
const LOCK_RANGE = [60, 220]

const shiftButton = $<HTMLButtonElement>('shift')
const lockButton = $<HTMLButtonElement>('lock')
const bpmSlider = $<HTMLInputElement>('bpm-slider')

/** Songs whose BPM could not be checked. They are skipped until the page is reopened or they are played. */
const failedBpm = new WeakSet<Track>()

function renderBpm(): void {
  const { current } = player
  const base = current?.bpm
  const lockedBpm = playlists[selected]?.lockedBpm
  let label = 'Base'
  if (current && !base) label = base === null || failedBpm.has(current) ? 'Unknown' : 'Finding…'
  $('base-label').textContent = label
  $('base-bpm').textContent = base ? String(Math.round(base)) : '–'
  $('adjusted-bpm').textContent = current && base ? String(Math.round(base * rateFor(current))) : '–'

  shiftButton.disabled = !base || !!lockedBpm
  shiftButton.setAttribute('aria-pressed', String(!!current?.shiftBpm))
  // A locked playlist can always be unlocked, whatever is playing.
  lockButton.disabled = !base && !lockedBpm
  lockButton.setAttribute('aria-pressed', String(!!lockedBpm))
  // Shown because the current song may be playing at half or double it.
  $('locked-bpm').textContent = lockedBpm ? String(Math.round(lockedBpm)) : ''

  const middle = Math.round(base ?? 0)
  const range = Math.round(middle * SHIFT_RANGE)
  const value = Math.round(lockedBpm ?? current?.shiftBpm ?? middle)
  const [min, max] = lockedBpm ? LOCK_RANGE : [middle - range, middle + range]
  bpmSlider.disabled = !lockedBpm && !current?.shiftBpm
  bpmSlider.min = String(Math.min(min, value))
  bpmSlider.max = String(Math.max(max, value))
  bpmSlider.value = String(value)
  bpmSlider.setAttribute('aria-valuetext', value ? `${value} BPM` : 'Unknown')
}

function refreshBpm(): void {
  player.refreshRate()
  renderBpm()
}

/** Saves a song's BPM details on the device. */
function saveSong(track: Track): void {
  queueStorage(async () => {
    // A new song has its id once the save ahead of this in the queue is done.
    if (track.id !== undefined) await updateSong(track.id, { bpm: track.bpm, shiftBpm: track.shiftBpm })
  }).catch((error) => reportStorage(`Could not save the BPM of "${track.title}" on this device.`, error))
}

shiftButton.onclick = () => {
  const { current } = player
  if (!current?.bpm) return
  current.shiftBpm = current.shiftBpm ? undefined : Math.round(current.bpm)
  log(`shift ${current.shiftBpm ? 'on' : 'off'}: ${current.title}`)
  refreshBpm()
  saveSong(current)
}

/** What the slider is changing. The current song may have moved on by the time the slider is let go. */
let adjusting: Track | Playlist | undefined

bpmSlider.oninput = () => {
  const { current } = player
  const playlist = playlists[selected]
  const target = playlist?.lockedBpm ? playlist : current?.shiftBpm ? current : undefined
  if (!target || (adjusting && adjusting !== target)) return
  adjusting = target
  if ('tracks' in target) target.lockedBpm = Number(bpmSlider.value)
  else target.shiftBpm = Number(bpmSlider.value)
  refreshBpm()
}

bpmSlider.onchange = () => {
  const target = adjusting
  adjusting = undefined
  renderBpm()
  if (!target) return
  if ('tracks' in target) {
    log(`locked to ${target.lockedBpm} BPM: ${target.name}`)
    void save(target)
  } else {
    log(`shift ${target.shiftBpm} BPM: ${target.title}`)
    saveSong(target)
  }
}

lockButton.onclick = () => {
  const playlist = playlists[selected]
  const { current } = player
  if (!playlist) return
  playlist.lockedBpm = playlist.lockedBpm ? undefined : (current?.bpm && (current.shiftBpm ?? current.bpm)) || undefined
  log(`${playlist.lockedBpm ? `locked to ${playlist.lockedBpm} BPM` : 'unlocked'}: ${playlist.name}`)
  refreshBpm()
  void save(playlist)
}

halfSpeed.onchange = () => {
  localStorage.setItem(HALF_SPEED_KEY, halfSpeed.checked ? 'on' : 'off')
  log(`half-speed BPM ${halfSpeed.checked ? 'on' : 'off'}`)
  refreshBpm()
}

let findingBpms = false

/** Finds any BPMs still missing, starting with the current song. Decodes one song at a time to limit memory use. */
async function findMissingBpms(): Promise<void> {
  if (findingBpms) return
  findingBpms = true
  // Waits while the page is hidden, so that decoding cannot disturb playback on a locked phone.
  while (!document.hidden) {
    const { current } = player
    const tracks = [...(current ? [current] : []), ...player.tracks, ...playlists.flatMap((p) => p.tracks)]
    const track = tracks.find((t) => t.bpm === undefined && !failedBpm.has(t))
    if (!track) break
    try {
      const seconds = track === current && Number.isFinite(audio.duration) ? audio.duration : undefined
      track.bpm = await findBpm(track.blob, seconds)
      log(`BPM ${track.bpm ?? 'unknown'}: ${track.title}`)
      saveSong(track)
    } catch (error) {
      failedBpm.add(track)
      log(`could not find BPM: ${track.title} (${error})`)
    }
    if (track === player.current) refreshBpm()
  }
  findingBpms = false
}

// Some phones only read a song's length once it is played, so that is worth another try.
audio.addEventListener('durationchange', () => {
  if (player.current && Number.isFinite(audio.duration) && failedBpm.delete(player.current)) {
    renderBpm()
    void findMissingBpms()
  }
})
document.addEventListener('visibilitychange', () => void findMissingBpms())

document.addEventListener('visibilitychange', () => log(document.hidden ? 'screen locked or app hidden' : 'app visible'))

const homeScreen =
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
$('mode').textContent = homeScreen ? 'Home Screen app' : 'Browser tab'
log(`opened as ${homeScreen ? 'Home Screen app' : 'browser tab'}; preservesPitch: ${'preservesPitch' in audio}`)
render()
void restorePlaylists()
