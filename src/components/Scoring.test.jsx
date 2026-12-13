import { describe, it, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, waitFor, within, act } from '@testing-library/react'
import Scoring from './Scoring'
import db, { createMatch, addBall, getBalls } from '../db'

const onBack = vi.fn()
const onViewScorecard = vi.fn()
const onShareSync = vi.fn()

async function createTestMatch(overrides = {}) {
  return createMatch({
    teamA: 'Team A',
    teamB: 'Team B',
    totalOvers: 6,
    playersPerSide: 6,
    teamAPlayers: ['Alice', 'Bob', 'Charlie', 'Dave', 'Eve', 'Frank'],
    teamBPlayers: ['George', 'Helen', 'Iris', 'Jack', 'Kate', 'Leo'],
    ...overrides,
  })
}

beforeEach(async () => {
  await db.balls.clear()
  await db.matches.clear()
  onBack.mockClear()
  onViewScorecard.mockClear()
  onShareSync.mockClear()
})

function renderScoring(matchId) {
  return render(
    <Scoring matchId={matchId} onBack={onBack} onViewScorecard={onViewScorecard} onShareSync={onShareSync} />
  )
}

// ─── Basic rendering ────────────────────────────────────────────

describe('Scoring - basic rendering', () => {
  it('shows loading then scoring screen', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('W')).toBeInTheDocument()
      expect(screen.getByText('EX')).toBeInTheDocument()
    })
  })

  it('shows score buttons 0-4, 6, W, EX', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('0')).toBeInTheDocument()
      expect(screen.getByText('1')).toBeInTheDocument()
      expect(screen.getByText('2')).toBeInTheDocument()
      expect(screen.getByText('3')).toBeInTheDocument()
      expect(screen.getByText('4')).toBeInTheDocument()
      expect(screen.getByText('6')).toBeInTheDocument()
    })
  })

  it('shows batsmen and bowler names', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => {
      // Scoreboard: striker marked with *, non-striker and bowler shown by name.
      // (The opening-batsmen sheet also lists the players, so match the scoreboard text.)
      expect(screen.getByText('*Alice')).toBeInTheDocument()
      expect(screen.getAllByText(/Bob/).length).toBeGreaterThan(0)
      expect(screen.getByText(/George/)).toBeInTheDocument()
    })
  })

  it('calls onShareSync from the match options menu', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByLabelText('Menu'))

    fireEvent.click(screen.getByLabelText('Menu'))
    await waitFor(() => screen.getByText('Share Match Sync File'))
    fireEvent.click(screen.getByText('Share Match Sync File'))

    expect(onShareSync).toHaveBeenCalled()
  })

  it('opens ball by ball score from the match options menu', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, over: 0, ballInOver: 0,
      runs: 4, isExtra: false, extraType: null, extraRuns: 0,
      isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
    })
    renderScoring(id)
    await waitFor(() => screen.getByLabelText('Menu'))

    fireEvent.click(screen.getByLabelText('Menu'))
    await waitFor(() => screen.getByText('Ball by Ball'))
    fireEvent.click(screen.getByText('Ball by Ball'))

    expect(screen.getByText('Team A innings')).toBeInTheDocument()
    expect(screen.getByText('0.1')).toBeInTheDocument()
    expect(screen.getByText('4/0')).toBeInTheDocument()
  })
})

// ─── Wicket with runs ───────────────────────────────────────────

describe('Scoring - wicket with runs', () => {
  it('wicket sheet shows dismissal types first', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => {
      expect(screen.getByText('Wicket')).toBeInTheDocument()
      expect(screen.getByText('Bowled')).toBeInTheDocument()
      expect(screen.getByText('Run Out')).toBeInTheDocument()
      expect(screen.getByText('Caught')).toBeInTheDocument()
    })
  })

  it('after selecting dismissal type, shows runs picker with 0,1,2,3,4,6,+', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Run Out'))
    fireEvent.click(screen.getByText('Run Out'))

    await waitFor(() => {
      expect(screen.getByText(/Run Out.*Runs scored/i)).toBeInTheDocument()
      expect(screen.getByText('Confirm')).toBeInTheDocument()
    })

    // Check runs picker has expected values
    const runsContainer = screen.getByText('Confirm').closest('.bottom-sheet')
    const buttons = within(runsContainer).getAllByRole('button')
    const labels = buttons.map(b => b.textContent)
    expect(labels).toContain('0')
    expect(labels).toContain('1')
    expect(labels).toContain('2')
    expect(labels).toContain('3')
    expect(labels).toContain('4')
    expect(labels).toContain('6')
    expect(labels).toContain('+')
  })

  it('records wicket with runs when confirmed', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Run Out'))
    fireEvent.click(screen.getByText('Run Out'))

    await waitFor(() => screen.getByText('Confirm'))

    // Select 2 runs
    const runsContainer = screen.getByText('Confirm').closest('.bottom-sheet')
    const twoBtn = within(runsContainer).getAllByRole('button').find(b => b.textContent === '2')
    fireEvent.click(twoBtn)
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].isWicket).toBe(true)
      expect(balls[0].runs).toBe(2)
      expect(balls[0].dismissalType).toBe('run out')
    })
  })

  it('run out lets the scorer pick which batsman is out and records outBatsmanIndex', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Run Out'))
    fireEvent.click(screen.getByText('Run Out'))
    await waitFor(() => screen.getByText('Confirm'))

    // The "Who is out?" selector offers the striker (Alice) and non-striker (Bob).
    await waitFor(() => expect(screen.getByText('Who is out?')).toBeInTheDocument())
    expect(screen.getByText('Alice (striker)')).toBeInTheDocument()
    // Pick the non-striker (Bob) as the run-out victim (scope to the wicket sheet —
    // "Bob" also appears in the batsman display).
    const sheet = screen.getByText('Confirm').closest('.bottom-sheet')
    fireEvent.click(within(sheet).getByText('Bob'))
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].dismissalType).toBe('run out')
      expect(balls[0].outBatsmanIndex).toBe(1) // Bob, the non-striker
      expect(balls[0].batsmanIndex).toBe(0) // Alice still faced the delivery
    })
  })

  it('prompts to change bowler when a wicket falls on the last ball of an over', async () => {
    const id = await createTestMatch({ totalOvers: 6 })
    // 5 legal dot balls, so the wicket becomes the 6th (last) ball of the over.
    for (let i = 0; i < 5; i++) {
      await addBall({
        matchId: id, innings: 1, over: 0, ballInOver: i, runs: 0,
        isExtra: false, extraType: null, extraRuns: 0,
        isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
      })
    }
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    // The over-end bowler-change reminder must appear even though a wicket fell.
    await waitFor(() => expect(screen.getByText(/Over done/)).toBeInTheDocument())
  })

  it('persists the chosen incoming batsman on the wicket ball for a clean resume', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    // Pick a non-default incoming batsman (Frank, index 5) from the "Who's next?" sheet.
    await waitFor(() => screen.getByText("Who's batting next?"))
    fireEvent.click(screen.getByText('Frank'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0].newBatsmanIndex).toBe(5)
    })
  })

  it('wicket defaults to 0 runs', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    fireEvent.click(screen.getByText('W'))
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].runs).toBe(0)
      expect(balls[0].isWicket).toBe(true)
      expect(balls[0].dismissalType).toBe('bowled')
    })
  })
})

// ─── Extras with 6+ runs ───────────────────────────────────────

