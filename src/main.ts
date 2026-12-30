import './styles.css'
import { Player } from './player'

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

const LOG_KEY = 'test-log'
const MAX_LOG_LINES = 200
const logBox = $<HTMLPreElement>('log')
logBox.textContent = localStorage.getItem(LOG_KEY) ?? ''

// Saved on every line so the log survives iOS closing the page while locked.
function log(message: string): void {
  const line = `${new Date().toLocaleTimeString()} ${document.hidden ? '[hidden] ' : ''}${message}`
  const lines = [line, ...(logBox.textContent ?? '').split('\n')].slice(0, MAX_LOG_LINES)
  logBox.textContent = lines.join('\n')
  localStorage.setItem(LOG_KEY, logBox.textContent)
}

const player = new Player($<HTMLAudioElement>('audio'), render, log)

function render(): void {
  $('now').textContent = player.current?.title ?? 'No songs loaded'
  $('next').textContent = player.next?.title ?? 'none'
  $('play').textContent = player.audio.paused ? 'Play' : 'Pause'
  $('playlist').replaceChildren(
    ...player.tracks.map((track, i) => {
      const button = document.createElement('button')
      button.textContent = track.title
      if (i === player.index) button.setAttribute('aria-current', 'true')
      button.onclick = () => player.playAt(i)
      const item = document.createElement('li')
      item.append(button)
      return item
    }),
  )
}

$<HTMLInputElement>('files').onchange = (event) => {
  const files = [...((event.target as HTMLInputElement).files ?? [])]
  if (!files.length) return
  files.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }))
  player.load(files.map((file) => ({ title: file.name.replace(/\.mp3$/i, ''), blob: file })))
  log(`loaded ${files.length} song(s)`)
}

$('play').onclick = () => (player.audio.paused ? player.play() : player.pause())
$('stop').onclick = () => player.stop()
$('forward').onclick = () => player.goTo(1)
$('back').onclick = () => player.previous()
$('near-end').onclick = () => {
  const { duration } = player.audio
  if (Number.isFinite(duration)) player.audio.currentTime = Math.max(0, duration - 20)
}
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
log(`opened as ${homeScreen ? 'Home Screen app' : 'browser tab'}; preservesPitch: ${'preservesPitch' in player.audio}`)
render()
