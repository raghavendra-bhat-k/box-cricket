import { describe, it, expect } from 'vitest'
import {
  buildSummary,
  rankBatting,
  rankBowling,
  battingReason,
  bowlingReason,
  impactReason,
  matchWinner,
  strikeRate,
  economy,
  formatBattingFigure,
  formatBowlingFigure,
  IMPACT_WEIGHTS,
} from './tournamentStats'
import { calculateScore } from './scoring'

function makeMatch(overrides = {}) {
  const teamAPlayers = overrides.teamAPlayers ?? ['A1', 'A2', 'A3']
  const teamBPlayers = overrides.teamBPlayers ?? ['B1', 'B2', 'B3']
  return {
    status: 'completed',
    totalOvers: 2,
    playersPerSide: 3,
    teamA: { name: overrides.teamAName ?? 'Alpha', players: teamAPlayers, bowlingOrder: [...teamAPlayers] },
    teamB: { name: overrides.teamBName ?? 'Beta', players: teamBPlayers, bowlingOrder: [...teamBPlayers] },
    ...overrides,
  }
}

// bat = batting index, bowl = bowler name
function ball(bat, bowl, runs = 0, extra = {}) {
  return { batsmanIndex: bat, bowlerIndex: 0, bowlerName: bowl, runs, isExtra: false, extraType: null, extraRuns: 0, isWicket: false, ...extra }
}
function out(bat, bowl, dismissalType = 'bowled', extra = {}) {
  return ball(bat, bowl, 0, { isWicket: true, dismissalType, ...extra })
}

const byName = (list, name) => list.find(p => p.name === name)

describe('helpers', () => {
  it('strikeRate and economy handle zero balls', () => {
    expect(strikeRate(10, 5)).toBe(200)
    expect(strikeRate(0, 0)).toBe(0)
    expect(economy(12, 12)).toBe(6)
    expect(economy(5, 0)).toBe(Infinity)
  })

  it('formats batting and bowling figures', () => {
    expect(formatBattingFigure({ runs: 38, balls: 20, notOut: true })).toBe('38* (20)')
    expect(formatBattingFigure({ runs: 12, balls: 9, notOut: false })).toBe('12 (9)')
    expect(formatBowlingFigure({ wickets: 2, runs: 14, balls: 9 })).toBe('2/14 (1.3 ov)')
  })
})

describe('matchWinner', () => {
  const s = runs => ({ runs })
  it('returns the chasing side when it scores more', () => {
    expect(matchWinner(makeMatch(), s(10), s(11))).toBe('B')
  })
  it('returns the side batting first when it defends', () => {
    expect(matchWinner(makeMatch(), s(10), s(9))).toBe('A')
  })
  it('honours a toss that put team B in first', () => {
    expect(matchWinner(makeMatch({ toss: { battingFirst: 'B' } }), s(10), s(11))).toBe('A')
  })
  it('detects a tie and ignores live or single-innings matches', () => {
    expect(matchWinner(makeMatch(), s(10), s(10))).toBe('tie')
    expect(matchWinner(makeMatch({ status: 'live' }), s(10), s(11))).toBeNull()
    expect(matchWinner(makeMatch(), s(10), null)).toBeNull()
  })
})