describe('Scoring - extras', () => {
  it('extras sheet shows type picker then runs picker with 1,2,3,4,6,+', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('EX'))

    fireEvent.click(screen.getByText('EX'))
    await waitFor(() => screen.getByText('Wide'))
    fireEvent.click(screen.getByText('Wide'))

    await waitFor(() => {
      expect(screen.getByText('Confirm')).toBeInTheDocument()
    })

    const container = screen.getByText('Confirm').closest('.bottom-sheet')
    const buttons = within(container).getAllByRole('button')
    const labels = buttons.map(b => b.textContent)
    expect(labels).toContain('1')
    expect(labels).toContain('2')
    expect(labels).toContain('3')
    expect(labels).toContain('4')
    expect(labels).toContain('6')
    expect(labels).toContain('+')
    // No 5 button
    expect(labels).not.toContain('5')
  })

  it('+ button shows custom input for no-ball batsman runs', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('EX'))

    fireEvent.click(screen.getByText('EX'))
    await waitFor(() => screen.getByText('No Ball'))
    fireEvent.click(screen.getByText('No Ball'))
    await waitFor(() => screen.getByText('+'))

    fireEvent.click(screen.getByText('+'))
    await waitFor(() => {
      const input = screen.getByDisplayValue('3')
      expect(input).toBeInTheDocument()
      expect(input.type).toBe('number')
    })
  })

  it('+ button shows custom input for wide extras', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('EX'))

    fireEvent.click(screen.getByText('EX'))
    await waitFor(() => screen.getByText('Wide'))
    fireEvent.click(screen.getByText('Wide'))
    await waitFor(() => screen.getByText('+'))

    fireEvent.click(screen.getByText('+'))
    await waitFor(() => {
      const input = screen.getByDisplayValue('7')
      expect(input).toBeInTheDocument()
      expect(input.type).toBe('number')
    })
  })
})

// ─── Edit ball ──────────────────────────────────────────────────

describe('Scoring - edit ball', () => {
  it('tapping a ball dot opens edit sheet', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, over: 0, ballInOver: 0,
      runs: 1, isExtra: false, extraType: null, extraRuns: 0,
      isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
    })
    renderScoring(id)

    await waitFor(() => {
      expect(document.querySelectorAll('.ball-dot').length).toBeGreaterThan(0)
    })
    fireEvent.click(document.querySelector('.ball-dot'))

    await waitFor(() => {
      expect(screen.getByText('Edit Delivery')).toBeInTheDocument()
    })
  })

  it('edit ball runs has [0,1,2,3,4,6,+] buttons', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, over: 0, ballInOver: 0,
      runs: 1, isExtra: false, extraType: null, extraRuns: 0,
      isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
    })
    renderScoring(id)

    // Wait for ball dot to appear then click it
    await waitFor(() => {
      expect(document.querySelectorAll('.ball-dot').length).toBeGreaterThan(0)
    })
    fireEvent.click(document.querySelector('.ball-dot'))

    await waitFor(() => screen.getByText('Edit Delivery'))

    const sheet = screen.getByText('Edit Delivery').closest('.bottom-sheet')
    const runBtns = within(sheet).getAllByRole('button')
    const labels = runBtns.map(b => b.textContent)
    expect(labels).toContain('0')
    expect(labels).toContain('1')
    expect(labels).toContain('2')
    expect(labels).toContain('3')
    expect(labels).toContain('4')
    expect(labels).toContain('6')
    expect(labels).toContain('+')
  })

  it('edit ball allows setting runs + wicket independently', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, over: 0, ballInOver: 0,
      runs: 0, isExtra: false, extraType: null, extraRuns: 0,
      isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
    })
    renderScoring(id)

    await waitFor(() => {
      expect(document.querySelectorAll('.ball-dot').length).toBeGreaterThan(0)
    })
    fireEvent.click(document.querySelector('.ball-dot'))

    await waitFor(() => screen.getByText('Edit Delivery'))

    const sheet = screen.getByText('Edit Delivery').closest('.bottom-sheet')

    // Select 2 runs
    const runBtns = within(sheet).getAllByRole('button')
    const btn2 = runBtns.find(b => b.textContent === '2' && b.classList.contains('edit-run-btn'))
    fireEvent.click(btn2)

    // Toggle wicket on
    const wBtn = runBtns.find(b => b.textContent === 'W')
    fireEvent.click(wBtn)

    // Save
    fireEvent.click(screen.getByText('Save Changes'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0].runs).toBe(2)
      expect(balls[0].isWicket).toBe(true)
    })
  })

  it('edit ball extras has [1,2,3,4,6,+] buttons', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, over: 0, ballInOver: 0,
      runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1,
      isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
    })
    renderScoring(id)

    await waitFor(() => {
      expect(document.querySelectorAll('.ball-dot').length).toBeGreaterThan(0)
    })
    fireEvent.click(document.querySelector('.ball-dot'))

    await waitFor(() => screen.getByText('Edit Delivery'))
    await waitFor(() => screen.getByText('Extra runs'))

    const section = screen.getByText('Extra runs').closest('.edit-ball-section')
    const btns = within(section).getAllByRole('button')
    const labels = btns.map(b => b.textContent)
    expect(labels).toContain('1')
    expect(labels).toContain('4')
    expect(labels).toContain('6')
    expect(labels).toContain('+')
  })
})

// ─── Menu items ─────────────────────────────────────────────────

describe('Scoring - menu', () => {
  it('menu shows Change Team Sizes, Change Overs, Remove Player', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    // Open menu via the three-dot button
    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)

    await waitFor(() => {
      expect(screen.getByText('Change Team Sizes')).toBeInTheDocument()
      expect(screen.getByText('Change Overs')).toBeInTheDocument()
      expect(screen.getByText('Remove Player')).toBeInTheDocument()
      expect(screen.getByText('Edit Player Names')).toBeInTheDocument()
    })
  })
})

// ─── Change Overs ───────────────────────────────────────────────

describe('Scoring - change overs', () => {
  it('opens change overs sheet from menu', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Change Overs'))
    fireEvent.click(screen.getByText('Change Overs'))

    await waitFor(() => {
      expect(screen.getByText('Change Overs')).toBeInTheDocument()
      expect(screen.getByText('Total Overs')).toBeInTheDocument()
    })
  })
})

// ─── Change Team Sizes ──────────────────────────────────────────

describe('Scoring - change team sizes', () => {
  it('opens change team sizes sheet with both team inputs', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Change Team Sizes'))
    fireEvent.click(screen.getByText('Change Team Sizes'))

    await waitFor(() => {
      expect(screen.getByText('Team A players')).toBeInTheDocument()
      expect(screen.getByText('Team B players')).toBeInTheDocument()
    })
  })
})

// ─── Remove Player ──────────────────────────────────────────────

describe('Scoring - remove player', () => {
  it('opens remove player sheet with team toggle', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))

    await waitFor(() => {
      expect(screen.getByText('Team A')).toBeInTheDocument()
      expect(screen.getByText('Team B')).toBeInTheDocument()
      // Should show player names
      expect(screen.getByText('Alice')).toBeInTheDocument()
    })
  })

  it('shows Remove button for each player', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))

    await waitFor(() => {
      // 6 players on team A; the two openers at the crease can't be removed.
      const removeButtons = screen.getAllByText('Remove')
      expect(removeButtons.length).toBe(4)
      expect(screen.getAllByText('Has batted').length).toBe(2)
    })
  })
})

// ─── Edit Player Names ──────────────────────────────────────────

