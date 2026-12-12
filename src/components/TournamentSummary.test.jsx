import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within } from '@testing-library/react'
import TournamentSummary from './TournamentSummary'
import db, { createMatch, addBall, updateMatch } from '../db'

const onBack = vi.fn()

async function seedMatch({ teamA = 'Strikers', teamB = 'Titans', aPlayers, bPlayers, tournamentName = 'Cup', status = 'completed', inn1 = [], inn2 = [], date } = {}) {
  const id = await createMatch({
    teamA, teamB, totalOvers: 2, playersPerSide: 3,
    teamAPlayers: aPlayers ?? ['Ravi', 'Anil', 'Suresh'],
    teamBPlayers: bPlayers ?? ['Kiran', 'Manoj', 'Vijay'],
    tournamentName,
  })
  const add = (innings, list) => list.reduce((p, [bat, bowler, runs, extra = {}]) => p.then(() => addBall({
    matchId: id, innings, batsmanIndex: bat, bowlerIndex: 0, bowlerName: bowler, runs,
    isExtra: false, extraType: null, extraRuns: 0, isWicket: false, ...extra,
  })), Promise.resolve())
  await add(1, inn1)
  await add(2, inn2)
  await updateMatch(id, { status, currentInnings: inn2.length ? 2 : 1, ...(date ? { date } : {}) })
  return id
}

const W = { isWicket: true, dismissalType: 'bowled' }

// Strikers 15/1 (Ravi 11*, Anil 4; Kiran 1/15), Titans 16/1 (Vijay 12*, Kiran 4; Ravi 1/10) — Titans win.
async function seedCup() {
  await seedMatch({
    inn1: [[0, 'Kiran', 6], [0, 'Kiran', 4], [0, 'Kiran', 1], [1, 'Kiran', 4], [1, 'Kiran', 0, W]],
    inn2: [[0, 'Ravi', 4], [0, 'Ravi', 0, W], [2, 'Ravi', 6], [2, 'Anil', 6]],
  })
}

function renderSummary(group = { type: 'tournament', value: 'Cup', title: 'Cup' }) {
  return render(<TournamentSummary group={group} onBack={onBack} />)
}

beforeEach(async () => {
  await db.balls.clear()
  await db.matches.clear()
  onBack.mockClear()
})

describe('TournamentSummary - awards', () => {
  it('shows best batsman, bowler and impact player with the reason for each', async () => {
    await seedCup()
    renderSummary()
    await waitFor(() => screen.getByText('🏏 Best Batsman'))

    const bat = screen.getByText('🏏 Best Batsman').closest('.award-card')
    expect(within(bat).getByText('Vijay')).toBeInTheDocument()
    expect(within(bat).getByText('12 runs · 2 balls · SR 600.0')).toBeInTheDocument()
    expect(within(bat).getByText('Most runs: 12, 1 more than Ravi (11).')).toBeInTheDocument()

    const bowl = screen.getByText('🎯 Best Bowler').closest('.award-card')
    expect(within(bowl).getByText('Kiran')).toBeInTheDocument()
    expect(within(bowl).getByText('1 wkt · 15 runs · 0.5 ov · Econ 18.00')).toBeInTheDocument()
    expect(within(bowl).getByText('Level with Ravi on 1 wicket; better economy (18.00 vs 20.00).')).toBeInTheDocument()

    const impact = screen.getByText('⭐ Impact Player').closest('.award-card')
    expect(within(impact).getByText(/^[\d.]+ impact points$/)).toBeInTheDocument()
    expect(within(impact).getByLabelText('Impact breakdown')).toBeInTheDocument()
    expect(within(impact).getAllByRole('listitem').length).toBeGreaterThan(1)
  })

  it('shows the match count and in-progress note', async () => {
    await seedCup()
    await seedMatch({ status: 'live', inn1: [[0, 'Kiran', 1]] })
    renderSummary()
    await waitFor(() => expect(screen.getByText('2 matches · 1 completed · 1 in progress')).toBeInTheDocument())
  })

  it('shows an empty state when no balls are recorded', async () => {
    await seedMatch()
    renderSummary()
    await waitFor(() => expect(screen.getByText('No deliveries recorded yet.')).toBeInTheDocument())
    expect(screen.queryByText('🏏 Best Batsman')).toBeNull()
  })

  it('goes back', async () => {
    await seedCup()
    renderSummary()
    await waitFor(() => screen.getByText('🏏 Best Batsman'))
    fireEvent.click(screen.getByText('←'))
    expect(onBack).toHaveBeenCalled()
  })
})

