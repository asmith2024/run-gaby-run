import { describe, expect, it } from 'vitest'
import { acceptedFormats, stripExtension } from './formats'

describe('acceptedFormats', () => {
  it('lists only playable formats, matching any of their type names', () => {
    const playable = ['audio/mpeg', 'audio/x-flac']
    expect(acceptedFormats((type) => playable.includes(type))).toBe('.mp3,audio/mpeg,.flac,audio/flac,audio/x-flac')
  })
})

describe('stripExtension', () => {
  it('removes known audio extensions only', () => {
    expect(stripExtension('Flash.M4A')).toBe('Flash')
    expect(stripExtension('Mr. Blue')).toBe('Mr. Blue')
  })
})