describe('Scoring - edit player names', () => {
  it('shows input slots for all players based on team size', async () => {
    const id = await createTestMatch({ playersPerSide: 4, teamAPlayers: ['A1'], teamBPlayers: [] })
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Edit Player Names'))
    fireEvent.click(screen.getByText('Edit Player Names'))

    await waitFor(() => {
      expect(screen.getByText('Edit Player Names')).toBeInTheDocument()
      // Should have inputs even for empty player slots
      const inputs = screen.getAllByPlaceholderText(/Player \d+/)
      // Team A: 4 slots, Team B: 4 slots = 8 total
      expect(inputs.length).toBe(8)
    })
  })

  it('pre-fills existing player names', async () => {
    const id = await createTestMatch({ playersPerSide: 3, teamAPlayers: ['Alice', 'Bob', 'Charlie'] })
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Edit Player Names'))
    fireEvent.click(screen.getByText('Edit Player Names'))

    await waitFor(() => {
      expect(screen.getByDisplayValue('Alice')).toBeInTheDocument()
      expect(screen.getByDisplayValue('Bob')).toBeInTheDocument()
      expect(screen.getByDisplayValue('Charlie')).toBeInTheDocument()
    })
  })
})

// ─── Run scoring ────────────────────────────────────────────────

describe('Scoring - recording runs', () => {
  it('records a 4 when 4 button is tapped', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('4'))

    // Find the boundary 4 button (score-btn-lg)
    const fourBtn = document.querySelector('.score-btn-lg.boundary')
    fireEvent.click(fourBtn)

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].runs).toBe(4)
    })
  })

  it('records a 1 when 1 button is tapped', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('1'))

    const btns = document.querySelectorAll('.score-btn-lg.run')
    // Button "1" is the second run button (0,1,2,3)
    const oneBtn = Array.from(btns).find(b => b.textContent === '1')
    fireEvent.click(oneBtn)

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].runs).toBe(1)
    })
  })
})

// ─── Extras confirm ─────────────────────────────────────────────

describe('Scoring - extras confirm', () => {
  it('records wide with selected runs', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('EX'))

    fireEvent.click(screen.getByText('EX'))
    await waitFor(() => screen.getByText('Wide'))
    fireEvent.click(screen.getByText('Wide'))
    await waitFor(() => screen.getByText('Confirm'))

    // Default is 1, change to 2
    const container = screen.getByText('Confirm').closest('.bottom-sheet')
    const btn2 = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '2')
    fireEvent.click(btn2)
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].isExtra).toBe(true)
      expect(balls[0].extraType).toBe('wide')
      expect(balls[0].extraRuns).toBe(2)
    })
  })

  it('records bye as legal delivery', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('EX'))

    fireEvent.click(screen.getByText('EX'))
    await waitFor(() => screen.getByText('Bye'))
    fireEvent.click(screen.getByText('Bye'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0].isExtra).toBe(true)
      expect(balls[0].extraType).toBe('bye')
      // Bye: runs go to runs field, extraRuns = 0
      expect(balls[0].runs).toBe(1)
      expect(balls[0].extraRuns).toBe(0)
    })
  })
})

// ─── Undo ───────────────────────────────────────────────────────

describe('Scoring - undo', () => {
  it('removes last ball on undo', async () => {
    const id = await createTestMatch()
    await addBall({ matchId: id, innings: 1, over: 0, ballInOver: 0, runs: 4, isExtra: false, extraType: null, extraRuns: 0, isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0 })

    renderScoring(id)
    await waitFor(() => {
      expect(document.querySelectorAll('.ball-dot').length).toBeGreaterThan(0)
    })

    fireEvent.click(screen.getByText('Undo'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(0)
    })
  })
})

// ─── Swap striker ───────────────────────────────────────────────

describe('Scoring - swap striker', () => {
  it('shows Swap Striker button', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('Swap Striker')).toBeInTheDocument()
    })
  })
})

// ─── Innings break / completed ───────────────────────────────────

describe('Scoring - innings transitions', () => {
  it('shows innings break when all out in 1st innings', async () => {
    const id = await createMatch({
      teamA: 'Small',
      teamB: 'Big',
      totalOvers: 6,
      playersPerSide: 3,
      teamAPlayers: ['A', 'B', 'C'],
      teamBPlayers: ['D', 'E', 'F'],
    })

    renderScoring(id)
    // Use role-based selector since 'W' also appears in current-over ball display after a wicket
    const wicketBtn = () => screen.getByRole('button', { name: 'W' })
    await waitFor(() => wicketBtn())

    // Record 2 wickets (for 3-player team = all out)
    fireEvent.click(wicketBtn())
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    // Dismiss "Who's next?" picker after 1st wicket
    await waitFor(() => screen.getByText("Who's batting next?"))
    fireEvent.click(screen.getByText(/Use Next in Order/))

    await waitFor(() => wicketBtn())
    fireEvent.click(wicketBtn())
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(() => {
      expect(screen.getByText('End of 1st Innings')).toBeInTheDocument()
      expect(screen.getByText('Start 2nd Innings')).toBeInTheDocument()
    })
  })

  it('shows innings break when overs complete via UI', async () => {
    const id = await createMatch({
      teamA: 'A',
      teamB: 'B',
      totalOvers: 1,
      playersPerSide: 6,
      teamAPlayers: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'],
      teamBPlayers: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'],
    })

    // Pre-add 5 balls, record 6th via UI to trigger state change
    for (let i = 0; i < 5; i++) {
      await addBall({
        matchId: id, innings: 1, over: 0, ballInOver: i,
        runs: 1, isExtra: false, extraType: null, extraRuns: 0,
        isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
      })
    }

    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    // Record 6th ball via UI
    const zeroBtn = Array.from(document.querySelectorAll('.score-btn-lg.run')).find(b => b.textContent === '0')
    fireEvent.click(zeroBtn)

    await waitFor(() => {
      expect(screen.getByText('End of 1st Innings')).toBeInTheDocument()
    })
  })

  it('can start 2nd innings from break screen', async () => {
    const id = await createMatch({
      teamA: 'A',
      teamB: 'B',
      totalOvers: 1,
      playersPerSide: 6,
      teamAPlayers: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6'],
      teamBPlayers: ['B1', 'B2', 'B3', 'B4', 'B5', 'B6'],
    })

    for (let i = 0; i < 5; i++) {
      await addBall({
        matchId: id, innings: 1, over: 0, ballInOver: i,
        runs: 1, isExtra: false, extraType: null, extraRuns: 0,
        isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex: 0,
      })
    }

    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const zeroBtn = Array.from(document.querySelectorAll('.score-btn-lg.run')).find(b => b.textContent === '0')
    fireEvent.click(zeroBtn)

    await waitFor(() => screen.getByText('Start 2nd Innings'))
    fireEvent.click(screen.getByText('Start 2nd Innings'))

    await waitFor(() => {
      expect(screen.getByText('W')).toBeInTheDocument()
      expect(screen.getByText('EX')).toBeInTheDocument()
    })
  })

  it('shows completed match screen', async () => {
    const id = await createMatch({
      teamA: 'Winners',
      teamB: 'Losers',
      totalOvers: 6,
      playersPerSide: 6,
    })
    await db.matches.update(id, { status: 'completed', result: 'Winners won by 5 runs' })

    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('Winners won by 5 runs')).toBeInTheDocument()
      expect(screen.getByText('View Full Scorecard')).toBeInTheDocument()
      expect(screen.getByText('Home')).toBeInTheDocument()
    })
  })

  it('calls onViewScorecard from completed screen', async () => {
    const id = await createMatch({
      teamA: 'A',
      teamB: 'B',
      totalOvers: 6,
      playersPerSide: 6,
    })
    await db.matches.update(id, { status: 'completed', result: 'Tied' })

    renderScoring(id)
    await waitFor(() => screen.getByText('View Full Scorecard'))
    fireEvent.click(screen.getByText('View Full Scorecard'))
    expect(onViewScorecard).toHaveBeenCalled()
  })

  it('calls onBack from completed screen', async () => {
    const id = await createMatch({
      teamA: 'A',
      teamB: 'B',
      totalOvers: 6,
      playersPerSide: 6,
    })
    await db.matches.update(id, { status: 'completed', result: 'Tied' })

    renderScoring(id)
    await waitFor(() => screen.getByText('Home'))
    fireEvent.click(screen.getByText('Home'))
    expect(onBack).toHaveBeenCalled()
  })
})