describe('buildSummary — batting', () => {
  it('aggregates a player across matches by name (case and spacing ignored)', () => {
    const m1 = makeMatch({ teamAPlayers: ['Ravi', 'Anil', 'Suresh'] })
    const m2 = makeMatch({ teamAPlayers: ['  ravi ', 'Anil', 'Suresh'] })
    const summary = buildSummary([
      { match: m1, balls: { 1: [ball(0, 'B1', 4), ball(0, 'B1', 2)], 2: [] } },
      { match: m2, balls: { 1: [ball(0, 'B1', 6), out(0, 'B1')], 2: [] } },
    ])
    const ravi = byName(summary.batting, 'Ravi')
    expect(ravi.batting).toMatchObject({ innings: 2, runs: 12, balls: 4, fours: 1, sixes: 1, notOuts: 1, dismissals: 1 })
    expect(ravi.batting.entries).toHaveLength(2)
    expect(ravi.batting.best).toMatchObject({ runs: 6, balls: 2, notOut: true })
    expect(ravi.teams).toEqual(['Alpha'])
    expect(summary.bestBatsman.name).toBe('Ravi')
  })

  it('ranks by runs, then strike rate, then fewer dismissals', () => {
    const p = (name, runs, balls, dismissals) => ({ name, batting: { runs, balls, dismissals } })
    const ranked = rankBatting([
      p('Slow', 20, 20, 0),
      p('Fast', 20, 10, 1),
      p('Top', 30, 40, 2),
      p('FastOut', 20, 10, 2),
    ])
    expect(ranked.map(x => x.name)).toEqual(['Top', 'Fast', 'FastOut', 'Slow'])
  })

  it('explains the top batsman against the runner-up', () => {
    const p = (name, runs, balls, dismissals = 0) => ({ name, batting: { runs, balls, dismissals } })
    expect(battingReason([p('A', 30, 20), p('B', 25, 10)])).toBe('Most runs: 30, 5 more than B (25).')
    expect(battingReason([p('A', 20, 10), p('B', 20, 20)])).toBe('Level with B on 20 runs; higher strike rate (200.0 vs 100.0).')
    expect(battingReason([p('A', 20, 10, 0), p('B', 20, 10, 1)])).toBe('Level with B on 20 runs and strike rate 200.0; dismissed fewer times (0 vs 1).')
    expect(battingReason([p('A', 5, 3)])).toBe('Only batsman with runs: 5.')
    expect(battingReason([])).toBe('')
  })

  it('labels unnamed players with their team so they never merge across teams', () => {
    const m = makeMatch({ teamAPlayers: [], teamBPlayers: [] })
    m.teamA.bowlingOrder = []
    m.teamB.bowlingOrder = []
    const summary = buildSummary([{ match: m, balls: { 1: [ball(0, 'Bowl 1', 4)], 2: [ball(0, 'Bowl 1', 1)] } }])
    expect(summary.batting.map(p => p.name).sort()).toEqual(['Bat 1 (Alpha)', 'Bat 1 (Beta)'])
    expect(summary.bowling.map(p => p.name).sort()).toEqual(['Bowl 1 (Alpha)', 'Bowl 1 (Beta)'])
  })

  it('maps innings to teams using the toss', () => {
    const m = makeMatch({ toss: { battingFirst: 'B' } })
    const summary = buildSummary([{ match: m, balls: { 1: [ball(0, 'A1', 4)], 2: [ball(0, 'B1', 1)] } }])
    expect(byName(summary.batting, 'B1').batting.runs).toBe(4) // team B batted first
    expect(byName(summary.batting, 'A1').batting.runs).toBe(1)
    expect(byName(summary.bowling, 'A1').teams).toEqual(['Alpha'])
  })
})

