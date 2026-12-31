import { stripExtension } from './formats'

export interface Tags {
  artist?: string
  title?: string
  bpm?: number
}

const HEADER_BYTES = 10
const FLAC_BLOCK_HEADER_BYTES = 4
const FLAC_VORBIS_COMMENT = 4

/** ID3 "syncsafe" integer: four bytes carrying seven bits each. */
function syncsafe(b: Uint8Array, at: number): number {
  return (b[at] << 21) | (b[at + 1] << 14) | (b[at + 2] << 7) | b[at + 3]
}

function bigEndian(b: Uint8Array, at: number, length: number): number {
  let value = 0
  for (let i = 0; i < length; i++) value = value * 256 + b[at + i]
  return value
}

/** Undoes ID3 unsynchronisation, which inserts a zero after every 0xFF. */
function resync(b: Uint8Array): Uint8Array {
  return b.filter((byte, i) => !(byte === 0 && b[i - 1] === 0xff))
}

function decodeText(b: Uint8Array): string | undefined {
  const text = b.subarray(1)
  let encoding = ['windows-1252', 'utf-16le', 'utf-16be', 'utf-8'][b[0]]
  if (!encoding) return undefined
  if (b[0] === 1 && text[0] === 0xfe && text[1] === 0xff) encoding = 'utf-16be'
  const values = new TextDecoder(encoding).decode(text).split('\0')
  return values.map((v) => v.trim()).filter(Boolean).join(', ') || undefined
}

/** Taggers often write 0 when they do not know the BPM, so that counts as missing. */
function parseBpm(text = ''): number | undefined {
  const bpm = parseFloat(text.replace(',', '.'))
  return bpm > 0 ? bpm : undefined
}

/** Reads artist, title and BPM from an ID3v2.2, v2.3 or v2.4 tag at the start of a file. */
export function parseId3(bytes: Uint8Array): Tags {
  const tags: Tags = {}
  if (bytes.length < HEADER_BYTES || String.fromCharCode(...bytes.subarray(0, 3)) !== 'ID3') return tags
  const version = bytes[3]
  const flags = bytes[5]
  if (version < 2 || version > 4) return tags

  let body = bytes.subarray(HEADER_BYTES, HEADER_BYTES + syncsafe(bytes, 6))
  if (flags & 0x80 && version < 4) body = resync(body)

  let pos = 0
  if (flags & 0x40 && version === 3) pos = 4 + bigEndian(body, 0, 4)
  if (flags & 0x40 && version === 4) pos = syncsafe(body, 0)

  const idLength = version === 2 ? 3 : 4
  const frameHeader = version === 2 ? 6 : 10
  while (pos + frameHeader <= body.length && body[pos] !== 0) {
    const id = String.fromCharCode(...body.subarray(pos, pos + idLength))
    const size = version === 4 ? syncsafe(body, pos + 4) : bigEndian(body, pos + idLength, idLength)
    const start = pos + frameHeader
    const key = id === 'TPE1' || id === 'TP1' ? 'artist' : id === 'TIT2' || id === 'TT2' ? 'title' : id === 'TBPM' || id === 'TBP' ? 'bpm' : null
    if (key) {
      let data = body.subarray(start, start + size)
      if (version === 4) {
        const format = body[pos + 9]
        if (format & 0x01) data = data.subarray(4)
        if (format & 0x02) data = resync(data)
      }
      if (key === 'bpm') {
        const bpm = parseBpm(decodeText(data))
        if (bpm) tags.bpm = bpm
      } else tags[key] = decodeText(data)
    }
    pos = start + size
  }
  return tags
}

/** Reads artist, title and BPM from the body of a FLAC Vorbis comment block. */
export function parseVorbisComment(bytes: Uint8Array): Tags {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const found: Record<string, string[]> = { ARTIST: [], TITLE: [], BPM: [] }
  // Skip the vendor string and the comment count. Unlike the rest of FLAC, lengths here are little-endian.
  let pos = bytes.length < 4 ? bytes.length : 4 + view.getUint32(0, true) + 4
  while (pos + 4 <= bytes.length) {
    const start = pos + 4
    const end = start + view.getUint32(pos, true)
    if (end > bytes.length) break
    const comment = new TextDecoder().decode(bytes.subarray(start, end))
    const split = comment.indexOf('=')
    const value = comment.slice(split + 1).trim()
    if (split > 0 && value) found[comment.slice(0, split).toUpperCase()]?.push(value)
    pos = end
  }
  const tags: Tags = {}
  if (found.ARTIST.length) tags.artist = found.ARTIST.join(', ')
  if (found.TITLE.length) tags.title = found.TITLE.join(', ')
  const bpm = parseBpm(found.BPM[0])
  if (bpm) tags.bpm = bpm
  return tags
}

/** Finds the tags in a FLAC stream, reading only block headers so that large cover art is skipped. */
async function readFlacTags(file: Blob, offset: number): Promise<Tags> {
  const read = async (at: number, length: number) => new Uint8Array(await file.slice(at, at + length).arrayBuffer())
  if (String.fromCharCode(...(await read(offset, 4))) !== 'fLaC') return {}
  let pos = offset + 4
  while (true) {
    const header = await read(pos, FLAC_BLOCK_HEADER_BYTES)
    if (header.length < FLAC_BLOCK_HEADER_BYTES) return {}
    const length = bigEndian(header, 1, 3)
    pos += FLAC_BLOCK_HEADER_BYTES
    if ((header[0] & 0x7f) === FLAC_VORBIS_COMMENT) return parseVorbisComment(await read(pos, length))
    // The top bit marks the last block before the audio.
    if (header[0] & 0x80) return {}
    pos += length
  }
}

/** Fallback for untagged files: understands "01 - Artist - Title.mp3" and "Artist - Title.flac". */
export function tagsFromFilename(filename: string): Tags & { title: string } {
  const name = stripExtension(filename)
  const withoutNumber = name.replace(/^\d{1,3}\s*[-._]\s*/, '') || name
  const split = withoutNumber.indexOf(' - ')
  if (split < 1) return { title: withoutNumber }
  return { artist: withoutNumber.slice(0, split).trim(), title: withoutNumber.slice(split + 3).trim() }
}

/** Reads whatever ID3 or FLAC tags a file has. */
export async function readFileTags(file: Blob): Promise<Tags> {
  let tags: Tags = {}
  try {
    const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer())
    let audioStart = 0
    if (header.length === HEADER_BYTES && String.fromCharCode(...header.subarray(0, 3)) === 'ID3') {
      audioStart = HEADER_BYTES + syncsafe(header, 6)
      tags = parseId3(new Uint8Array(await file.slice(0, audioStart).arrayBuffer()))
    }
    // Some taggers put an ID3 tag in front of a FLAC stream; FLAC's own tags win.
    tags = { ...tags, ...(await readFlacTags(file, audioStart)) }
  } catch {
    // An unreadable tag should not stop the song from loading.
  }
  return tags
}

export async function readTags(file: File): Promise<{ artist: string; title: string }> {
  const fallback = tagsFromFilename(file.name)
  const tags = await readFileTags(file)
  return {
    artist: tags.artist ?? fallback.artist ?? 'Unknown artist',
    // With a tagged artist but no tagged title, the filename is still the best title.
    title: tags.title ?? fallback.title,
  }
}