// ─── Add player ─────────────────────────────────────────────────

describe('Scoring - add player', () => {
  it('opens add player sheet from menu', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText(/Add Player to Team A/))
    fireEvent.click(screen.getByText(/Add Player to Team A/))

    await waitFor(() => {
      expect(screen.getByPlaceholderText('Player name')).toBeInTheDocument()
      expect(screen.getByText('Add Player')).toBeInTheDocument()
    })
  })

  it('adds a player and returns to menu', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText(/Add Player to Team A/))
    fireEvent.click(screen.getByText(/Add Player to Team A/))

    await waitFor(() => screen.getByPlaceholderText('Player name'))
    fireEvent.change(screen.getByPlaceholderText('Player name'), { target: { value: 'NewGuy' } })
    fireEvent.click(screen.getByText('Add Player'))

    await waitFor(() => {
      expect(screen.getByText('Match Options')).toBeInTheDocument()
    })
  })
})

// ─── Change overs save ─────────────────────────────────────────

describe('Scoring - change overs save', () => {
  it('saves new overs value', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Change Overs'))
    fireEvent.click(screen.getByText('Change Overs'))

    await waitFor(() => screen.getByText('Total Overs'))
    const input = screen.getByDisplayValue('6')
    fireEvent.change(input, { target: { value: '10' } })
    fireEvent.click(screen.getByText('Save'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.totalOvers).toBe(10)
    })
  })
})

// ─── Change team sizes save ─────────────────────────────────────

describe('Scoring - change team sizes save', () => {
  it('saves new team sizes', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Change Team Sizes'))
    fireEvent.click(screen.getByText('Change Team Sizes'))

    await waitFor(() => screen.getByText('Team A players'))
    const inputs = screen.getAllByDisplayValue('6')
    fireEvent.change(inputs[0], { target: { value: '8' } })
    fireEvent.click(screen.getByText('Save'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamASize).toBe(8)
    })
  })
})

// ─── Remove player action ───────────────────────────────────────

describe('Scoring - remove player action', () => {
  it('removes a player when Remove is clicked', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))

    await waitFor(() => screen.getByText('Charlie'))
    const removeBtns = screen.getAllByText('Remove')
    fireEvent.click(removeBtns[0]) // Remove Charlie (Alice & Bob are at the crease)

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamA.players).not.toContain('Charlie')
      expect(m.teamA.players).toContain('Alice')
      expect(m.teamA.players).toContain('Bob')
    })
  })

  it('toggles between teams', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))

    await waitFor(() => screen.getByText('Team B'))
    fireEvent.click(screen.getByText('Team B'))

    await waitFor(() => {
      expect(screen.getAllByText('George').length).toBeGreaterThan(0)
    })
  })
})

// ─── Edit player names save ─────────────────────────────────────

describe('Scoring - edit player names save', () => {
  it('saves edited player names', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Edit Player Names'))
    fireEvent.click(screen.getByText('Edit Player Names'))

    await waitFor(() => screen.getByDisplayValue('Alice'))
    fireEvent.change(screen.getByDisplayValue('Alice'), { target: { value: 'Alicia' } })
    fireEvent.click(screen.getByText('Save Names'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamA.players[0]).toBe('Alicia')
    })
  })
})

// ─── Menu navigation items ──────────────────────────────────────

describe('Scoring - menu navigation', () => {
  it('View Scorecard calls onViewScorecard', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('View Scorecard'))
    fireEvent.click(screen.getByText('View Scorecard'))
    expect(onViewScorecard).toHaveBeenCalled()
  })

  it('Home calls onBack', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('W'))

    const menuBtn = document.querySelector('.menu-dots')
    fireEvent.click(menuBtn)
    await waitFor(() => screen.getByText('Home'))
    fireEvent.click(screen.getByText('Home'))
    expect(onBack).toHaveBeenCalled()
  })
})

// ─── Resume state restoration ───────────────────────────────────

describe('Scoring - resume restores state from ball history', () => {
  it('restores striker/nonStriker after odd runs', async () => {
    const id = await createTestMatch({ totalOvers: 6 })
    // Pre-add a ball with 1 run (odd → swap strike)
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 1, isExtra: false, isWicket: false })

    renderScoring(id)
    await waitFor(() => screen.getByText('W'))
    // After 1 run: striker should be 1 (was 0, swapped), nonStriker 0
    // The scoring UI should show the batting team info without crashing
    expect(screen.getByText(/Team A/)).toBeInTheDocument()
  })

  it('restores bowlerIdx after a complete over', async () => {
    const id = await createTestMatch({ totalOvers: 6 })
    // Pre-add 6 dot balls (1 complete over)
    for (let i = 0; i < 6; i++) {
      await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: false })
    }

    renderScoring(id)
    // After 1 complete over: bowlerIdx=1 (Helen), strike swapped (Bob is striker)
    await waitFor(() => {
      expect(screen.getByText(/1\.0/)).toBeInTheDocument()
      // Bob (index 1) is striker after end-of-over swap
      expect(screen.getByText('*Bob')).toBeInTheDocument()
      // Helen (teamB index 1) is bowling (bowlerIdx advanced to 1)
      expect(screen.getByText(/Helen/)).toBeInTheDocument()
    })
  })

  it('restores state after wicket brings new batsman', async () => {
    const id = await createTestMatch({ totalOvers: 6 })
    // 1 wicket ball
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: true, dismissalType: 'bowled' })

    renderScoring(id)
    // Wait for score to show 0/1 (1 wicket)
    await waitFor(() => {
      expect(screen.getByText(/0\/1/)).toBeInTheDocument()
    })
  })

  it('detects completed 1st innings on resume and shows innings break', async () => {
    const id = await createTestMatch({ totalOvers: 2, playersPerSide: 6 })
    // Pre-add 12 dot balls (2 overs = innings complete)
    for (let i = 0; i < 12; i++) {
      await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: i < 6 ? 0 : 1, runs: 0, isExtra: false, isWicket: false })
    }

    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText(/End of 1st Innings/i)).toBeInTheDocument()
    })
  })

  it('restores state with mixed balls (runs + extras + wickets)', async () => {
    const id = await createTestMatch({ totalOvers: 6 })
    // Ball 1: 2 runs
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 2, isExtra: false, isWicket: false })
    // Ball 2: wide (1 run)
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, extraRuns: 1, isExtra: true, extraType: 'wide', isWicket: false })
    // Ball 3: 1 run (odd → swap)
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 1, isExtra: false, isWicket: false })

    renderScoring(id)
    await waitFor(() => screen.getByText('W'))
    // Should render without crashing with restored state
    expect(screen.getByText(/Team A/)).toBeInTheDocument()
  })

  it('shows the current bowler figures (name-keyed) during the 2nd over, not 0.0-0-0', async () => {
    // Regression: calculateScore keys bowler stats by ball.bowlerName, but the live
    // display used to look them up by integer index → figures showed 0.0-0-0.
    const id = await createTestMatch({
      totalOvers: 6,
      teamBBowlingOrder: ['Sachin', 'Nikhil', 'Iris', 'Jack', 'Kate', 'Leo'],
    })
    // Over 1: 6 dot balls by Sachin (bowlerIndex 0)
    for (let i = 0; i < 6; i++) {
      await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, bowlerName: 'Sachin', runs: 0, isExtra: false, isWicket: false })
    }
    // Over 2, ball 1: Nikhil (bowlerIndex 1) concedes 4
    await addBall({ matchId: id, innings: 1, batsmanIndex: 1, bowlerIndex: 1, bowlerName: 'Nikhil', runs: 4, isExtra: false, isWicket: false })

    renderScoring(id)

    // The bowler line is the .player-info div containing the current bowler's name.
    const bowlerLine = await screen.findByText(
      (_, el) => el?.className === 'player-info' && /Nikhil/.test(el?.textContent || '')
    )
    expect(bowlerLine.textContent).toMatch(/Nikhil:\s*0\.1-4-0/)
    expect(bowlerLine.textContent).not.toMatch(/0\.0-0-0/)
  })
})

