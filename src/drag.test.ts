import { describe, expect, it } from 'vitest'
import { dropIndex } from './drag'

describe('dropIndex', () => {
  const middles = [10, 30, 50, 70]

  it('stays put until the item passes the middle of a neighbour', () => {
    expect(dropIndex(middles, 1, 30)).toBe(1)
    expect(dropIndex(middles, 1, 49)).toBe(1)
    expect(dropIndex(middles, 1, 11)).toBe(1)
  })

  it('moves up and down, as far as either end', () => {
    expect(dropIndex(middles, 1, 55)).toBe(2)
    expect(dropIndex(middles, 0, 70)).toBe(3)
    expect(dropIndex(middles, 3, 10)).toBe(0)
  })
})