describe('buildSummary — bowling', () => {
  it('aggregates wickets, balls and runs, crediting only bowler dismissals', () => {
    const m = makeMatch()
    const summary = buildSummary([{
      match: m,
      balls: {
        1: [out(0, 'B1'), ball(2, 'B1', 4), out(2, 'B2', 'run out'), ball(1, 'B2', 1)],
        2: [],
      },
    }])
    const b1 = byName(summary.bowling, 'B1')
    const b2 = byName(summary.bowling, 'B2')
    expect(b1.bowling).toMatchObject({ innings: 1, balls: 2, runs: 4, wickets: 1 })
    expect(b2.bowling).toMatchObject({ balls: 2, runs: 1, wickets: 0 })
    expect(summary.bestBowler.name).toBe('B1')
  })

  it('ranks by wickets, then economy, then fewer runs', () => {
    const p = (name, wickets, runs, balls) => ({ name, bowling: { wickets, runs, balls } })
    const ranked = rankBowling([p('Tight', 2, 6, 12), p('Loose', 2, 18, 12), p('Lead', 3, 30, 12), p('Short', 2, 3, 6)])
    expect(ranked.map(x => x.name)).toEqual(['Lead', 'Short', 'Tight', 'Loose'])
  })

  it('explains the top bowler against the runner-up', () => {
    const p = (name, wickets, runs, balls) => ({ name, bowling: { wickets, runs, balls } })
    expect(bowlingReason([p('A', 3, 10, 12), p('B', 1, 5, 12)])).toBe('Most wickets: 3, 2 more than B (1).')
    expect(bowlingReason([p('A', 2, 6, 12), p('B', 2, 12, 12)])).toBe('Level with B on 2 wickets; better economy (3.00 vs 6.00).')
    expect(bowlingReason([p('A', 2, 6, 12), p('B', 2, 6, 12)])).toBe('Level with B on 2 wickets and economy 3.00; conceded fewer runs (6 vs 6).')
    expect(bowlingReason([p('A', 1, 6, 12)])).toBe('Only bowler with wickets: 1.')
    expect(bowlingReason([])).toBe('')
  })

  it('has no best bowler when nobody took a wicket', () => {
    const summary = buildSummary([{ match: makeMatch(), balls: { 1: [ball(0, 'B1', 1)], 2: [] } }])
    expect(summary.bestBowler).toBeNull()
    expect(summary.bowling).toHaveLength(1)
  })
})

describe('buildSummary — impact (worked example)', () => {
  // Alpha 5/1 (4 balls) — Beta 6/0 (1 ball), Beta win.  Par = 11 runs / 5 balls = 2.2.
  const match = makeMatch()
  const entries = [{
    match,
    balls: {
      1: [ball(0, 'B1', 4), ball(0, 'B1', 1), ball(1, 'B1', 0), out(1, 'B1')],
      2: [ball(0, 'A1', 6)],
    },
  }]
  const summary = buildSummary(entries)

  it('computes par from every innings', () => {
    expect(summary.par).toBeCloseTo(2.2)
  })

  it('itemises every source of points for the impact player', () => {
    const b1 = summary.impactPlayer
    expect(b1.name).toBe('B1')
    const pts = Object.fromEntries(b1.impact.items.map(i => [i.id, i.points]))
    expect(pts).toEqual({
      runs: 6,               // 6 runs
      battingPar: 3.8,       // 6 − 1 ball × 2.2
      wickets: 20,           // 1 wicket
      bowlingPar: 3.8,       // 4 balls × 2.2 − 5 conceded
      finisher: 10,          // not out in a won chase
      winningRuns: 5,        // hit the winning six
      winBonus: 9.7,         // 20% of 48.6
    })
    expect(b1.impact.total).toBe(58.3)
    // Items are ordered by size so the biggest contribution reads first.
    expect(b1.impact.items[0].id).toBe('wickets')
    expect(b1.impact.items.find(i => i.id === 'finisher').details[0]).toBe('6* (1) to win vs Alpha')
  })

  it('gives no win bonus to the losing side and can go negative vs par', () => {
    const a1 = byName(summary.impact, 'A1')
    const pts = Object.fromEntries(a1.impact.items.map(i => [i.id, i.points]))
    expect(pts).toEqual({ runs: 5, battingPar: 0.6, bowlingPar: -3.8 })
    expect(a1.impact.total).toBe(1.8)
  })

  it('summarises why the impact player was chosen', () => {
    expect(impactReason(summary.impact)).toMatch(/^58\.3 impact points, \d+(\.\d)? ahead of .+\. Biggest contributions: wickets and finished the chase\.$/)
    expect(impactReason([])).toBe('')
    expect(impactReason([summary.impact[0]])).toBe('58.3 impact points. Biggest contributions: wickets and finished the chase.')
  })

  it('counts completed and in-progress matches', () => {
    expect(summary.matchCount).toBe(1)
    expect(summary.completed).toBe(1)
    expect(summary.inProgress).toBe(0)
  })
})