// ─── Per-team player count / all-out ────────────────────────────

describe('Scoring - per-team sizes', () => {
  it('backward compat: old match without teamASize still works', async () => {
    // Insert directly without teamASize/teamBSize
    const id = await db.matches.add({
      date: new Date().toISOString(),
      status: 'live',
      teamA: { name: 'Old A', players: ['P1', 'P2', 'P3'] },
      teamB: { name: 'Old B', players: ['P4', 'P5', 'P6'] },
      totalOvers: 6,
      playersPerSide: 3,
      currentInnings: 1,
      result: null,
    })

    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('W')).toBeInTheDocument()
      // Should render without crashing
      expect(screen.getAllByText(/Old A/).length).toBeGreaterThan(0)
    })
  })
})

// ─── Defect fixes: undo/edit restore state, odd-runs end-of-over ───

describe('Scoring - undo restores striker/bowler state', () => {
  it('undo after single run restores original striker', async () => {
    const id = await createTestMatch()
    renderScoring(id)

    // Wait for render, tap 1 run (causes strike rotation)
    await waitFor(() => screen.getByText('W'))
    fireEvent.click(screen.getByText('1'))

    // After 1 run: striker should have swapped (Bob* now)
    await waitFor(() => {
      expect(screen.getByText('*Bob')).toBeInTheDocument()
    })

    // Undo the ball
    fireEvent.click(screen.getByText('Undo'))

    // After undo: should be back to Alice* as striker
    await waitFor(() => {
      expect(screen.getByText('*Alice')).toBeInTheDocument()
    })
  })

  it('undo after completing an over restores bowler', async () => {
    const id = await createTestMatch()
    // Pre-load 6 dot balls (completes an over)
    for (let i = 0; i < 6; i++) {
      await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: false })
    }
    renderScoring(id)

    await waitFor(() => {
      // After 1 complete over, bowler should be Helen (index 1)
      expect(screen.getByText(/Helen/)).toBeInTheDocument()
    })

    // Undo the 6th ball
    fireEvent.click(screen.getByText('Undo'))
    await waitFor(() => {
      // Bowler should be back to George (index 0)
      expect(screen.getByText(/George/)).toBeInTheDocument()
    })
  })
})

describe('Scoring - no-ball credits batsman runs', () => {
  it('no-ball with runs shows correct total in scorebar', async () => {
    const id = await createTestMatch()
    // Add a no-ball where batsman hit 3 + 1 penalty = 4 total
    await addBall({
      matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0,
      runs: 3, isExtra: true, extraType: 'noBall', extraRuns: 1, isWicket: false,
    })
    renderScoring(id)
    await waitFor(() => {
      // Total should be 4 (3 bat + 1 penalty)
      expect(screen.getByText(/4\/0/)).toBeInTheDocument()
    })
  })
})

describe('Scoring - wicket display shows runs', () => {
  it('wicket with runs displays W+runs in over view', async () => {
    const id = await createTestMatch()
    await addBall({
      matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0,
      runs: 2, isExtra: false, isWicket: true, dismissalType: 'run out',
    })
    renderScoring(id)
    await waitFor(() => {
      expect(screen.getByText('W2')).toBeInTheDocument()
    })
  })
})

// ─── Fixes: strike & lineup integrity ───────────────────────────

async function recordBowledWicket() {
  fireEvent.click(screen.getByRole('button', { name: 'W' }))
  await waitFor(() => screen.getByText('Bowled'))
  fireEvent.click(screen.getByText('Bowled'))
  await waitFor(() => screen.getByText('Confirm'))
  fireEvent.click(screen.getByText('Confirm'))
}

describe('Scoring - manual swap survives undo and reload', () => {
  it('keeps the swapped striker after undoing a later ball', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('*Alice'))

    fireEvent.click(screen.getByRole('button', { name: '0' })) // Alice faces a dot
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(1))
    fireEvent.click(screen.getByText('Swap Striker'))
    await waitFor(() => screen.getByText('*Bob'))
    fireEvent.click(screen.getByRole('button', { name: '0' })) // Bob faces a dot
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(2))
    fireEvent.click(screen.getByRole('button', { name: '0' })) // Bob faces another dot
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(3))

    fireEvent.click(screen.getByText('Undo'))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(2))
    // Bob was on strike for the remaining last ball, so he stays on strike.
    await waitFor(() => expect(screen.getByText('*Bob')).toBeInTheDocument())
  })

  it('restores the swapped striker on reload', async () => {
    const id = await createTestMatch()
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: false })
    await addBall({ matchId: id, innings: 1, batsmanIndex: 1, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: false })
    renderScoring(id)
    await waitFor(() => expect(screen.getByText('*Bob')).toBeInTheDocument())
  })
})

describe('Scoring - next batsman after out-of-order picks', () => {
  it('never offers a batsman who is already out as "next in order"', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))

    // Alice out → pick Dave (3) out of order.
    await recordBowledWicket()
    await waitFor(() => screen.getByText("Who's batting next?"))
    fireEvent.click(screen.getByText('Dave'))
    await waitFor(() => screen.getByText('*Dave'))

    // Dave out → pick Charlie (2).
    await recordBowledWicket()
    await waitFor(() => screen.getByText("Who's batting next?"))
    // Charlie (2) is the lowest batsman not yet out, so he is the default.
    fireEvent.click(screen.getByText('Use Next in Order (Charlie)'))
    await waitFor(() => screen.getByText('*Charlie'))

    // Charlie out → the default must be Eve (4), not Dave (3) who is already out.
    await recordBowledWicket()
    await waitFor(() => screen.getByText("Who's batting next?"))
    expect(screen.getByText('Use Next in Order (Eve)')).toBeInTheDocument()
    fireEvent.click(screen.getByText('Use Next in Order (Eve)'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[2].newBatsmanIndex).toBe(4)
    })
    await waitFor(() => expect(screen.getByText('*Eve')).toBeInTheDocument())
  })
})

describe('Scoring - lineup edits keep runs with the right player', () => {
  it('removing an unused player shifts recorded batting indices with the names', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))

    // Alice out → Dave (3) comes in and hits a four.
    await recordBowledWicket()
    await waitFor(() => screen.getByText("Who's batting next?"))
    fireEvent.click(screen.getByText('Dave'))
    await waitFor(() => screen.getByText('*Dave'))
    fireEvent.click(screen.getByRole('button', { name: '4' }))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(2))

    // Remove Charlie (2), who hasn't batted.
    fireEvent.click(document.querySelector('.menu-dots'))
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))
    await waitFor(() => screen.getByText('Charlie'))
    const charlieRow = screen.getByText('Charlie').closest('.remove-player-row')
    fireEvent.click(within(charlieRow).getByText('Remove'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamA.players).toEqual(['Alice', 'Bob', 'Dave', 'Eve', 'Frank'])
      const balls = await getBalls(id, 1)
      // Dave moved from slot 3 to slot 2; his runs and entry follow him.
      expect(balls[0].newBatsmanIndex).toBe(2)
      expect(balls[1].batsmanIndex).toBe(2)
      expect(balls[1].runs).toBe(4)
    })

    // Players who have batted show "Has batted" instead of a Remove button.
    const daveRow = screen.getByText('Dave').closest('.remove-player-row')
    expect(within(daveRow).queryByText('Remove')).toBeNull()
    expect(within(daveRow).getByText('Has batted')).toBeInTheDocument()

    // The live striker followed Dave to his new slot.
    fireEvent.click(screen.getByText('Back'))
    fireEvent.click(screen.getByRole('button', { name: '0' }))
    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(3)
      expect(balls[2].batsmanIndex).toBe(2)
    })
  })

  it('a removed player of the bowling team does not touch the batting balls', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))
    fireEvent.click(screen.getByRole('button', { name: '1' }))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(1))

    fireEvent.click(document.querySelector('.menu-dots'))
    await waitFor(() => screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Remove Player'))
    fireEvent.click(screen.getByText('Team B'))
    await waitFor(() => screen.getByText('Leo'))
    // Team B hasn't batted, so every player is removable.
    expect(screen.getAllByText('Remove')).toHaveLength(6)
    const georgeRow = screen.getAllByText('George').map(el => el.closest('.remove-player-row')).find(Boolean)
    fireEvent.click(within(georgeRow).getByText('Remove'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamB.players).not.toContain('George')
    })
    const balls = await getBalls(id, 1)
    expect(balls[0].batsmanIndex).toBe(0)
  })
})

