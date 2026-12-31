import { describe, expect, it } from 'vitest'
import { formatTime, moveItem, stepIndex } from './player'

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

describe('moveItem', () => {
  it('moves an item either way without changing the original', () => {
    const items = ['a', 'b', 'c']
    expect(moveItem(items, 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(items, 2, -1)).toEqual(['a', 'c', 'b'])
    expect(items).toEqual(['a', 'b', 'c'])
  })
})

describe('formatTime', () => {
  it('formats minutes, hours and unknown durations', () => {
    expect(formatTime(5.9)).toBe('0:05')
    expect(formatTime(225)).toBe('3:45')
    expect(formatTime(3661)).toBe('1:01:01')
    expect(formatTime(NaN)).toBe('0:00')
  })
})
