export interface Tags {
  artist?: string
  title?: string
}

const HEADER_BYTES = 10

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

/** Reads artist and title from an ID3v2.2, v2.3 or v2.4 tag at the start of a file. */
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
    const key = id === 'TPE1' || id === 'TP1' ? 'artist' : id === 'TIT2' || id === 'TT2' ? 'title' : null
    if (key) {
      let data = body.subarray(start, start + size)
      if (version === 4) {
        const format = body[pos + 9]
        if (format & 0x01) data = data.subarray(4)
        if (format & 0x02) data = resync(data)
      }
      tags[key] = decodeText(data)
    }
    pos = start + size
  }
  return tags
}

/** Fallback for untagged files: understands "01 - Artist - Title.mp3" and "Artist - Title.mp3". */
export function tagsFromFilename(filename: string): Tags & { title: string } {
  const name = filename.replace(/\.mp3$/i, '')
  const withoutNumber = name.replace(/^\d{1,3}\s*[-._]\s*/, '') || name
  const split = withoutNumber.indexOf(' - ')
  if (split < 1) return { title: withoutNumber }
  return { artist: withoutNumber.slice(0, split).trim(), title: withoutNumber.slice(split + 3).trim() }
}

export async function readTags(file: File): Promise<{ artist: string; title: string }> {
  const fallback = tagsFromFilename(file.name)
  let tags: Tags = {}
  try {
    const header = new Uint8Array(await file.slice(0, HEADER_BYTES).arrayBuffer())
    if (header.length === HEADER_BYTES) {
      tags = parseId3(new Uint8Array(await file.slice(0, HEADER_BYTES + syncsafe(header, 6)).arrayBuffer()))
    }
  } catch {
    // An unreadable tag should not stop the song from loading.
  }
  return {
    artist: tags.artist ?? fallback.artist ?? 'Unknown artist',
    // With a tagged artist but no tagged title, the filename is still the best title.
    title: tags.title ?? fallback.title,
  }
}