describe('Scoring - wicket off a wide or no-ball', () => {
  it('records stumped off a wide as a wide wicket that is not a legal ball', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))

    fireEvent.click(screen.getByRole('button', { name: 'W' }))
    await waitFor(() => screen.getByText('Stumped'))
    fireEvent.click(screen.getByText('Stumped'))
    await waitFor(() => screen.getByText('Delivery'))
    // Stumped can be off a legal ball or a wide, never a no-ball.
    expect(screen.getByRole('button', { name: 'Legal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'No Ball' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Wide' }))
    fireEvent.click(screen.getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0]).toMatchObject({ isWicket: true, dismissalType: 'stumped', isExtra: true, extraType: 'wide', runs: 0, extraRuns: 1 })
    })
  })

  it('records a run out of the non-striker off a no-ball with the completed run', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))

    fireEvent.click(screen.getByRole('button', { name: 'W' }))
    await waitFor(() => screen.getByText('Run Out'))
    fireEvent.click(screen.getByText('Run Out'))
    await waitFor(() => screen.getByText('Delivery'))
    const sheet = screen.getByText('Delivery').closest('.bottom-sheet')
    fireEvent.click(within(sheet).getByRole('button', { name: '1' }))
    fireEvent.click(within(sheet).getByRole('button', { name: 'No Ball' }))
    fireEvent.click(within(sheet).getByText('Bob'))
    fireEvent.click(within(sheet).getByText('Confirm'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls).toHaveLength(1)
      expect(balls[0]).toMatchObject({
        isWicket: true, dismissalType: 'run out', isExtra: true, extraType: 'noBall',
        runs: 1, tapRuns: 1, extraRuns: 1, outBatsmanIndex: 1,
      })
    })
  })

  it('does not offer a delivery choice for bowled', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))
    fireEvent.click(screen.getByRole('button', { name: 'W' }))
    await waitFor(() => screen.getByText('Bowled'))
    fireEvent.click(screen.getByText('Bowled'))
    await waitFor(() => screen.getByText('Confirm'))
    expect(screen.queryByText('Delivery')).toBeNull()
    fireEvent.click(screen.getByText('Confirm'))
    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0]).toMatchObject({ isWicket: true, isExtra: false })
    })
  })
})

describe('Scoring - reordering the lineup keeps runs with the right player', () => {
  it('drag-reordering batting names remaps recorded balls and the live crease', async () => {
    const id = await createTestMatch({ playersPerSide: 3, teamAPlayers: ['Alice', 'Bob', 'Charlie'] })
    // Alice (0) hits a four, then a single puts Bob (1) on strike.
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 4, isExtra: false, isWicket: false })
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 1, isExtra: false, isWicket: false })
    renderScoring(id)
    await waitFor(() => screen.getByText('*Bob'))

    fireEvent.click(document.querySelector('.menu-dots'))
    await waitFor(() => screen.getByText('Edit Player Names'))
    fireEvent.click(screen.getByText('Edit Player Names'))
    await waitFor(() => screen.getByDisplayValue('Charlie'))

    // Drag Charlie (row 2) to the top of team A's list → Charlie, Alice, Bob.
    const list = document.querySelectorAll('.drag-list')[0]
    list.querySelectorAll('[data-drag-row]').forEach((row, i) => {
      row.getBoundingClientRect = () => ({ top: i * 40, bottom: i * 40 + 40, height: 40, left: 0, right: 100, width: 100, x: 0, y: i * 40 })
    })
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const handle = list.querySelectorAll('.drag-handle')[2]
      fireEvent.pointerDown(handle, { clientX: 5, clientY: 85, button: 0, pointerId: 1 })
      act(() => { vi.advanceTimersByTime(300) })
      fireEvent.pointerMove(list, { clientX: 5, clientY: 5, pointerId: 1 })
      fireEvent.pointerUp(list, { clientX: 5, clientY: 5, pointerId: 1 })
    } finally {
      vi.useRealTimers()
    }
    await waitFor(() => {
      const inputs = within(list).getAllByRole('textbox')
      expect(inputs.map(i => i.value)).toEqual(['Charlie', 'Alice', 'Bob'])
    })

    fireEvent.click(screen.getByText('Save Names'))

    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamA.players).toEqual(['Charlie', 'Alice', 'Bob'])
      const balls = await getBalls(id, 1)
      // Alice moved from slot 0 to slot 1 — her balls follow her.
      expect(balls.map(b => b.batsmanIndex)).toEqual([1, 1])
    })
    // Bob is still the striker (now slot 2).
    await waitFor(() => expect(screen.getByText('*Bob')).toBeInTheDocument())
  })
})

// ─── Opening batsmen (v1) ───────────────────────────────────────

const crease = () => [...document.querySelectorAll('.name')].slice(0, 2).map(e => e.textContent)
const openersSheet = () => screen.getByText('Opening Batsmen').closest('.bottom-sheet')