describe('TournamentSummary - batting table', () => {
  it('ranks by runs then strike rate, sorts by a column, and expands match-by-match', async () => {
    await seedCup()
    renderSummary()
    await waitFor(() => screen.getByRole('tab', { name: 'Batting' }))

    const names = () => screen.getAllByRole('row').slice(1).filter(r => r.classList.contains('summary-row')).map(r => r.cells[1].textContent)
    // Anil and Kiran are level on runs, strike rate and dismissals → alphabetical.
    expect(names()).toEqual(['Vijay', 'Ravi', 'Anil', 'Kiran'])

    fireEvent.click(screen.getByTitle('Sort by fours'))
    expect(names()[0]).toBe('Ravi')
    // Tapping the active header returns to the ranking.
    fireEvent.click(screen.getByTitle('Sort by fours'))
    expect(names()[0]).toBe('Vijay')

    const raviRow = screen.getAllByRole('row').find(r => r.cells[1]?.textContent === 'Ravi')
    expect(raviRow.cells[8].textContent).toBe('11* (3)') // highest score
    fireEvent.click(raviRow)
    const detail = raviRow.nextElementSibling
    expect(detail.classList.contains('summary-detail')).toBe(true)
    // Ravi batted once (11*) and also bowled; the batting detail lists just his innings.
    expect(within(detail).getAllByRole('listitem')).toHaveLength(1)
    expect(within(detail).getByRole('listitem').textContent).toBe('Strikers vs Titans: 11* (3) not out')
  })
})

describe('TournamentSummary - bowling and impact tables', () => {
  it('shows bowling figures and expands a bowler', async () => {
    await seedCup()
    renderSummary()
    await waitFor(() => screen.getByRole('tab', { name: 'Bowling' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Bowling' }))

    const rows = screen.getAllByRole('row').filter(r => r.classList.contains('summary-row'))
    // Kiran and Ravi both took 1 wicket; Kiran's economy (18.00) beats Ravi's (20.00).
    expect(rows.map(r => r.cells[1].textContent)).toEqual(['Kiran', 'Ravi', 'Anil'])
    expect(rows[0].cells[2].textContent).toBe('0.5') // Kiran bowled 5 balls

    fireEvent.click(screen.getByTitle('Sort by economy'))
    expect(screen.getByTitle('Sort by economy').closest('th').getAttribute('aria-sort')).toBe('descending')
    fireEvent.click(rows[0])
    expect(screen.getByText(/Strikers vs Titans:/)).toBeInTheDocument()
  })

  it('shows impact columns, the per-player breakdown and the formula', async () => {
    await seedCup()
    renderSummary()
    await waitFor(() => screen.getByRole('tab', { name: 'Impact' }))
    fireEvent.click(screen.getByRole('tab', { name: 'Impact' }))

    const rows = screen.getAllByRole('row').filter(r => r.classList.contains('summary-row'))
    expect(rows.length).toBe(4) // only players who batted or bowled
    fireEvent.click(rows[0])
    const detail = rows[0].nextElementSibling
    expect(detail.classList.contains('summary-detail')).toBe(true)
    expect(within(detail).getAllByRole('listitem').length).toBeGreaterThan(0)

    fireEvent.click(screen.getByRole('button', { name: 'How is impact calculated?' }))
    expect(screen.getByText(/runs per ball/)).toBeInTheDocument()
    expect(screen.getByText(/fielding isn't counted/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Hide' }))
    expect(screen.queryByText(/runs per ball/)).toBeNull()
  })
})

describe('TournamentSummary - day filter and grouping', () => {
  it('filters a multi-day tournament by day', async () => {
    await seedCup()
    await seedMatch({ inn1: [[0, 'Kiran', 2]], date: '2026-01-05T10:00:00.000Z' })
    renderSummary()
    await waitFor(() => screen.getByRole('group', { name: 'Filter by day' }))
    expect(screen.getByText('2 matches')).toBeInTheDocument()

    const chips = within(screen.getByRole('group', { name: 'Filter by day' })).getAllByRole('button')
    expect(chips[0].textContent).toBe('All days')
    fireEvent.click(chips[1]) // the earliest day
    expect(screen.getByText('1 match')).toBeInTheDocument()
  })

  it('a match-day group only includes non-tournament matches of that day', async () => {
    await seedCup()
    await seedMatch({ tournamentName: '', inn1: [[0, 'Kiran', 3]] })
    const today = (await db.matches.toArray())[0].dayKey
    renderSummary({ type: 'day', value: today, title: 'Today' })
    await waitFor(() => expect(screen.getByText('1 match')).toBeInTheDocument())
    expect(screen.queryByRole('group', { name: 'Filter by day' })).toBeNull()
  })
})

describe('TournamentSummary - share', () => {
  afterEach(() => {
    delete navigator.share
  })

  it('shares a text summary', async () => {
    await seedCup()
    navigator.share = vi.fn().mockResolvedValue()
    renderSummary()
    await waitFor(() => screen.getByText('Share Summary'))
    fireEvent.click(screen.getByText('Share Summary'))
    expect(navigator.share).toHaveBeenCalledWith(expect.objectContaining({ title: 'Cup — Summary' }))
    expect(navigator.share.mock.calls[0][0].text).toMatch(/Best batsman: Vijay/)
  })

  it('falls back to the clipboard', async () => {
    await seedCup()
    const writeText = vi.fn().mockResolvedValue()
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    vi.spyOn(window, 'alert').mockImplementation(() => {})
    renderSummary()
    await waitFor(() => screen.getByText('Share Summary'))
    fireEvent.click(screen.getByText('Share Summary'))
    expect(writeText).toHaveBeenCalledWith(expect.stringMatching(/Top batsmen:/))
    await waitFor(() => expect(window.alert).toHaveBeenCalledWith('Summary copied to clipboard!'))
  })
})
