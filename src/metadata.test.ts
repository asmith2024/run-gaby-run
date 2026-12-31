import { describe, expect, it } from 'vitest'
import { parseId3, parseVorbisComment, readTags, tagsFromFilename } from './metadata'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function tag(version: number, frames: number[], flags = 0): Uint8Array<ArrayBuffer> {
  const n = frames.length
  return new Uint8Array([...ascii('ID3'), version, 0, flags, 0, 0, n >> 7, n & 127, ...frames])
}
const frame = (id: string, data: number[], format = 0) => [...ascii(id), 0, 0, 0, data.length, 0, format, ...data]

const text = (s: string) => {
  const data = [...new TextEncoder().encode(s)]
  return [data.length, 0, 0, 0, ...data]
}
const comments = (...values: string[]) => [...text('vendor'), values.length, 0, 0, 0, ...values.flatMap(text)]
const block = (type: number, data: number[], last = false) => [type | (last ? 0x80 : 0), 0, data.length >> 8, data.length & 255, ...data]
const flac = (...blocks: number[][]) => [...ascii('fLaC'), ...blocks.flat()]

describe('parseId3', () => {
  it('reads v2.3 text, skipping other frames', () => {
    const frames = [...frame('TALB', [0, ...ascii('Album')]), ...frame('TPE1', [0, ...ascii('Queen')]), ...frame('TIT2', [0, ...ascii('Flash')])]
    expect(parseId3(tag(3, [...frames, 0, 0, 0, 0]))).toEqual({ artist: 'Queen', title: 'Flash' })
  })

  it('reads UTF-16 with either byte order and UTF-8', () => {
    expect(parseId3(tag(3, frame('TPE1', [1, 0xff, 0xfe, 0xe9, 0, 0x41, 0])))).toEqual({ artist: 'éA' })
    expect(parseId3(tag(3, frame('TPE1', [1, 0xfe, 0xff, 0, 0xe9, 0, 0x41])))).toEqual({ artist: 'éA' })
    expect(parseId3(tag(4, frame('TIT2', [3, 0xc3, 0xa9])))).toEqual({ title: 'é' })
  })

  it('reads v2.2 frames', () => {
    expect(parseId3(tag(2, [...ascii('TT2'), 0, 0, 3, 0, ...ascii('Hi')]))).toEqual({ title: 'Hi' })
  })

  it('reads the BPM, ignoring zero', () => {
    expect(parseId3(tag(3, frame('TBPM', [0, ...ascii('128')])))).toEqual({ bpm: 128 })
    expect(parseId3(tag(3, frame('TBPM', [0, ...ascii('0')])))).toEqual({})
    expect(parseId3(tag(2, [...ascii('TBP'), 0, 0, 4, 0, ...ascii('174')]))).toEqual({ bpm: 174 })
  })

  it('undoes unsynchronisation', () => {
    expect(parseId3(tag(4, frame('TPE1', [1, 0xff, 0, 0xfe, 0x41, 0], 2)))).toEqual({ artist: 'A' })
  })

  it('ignores untagged and truncated data', () => {
    expect(parseId3(new Uint8Array([0xff, 0xfb, 0x90, 0]))).toEqual({})
    expect(parseId3(tag(3, ascii('TPE1')))).toEqual({})
  })
})

describe('parseVorbisComment', () => {
  it('reads UTF-8 values with any key case and joins repeats', () => {
    const bytes = new Uint8Array(comments('ALBUM=Hot Space', 'artist=Queen', 'Artist=Béla', 'TITLE=a=b'))
    expect(parseVorbisComment(bytes)).toEqual({ artist: 'Queen, Béla', title: 'a=b' })
  })

  it('reads the BPM', () => {
    expect(parseVorbisComment(new Uint8Array(comments('bpm=127.5')))).toEqual({ bpm: 127.5 })
  })

  it('ignores empty values and truncated data', () => {
    expect(parseVorbisComment(new Uint8Array(comments('ARTIST=', 'nonsense')))).toEqual({})
    expect(parseVorbisComment(new Uint8Array(comments('TITLE=Flash').slice(0, -1)))).toEqual({})
    expect(parseVorbisComment(new Uint8Array([1]))).toEqual({})
  })
})

describe('tagsFromFilename', () => {
  it('splits artist and title and drops track numbers', () => {
    expect(tagsFromFilename('01 - Queen - Flash.mp3')).toEqual({ artist: 'Queen', title: 'Flash' })
    expect(tagsFromFilename('Queen - Flash.flac')).toEqual({ artist: 'Queen', title: 'Flash' })
    expect(tagsFromFilename('02. Flash.MP3')).toEqual({ title: 'Flash' })
    expect(tagsFromFilename('99 Problems.mp3')).toEqual({ title: '99 Problems' })
  })
})

describe('readTags', () => {
  it('prefers tags and falls back to the filename', async () => {
    const tagged = new File([tag(3, frame('TPE1', [0, ...ascii('Queen')]))], 'Flash.mp3')
    expect(await readTags(tagged)).toEqual({ artist: 'Queen', title: 'Flash' })
    expect(await readTags(new File(['x'], 'Song.mp3'))).toEqual({ artist: 'Unknown artist', title: 'Song' })
  })

  it('reads FLAC tags after other blocks, or behind an ID3 tag', async () => {
    const data = flac(block(0, Array(34).fill(0)), block(6, Array(300).fill(0)), block(4, comments('ARTIST=Queen', 'TITLE=Flash'), true))
    expect(await readTags(new File([new Uint8Array(data)], 'x.flac'))).toEqual({ artist: 'Queen', title: 'Flash' })
    const id3 = tag(3, frame('TPE1', [0, ...ascii('Other')]))
    expect(await readTags(new File([id3, new Uint8Array(data)], 'x.flac'))).toEqual({ artist: 'Queen', title: 'Flash' })
  })

  it('falls back to the filename for untagged or truncated FLAC', async () => {
    const expected = { artist: 'Queen', title: 'Flash' }
    for (const data of [flac(block(0, [0], true)), flac(block(0, [0])), flac()]) {
      expect(await readTags(new File([new Uint8Array(data)], 'Queen - Flash.flac'))).toEqual(expected)
    }
  })
})
