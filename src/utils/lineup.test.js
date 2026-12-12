import { describe, it, expect } from 'vitest'
import {
  remapBattingIndices,
  reorderIndexMap,
  isIdentityOrder,
  removalIndexMap,
  battingIndicesUsed,
  creaseAtBall,
  incomingBatsmanOptions,
  replaceInLaterBalls,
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

// bat = striker index for the ball
const b = (id, bat, extra = {}) => ({ id, batsmanIndex: bat, runs: 0, isExtra: false, extraRuns: 0, isWicket: false, bowlerIndex: 0, ...extra })

describe('creaseAtBall', () => {
  it('replays the balls before it from the chosen openers', () => {
    // Openers 3 (strike) and 5. Ball 1: single by 3 → 5 on strike for ball 2.
    const balls = [b(1, 3, { runs: 1 }), b(2, 5)]
    expect(creaseAtBall(balls, 2, { striker: 3, nonStriker: 5 })).toEqual({ striker: 5, nonStriker: 3 })
    expect(creaseAtBall(balls, 1, { striker: 3, nonStriker: 5 })).toEqual({ striker: 3, nonStriker: 5 })
  })

  it('follows the recorded striker when it differs from the replay', () => {
    expect(creaseAtBall([b(1, 0), b(2, 1)], 2)).toEqual({ striker: 1, nonStriker: 0 }) // manual swap
    expect(creaseAtBall([b(1, 4)], 1)).toEqual({ striker: 4, nonStriker: 1 })          // unknown striker
  })
})

describe('incomingBatsmanOptions', () => {
  it('offers batsmen not out, not at the crease and not coming in later', () => {
    // 0 out on ball 1 (2 came in). Ball 2 (striker 2) is being edited into a wicket.
    // Ball 3: 1 is out later and 4 comes in.
    const balls = [
      b(1, 0, { isWicket: true, dismissalType: 'bowled', newBatsmanIndex: 2 }),
      b(2, 2, { isWicket: true, dismissalType: 'caught' }),
      b(3, 2, { isWicket: true, dismissalType: 'bowled', outBatsmanIndex: 1, newBatsmanIndex: 4 }),
    ]
    const opts = incomingBatsmanOptions(balls, 2, 2, 6)
    expect(opts.crease).toEqual({ striker: 2, nonStriker: 1 })
    expect(opts.candidates).toEqual([3, 5])
    expect(opts.defaultIndex).toBe(3)
  })

  it('returns no default when nobody is left', () => {
    const opts = incomingBatsmanOptions([b(1, 0, { isWicket: true })], 1, 0, 2)
    expect(opts.candidates).toEqual([])
    expect(opts.defaultIndex).toBeNull()
  })
})

describe('replaceInLaterBalls', () => {
  it('rewrites only the balls after the edited one', () => {
    const balls = [b(1, 0), b(2, 0), b(3, 0, { isWicket: true, outBatsmanIndex: 0, newBatsmanIndex: 3 })]
    expect(replaceInLaterBalls(balls, 2, 0, 2)).toEqual([
      { id: 3, changes: { batsmanIndex: 2, outBatsmanIndex: 2 } },
    ])
  })

  it('does nothing for a missing or unchanged index', () => {
    const balls = [b(1, 0), b(2, 0)]
    expect(replaceInLaterBalls(balls, 1, null, 2)).toEqual([])
    expect(replaceInLaterBalls(balls, 1, 0, null)).toEqual([])
    expect(replaceInLaterBalls(balls, 1, 0, 0)).toEqual([])
  })
})
