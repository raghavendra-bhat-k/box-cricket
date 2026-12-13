import { describe, it, expect } from 'vitest'
import {
  bowlingRotation,
  nextBowlerIndex,
  bowlerSlotForName,
  calculateScore,
  formatOvers,
  calculateRR,
  calculateRequiredRR,
  getCurrentOver,
  ballDisplay,
  restoreStateFromBalls,
  wicketDeliveryOptions,
  buildWicketBall,
} from './scoring'

// Helper to create a ball object
function makeBall(overrides = {}) {
  return {
    matchId: 1,
    innings: 1,
    over: 0,
    ballInOver: 0,
    runs: 0,
    isExtra: false,
    extraType: null,
    extraRuns: 0,
    isWicket: false,
    dismissalType: null,
    batsmanIndex: 0,
    bowlerIndex: 0,
    ...overrides,
  }
}

// ─── calculateScore ─────────────────────────────────────────────

describe('calculateScore', () => {
  it('returns zeroes for empty balls array', () => {
    const s = calculateScore([])
    expect(s.runs).toBe(0)
    expect(s.wickets).toBe(0)
    expect(s.legalBalls).toBe(0)
  })

  it('counts normal runs and legal balls', () => {
    const balls = [
      makeBall({ runs: 1 }),
      makeBall({ runs: 4 }),
      makeBall({ runs: 6 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(11)
    expect(s.legalBalls).toBe(3)
    expect(s.wickets).toBe(0)
  })

  it('counts wickets', () => {
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled' }),
      makeBall({ runs: 2, isWicket: true, dismissalType: 'run out' }),
    ]
    const s = calculateScore(balls)
    expect(s.wickets).toBe(2)
    expect(s.runs).toBe(2)
    expect(s.legalBalls).toBe(2)
  })

  it('handles wicket with runs (run out scenario)', () => {
    const balls = [
      makeBall({ runs: 2, isWicket: true, dismissalType: 'run out' }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(2)
    expect(s.wickets).toBe(1)
    expect(s.legalBalls).toBe(1)
    expect(s.batsmen[0].howOut).toBe('run out')
    expect(s.batsmen[0].runs).toBe(2)
  })

  it('does not credit the bowler for a run-out (charged to the team only)', () => {
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'run out', bowlerIndex: 0, bowlerName: 'Sachin' }),
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', bowlerIndex: 0, bowlerName: 'Sachin' }),
    ]
    const s = calculateScore(balls)
    expect(s.wickets).toBe(2) // team is charged both
    expect(s.bowlers['Sachin'].wickets).toBe(1) // bowler credited only for the bowled
  })

  it('credits the bowler for caught, lbw, stumped and hit wicket but not retired', () => {
    const cases = [
      ['caught', 1], ['lbw', 1], ['stumped', 1], ['hit wicket', 1],
      ['run out', 0], ['retired hurt', 0], ['obstructing the field', 0],
    ]
    for (const [type, expected] of cases) {
      const s = calculateScore([makeBall({ runs: 0, isWicket: true, dismissalType: type, bowlerIndex: 0, bowlerName: 'B' })])
      expect(s.bowlers['B'].wickets).toBe(expected)
    }
  })

  it('attributes a run-out dismissal to the non-striker when specified', () => {
    const balls = [
      makeBall({ runs: 1, isWicket: true, dismissalType: 'run out', batsmanIndex: 0, outBatsmanIndex: 1 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[1].howOut).toBe('run out')
    expect(s.batsmen[0].howOut).toBe('not out') // striker faced but survived
    expect(s.batsmen[0].runs).toBe(1) // completed run credited to the striker
  })

  it('wide does not count as legal ball, adds to extras', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(1)
    expect(s.legalBalls).toBe(0)
    expect(s.extras.wides).toBe(1)
  })

  it('no-ball does not count as legal ball, adds to extras', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'noBall', extraRuns: 1 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(1)
    expect(s.legalBalls).toBe(0)
    expect(s.extras.noBalls).toBe(1)
  })

  it('bye is a legal ball', () => {
    const balls = [
      makeBall({ runs: 2, isExtra: true, extraType: 'bye', extraRuns: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(2)
    expect(s.legalBalls).toBe(1)
    expect(s.extras.byes).toBe(2)
  })

  it('leg bye is a legal ball', () => {
    const balls = [
      makeBall({ runs: 4, isExtra: true, extraType: 'legBye', extraRuns: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(4)
    expect(s.legalBalls).toBe(1)
    expect(s.extras.legByes).toBe(4)
  })

  it('supports extras with 6+ runs (wide 7)', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 7 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(7)
    expect(s.extras.wides).toBe(7)
    expect(s.legalBalls).toBe(0)
  })

  it('supports extras with 6+ runs (no-ball 8)', () => {
    // New format: batsman hit 7, penalty 1
    const balls = [
      makeBall({ runs: 7, isExtra: true, extraType: 'noBall', extraRuns: 1 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(8)
    expect(s.extras.noBalls).toBe(1)
  })

  it('backward compat: old no-ball format (runs=0, extraRuns=N)', () => {
    // Old data: all runs in extraRuns
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'noBall', extraRuns: 5 }),
    ]
    const s = calculateScore(balls)
    expect(s.runs).toBe(5)
    expect(s.extras.noBalls).toBe(5)
  })

  it('tracks batsman stats correctly', () => {
    const balls = [
      makeBall({ runs: 4, batsmanIndex: 0 }),
      makeBall({ runs: 6, batsmanIndex: 0 }),
      makeBall({ runs: 1, batsmanIndex: 1 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[0].runs).toBe(10)
    expect(s.batsmen[0].balls).toBe(2)
    expect(s.batsmen[0].fours).toBe(1)
    expect(s.batsmen[0].sixes).toBe(1)
    expect(s.batsmen[1].runs).toBe(1)
    expect(s.batsmen[1].balls).toBe(1)
  })

  it('batsman does not get credited runs on wide', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1, batsmanIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[0].runs).toBe(0)
    expect(s.batsmen[0].balls).toBe(0) // wide doesn't count as ball faced
  })

  it('tracks bowler stats correctly', () => {
    const balls = [
      makeBall({ runs: 4, bowlerIndex: 0 }),
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', bowlerIndex: 0 }),
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1, bowlerIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.bowlers[0].runs).toBe(5)
    expect(s.bowlers[0].balls).toBe(2) // wide doesn't count
    expect(s.bowlers[0].wickets).toBe(1)
  })

  it('calculates overs and ballsInOver', () => {
    const balls = Array.from({ length: 8 }, () => makeBall({ runs: 1 }))
    const s = calculateScore(balls)
    expect(s.overs).toBe(1)
    expect(s.ballsInOver).toBe(2)
    expect(s.legalBalls).toBe(8)
  })

  it('batsman gets credited runs on no-ball', () => {
    // New format: batsman hit 3, penalty 1, total 4
    const balls = [
      makeBall({ runs: 3, isExtra: true, extraType: 'noBall', extraRuns: 1, batsmanIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[0].runs).toBe(3)
    expect(s.batsmen[0].balls).toBe(1)
    expect(s.extras.noBalls).toBe(1)
    expect(s.runs).toBe(4) // 3 batsman + 1 penalty
  })

  it('no-ball boundary credited to batsman fours/sixes', () => {
    const balls = [
      makeBall({ runs: 4, isExtra: true, extraType: 'noBall', extraRuns: 1, batsmanIndex: 0 }),
      makeBall({ runs: 6, isExtra: true, extraType: 'noBall', extraRuns: 1, batsmanIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[0].fours).toBe(1)
    expect(s.batsmen[0].sixes).toBe(1)
    expect(s.batsmen[0].runs).toBe(10)
  })

  it('batsman fours and sixes not counted on extras', () => {
    const balls = [
      makeBall({ runs: 4, isExtra: true, extraType: 'bye', batsmanIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.batsmen[0].fours).toBe(0) // bye 4 doesn't count as batsman four
  })

  it('bowler stats: wide does not count as legal delivery', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 2, bowlerIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.bowlers[0].balls).toBe(0)
    expect(s.bowlers[0].runs).toBe(2)
  })

  it('bowler stats: no-ball does not count as legal delivery', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'noBall', extraRuns: 1, bowlerIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.bowlers[0].balls).toBe(0)
    expect(s.bowlers[0].runs).toBe(1)
  })

  it('bowler stats: bye counts as legal delivery', () => {
    const balls = [
      makeBall({ runs: 2, isExtra: true, extraType: 'bye', bowlerIndex: 0 }),
    ]
    const s = calculateScore(balls)
    expect(s.bowlers[0].balls).toBe(1)
  })

  it('handles ball with no batsmanIndex/bowlerIndex', () => {
    const balls = [{ runs: 3, isExtra: false, extraRuns: 0, isWicket: false }]
    const s = calculateScore(balls)
    expect(s.runs).toBe(3)
    expect(s.legalBalls).toBe(1)
    expect(Object.keys(s.batsmen)).toHaveLength(0)
    expect(Object.keys(s.bowlers)).toHaveLength(0)
  })

  it('complete over calculation', () => {
    const balls = Array.from({ length: 6 }, () => makeBall({ runs: 2 }))
    const s = calculateScore(balls)
    expect(s.overs).toBe(1)
    expect(s.ballsInOver).toBe(0)
  })
})

// ─── formatOvers ────────────────────────────────────────────────

describe('formatOvers', () => {
  it('formats zero balls', () => {
    expect(formatOvers(0)).toBe('0.0')
  })

  it('formats partial over', () => {
    expect(formatOvers(3)).toBe('0.3')
  })

  it('formats complete overs', () => {
    expect(formatOvers(12)).toBe('2.0')
  })

  it('formats overs with remainder', () => {
    expect(formatOvers(15)).toBe('2.3')
  })
})

// ─── calculateRR ────────────────────────────────────────────────

describe('calculateRR', () => {
  it('returns 0.00 for zero balls', () => {
    expect(calculateRR(10, 0)).toBe('0.00')
  })

  it('calculates run rate correctly', () => {
    // 36 runs off 18 balls = 36 / 3 overs = 12.00
    expect(calculateRR(36, 18)).toBe('12.00')
  })

  it('calculates fractional run rate', () => {
    // 10 runs off 6 balls = 10 / 1 = 10.00
    expect(calculateRR(10, 6)).toBe('10.00')
  })
})

// ─── calculateRequiredRR ────────────────────────────────────────

describe('calculateRequiredRR', () => {
  it('returns dash when no balls remaining', () => {
    expect(calculateRequiredRR(100, 50, 30, 5)).toBe('-')
  })

  it('calculates required run rate', () => {
    // Need 60 runs, scored 0, 0 balls bowled, 5 overs total
    // 60 / 5 = 12.00
    expect(calculateRequiredRR(60, 0, 0, 5)).toBe('12.00')
  })

  it('adjusts for balls already bowled', () => {
    // Need 100, scored 40, 12 balls (2 overs) bowled, 5 total overs
    // remaining = 60 runs in 3 overs = 20.00
    expect(calculateRequiredRR(100, 40, 12, 5)).toBe('20.00')
  })
})

// ─── getCurrentOver ─────────────────────────────────────────────

describe('getCurrentOver', () => {
  it('returns empty array for no balls', () => {
    expect(getCurrentOver([])).toEqual([])
  })

  it('returns all balls when less than 6 legal deliveries', () => {
    const balls = [
      makeBall({ runs: 1 }),
      makeBall({ runs: 2 }),
    ]
    expect(getCurrentOver(balls)).toHaveLength(2)
  })

  it('returns only current over balls after complete over', () => {
    const balls = [
      ...Array.from({ length: 6 }, () => makeBall({ runs: 1 })),
      makeBall({ runs: 4 }),
    ]
    const current = getCurrentOver(balls)
    expect(current).toHaveLength(1)
    expect(current[0].runs).toBe(4)
  })

  it('includes extras (wides) in current over without counting as legal', () => {
    const balls = [
      ...Array.from({ length: 6 }, () => makeBall({ runs: 1 })),
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
      makeBall({ runs: 2 }),
    ]
    const current = getCurrentOver(balls)
    expect(current).toHaveLength(2) // wide + 2-run ball
  })
})

// ─── ballDisplay ────────────────────────────────────────────────

describe('ballDisplay', () => {
  it('shows W for wicket', () => {
    expect(ballDisplay(makeBall({ isWicket: true }))).toBe('W')
  })

  it('shows dot for 0 runs', () => {
    expect(ballDisplay(makeBall({ runs: 0 }))).toBe('.')
  })

  it('shows run number', () => {
    expect(ballDisplay(makeBall({ runs: 4 }))).toBe('4')
  })

  it('shows wide with runs', () => {
    expect(ballDisplay(makeBall({ isExtra: true, extraType: 'wide', runs: 0, extraRuns: 1 }))).toBe('Wd1')
  })

  it('shows no-ball with runs', () => {
    expect(ballDisplay(makeBall({ isExtra: true, extraType: 'noBall', runs: 0, extraRuns: 2 }))).toBe('Nb2')
  })

  it('shows bye', () => {
    expect(ballDisplay(makeBall({ isExtra: true, extraType: 'bye', runs: 2, extraRuns: 0 }))).toBe('B2')
  })

  it('shows leg bye', () => {
    expect(ballDisplay(makeBall({ isExtra: true, extraType: 'legBye', runs: 4, extraRuns: 0 }))).toBe('Lb4')
  })

  it('shows wide with 7+ runs', () => {
    expect(ballDisplay(makeBall({ isExtra: true, extraType: 'wide', runs: 0, extraRuns: 7 }))).toBe('Wd7')
  })

  it('wicket with 0 runs shows W', () => {
    expect(ballDisplay(makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled' }))).toBe('W')
  })

  it('wicket with runs shows W plus runs', () => {
    expect(ballDisplay(makeBall({ runs: 2, isWicket: true, dismissalType: 'run out' }))).toBe('W2')
  })
})

// ─── restoreStateFromBalls ──────────────────────────────────────

describe('restoreStateFromBalls', () => {
  it('returns initial state for empty balls', () => {
    const state = restoreStateFromBalls([])
    expect(state).toEqual({ striker: 0, nonStriker: 1, bowlerIdx: 0 })
  })

  it('swaps strike on odd runs', () => {
    const balls = [makeBall({ runs: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1) // swapped
    expect(state.nonStriker).toBe(0)
  })

  it('does not swap strike on even runs', () => {
    const balls = [makeBall({ runs: 2 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('brings in new batsman on wicket', () => {
    const balls = [makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled' })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(2) // next batsman
    expect(state.nonStriker).toBe(1)
  })

  it('increments bowler at end of over', () => {
    // 6 dot balls = end of over
    const balls = Array.from({ length: 6 }, () => makeBall({ runs: 0 }))
    const state = restoreStateFromBalls(balls)
    expect(state.bowlerIdx).toBe(1) // next bowler
  })

  it('swaps strike at end of over (even runs over)', () => {
    // 6 dot balls: end of over swaps strike
    const balls = Array.from({ length: 6 }, () => makeBall({ runs: 0 }))
    const state = restoreStateFromBalls(balls)
    // After 6 dots: no mid-ball swaps, then end-of-over swap
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(0)
  })

  it('handles wide (no legal ball count, strike does NOT rotate)', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    // Wide penalty (extraRuns=1) must NOT rotate strike — batsman never ran
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
    expect(state.bowlerIdx).toBe(0) // not a legal ball, no over change
  })

  it('wide with odd extraRuns does not rotate strike', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 3 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('wide with even extraRuns does not rotate strike', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 2 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('consecutive wides do not accumulate wrong rotations', () => {
    // Three wides (er=1 each) in a row — striker must not move at all
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('wide followed by a single rotates correctly on the single only', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
      makeBall({ runs: 1, tapRuns: 1 }), // single — rotate
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1) // rotated by the single
    expect(state.nonStriker).toBe(0)
  })

  it('handles no-ball (no legal ball count)', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'noBall', extraRuns: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.bowlerIdx).toBe(0) // not a legal ball
  })

  it('handles two complete overs correctly', () => {
    // Over 1 bowled by bowler 0, Over 2 by bowler 1 (as real ball data would record).
    const balls = [
      // Recorded striker: batsman 0 faces over 1, batsman 1 faces over 2 (end-of-over swap).
      ...Array.from({ length: 6 }, () => makeBall({ runs: 0, bowlerIndex: 0, batsmanIndex: 0 })),
      ...Array.from({ length: 6 }, () => makeBall({ runs: 0, bowlerIndex: 1, batsmanIndex: 1 })),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.bowlerIdx).toBe(2) // default next bowler after 2 completed overs
    // Two end-of-over swaps cancel out
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('handles mixed scenario: runs + wicket + over end', () => {
    const balls = [
      makeBall({ runs: 1 }),                                                    // swap: s=1, ns=0
      makeBall({ runs: 4 }),                                                    // no swap
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled' }),           // new bat s=2, ns=0
      makeBall({ runs: 2 }),                                                    // no swap
      makeBall({ runs: 0 }),                                                    // no swap
      makeBall({ runs: 1 }),                                                    // swap: s=0, ns=2, then end-of-over swap back: s=2, ns=0
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.bowlerIdx).toBe(1) // end of first over
  })

  it('handles wicket with runs (run out)', () => {
    const balls = [
      makeBall({ runs: 2, isWicket: true, dismissalType: 'run out' }),
    ]
    const state = restoreStateFromBalls(balls)
    // Wicket: new batsman at striker. runs=2 (even) so no mid-ball swap before wicket check
    // But the code does swap first for odd, then wicket. 2 is even, no swap.
    // Wicket: s = max(0,1)+1 = 2
    expect(state.striker).toBe(2)
    expect(state.nonStriker).toBe(1)
  })

  it('odd runs on last ball of over cancels out (swap + end-of-over swap)', () => {
    // 5 dots + 1 single = end of over
    // Single swaps strike, then end-of-over swaps back
    const balls = [
      ...Array.from({ length: 5 }, () => makeBall({ runs: 0 })),
      makeBall({ runs: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    // Odd run swap: s=1,ns=0, then end-of-over swap: s=0,ns=1 — back to original
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
    expect(state.bowlerIdx).toBe(1)
  })

  it('restores correctly after 1.3 overs (9 legal balls)', () => {
    // Simulating: 1 over (6 balls) by bowler 0 + 3 more balls of over 2 by bowler 1
    const balls = [
      ...Array.from({ length: 6 }, () => makeBall({ runs: 0, bowlerIndex: 0 })), // over 1 done
      makeBall({ runs: 1, bowlerIndex: 1 }), // ball 7: swap
      makeBall({ runs: 0, bowlerIndex: 1 }), // ball 8
      makeBall({ runs: 0, bowlerIndex: 1 }), // ball 9
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.bowlerIdx).toBe(1) // over 2 in progress, bowled by bowler 1
  })

  it('preserves a chosen opening bowler across the over (regression)', () => {
    // Opening bowler #6 (index 5) bowls all 3 balls so far — must NOT revert to 0.
    const balls = Array.from({ length: 3 }, () => makeBall({ runs: 0, bowlerIndex: 5 }))
    expect(restoreStateFromBalls(balls).bowlerIdx).toBe(5)
  })

  it('honours a non-sequential bowler change between overs', () => {
    // Over 1 by bowler 5, over 2 (in progress) by a forced pick of bowler 2.
    const balls = [
      ...Array.from({ length: 6 }, () => makeBall({ runs: 0, bowlerIndex: 5 })),
      ...Array.from({ length: 2 }, () => makeBall({ runs: 0, bowlerIndex: 2 })),
    ]
    expect(restoreStateFromBalls(balls).bowlerIdx).toBe(2)
  })
})

// ─── restoreStateFromBalls — run mapping (tapRuns) ──────────────

describe('restoreStateFromBalls — run mapping (tapRuns)', () => {
  it('rotates strike when tapRuns=1 even if mapped runs=2', () => {
    const balls = [makeBall({ runs: 2, tapRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1) // rotated because tapRuns=1 is odd
    expect(state.nonStriker).toBe(0)
  })

  it('does not rotate strike when tapRuns=2 even if mapped runs=4', () => {
    const balls = [makeBall({ runs: 4, tapRuns: 2 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0) // no rotation because tapRuns=2 is even
    expect(state.nonStriker).toBe(1)
  })

  it('backward compat: uses runs when tapRuns not stored', () => {
    const balls = [makeBall({ runs: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1) // rotated because runs=1 odd
  })

  it('no-ball: strike rotates on odd batsman runs, not counting penalty', () => {
    // batsman ran 1 (tapRuns=1), mapped to 2 (runs=2), penalty=1 (extraRuns=1)
    const balls = [makeBall({ runs: 2, tapRuns: 1, isExtra: true, extraType: 'noBall', extraRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1) // rotated
  })

  it('no-ball: strike stays when batsman ran 2 (even)', () => {
    // batsman ran 2 (tapRuns=2), mapped to 4 (runs=4), penalty=1
    const balls = [makeBall({ runs: 4, tapRuns: 2, isExtra: true, extraType: 'noBall', extraRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0) // no rotation
  })

  it('no-ball: strike stays when batsman ran 0 (just penalty)', () => {
    const balls = [makeBall({ runs: 0, tapRuns: 0, isExtra: true, extraType: 'noBall', extraRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0) // no rotation, 0 is even
  })

  it('no-ball: 4 boundary does not rotate strike', () => {
    const balls = [makeBall({ runs: 4, tapRuns: 4, isExtra: true, extraType: 'noBall', extraRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0) // 4 is even, no rotation
  })

  it('no-ball: 6 boundary does not rotate strike', () => {
    const balls = [makeBall({ runs: 6, tapRuns: 6, isExtra: true, extraType: 'noBall', extraRuns: 1 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0) // 6 is even, no rotation
  })

  it('sequential: run-mapped innings correctly tracks strike across over', () => {
    // dot, 1(→2 tapRuns=1 rotates), dot, 2(→4 tapRuns=2 no rotate), dot, dot = end over rotates
    const balls = [
      makeBall({ runs: 0, tapRuns: 0, batsmanIndex: 0 }),
      makeBall({ runs: 2, tapRuns: 1, batsmanIndex: 0 }), // rotate: s=1,ns=0
      makeBall({ runs: 0, tapRuns: 0, batsmanIndex: 1 }),
      makeBall({ runs: 4, tapRuns: 2, batsmanIndex: 1 }), // no rotate
      makeBall({ runs: 0, tapRuns: 0, batsmanIndex: 1 }),
      makeBall({ runs: 0, tapRuns: 0, batsmanIndex: 1 }), // end of over: rotate → s=0,ns=1
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.bowlerIdx).toBe(1)
  })
})

// ─── restoreStateFromBalls — batsman scenarios ──────────────────

describe('restoreStateFromBalls — batsman scoring scenarios', () => {
  it('consecutive wickets bring in new batsmen correctly', () => {
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 0 }), // s=2, ns=1
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 2 }), // s=3, ns=1
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(3)
    expect(state.nonStriker).toBe(1)
  })

  it('wicket on last ball of over: the not-out batsman faces next over', () => {
    // Striker (0) out on the 6th ball; new batsman (2) comes in at the striker end,
    // then the over-end swap gives strike to the not-out batsman (1).
    const balls = [
      makeBall({ runs: 0 }), makeBall({ runs: 0 }), makeBall({ runs: 0 }),
      makeBall({ runs: 0 }), makeBall({ runs: 0 }),
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled' }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(2)
    expect(state.bowlerIdx).toBe(1)
  })

  it('run out on an odd run: the surviving batsman is on strike', () => {
    // Striker (0) run out going for a 2nd run after completing 1 (odd → crossed),
    // so the survivor (1) is on strike and the new batsman (2) is at the far end.
    const balls = [
      makeBall({ runs: 1, isWicket: true, dismissalType: 'run out', batsmanIndex: 0 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(2)
  })

  it('run out on an even run: the new batsman is on strike', () => {
    // 2 completed runs (even → no crossing); striker (0) out, new batsman (2) on strike.
    const balls = [
      makeBall({ runs: 2, isWicket: true, dismissalType: 'run out', batsmanIndex: 0 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(2)
    expect(state.nonStriker).toBe(1)
  })

  it('striker run out (no crossing) on the last ball: the not-out batsman faces next over', () => {
    // Issue 2: striker (0) run out going for a quick single that did not complete
    // (0 runs, no crossing) on the 6th ball. The new batsman enters at the striker
    // end, then the over-end swap gives strike to the not-out batsman (1).
    const balls = [
      makeBall({ runs: 0 }), makeBall({ runs: 0 }), makeBall({ runs: 0 }),
      makeBall({ runs: 0 }), makeBall({ runs: 0 }),
      makeBall({ runs: 0, isWicket: true, dismissalType: 'run out', batsmanIndex: 0, outBatsmanIndex: 0 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(2)
    expect(state.bowlerIdx).toBe(1)
  })

  it('run out of the non-striker: the striker keeps strike', () => {
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'run out', batsmanIndex: 0, outBatsmanIndex: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(2)
  })

  it('wide never rotates strike regardless of extra runs', () => {
    // Wide penalty (extraRuns=1) must NOT rotate strike
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
  })

  it('restores the persisted incoming batsman after a wicket (out-of-order pick)', () => {
    // The scorer sent in batsman 5 (not the default next, 2). newBatsmanIndex is
    // persisted, so a resume brings back 5 — not the computed default.
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 0, newBatsmanIndex: 5 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(5)
    expect(state.nonStriker).toBe(1)
  })

  it('self-heals the striker from batsmanIndex when a later ball reveals an out-of-order batsman', () => {
    // Legacy data with no newBatsmanIndex: batsman 6 came in out of order and the
    // next ball records him as the striker, so restore must adopt index 6.
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 0 }), // default would guess 2
      makeBall({ runs: 1, batsmanIndex: 6 }), // truth: 6 actually faced
    ]
    const state = restoreStateFromBalls(balls)
    // After the single run, strike rotates; the not-out original partner (1) is on strike.
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(6)
  })

  it('fallback for the incoming batsman skips players who are already out', () => {
    // Two bowled wickets (0 and 1 out); the next batsman must be 2, never a spent index.
    const balls = [
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 0 }),
      makeBall({ runs: 0, isWicket: true, dismissalType: 'bowled', batsmanIndex: 2, outBatsmanIndex: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect([state.striker, state.nonStriker]).toContain(2) // 2 survives
    expect([state.striker, state.nonStriker]).toContain(3) // fresh batsman, not 0/1
  })

  it('wide with even extra runs also does not rotate strike', () => {
    const balls = [
      makeBall({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 2 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
  })

  it('no-ball backward compat (old format runs=0, extraRuns=N): treats extraRuns as 0 for rotation since no tapRuns', () => {
    // Old format: runs=0, extraRuns=5. physicalRuns=0 (no tapRuns stored). For noBall, runsForSwap=physicalRuns=0 → no rotate.
    const balls = [makeBall({ runs: 0, isExtra: true, extraType: 'noBall', extraRuns: 5 })]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
  })
})

// ─── Manual swap striker is honored on replay (undo / reload) ───

describe('restoreStateFromBalls — manual swap striker', () => {
  it('follows a manual swap recorded between two dot balls', () => {
    // Ball 1: Alice (0) faces a dot. Scorer taps "Swap Striker". Ball 2: Bob (1) faces.
    const balls = [
      makeBall({ runs: 0, batsmanIndex: 0 }),
      makeBall({ runs: 0, batsmanIndex: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(0)
  })

  it('applies run parity after re-syncing to a manual swap', () => {
    // After the manual swap Bob (1) takes a single, so Alice (0) is back on strike.
    const balls = [
      makeBall({ runs: 0, batsmanIndex: 0 }),
      makeBall({ runs: 1, batsmanIndex: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(0)
    expect(state.nonStriker).toBe(1)
  })

  it('keeps the incoming batsman after a wicket when the survivor was swapped on strike', () => {
    // Alice out (Charlie 2 in at striker end). Scorer swaps so Bob (1) faces next.
    const balls = [
      makeBall({ runs: 0, batsmanIndex: 0, isWicket: true, dismissalType: 'bowled', newBatsmanIndex: 2 }),
      makeBall({ runs: 0, batsmanIndex: 1 }),
    ]
    const state = restoreStateFromBalls(balls)
    expect(state.striker).toBe(1)
    expect(state.nonStriker).toBe(2)
  })
})

// ─── Wickets off a wide / no-ball ────────────────────────────────

describe('wicketDeliveryOptions', () => {
  it('only allows deliveries the dismissal can legally happen on', () => {
    expect(wicketDeliveryOptions('bowled')).toEqual(['legal'])
    expect(wicketDeliveryOptions('caught')).toEqual(['legal'])
    expect(wicketDeliveryOptions('lbw')).toEqual(['legal'])
    expect(wicketDeliveryOptions('stumped')).toEqual(['legal', 'wide'])
    expect(wicketDeliveryOptions('hit wicket')).toEqual(['legal', 'wide'])
    expect(wicketDeliveryOptions('run out')).toEqual(['legal', 'wide', 'noBall'])
  })

  it('defaults to legal for unknown types', () => {
    expect(wicketDeliveryOptions(null)).toEqual(['legal'])
    expect(wicketDeliveryOptions('timed out')).toEqual(['legal'])
  })
})

describe('buildWicketBall', () => {
  it('legal delivery keeps the runs with the batsman', () => {
    expect(buildWicketBall({ dismissalType: 'run out', delivery: 'legal', runs: 2 }))
      .toEqual({ runs: 2, isExtra: false, extraType: null, extraRuns: 0 })
  })

  it('wide delivery records 1 penalty + completed runs as wides', () => {
    expect(buildWicketBall({ dismissalType: 'stumped', delivery: 'wide' }))
      .toEqual({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 })
    expect(buildWicketBall({ dismissalType: 'run out', delivery: 'wide', runs: 1 }))
      .toEqual({ runs: 0, isExtra: true, extraType: 'wide', extraRuns: 2 })
  })

  it('no-ball delivery records 1 penalty and the batsman runs', () => {
    expect(buildWicketBall({ dismissalType: 'run out', delivery: 'noBall', runs: 1 }))
      .toEqual({ runs: 1, swapRuns: 1, isExtra: true, extraType: 'noBall', extraRuns: 1 })
  })

  it('falls back to a legal ball when the delivery is not allowed for the dismissal', () => {
    expect(buildWicketBall({ dismissalType: 'bowled', delivery: 'noBall' }))
      .toEqual({ runs: 0, isExtra: false, extraType: null, extraRuns: 0 })
    expect(buildWicketBall({ dismissalType: 'stumped', delivery: 'noBall' }).isExtra).toBe(false)
  })

  it('defaults to a legal delivery with no runs', () => {
    expect(buildWicketBall({ dismissalType: 'caught' }))
      .toEqual({ runs: 0, isExtra: false, extraType: null, extraRuns: 0 })
  })
})

describe('calculateScore — wickets off extras', () => {
  it('stumped off a wide: 1 wide, a wicket to the bowler, no legal ball, no ball faced', () => {
    const ball = makeBall({ ...buildWicketBall({ dismissalType: 'stumped', delivery: 'wide' }), isWicket: true, dismissalType: 'stumped' })
    const s = calculateScore([ball])
    expect(s.runs).toBe(1)
    expect(s.wickets).toBe(1)
    expect(s.legalBalls).toBe(0)
    expect(s.extras.wides).toBe(1)
    expect(s.batsmen[0].balls).toBe(0)
    expect(s.batsmen[0].howOut).toBe('stumped')
    expect(s.bowlers[0].wickets).toBe(1)
    expect(s.bowlers[0].balls).toBe(0)
  })

  it('run out off a no-ball after 1 run: 2 runs, batsman credited 1, no bowler wicket', () => {
    const { swapRuns, ...fields } = buildWicketBall({ dismissalType: 'run out', delivery: 'noBall', runs: 1 })
    const ball = makeBall({ ...fields, tapRuns: swapRuns, isWicket: true, dismissalType: 'run out', outBatsmanIndex: 1 })
    const s = calculateScore([ball])
    expect(s.runs).toBe(2)
    expect(s.legalBalls).toBe(0)
    expect(s.extras.noBalls).toBe(1)
    expect(s.batsmen[0].runs).toBe(1)
    expect(s.batsmen[1].howOut).toBe('run out')
    expect(s.bowlers[0].wickets).toBe(0)
  })

  it('a wicket off a wide does not complete the over', () => {
    const dots = Array.from({ length: 5 }, () => makeBall({ runs: 0 }))
    const stumpedWide = makeBall({ ...buildWicketBall({ dismissalType: 'stumped', delivery: 'wide' }), isWicket: true, dismissalType: 'stumped' })
    const s = calculateScore([...dots, stumpedWide])
    expect(s.legalBalls).toBe(5)
    expect(s.overs).toBe(0)
  })
})

describe('ballDisplay — wickets off extras', () => {
  it('shows the extra and the wicket', () => {
    expect(ballDisplay({ isWicket: true, isExtra: true, extraType: 'wide', runs: 0, extraRuns: 1 })).toBe('Wd1+W')
    expect(ballDisplay({ isWicket: true, isExtra: true, extraType: 'noBall', runs: 1, extraRuns: 1 })).toBe('Nb2+W')
  })

  it('keeps the plain wicket display for legal deliveries', () => {
    expect(ballDisplay({ isWicket: true, isExtra: false, runs: 0 })).toBe('W')
    expect(ballDisplay({ isWicket: true, isExtra: false, runs: 1 })).toBe('W1')
  })
})

describe('restoreStateFromBalls — chosen openers', () => {
  it('returns the openers when no ball has been bowled', () => {
    expect(restoreStateFromBalls([], { striker: 3, nonStriker: 5, bowlerIdx: 2 }))
      .toEqual({ striker: 3, nonStriker: 5, bowlerIdx: 2 })
  })

  it('keeps the chosen non-striker after the first ball', () => {
    const state = restoreStateFromBalls([makeBall({ batsmanIndex: 3, runs: 0 })], { striker: 3, nonStriker: 5 })
    expect(state).toMatchObject({ striker: 3, nonStriker: 5 })
  })

  it('rotates between the chosen openers', () => {
    const state = restoreStateFromBalls([makeBall({ batsmanIndex: 3, runs: 1 })], { striker: 3, nonStriker: 5 })
    expect(state).toMatchObject({ striker: 5, nonStriker: 3 })
  })

  it('defaults to batsmen 0 and 1 without openers', () => {
    expect(restoreStateFromBalls([])).toEqual({ striker: 0, nonStriker: 1, bowlerIdx: 0 })
  })
})

// ─── Bowler rotation ────────────────────────────────────────────

describe('bowlingRotation', () => {
  it('uses bowlingOrder when set, padded to the team size', () => {
    expect(bowlingRotation({ bowlingOrder: ['A', 'B'], players: ['X'] }, 4)).toEqual(['A', 'B', '', ''])
  })
  it('falls back to the player list', () => {
    expect(bowlingRotation({ players: ['A', 'B', 'C'] }, 3)).toEqual(['A', 'B', 'C'])
  })
  it('keeps names added beyond the team size', () => {
    expect(bowlingRotation({ bowlingOrder: ['A', 'B', 'C'] }, 2)).toEqual(['A', 'B', 'C'])
  })
  it('handles a missing team', () => {
    expect(bowlingRotation(undefined, 2)).toEqual(['', ''])
    expect(bowlingRotation(undefined)).toEqual([])
  })
})

describe('nextBowlerIndex', () => {
  const rot = ['A', 'B', 'C', 'D']
  it('moves to the next bowler in the rotation', () => {
    expect(nextBowlerIndex(0, rot, 'A')).toBe(1)
  })
  it('wraps back to the first bowler after the last', () => {
    expect(nextBowlerIndex(3, rot, 'D')).toBe(0)
  })
  it('wraps an out-of-range index from older data', () => {
    expect(nextBowlerIndex(8, rot, 'Bowl 9')).toBe(1)
  })
  it('skips the next slot when it holds the bowler who just bowled', () => {
    expect(nextBowlerIndex(1, ['A', 'C', 'C', 'D'], 'C')).toBe(3)
    expect(nextBowlerIndex(0, ['A', 'b ', 'B', 'D'], 'B')).toBe(3) // case/space-insensitive
  })
  it('uses the slot name when the ball has no bowler name', () => {
    expect(nextBowlerIndex(0, ['A', 'A', 'C'])).toBe(2)
  })
  it('rotates unnamed slots too', () => {
    expect(nextBowlerIndex(1, ['A', '', ''], '')).toBe(2)
    expect(nextBowlerIndex(2, ['A', '', ''], '')).toBe(0)
  })
  it('falls back to the next slot when every slot is the same bowler', () => {
    expect(nextBowlerIndex(0, ['A', 'A'], 'A')).toBe(1)
    expect(nextBowlerIndex(0, ['A'], 'A')).toBe(0)
  })
  it('keeps the legacy +1 without a rotation', () => {
    expect(nextBowlerIndex(5, undefined, 'X')).toBe(6)
    expect(nextBowlerIndex(5, [], 'X')).toBe(6)
  })
})

describe('bowlerSlotForName', () => {
  it('selects the existing slot of a named bowler without changing the rotation', () => {
    const r = bowlerSlotForName(['A', 'B', 'C', 'D'], 'c', 1)
    expect(r).toEqual({ index: 2, order: ['A', 'B', 'C', 'D'] })
  })
  it('names the current slot when it is unnamed', () => {
    expect(bowlerSlotForName(['A', '', ''], 'Z', 2)).toEqual({ index: 2, order: ['A', '', 'Z'] })
  })
  it('fills the first unnamed slot when the current slot has a bowler', () => {
    expect(bowlerSlotForName(['A', '', ''], ' Z ', 0)).toEqual({ index: 1, order: ['A', 'Z', ''] })
  })
  it('adds a new name to the end when every slot is named', () => {
    expect(bowlerSlotForName(['A', 'B'], 'Z', 0)).toEqual({ index: 2, order: ['A', 'B', 'Z'] })
  })
  it('handles an empty rotation and no current slot', () => {
    expect(bowlerSlotForName(undefined, 'Z')).toEqual({ index: 0, order: ['Z'] })
  })
})

describe('restoreStateFromBalls with a bowling rotation', () => {
  const over = (bowlerIndex, bowlerName) => Array.from({ length: 6 }, () => ({
    runs: 0, isExtra: false, isWicket: false, batsmanIndex: 0, bowlerIndex, bowlerName,
  }))
  it('wraps to the first bowler after the last one bowls', () => {
    const r = restoreStateFromBalls(over(2, 'C'), { bowlingRotation: ['A', 'B', 'C'] })
    expect(r.bowlerIdx).toBe(0)
  })
  it('skips a duplicated name for the bowler who just bowled', () => {
    const r = restoreStateFromBalls(over(1, 'C'), { bowlingRotation: ['A', 'C', 'C', 'D'] })
    expect(r.bowlerIdx).toBe(3)
  })
  it('keeps the legacy next index without a rotation', () => {
    expect(restoreStateFromBalls(over(2, 'C')).bowlerIdx).toBe(3)
  })
  it('does not change the bowler mid-over', () => {
    const r = restoreStateFromBalls(over(2, 'C').slice(0, 3), { bowlingRotation: ['A', 'B', 'C'] })
    expect(r.bowlerIdx).toBe(2)
  })
})
