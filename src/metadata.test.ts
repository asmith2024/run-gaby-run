import { describe, expect, it } from 'vitest'
import { parseId3, readTags, tagsFromFilename } from './metadata'

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0))

function tag(version: number, frames: number[], flags = 0): Uint8Array<ArrayBuffer> {
  const n = frames.length
  return new Uint8Array([...ascii('ID3'), version, 0, flags, 0, 0, n >> 7, n & 127, ...frames])
}
const frame = (id: string, data: number[], format = 0) => [...ascii(id), 0, 0, 0, data.length, 0, format, ...data]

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

  it('undoes unsynchronisation', () => {
    expect(parseId3(tag(4, frame('TPE1', [1, 0xff, 0, 0xfe, 0x41, 0], 2)))).toEqual({ artist: 'A' })
  })

  it('ignores untagged and truncated data', () => {
    expect(parseId3(new Uint8Array([0xff, 0xfb, 0x90, 0]))).toEqual({})
    expect(parseId3(tag(3, ascii('TPE1')))).toEqual({})
  })
})

describe('tagsFromFilename', () => {
  it('splits artist and title and drops track numbers', () => {
    expect(tagsFromFilename('01 - Queen - Flash.mp3')).toEqual({ artist: 'Queen', title: 'Flash' })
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
})
