import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { render, screen, waitFor, fireEvent, within } from '@testing-library/react'
import MatchList from './MatchList'
import db from '../db'

// Match the component's formatGroupDate output regardless of the runner's locale
// (e.g. en-IN renders "Sat, 20 Jun, 2026" vs en-US "Sat, Jun 20, 2026").
const jun20Label = new Date(2026, 5, 20).toLocaleDateString(undefined, {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

const onResume = vi.fn()
const onView = vi.fn()
const onRematch = vi.fn()
const onExportMatch = vi.fn()
const onExportDay = vi.fn()
const onExportTournament = vi.fn()
const onImportFile = vi.fn()
const onDeleteMatch = vi.fn()
const onDeleteDay = vi.fn()
const onDeleteTournament = vi.fn()

beforeEach(async () => {
  await db.balls.clear()
  await db.matches.clear()
  onResume.mockClear()
  onView.mockClear()
  onRematch.mockClear()
  onExportMatch.mockClear()
  onExportDay.mockClear()
  onExportTournament.mockClear()
  onImportFile.mockClear()
  onDeleteMatch.mockClear()
  onDeleteDay.mockClear()
  onDeleteTournament.mockClear()
  vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('MatchList - rematch button', () => {
  it('shows Rematch button for matches created today', async () => {
    await db.matches.add({
      date: new Date().toISOString(),
      status: 'completed',
      teamA: { name: 'A', players: [] },
      teamB: { name: 'B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'A won',
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} />)

    await waitFor(() => {
      expect(screen.getByText('Rematch')).toBeInTheDocument()
    })
  })

  it('does NOT show Rematch button for matches from other days', async () => {
    await db.matches.add({
      date: new Date('2024-01-01').toISOString(),
      status: 'completed',
      teamA: { name: 'Old A', players: [] },
      teamB: { name: 'Old B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'Old A won',
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} />)

    await waitFor(() => {
      expect(screen.getByText('Old A vs Old B')).toBeInTheDocument()
    })
    expect(screen.queryByText('Rematch')).not.toBeInTheDocument()
  })

  it('shows Resume button only for live matches', async () => {
    await db.matches.add({
      date: new Date().toISOString(),
      status: 'live',
      teamA: { name: 'Live A', players: [] },
      teamB: { name: 'Live B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: null,
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} />)

    await waitFor(() => {
      expect(screen.getByText('Resume')).toBeInTheDocument()
    })
  })
})

describe('MatchList - sync export buttons', () => {
  it('shows match, day, and tournament export actions in grouped sections', async () => {
    const tournamentId = await db.matches.add({
      date: new Date().toISOString(),
      dayKey: '2026-06-21',
      status: 'live',
      teamA: { name: 'Sync A', players: [] },
      teamB: { name: 'Sync B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: null,
      tournamentName: 'Summer Cup',
    })
    await db.matches.add({
      date: '2026-06-20T10:00:00.000Z',
      dayKey: '2026-06-20',
      status: 'completed',
      teamA: { name: 'Day A', players: [] },
      teamB: { name: 'Day B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'Day A won',
      tournamentName: '',
    })

    render(
      <MatchList
        onResume={onResume}
        onView={onView}
        onRematch={onRematch}
        onExportMatch={onExportMatch}
        onExportDay={onExportDay}
        onExportTournament={onExportTournament}
        onImportFile={onImportFile}
      />
    )

    await waitFor(() => screen.getByText('Sync A vs Sync B'))
    const tournamentGroup = screen.getByText('Summer Cup').closest('.match-group')
    const dayGroup = screen.getByText(jun20Label).closest('.match-group')
    fireEvent.click(within(tournamentGroup).getAllByText('Export')[0])
    fireEvent.click(within(dayGroup).getByText('Export'))
    fireEvent.click(within(tournamentGroup).getAllByText('Export')[1])

    expect(onExportDay).toHaveBeenCalledWith('2026-06-20')
    expect(onExportTournament).toHaveBeenCalledWith('Summer Cup')
    expect(onExportMatch).toHaveBeenCalledWith(tournamentId)
  })

  it('collapses older groups by default and expands when tapped', async () => {
    await db.matches.add({
      date: new Date().toISOString(),
      dayKey: '2026-06-21',
      status: 'live',
      teamA: { name: 'Today A', players: [] },
      teamB: { name: 'Today B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: null,
    })
    await db.matches.add({
      date: '2026-06-20T10:00:00.000Z',
      dayKey: '2026-06-20',
      status: 'completed',
      teamA: { name: 'Old A', players: [] },
      teamB: { name: 'Old B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'Old A won',
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} />)

    await waitFor(() => screen.getByText('Today A vs Today B'))
    expect(screen.queryByText('Old A vs Old B')).not.toBeInTheDocument()
    fireEvent.click(screen.getByText(jun20Label))
    expect(screen.getByText('Old A vs Old B')).toBeInTheDocument()
  })

  it('deletes a single match after confirmation', async () => {
    const id = await db.matches.add({
      date: new Date().toISOString(),
      status: 'completed',
      teamA: { name: 'Delete A', players: [] },
      teamB: { name: 'Delete B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'Delete A won',
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} onDeleteMatch={onDeleteMatch} />)

    await waitFor(() => screen.getByText('Delete A vs Delete B'))
    const group = screen.getByText('Delete A vs Delete B').closest('.match-group')
    fireEvent.click(within(group).getAllByText('Delete')[1])

    expect(onDeleteMatch).toHaveBeenCalledWith(id)
  })

  it('deletes a day group after confirmation', async () => {
    await db.matches.add({
      date: '2026-06-20T10:00:00.000Z',
      dayKey: '2026-06-20',
      status: 'completed',
      teamA: { name: 'Day Delete A', players: [] },
      teamB: { name: 'Day Delete B', players: [] },
      totalOvers: 6,
      playersPerSide: 6,
      currentInnings: 1,
      result: 'Done',
    })

    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} onDeleteDay={onDeleteDay} />)

    await waitFor(() => screen.getByText('Day Delete A vs Day Delete B'))
    const group = screen.getByText(jun20Label).closest('.match-group')
    fireEvent.click(within(group).getAllByText('Delete')[0])

    expect(onDeleteDay).toHaveBeenCalledWith('2026-06-20')
  })
})

describe('MatchList - summary', () => {
  it('opens the summary for a tournament group', async () => {
    const onSummary = vi.fn()
    await db.matches.add({
      date: '2026-06-20T10:00:00.000Z', dayKey: '2026-06-20', status: 'completed', tournamentName: 'Summer Cup',
      teamA: { name: 'A', players: [] }, teamB: { name: 'B', players: [] }, totalOvers: 2, playersPerSide: 3,
    })
    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} onImportFile={onImportFile} onSummary={onSummary} />)
    await waitFor(() => screen.getByText('Summer Cup'))
    fireEvent.click(screen.getByRole('button', { name: /Summary/ }))
    expect(onSummary).toHaveBeenCalledWith({ type: 'tournament', value: 'Summer Cup', title: 'Summer Cup' })
  })

  it('opens the summary for a match-day group', async () => {
    const onSummary = vi.fn()
    await db.matches.add({
      date: '2026-06-20T10:00:00.000Z', dayKey: '2026-06-20', status: 'completed', tournamentName: '',
      teamA: { name: 'A', players: [] }, teamB: { name: 'B', players: [] }, totalOvers: 2, playersPerSide: 3,
    })
    render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} onImportFile={onImportFile} onSummary={onSummary} />)
    await waitFor(() => screen.getByText(jun20Label))
    fireEvent.click(screen.getByRole('button', { name: /Summary/ }))
    expect(onSummary).toHaveBeenCalledWith({ type: 'day', value: '2026-06-20', title: jun20Label })
  })
})

describe('MatchList - match identifier', () => {
  const base = { status: 'completed', totalOvers: 2, playersPerSide: 3 }
  const teams = (a, b) => ({ teamA: { name: a, players: [] }, teamB: { name: b, players: [] } })
  const startLabel = iso => {
    const d = new Date(iso)
    return `${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })} · ${d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`
  }
  const cardFor = teamsText => screen.getByText(teamsText).closest('.match-item')
  const renderList = () => render(<MatchList onResume={onResume} onView={onView} onRematch={onRematch} onImportFile={onImportFile} />)

  it('numbers tournament matches by start time across days, Match 1 being the earliest', async () => {
    // Added out of order, spanning two days.
    await db.matches.add({ ...base, ...teams('Third A', 'Third B'), tournamentName: 'Cup', date: '2026-06-21T09:30:00.000Z', dayKey: '2026-06-21' })
    await db.matches.add({ ...base, ...teams('First A', 'First B'), tournamentName: 'Cup', date: '2026-06-20T08:00:00.000Z', dayKey: '2026-06-20' })
    await db.matches.add({ ...base, ...teams('Second A', 'Second B'), tournamentName: 'Cup', date: '2026-06-20T11:15:00.000Z', dayKey: '2026-06-20' })
    renderList()
    await waitFor(() => screen.getByText('First A vs First B'))

    expect(within(cardFor('First A vs First B')).getByText('Match 1')).toBeInTheDocument()
    expect(within(cardFor('Second A vs Second B')).getByText('Match 2')).toBeInTheDocument()
    expect(within(cardFor('Third A vs Third B')).getByText('Match 3')).toBeInTheDocument()
  })

  it('shows the start date and time on each match', async () => {
    const iso = '2026-06-20T11:15:00.000Z'
    await db.matches.add({ ...base, ...teams('Timed A', 'Timed B'), tournamentName: 'Cup', date: iso, dayKey: '2026-06-20' })
    renderList()
    await waitFor(() => screen.getByText('Timed A vs Timed B'))
    expect(within(cardFor('Timed A vs Timed B')).getByText(startLabel(iso))).toBeInTheDocument()
  })

  it('numbers each group separately', async () => {
    await db.matches.add({ ...base, ...teams('Cup A', 'Cup B'), tournamentName: 'Cup', date: '2026-06-20T08:00:00.000Z', dayKey: '2026-06-20' })
    await db.matches.add({ ...base, ...teams('Cup C', 'Cup D'), tournamentName: 'Cup', date: '2026-06-20T09:00:00.000Z', dayKey: '2026-06-20' })
    await db.matches.add({ ...base, ...teams('Day A', 'Day B'), tournamentName: '', date: '2026-06-20T10:00:00.000Z', dayKey: '2026-06-20' })
    renderList()
    // Expand both groups.
    await waitFor(() => screen.getByText('Cup'))
    for (const title of ['Cup', jun20Label]) {
      const group = screen.getByText(title).closest('.match-group')
      if (!group.querySelector('.match-item')) fireEvent.click(within(group).getByText(title))
    }
    await waitFor(() => screen.getByText('Day A vs Day B'))
    expect(within(cardFor('Cup C vs Cup D')).getByText('Match 2')).toBeInTheDocument()
    // The match-day group starts its own count.
    expect(within(cardFor('Day A vs Day B')).getByText('Match 1')).toBeInTheDocument()
  })

  it('orders matches with the same start time by when they were added', async () => {
    const iso = '2026-06-20T08:00:00.000Z'
    await db.matches.add({ ...base, ...teams('Early A', 'Early B'), tournamentName: 'Cup', date: iso, dayKey: '2026-06-20' })
    await db.matches.add({ ...base, ...teams('Late A', 'Late B'), tournamentName: 'Cup', date: iso, dayKey: '2026-06-20' })
    renderList()
    await waitFor(() => screen.getByText('Early A vs Early B'))
    expect(within(cardFor('Early A vs Early B')).getByText('Match 1')).toBeInTheDocument()
    expect(within(cardFor('Late A vs Late B')).getByText('Match 2')).toBeInTheDocument()
  })
})
