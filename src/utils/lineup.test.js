import { describe, it, expect } from 'vitest'
import {
  remapBattingIndices,
  reorderIndexMap,
  isIdentityOrder,
  removalIndexMap,
  battingIndicesUsed,
} from './lineup'

describe('reorderIndexMap', () => {
  it('maps each old index to its new position', () => {
    // New lineup: old #2 first, then old #0, then old #1
    const map = reorderIndexMap([2, 0, 1])
    expect(map(2)).toBe(0)
    expect(map(0)).toBe(1)
    expect(map(1)).toBe(2)
  })

  it('leaves indices beyond the list unchanged (unnamed slots)', () => {
    expect(reorderIndexMap([1, 0])(5)).toBe(5)
  })
})

describe('isIdentityOrder', () => {
  it('is true only when nothing moved', () => {
    expect(isIdentityOrder([0, 1, 2])).toBe(true)
    expect(isIdentityOrder([0, 2, 1])).toBe(false)
    expect(isIdentityOrder([])).toBe(true)
  })
})

describe('removalIndexMap', () => {
  it('shifts later indices down by one and leaves earlier ones', () => {
    const map = removalIndexMap(2)
    expect(map(0)).toBe(0)
    expect(map(1)).toBe(1)
    expect(map(3)).toBe(2)
    expect(map(5)).toBe(4)
  })
})

describe('remapBattingIndices', () => {
  it('remaps batsman, out and incoming indices and skips unchanged balls', () => {
    const balls = [
      { id: 1, batsmanIndex: 0 },
      { id: 2, batsmanIndex: 3, isWicket: true, outBatsmanIndex: 3, newBatsmanIndex: 4 },
      { id: 3, batsmanIndex: 1, outBatsmanIndex: undefined, newBatsmanIndex: null },
    ]
    const updates = remapBattingIndices(balls, removalIndexMap(2))
    expect(updates).toEqual([
      { id: 2, changes: { batsmanIndex: 2, outBatsmanIndex: 2, newBatsmanIndex: 3 } },
    ])
  })

  it('returns no updates for an empty ball list', () => {
    expect(remapBattingIndices([], i => i + 1)).toEqual([])
  })
})

describe('battingIndicesUsed', () => {
  it('collects every batting index referenced by the balls', () => {
    const used = battingIndicesUsed([
      { batsmanIndex: 0 },
      { batsmanIndex: 1, isWicket: true, outBatsmanIndex: 1, newBatsmanIndex: 4 },
      { batsmanIndex: 4, outBatsmanIndex: null },
    ])
    expect([...used].sort()).toEqual([0, 1, 4])
  })
})