describe('Scoring - choose opening batsmen', () => {
  it('asks for openers before the first ball and keeps them through a reload', async () => {
    const id = await createTestMatch()
    const { unmount } = renderScoring(id)
    await waitFor(() => screen.getByText('Opening Batsmen'))

    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'On strike' })).getByText('Charlie'))
    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'Non-striker' })).getByText('Eve'))
    // Picking the other end's batsman swaps the two; swap back again.
    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'Non-striker' })).getByText('Charlie'))
    expect(screen.getByText('Start with Eve on strike')).toBeInTheDocument()
    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'On strike' })).getByText('Charlie'))
    fireEvent.click(screen.getByText('Start with Charlie on strike'))

    await waitFor(() => expect(screen.queryByText('Opening Batsmen')).toBeNull())
    expect(crease()).toEqual(['*Charlie', 'Eve'])
    expect((await db.matches.get(id)).openingBatsmen).toEqual({ 1: { striker: 2, nonStriker: 4 } })

    fireEvent.click(screen.getByRole('button', { name: '0' }))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(1))
    expect((await getBalls(id, 1))[0].batsmanIndex).toBe(2)

    // Reload: the non-striker is still Eve (not batsman #2, Bob).
    unmount()
    renderScoring(id)
    await waitFor(() => expect(crease()).toEqual(['*Charlie', 'Eve']))
    expect(screen.queryByText('Opening Batsmen')).toBeNull()
  })

  it('uses the batting order when the scorer skips the choice', async () => {
    const id = await createTestMatch()
    renderScoring(id)
    await waitFor(() => screen.getByText('Opening Batsmen'))
    fireEvent.click(screen.getByText('Use batting order (Alice & Bob)'))
    await waitFor(() => expect(screen.queryByText('Opening Batsmen')).toBeNull())
    expect(crease()).toEqual(['*Alice', 'Bob'])
    expect((await db.matches.get(id)).openingBatsmen).toEqual({ 1: { striker: 0, nonStriker: 1 } })
  })

  it('undoing every ball returns to the chosen openers', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 3, nonStriker: 5 } } })
    renderScoring(id)
    await waitFor(() => expect(crease()).toEqual(['*Dave', 'Frank']))
    fireEvent.click(screen.getByRole('button', { name: '1' }))
    await waitFor(() => expect(crease()).toEqual(['*Frank', 'Dave']))
    fireEvent.click(screen.getByText('Undo'))
    await waitFor(() => expect(crease()).toEqual(['*Dave', 'Frank']))
  })

  it('can change openers from the menu until the first ball', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    renderScoring(id)
    await waitFor(() => screen.getByRole('button', { name: 'W' }))
    fireEvent.click(document.querySelector('.menu-dots'))
    fireEvent.click(screen.getByText('Choose Opening Batsmen'))
    // Tapping Bob (currently the non-striker) for strike swaps the two openers.
    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'On strike' })).getByText('Bob'))
    fireEvent.click(screen.getByText('Start with Bob on strike'))
    await waitFor(() => expect(crease()).toEqual(['*Bob', 'Alice']))

    fireEvent.click(screen.getByRole('button', { name: '0' }))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(1))
    fireEvent.click(document.querySelector('.menu-dots'))
    expect(screen.queryByText('Choose Opening Batsmen')).toBeNull()
  })

  it('asks again for the second innings', async () => {
    const id = await createTestMatch({ totalOvers: 1 })
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    for (let i = 0; i < 6; i++) {
      await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, runs: 0, isExtra: false, isWicket: false })
    }
    renderScoring(id)
    await waitFor(() => screen.getByText('Start 2nd Innings'))
    fireEvent.click(screen.getByText('Start 2nd Innings'))
    await waitFor(() => screen.getByText('Opening Batsmen'))
    expect(within(openersSheet()).getByText('Team B — who opens the batting?')).toBeInTheDocument()
    fireEvent.click(within(within(openersSheet()).getByRole('group', { name: 'On strike' })).getByText('Iris'))
    fireEvent.click(screen.getByText('Start with Iris on strike'))
    await waitFor(() => expect(crease()).toEqual(['*Iris', 'Helen']))
    expect((await db.matches.get(id)).openingBatsmen[2]).toEqual({ striker: 2, nonStriker: 1 })
  })

  it('remaps chosen openers when a player is removed', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 3, nonStriker: 5 } } })
    renderScoring(id)
    await waitFor(() => expect(crease()).toEqual(['*Dave', 'Frank']))
    fireEvent.click(document.querySelector('.menu-dots'))
    fireEvent.click(screen.getByText('Remove Player'))
    await waitFor(() => screen.getByText('Charlie'))
    // Openers can't be removed; Charlie (2) can, which shifts Dave and Frank up one slot.
    expect(within(screen.getByText('Dave').closest('.remove-player-row')).getByText('Has batted')).toBeInTheDocument()
    fireEvent.click(within(screen.getByText('Charlie').closest('.remove-player-row')).getByText('Remove'))
    await waitFor(async () => expect((await db.matches.get(id)).openingBatsmen[1]).toEqual({ striker: 2, nonStriker: 4 }))
    fireEvent.click(screen.getByText('Back'))
    fireEvent.click(screen.getByText('Undo')) // no balls: re-derives from the stored openers
    await waitFor(() => expect(crease()).toEqual(['*Dave', 'Frank']))
  })
})

// ─── Editing a ball into a wicket (v1) ──────────────────────────

async function seedBalls(id, list) {
  for (const extra of list) {
    await addBall({ matchId: id, innings: 1, bowlerIndex: 0, runs: 0, isExtra: false, extraType: null, extraRuns: 0, isWicket: false, dismissalType: null, ...extra })
  }
}

function openEdit(i) {
  fireEvent.click(document.querySelectorAll('.current-over .ball-dot')[i])
  return screen.getByText('Edit Delivery').closest('.bottom-sheet')
}

describe('Scoring - editing a ball into a wicket picks the next batsman', () => {
  it('asks who came in and moves the dismissed batsman\'s later balls to them', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    // Alice faces three dots; ball 1 should have been a wicket.
    await seedBalls(id, [{ batsmanIndex: 0 }, { batsmanIndex: 0 }, { batsmanIndex: 0 }])
    renderScoring(id)
    await waitFor(() => expect(document.querySelectorAll('.current-over .ball-dot')).toHaveLength(3))

    const sheet = openEdit(0)
    fireEvent.click(within(sheet).getByText('W'))
    fireEvent.click(within(sheet).getByText('Bowled'))
    fireEvent.click(within(sheet).getByText('Save Changes'))

    await waitFor(() => screen.getByText('Who came in next?'))
    expect(screen.getByText('Charlie (next in order)')).toBeInTheDocument()
    // Alice (out) and Bob (at the crease) are not offered.
    const pick = screen.getByText('Who came in next?').closest('.bottom-sheet')
    expect(within(pick).queryByText('Alice')).toBeNull()
    expect(within(pick).queryByText('Bob')).toBeNull()
    fireEvent.click(within(pick).getByText('Eve'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0]).toMatchObject({ isWicket: true, dismissalType: 'bowled', outBatsmanIndex: 0, newBatsmanIndex: 4 })
      expect(balls[1].batsmanIndex).toBe(4)
      expect(balls[2].batsmanIndex).toBe(4)
    })
    await waitFor(() => expect(crease()).toEqual(['*Eve', 'Bob']))
  })

  it('keeps the default incoming batsman when the scorer accepts it', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    await seedBalls(id, [{ batsmanIndex: 0 }, { batsmanIndex: 0 }])
    renderScoring(id)
    await waitFor(() => expect(document.querySelectorAll('.current-over .ball-dot')).toHaveLength(2))

    const sheet = openEdit(1)
    fireEvent.click(within(sheet).getByText('W'))
    fireEvent.click(within(sheet).getByText('Caught'))
    fireEvent.click(within(sheet).getByText('Save Changes'))
    await waitFor(() => screen.getByText('Use Next in Order (Charlie)'))
    fireEvent.click(screen.getByText('Use Next in Order (Charlie)'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[1]).toMatchObject({ isWicket: true, outBatsmanIndex: 0, newBatsmanIndex: 2 })
    })
    await waitFor(() => expect(crease()).toEqual(['*Charlie', 'Bob']))
  })

  it('lets the scorer say the non-striker was run out', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    await seedBalls(id, [{ batsmanIndex: 0 }, { batsmanIndex: 0 }])
    renderScoring(id)
    await waitFor(() => expect(document.querySelectorAll('.current-over .ball-dot')).toHaveLength(2))

    const sheet = openEdit(0)
    fireEvent.click(within(sheet).getByText('W')) // defaults to run out
    expect(within(sheet).getByText('Who is out?')).toBeInTheDocument()
    fireEvent.click(within(sheet).getByText('Bob'))
    fireEvent.click(within(sheet).getByText('Save Changes'))
    await waitFor(() => screen.getByText('Who came in next?'))
    fireEvent.click(screen.getByText('Use Next in Order (Charlie)'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0]).toMatchObject({ isWicket: true, dismissalType: 'run out', outBatsmanIndex: 1, newBatsmanIndex: 2 })
      expect(balls[1].batsmanIndex).toBe(0) // Alice is still in
    })
    // Alice on strike, Charlie replaced Bob at the other end.
    await waitFor(() => expect(crease()).toEqual(['*Alice', 'Charlie']))
  })

  it('changing who was run out keeps the incoming batsman and the other batsman carries on', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    // Ball 1: Alice run out, Charlie in. Ball 2: Charlie faces.
    await seedBalls(id, [
      { batsmanIndex: 0, isWicket: true, dismissalType: 'run out', outBatsmanIndex: 0, newBatsmanIndex: 2 },
      { batsmanIndex: 2 },
    ])
    renderScoring(id)
    await waitFor(() => expect(document.querySelectorAll('.current-over .ball-dot')).toHaveLength(2))

    const sheet = openEdit(0)
    fireEvent.click(within(sheet).getByText('Bob')) // it was Bob who was run out
    fireEvent.click(within(sheet).getByText('Save Changes'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0]).toMatchObject({ outBatsmanIndex: 1, newBatsmanIndex: 2 })
    })
    expect(screen.queryByText('Who came in next?')).toBeNull()
  })

  it('removing a wicket puts the dismissed batsman back for the later balls', async () => {
    const id = await createTestMatch()
    await db.matches.update(id, { openingBatsmen: { 1: { striker: 0, nonStriker: 1 } } })
    await seedBalls(id, [
      { batsmanIndex: 0, isWicket: true, dismissalType: 'bowled', outBatsmanIndex: 0, newBatsmanIndex: 2 },
      { batsmanIndex: 2 },
    ])
    renderScoring(id)
    await waitFor(() => expect(document.querySelectorAll('.current-over .ball-dot')).toHaveLength(2))

    const sheet = openEdit(0)
    fireEvent.click(within(sheet).getByText('W')) // toggle the wicket off
    fireEvent.click(within(sheet).getByText('Save Changes'))

    await waitFor(async () => {
      const balls = await getBalls(id, 1)
      expect(balls[0]).toMatchObject({ isWicket: false, outBatsmanIndex: null, newBatsmanIndex: null })
      expect(balls[1].batsmanIndex).toBe(0)
    })
    await waitFor(() => expect(crease()).toEqual(['*Alice', 'Bob']))
  })
})

