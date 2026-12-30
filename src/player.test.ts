import { describe, expect, it } from 'vitest'
import { stepIndex } from './player'

describe('stepIndex', () => {
  it('moves within the playlist', () => {
    expect(stepIndex(0, 1, 3)).toBe(1)
    expect(stepIndex(2, -1, 3)).toBe(1)
  })

  it('stops at both ends', () => {
    expect(stepIndex(2, 1, 3)).toBeNull()
    expect(stepIndex(0, -1, 3)).toBeNull()
  })

  it('has nowhere to go in an empty playlist', () => {
    expect(stepIndex(0, 1, 0)).toBeNull()
  })
})
