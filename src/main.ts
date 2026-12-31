import './styles.css'
import { readTags } from './metadata'
import { formatTime, Player, type Track } from './player'
import { deletePlaylist, loadPlaylists, savePlaylist, type Playlist } from './storage'

const $ = <T extends Element = HTMLElement>(id: string) => document.getElementById(id) as unknown as T

const LOG_KEY = 'test-log'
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

const player = new Player($<HTMLAudioElement>('audio'), render, log)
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
  if (!confirm(`Delete "${playlist.name}"? Your original MP3 files are not affected.`)) return
  try {
    if (playlist.id !== undefined) await deletePlaylist(playlist.id)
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

$<HTMLInputElement>('files').onchange = async (event) => {
  const input = event.target as HTMLInputElement
  const nameInput = $<HTMLInputElement>('playlist-name')
  const files = [...(input.files ?? [])]
  if (!files.length) return
  const name = nameInput.value.trim()
  // Cleared so that choosing the same files again still fires a change event.
  input.value = ''
  nameInput.value = ''

  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  const tracks = await Promise.all(files.map(async (file) => ({ ...(await readTags(file)), blob: file })))
  const playlist: Playlist = { name: name || unusedName(), tracks }
  playlists.push(playlist)
  log(`loaded ${tracks.length} song(s)`)
  // Adding a playlist should not interrupt the one that is playing.
  if (audio.paused) selectPlaylist(playlists.length - 1)
  else render()

  try {
    const id = await savePlaylist(playlist)
    // It may have been deleted while it was still being saved.
    if (playlists.includes(playlist)) playlist.id = id
    else await deletePlaylist(id)
    reportStorage('')
    // Ask the browser not to clear the songs when space runs low.
    await navigator.storage?.persist?.()
  } catch (error) {
    reportStorage(`Could not save "${playlist.name}" on this device. It will be lost when the page closes.`, error)
  }
}

async function restorePlaylists(): Promise<void> {
  try {
    playlists.push(...(await loadPlaylists()))
    if (playlists.length) selectPlaylist(0)
  } catch (error) {
    reportStorage('Could not load saved playlists.', error)
  }
  $<HTMLInputElement>('files').disabled = false
}

// Display

const describe = (track: Track) => `${track.artist} – ${track.title}`

function renderPlaylists(): void {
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
        ...playlist.tracks.map((track, t) => {
          const button = document.createElement('button')
          button.textContent = describe(track)
          if (p === selected && t === player.index) button.setAttribute('aria-current', 'true')
          button.onclick = () => playTrack(p, t)
          const item = document.createElement('li')
          item.append(button)
          return item
        }),
      )
      return [header, list]
    }),
  )
}

function render(): void {
  const { current, next } = player
  $('artist').textContent = current?.artist ?? ''
  $('now').textContent = current?.title ?? 'Add a playlist in the Playlists tab'
  $('up-next').textContent = current ? `Up Next: ${next ? describe(next) : 'End of playlist'}` : ''

  const playLabel = audio.paused ? 'Play' : 'Pause'
  $('play').setAttribute('aria-label', playLabel)
  $('play').title = playLabel
  $('play-glyph').setAttribute('d', audio.paused ? PLAY_GLYPH : PAUSE_GLYPH)
  for (const id of ['back', 'skip-back', 'play', 'stop', 'skip-ahead']) $<HTMLButtonElement>(id).disabled = !current
  $<HTMLButtonElement>('forward').disabled = !next

  renderPlaylists()
  renderProgress()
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

const tempo = $<HTMLInputElement>('tempo')
tempo.oninput = () => {
  const percent = Number(tempo.value)
  $('tempo-value').textContent = `${percent > 0 ? '+' : ''}${percent}%`
  player.setRate(1 + percent / 100)
}
tempo.onchange = () => log(`tempo ${tempo.value}%`)

document.addEventListener('visibilitychange', () => log(document.hidden ? 'screen locked or app hidden' : 'app visible'))

const homeScreen =
  matchMedia('(display-mode: standalone)').matches || (navigator as { standalone?: boolean }).standalone === true
$('mode').textContent = homeScreen ? 'Home Screen app' : 'Browser tab'
log(`opened as ${homeScreen ? 'Home Screen app' : 'browser tab'}; preservesPitch: ${'preservesPitch' in audio}`)
render()
void restorePlaylists()