// ─── Bowler rotation ────────────────────────────────────────────

describe('Scoring - next bowler suggestion', () => {
  async function seedDots(id, count, bowlerIndex, bowlerName) {
    for (let i = 0; i < count; i++) {
      await addBall({
        matchId: id, innings: 1, over: 0, ballInOver: i, runs: 0,
        isExtra: false, extraType: null, extraRuns: 0,
        isWicket: false, dismissalType: null, batsmanIndex: 0, bowlerIndex, bowlerName,
      })
    }
  }
  async function tapDot(id, expectedCount) {
    fireEvent.click(screen.getByText('0'))
    await waitFor(async () => expect(await getBalls(id, 1)).toHaveLength(expectedCount))
  }
  const banner = () => document.querySelector('.bowler-change-banner')
  // Wait until the seeded balls are loaded (the bowler's figures show 5 balls).
  const waitForSeeded = () => waitFor(() => expect(document.body.textContent).toContain('0.5-0-0'))

  it('wraps back to the first bowler after the last one in the rotation', async () => {
    const id = await createTestMatch({ totalOvers: 10 })
    await seedDots(id, 5, 5, 'Leo')
    renderScoring(id)
    await waitForSeeded()
    await tapDot(id, 6)
    // Previously ran off the end of the list to "Bowl 7".
    await waitFor(() => expect(banner()).toHaveTextContent('George bowling next'))
  })

  it('suggests the wrapped bowler when a match is reopened', async () => {
    const id = await createTestMatch({ totalOvers: 10 })
    await seedDots(id, 6, 5, 'Leo')
    renderScoring(id)
    // Wait for the ball log to be replayed: the over-end strike change puts Bob on strike.
    await waitFor(() => expect(screen.getByText('*Bob')).toBeInTheDocument())
    const bowlerSpan = [...document.querySelectorAll('.name')].find(e => e.parentElement.textContent.includes('-0-0'))
    expect(bowlerSpan).toHaveTextContent('George')
    expect(screen.queryByText(/Bowl 7/)).not.toBeInTheDocument()
  })

  it('picking a bowler out of turn keeps the rotation and does not repeat that bowler', async () => {
    const id = await createTestMatch({ totalOvers: 10 })
    await seedDots(id, 5, 0, 'George')
    renderScoring(id)
    await waitForSeeded()
    await tapDot(id, 6)
    await waitFor(() => expect(banner()).toHaveTextContent('Helen bowling next'))

    // Iris bowls over 2 instead of Helen.
    fireEvent.click(within(banner()).getByText('Change'))
    await waitFor(() => screen.getByText("Who's bowling?"))
    fireEvent.click(screen.getAllByText('Iris')[0])
    await waitFor(() => expect(screen.queryByText("Who's bowling?")).not.toBeInTheDocument())

    // The rotation is untouched: Helen is not overwritten by Iris.
    const m = await db.matches.get(id)
    expect(m.teamB.bowlingOrder).toEqual(['George', 'Helen', 'Iris', 'Jack', 'Kate', 'Leo'])

    for (let i = 7; i <= 12; i++) await tapDot(id, i)
    const balls = await getBalls(id, 1)
    expect(balls.slice(6).every(b => b.bowlerName === 'Iris')).toBe(true)
    // Previously the slot after Iris also held "Iris", so she was suggested again.
    await waitFor(() => expect(banner()).toHaveTextContent('Jack bowling next'))
  })

  it('skips the bowler who just bowled when older data listed them twice', async () => {
    const id = await createTestMatch({ totalOvers: 10 })
    const m = await db.matches.get(id)
    await db.matches.update(id, { teamB: { ...m.teamB, bowlingOrder: ['George', 'George', 'Iris', 'Jack', 'Kate', 'Leo'] } })
    await seedDots(id, 5, 0, 'George')
    renderScoring(id)
    await waitForSeeded()
    await tapDot(id, 6)
    await waitFor(() => expect(banner()).toHaveTextContent('Iris bowling next'))
  })

  it('a typed new bowler name fills an unnamed slot instead of replacing a bowler', async () => {
    const id = await createTestMatch({ totalOvers: 10, teamBPlayers: ['George', 'Helen', '', '', '', ''] })
    renderScoring(id)
    await waitFor(() => screen.getByText('0'))
    // Dismiss the opening-batsmen sheet with the default order.
    fireEvent.click(screen.getByText(/Use batting order/))
    await waitFor(() => expect(screen.queryByText('Opening Batsmen')).not.toBeInTheDocument())
    fireEvent.click(screen.getByText('George'))
    await waitFor(() => screen.getByText("Who's bowling?"))
    fireEvent.change(screen.getByPlaceholderText('Search player name…'), { target: { value: 'Zed' } })
    fireEvent.click(screen.getByText('+ Use "Zed"'))
    await waitFor(async () => {
      const m = await db.matches.get(id)
      expect(m.teamB.bowlingOrder.slice(0, 3)).toEqual(['George', 'Helen', 'Zed'])
    })
  })
})

describe('Scoring - reopening a match in progress', () => {
  it('shows the restored match straight away, never the empty-match opening-batsmen sheet', async () => {
    const id = await createTestMatch()
    await addBall({ matchId: id, innings: 1, batsmanIndex: 0, bowlerIndex: 0, bowlerName: 'George', runs: 1, isExtra: false, isWicket: false })
    // Record every DOM change during the load to catch even a one-render flash.
    let flashed = false
    const observer = new MutationObserver(() => {
      if (document.body.textContent.includes('Opening Batsmen')) flashed = true
    })
    observer.observe(document.body, { childList: true, subtree: true, characterData: true })
    renderScoring(id)
    await waitFor(() => expect(screen.getByText('*Bob')).toBeInTheDocument())
    observer.disconnect()
    expect(flashed).toBe(false)
  })
})