describe('buildSummary — impact situations', () => {
  it('awards a key wicket for dismissing the top scorer (10+ runs)', () => {
    const m = makeMatch({ status: 'live' })
    const summary = buildSummary([{
      match: m,
      balls: { 1: [ball(0, 'B1', 6), ball(0, 'B1', 6), out(0, 'B2', 'caught')], 2: [] },
    }])
    const b2 = byName(summary.bowling, 'B2')
    const key = b2.impact.items.find(i => i.id === 'keyWickets')
    expect(key.points).toBe(IMPACT_WEIGHTS.perKeyWicket)
    expect(key.details[0]).toBe('Dismissed A1 (12, top scorer for Alpha)')
    // A run out is not a bowler's key wicket.
    const s2 = buildSummary([{ match: m, balls: { 1: [ball(0, 'B1', 6), ball(0, 'B1', 6), out(0, 'B2', 'run out')], 2: [] } }])
    expect(byName(s2.bowling, 'B2').impact.items.find(i => i.id === 'keyWickets')).toBeUndefined()
  })

  it('awards pressure runs once the team is 2+ wickets down', () => {
    const m = makeMatch({ status: 'live', playersPerSide: 6, teamAPlayers: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'] })
    const summary = buildSummary([{
      match: m,
      balls: { 1: [out(0, 'B1'), out(2, 'B1'), ball(3, 'B1', 4), ball(3, 'B1', 2)], 2: [] },
    }])
    const a4 = byName(summary.batting, 'A4')
    const pressure = a4.impact.items.find(i => i.id === 'pressure')
    expect(pressure.points).toBe(6 * IMPACT_WEIGHTS.perPressureRun)
    expect(pressure.details[0]).toBe('6 runs with 2+ wickets down vs Beta')
  })

  it('awards pressure runs in a chase when the required rate is above par', () => {
    // Alpha make 12 off 2 balls (par is high), Beta need 13 off 12 balls at first.
    const m = makeMatch({ status: 'live', totalOvers: 1 })
    const summary = buildSummary([{
      match: m,
      balls: {
        1: [ball(0, 'B1', 6), ball(0, 'B1', 6), ball(0, 'B1', 0), ball(0, 'B1', 0), ball(0, 'B1', 0), ball(0, 'B1', 0)],
        2: [ball(0, 'A1', 0), ball(0, 'A1', 0), ball(0, 'A1', 0), ball(0, 'A1', 0), ball(0, 'A1', 4)],
      },
    }])
    const b1 = byName(summary.batting, 'B1')
    const pressure = b1.impact.items.find(i => i.id === 'pressure')
    expect(pressure.details[0]).toBe('4 runs with required rate above par vs Alpha')
  })

  it('gives no win bonus or finisher points for a live match', () => {
    const m = makeMatch({ status: 'live' })
    const summary = buildSummary([{ match: m, balls: { 1: [ball(0, 'B1', 1)], 2: [ball(0, 'A1', 4)] } }])
    const b1 = byName(summary.batting, 'B1')
    expect(b1.impact.items.map(i => i.id)).not.toContain('winBonus')
    expect(b1.impact.items.map(i => i.id)).not.toContain('finisher')
    expect(summary.inProgress).toBe(1)
  })

  it('gives the win bonus only for points earned for the winning side', () => {
    // "Sam" plays for Alpha in match 1 (Alpha lose) and for Beta in match 2 (Beta win).
    const m1 = makeMatch({ teamAPlayers: ['Sam', 'A2', 'A3'] })
    const m2 = makeMatch({ teamBPlayers: ['Sam', 'B2', 'B3'] })
    const summary = buildSummary([
      { match: m1, balls: { 1: [ball(0, 'B1', 2)], 2: [ball(0, 'Sam', 4)] } }, // Beta (B1) win; Sam bowled for Alpha
      { match: m2, balls: { 1: [ball(0, 'Sam', 1)], 2: [ball(0, 'A1', 2)] } }, // Beta win; Sam batted for Beta
    ])
    const sam = byName(summary.batting, 'Sam')
    expect(sam.teams.sort()).toEqual(['Alpha', 'Beta'])
    const bonus = sam.impact.items.find(i => i.id === 'winBonus')
    expect(bonus.details).toHaveLength(1)
    expect(bonus.details[0]).toMatch(/in Alpha vs Beta$/)
  })

  it('handles an empty day', () => {
    const summary = buildSummary([])
    expect(summary).toMatchObject({ matchCount: 0, bestBatsman: null, bestBowler: null, impactPlayer: null, batting: [], bowling: [], impact: [] })
    expect(summary.par).toBe(1)
  })

  it('base figures match the scorecard (calculateScore) for the same innings', () => {
    const balls1 = [ball(0, 'B1', 4), ball(0, 'B1', 0, { isExtra: true, extraType: 'noBall', extraRuns: 1 }), ball(0, 'B1', 0, { isExtra: true, extraType: 'wide', extraRuns: 1 }), out(0, 'B1')]
    const score = calculateScore(balls1)
    const summary = buildSummary([{ match: makeMatch({ status: 'live' }), balls: { 1: balls1, 2: [] } }])
    expect(byName(summary.batting, 'A1').batting.balls).toBe(score.batsmen[0].balls)
    expect(byName(summary.bowling, 'B1').bowling.runs).toBe(score.bowlers.B1.runs)
  })
})

describe('grouping and share text', () => {
  it('matchesInGroup follows the match-list grouping', async () => {
    const { matchesInGroup, matchDay } = await import('./tournamentStats')
    const ms = [
      { id: 1, tournamentName: 'Cup', dayKey: '2026-01-01' },
      { id: 2, tournamentName: 'Cup', dayKey: '2026-01-02' },
      { id: 3, tournamentName: '', dayKey: '2026-01-01' },
      { id: 4, tournamentName: '', date: '2026-01-02T10:00:00' },
    ]
    expect(matchesInGroup(ms, { type: 'tournament', value: 'Cup' }).map(m => m.id)).toEqual([1, 2])
    expect(matchesInGroup(ms, { type: 'day', value: '2026-01-01' }).map(m => m.id)).toEqual([3])
    expect(matchDay(ms[3])).toBe('2026-01-02')
  })

  it('summaryShareText lists the awards and top five', async () => {
    const { summaryShareText, fmtSR, fmtEcon } = await import('./tournamentStats')
    const summary = buildSummary([{
      match: makeMatch(),
      balls: { 1: [ball(0, 'B1', 4), ball(0, 'B1', 1), ball(1, 'B1', 0), out(1, 'B1')], 2: [ball(0, 'A1', 6)] },
    }])
    const text = summaryShareText('Cup', summary)
    expect(text).toContain('*Cup — Summary*')
    expect(text).toContain('🏏 Best batsman: B1 — 6 runs (1 balls, SR 600.0)')
    expect(text).toContain('🎯 Best bowler: B1 — 1/5 (0.4 ov, econ 7.50)')
    expect(text).toContain('⭐ Impact player: B1 — 58.3 pts')
    expect(text).toContain('Top batsmen:\n1. B1 6 (1) SR 600.0\n2. A1 5 (2) SR 250.0')
    expect(fmtSR(1, 0)).toBe('-')
    expect(fmtEcon(1, 0)).toBe('-')
    expect(summaryShareText('Empty', buildSummary([]))).toBe('*Empty — Summary*\n0 matches\n\n\nTop batsmen:\n\nTop bowlers:')
  })
})
