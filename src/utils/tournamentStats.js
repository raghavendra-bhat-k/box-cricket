// Tournament / match-day summary: aggregates batting, bowling and an explainable
// "impact" score across several matches. Pure functions — the ball log is the source
// of truth, so every figure here is re-derived from the recorded balls (via
// calculateScore for the base figures, plus a ball walk for match-situation context).

import { calculateScore, formatOvers } from './scoring'
import { getDayKey } from '../db'

// Weights used by the impact score. Exported so the UI can explain the formula.
export const IMPACT_WEIGHTS = {
  perRun: 1,              // every run scored
  perRunAbovePar: 1,      // runs scored above (or below) par for the balls faced
  perPressureRun: 0.5,    // extra per run scored under pressure
  perWicket: 20,          // every bowler-credited wicket
  perRunSavedVsPar: 1,    // runs conceded below (or above) par for the balls bowled
  perKeyWicket: 10,       // extra for dismissing the batting side's top scorer
  chaseFinisher: 10,      // not out at the end of a successful chase
  winningRuns: 5,         // hit the winning runs
  winBonusRate: 0.2,      // +20% of a player's positive points in matches their team won
  chasePressureFactor: 1.25, // chase is "under pressure" when required rate > par × this
}

const BOWLER_CREDITED = new Set(['bowled', 'caught', 'lbw', 'stumped', 'hit wicket'])
const GENERIC_NAME = /^(bat|bowl|player)\s*\d+$/i

const round1 = n => Math.round(n * 10) / 10

export function strikeRate(runs, balls) {
  return balls > 0 ? (runs / balls) * 100 : 0
}

export function economy(runs, balls) {
  return balls > 0 ? runs / (balls / 6) : Infinity
}

function normalizeName(name) {
  return name.trim().replace(/\s+/g, ' ').toLowerCase()
}

// Players are matched across matches by name (case/space-insensitive). Unnamed slots
// ("Bat 3") can't be matched across matches, so they are qualified by team and role.
function identify(name, teamName, role, index) {
  const clean = (name || '').trim()
  if (clean && !GENERIC_NAME.test(clean)) {
    return { key: `n:${normalizeName(clean)}`, name: clean }
  }
  const slot = clean || `${role === 'bat' ? 'Bat' : 'Bowl'} ${index + 1}`
  return { key: `s:${normalizeName(teamName)}:${role}:${normalizeName(slot)}`, name: `${slot} (${teamName})` }
}

function batterIdentity(team, index) {
  return identify(team.players?.[index], team.name, 'bat', index)
}

// Bowler rows are keyed by the stored bowlerName (new balls) or the index (old balls).
function bowlerIdentity(team, key) {
  if (/^\d+$/.test(String(key))) {
    const index = Number(key)
    return identify(team.bowlingOrder?.[index] || team.players?.[index], team.name, 'bowl', index)
  }
  return identify(String(key), team.name, 'bowl', 0)
}

function ballBowlerKey(ball) {
  return ball.bowlerName !== undefined ? ball.bowlerName : ball.bowlerIndex
}

function battingRunsOf(ball) {
  return !ball.isExtra || ball.extraType === 'noBall' ? ball.runs : 0
}

function isLegal(ball) {
  return !ball.isExtra || (ball.extraType !== 'wide' && ball.extraType !== 'noBall')
}

// Which team batted in each innings; the v2 toss can put team B in first.
function inningsTeams(match) {
  const first = match.toss?.battingFirst === 'B' ? 'B' : 'A'
  const second = first === 'A' ? 'B' : 'A'
  const team = k => (k === 'A' ? match.teamA : match.teamB)
  const size = k => (k === 'A' ? (match.teamASize ?? match.playersPerSide) : (match.teamBSize ?? match.playersPerSide))
  return {
    1: { bat: team(first), bowl: team(second), batSize: size(first), batKey: first },
    2: { bat: team(second), bowl: team(first), batSize: size(second), batKey: second },
  }
}

// Winner of a completed match: 'A' | 'B' | 'tie' | null (not completed / no 2nd innings).
export function matchWinner(match, score1, score2) {
  if (match.status !== 'completed' || !score2) return null
  const teams = inningsTeams(match)
  if (score2.runs > score1.runs) return teams[2].batKey
  if (score2.runs < score1.runs) return teams[1].batKey
  return 'tie'
}

function newPlayer(id) {
  return {
    key: id.key,
    name: id.name,
    teams: new Set(),
    batting: { innings: 0, runs: 0, balls: 0, fours: 0, sixes: 0, notOuts: 0, dismissals: 0, best: null, entries: [] },
    bowling: { innings: 0, balls: 0, runs: 0, wickets: 0, best: null, entries: [] },
    impact: { total: 0, items: {} },
  }
}

function addImpact(player, id, label, points, detail) {
  if (!points) return
  const items = player.impact.items
  if (!items[id]) items[id] = { id, label, points: 0, details: [] }
  items[id].points += points
  if (detail) items[id].details.push(detail)
  player.impact.total += points
}

function betterBatting(a, b) {
  if (!a) return true
  if (b.runs !== a.runs) return b.runs > a.runs
  return b.balls < a.balls
}

function betterBowling(a, b) {
  if (!a) return true
  if (b.wickets !== a.wickets) return b.wickets > a.wickets
  return b.runs < a.runs
}

export function formatBattingFigure(e) {
  return `${e.runs}${e.notOut ? '*' : ''} (${e.balls})`
}

export function formatBowlingFigure(e) {
  return `${e.wickets}/${e.runs} (${formatOvers(e.balls)} ov)`
}

// entries: [{ match, balls: { 1: Ball[], 2: Ball[] } }]
export function buildSummary(entries) {
  const players = new Map()
  const get = id => {
    if (!players.has(id.key)) players.set(id.key, newPlayer(id))
    return players.get(id.key)
  }

  // Par: runs per legal ball across every included innings. Batting and bowling
  // figures are compared against it so a fast 20 outranks a slow 20.
  let parRuns = 0
  let parBalls = 0
  const prepared = entries.map(({ match, balls }) => {
    const b1 = balls?.[1] || []
    const b2 = balls?.[2] || []
    const s1 = calculateScore(b1)
    const s2 = b2.length ? calculateScore(b2) : null
    parRuns += s1.runs + (s2?.runs || 0)
    parBalls += s1.legalBalls + (s2?.legalBalls || 0)
    return { match, b: { 1: b1, 2: b2 }, s: { 1: s1, 2: s2 } }
  })
  const par = parBalls > 0 ? parRuns / parBalls : 1

  let completed = 0
  let inProgress = 0

  for (const { match, b, s } of prepared) {
    if (match.status === 'completed') completed++
    else inProgress++
    const teams = inningsTeams(match)
    const winner = matchWinner(match, s[1], s[2])
    const matchLabel = `${match.teamA.name} vs ${match.teamB.name}`
    // Positive points each player earned for each side in this match (for the win bonus).
    const matchPoints = new Map()

    const award = (player, team, id, label, points, detail) => {
      addImpact(player, id, label, points, detail)
      if (points > 0) {
        const k = `${player.key}|${team}`
        const cur = matchPoints.get(k) || { player, team, points: 0 }
        cur.points += points
        matchPoints.set(k, cur)
      }
    }

    for (const inn of [1, 2]) {
      const score = s[inn]
      const innBalls = b[inn]
      if (!score || innBalls.length === 0) continue
      const { bat, bowl, batSize } = teams[inn]
      const won = winner === teams[inn].batKey
      const opponent = bowl.name

      // --- Base batting figures (same numbers as the scorecard) ---
      const batterByIndex = {}
      for (const [idx, st] of Object.entries(score.batsmen)) {
        const id = batterIdentity(bat, Number(idx))
        const p = get(id)
        batterByIndex[idx] = p
        p.teams.add(bat.name)
        const notOut = st.howOut === 'not out'
        const entry = { matchLabel, opponent, runs: st.runs, balls: st.balls, fours: st.fours, sixes: st.sixes, notOut, howOut: st.howOut, won: winner === teams[inn].batKey }
        p.batting.innings++
        p.batting.runs += st.runs
        p.batting.balls += st.balls
        p.batting.fours += st.fours
        p.batting.sixes += st.sixes
        if (notOut) p.batting.notOuts++
        else p.batting.dismissals++
        if (betterBatting(p.batting.best, entry)) p.batting.best = entry
        p.batting.entries.push(entry)

        // Impact: runs and scoring rate vs par.
        award(p, bat.name, 'runs', 'Runs scored', st.runs * IMPACT_WEIGHTS.perRun, `${formatBattingFigure(entry)} vs ${opponent}`)
        const abovePar = round1((st.runs - st.balls * par) * IMPACT_WEIGHTS.perRunAbovePar)
        if (st.balls > 0) {
          award(p, bat.name, 'battingPar', 'Scoring rate vs par', abovePar,
            `${st.runs} off ${st.balls} vs par ${round1(st.balls * par)} (${opponent})`)
        }
      }

      // --- Base bowling figures ---
      const bowlerByKey = {}
      for (const [key, st] of Object.entries(score.bowlers)) {
        const id = bowlerIdentity(bowl, key)
        const p = get(id)
        bowlerByKey[key] = p
        p.teams.add(bowl.name)
        const entry = { matchLabel, opponent: bat.name, balls: st.balls, runs: st.runs, wickets: st.wickets, won: winner === (teams[inn].batKey === 'A' ? 'B' : 'A') }
        p.bowling.innings++
        p.bowling.balls += st.balls
        p.bowling.runs += st.runs
        p.bowling.wickets += st.wickets
        if (betterBowling(p.bowling.best, entry)) p.bowling.best = entry
        p.bowling.entries.push(entry)

        award(p, bowl.name, 'wickets', 'Wickets', st.wickets * IMPACT_WEIGHTS.perWicket,
          st.wickets ? `${formatBowlingFigure(entry)} vs ${bat.name}` : null)
        if (st.balls > 0) {
          const saved = round1((st.balls * par - st.runs) * IMPACT_WEIGHTS.perRunSavedVsPar)
          award(p, bowl.name, 'bowlingPar', 'Runs saved vs par', saved,
            `${st.runs} off ${formatOvers(st.balls)} ov vs par ${round1(st.balls * par)} (${bat.name})`)
        }
      }

      // --- Match situation: pressure runs, key wickets, finishing a chase ---
      const pressureWickets = Math.max(2, Math.floor(((batSize || 2) - 1) / 2))
      const target = inn === 2 ? s[1].runs + 1 : null
      const totalBalls = (match.totalOvers || 0) * 6
      const topScore = Math.max(0, ...Object.values(score.batsmen).map(x => x.runs))
      const pressureRuns = {}
      let runs = 0
      let wickets = 0
      let legal = 0
      for (const ball of innBalls) {
        const credited = battingRunsOf(ball)
        if (credited > 0 && ball.batsmanIndex != null) {
          const wicketsPressure = wickets >= pressureWickets
          let chasePressure = false
          if (target != null && totalBalls > legal) {
            const required = (target - runs) / (totalBalls - legal)
            chasePressure = required > par * IMPACT_WEIGHTS.chasePressureFactor
          }
          if (wicketsPressure || chasePressure) {
            const k = ball.batsmanIndex
            if (!pressureRuns[k]) pressureRuns[k] = { runs: 0, wickets: false, chase: false }
            pressureRuns[k].runs += credited
            pressureRuns[k].wickets ||= wicketsPressure
            pressureRuns[k].chase ||= chasePressure
          }
        }
        if (ball.isWicket) {
          const outIdx = ball.outBatsmanIndex ?? ball.batsmanIndex
          const outStats = score.batsmen[outIdx]
          const bowlerP = bowlerByKey[ballBowlerKey(ball)]
          const credit = ball.dismissalType == null || BOWLER_CREDITED.has(ball.dismissalType)
          if (bowlerP && credit && outStats && outStats.runs >= 10 && outStats.runs === topScore) {
            const victim = batterIdentity(bat, Number(outIdx)).name
            award(bowlerP, bowl.name, 'keyWickets', 'Key wickets', IMPACT_WEIGHTS.perKeyWicket,
              `Dismissed ${victim} (${outStats.runs}, top scorer for ${bat.name})`)
          }
          wickets++
        }
        runs += ball.runs + (ball.extraRuns || 0)
        if (isLegal(ball)) legal++
      }
      for (const [idx, pr] of Object.entries(pressureRuns)) {
        const p = batterByIndex[idx]
        if (!p) continue
        const why = [pr.wickets && `${pressureWickets}+ wickets down`, pr.chase && 'required rate above par'].filter(Boolean).join(' / ')
        award(p, bat.name, 'pressure', 'Runs under pressure', pr.runs * IMPACT_WEIGHTS.perPressureRun,
          `${pr.runs} runs with ${why} vs ${opponent}`)
      }

      // Finishing a successful chase.
      if (inn === 2 && won) {
        for (const [idx, st] of Object.entries(score.batsmen)) {
          if (st.howOut === 'not out' && batterByIndex[idx]) {
            award(batterByIndex[idx], bat.name, 'finisher', 'Finished the chase', IMPACT_WEIGHTS.chaseFinisher,
              `${st.runs}* (${st.balls}) to win vs ${opponent}`)
          }
        }
        const last = innBalls[innBalls.length - 1]
        if (last && battingRunsOf(last) > 0 && batterByIndex[last.batsmanIndex]) {
          award(batterByIndex[last.batsmanIndex], bat.name, 'winningRuns', 'Hit the winning runs', IMPACT_WEIGHTS.winningRuns,
            `vs ${opponent}`)
        }
      }
    }

    // Contributions in a win are worth a bit more.
    if (winner && winner !== 'tie') {
      const winningTeam = winner === 'A' ? match.teamA.name : match.teamB.name
      for (const { player, team, points } of matchPoints.values()) {
        if (team !== winningTeam) continue
        const bonus = round1(points * IMPACT_WEIGHTS.winBonusRate)
        addImpact(player, 'winBonus', 'Contribution in wins', bonus,
          `+${Math.round(IMPACT_WEIGHTS.winBonusRate * 100)}% of ${round1(points)} pts in ${matchLabel}`)
      }
    }
  }

  const list = [...players.values()].map(p => ({
    ...p,
    teams: [...p.teams],
    impact: {
      total: round1(p.impact.total),
      items: Object.values(p.impact.items)
        .map(i => ({ ...i, points: round1(i.points) }))
        .filter(i => i.points !== 0)
        .sort((a, b) => Math.abs(b.points) - Math.abs(a.points)),
    },
  }))

  const batting = rankBatting(list.filter(p => p.batting.innings > 0))
  const bowling = rankBowling(list.filter(p => p.bowling.balls > 0))
  const impact = [...list]
    .filter(p => p.batting.innings > 0 || p.bowling.balls > 0)
    .sort((a, b) => b.impact.total - a.impact.total || a.name.localeCompare(b.name))

  return {
    par,
    matchCount: entries.length,
    completed,
    inProgress,
    batting,
    bowling,
    impact,
    bestBatsman: batting[0] && batting[0].batting.runs > 0 ? batting[0] : null,
    bestBowler: bowling[0] && bowling[0].bowling.wickets > 0 ? bowling[0] : null,
    impactPlayer: impact[0] && impact[0].impact.total > 0 ? impact[0] : null,
  }
}

// Runs (desc), then strike rate (desc), then fewer dismissals, then name.
export function rankBatting(list) {
  return [...list].sort((a, b) =>
    b.batting.runs - a.batting.runs ||
    strikeRate(b.batting.runs, b.batting.balls) - strikeRate(a.batting.runs, a.batting.balls) ||
    a.batting.dismissals - b.batting.dismissals ||
    a.name.localeCompare(b.name))
}

// Wickets (desc), then economy (asc), then fewer runs, then name.
export function rankBowling(list) {
  return [...list].sort((a, b) =>
    b.bowling.wickets - a.bowling.wickets ||
    economy(a.bowling.runs, a.bowling.balls) - economy(b.bowling.runs, b.bowling.balls) ||
    a.bowling.runs - b.bowling.runs ||
    a.name.localeCompare(b.name))
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

// One sentence on why the leader beat the runner-up, following the ranking order.
export function battingReason(ranked) {
  const [a, b] = ranked
  if (!a) return ''
  const sr = p => strikeRate(p.batting.runs, p.batting.balls).toFixed(1)
  if (!b) return `Only batsman with runs: ${a.batting.runs}.`
  if (a.batting.runs !== b.batting.runs) {
    return `Most runs: ${a.batting.runs}, ${a.batting.runs - b.batting.runs} more than ${b.name} (${b.batting.runs}).`
  }
  if (sr(a) !== sr(b)) {
    return `Level with ${b.name} on ${plural(a.batting.runs, 'run')}; higher strike rate (${sr(a)} vs ${sr(b)}).`
  }
  return `Level with ${b.name} on ${plural(a.batting.runs, 'run')} and strike rate ${sr(a)}; dismissed fewer times (${a.batting.dismissals} vs ${b.batting.dismissals}).`
}

export function bowlingReason(ranked) {
  const [a, b] = ranked
  if (!a) return ''
  const ec = p => economy(p.bowling.runs, p.bowling.balls).toFixed(2)
  if (!b) return `Only bowler with wickets: ${a.bowling.wickets}.`
  if (a.bowling.wickets !== b.bowling.wickets) {
    return `Most wickets: ${a.bowling.wickets}, ${a.bowling.wickets - b.bowling.wickets} more than ${b.name} (${b.bowling.wickets}).`
  }
  if (ec(a) !== ec(b)) {
    return `Level with ${b.name} on ${plural(a.bowling.wickets, 'wicket')}; better economy (${ec(a)} vs ${ec(b)}).`
  }
  return `Level with ${b.name} on ${plural(a.bowling.wickets, 'wicket')} and economy ${ec(a)}; conceded fewer runs (${a.bowling.runs} vs ${b.bowling.runs}).`
}

export function impactReason(ranked) {
  const [a, b] = ranked
  if (!a) return ''
  const top = a.impact.items.filter(i => i.points > 0).slice(0, 2).map(i => i.label.toLowerCase())
  const lead = b ? `, ${round1(a.impact.total - b.impact.total)} ahead of ${b.name}` : ''
  return `${a.impact.total} impact points${lead}. Biggest contributions: ${top.join(' and ')}.`
}

export const fmtSR = (runs, balls) => (balls > 0 ? strikeRate(runs, balls).toFixed(1) : '-')
export const fmtEcon = (runs, balls) => (balls > 0 ? economy(runs, balls).toFixed(2) : '-')

export const matchDay = match => match.dayKey || getDayKey(match.date)

// Same grouping as MatchList: a tournament groups its matches across days; a plain
// match day groups the non-tournament matches of that day.
export function matchesInGroup(matches, group) {
  if (group.type === 'tournament') return matches.filter(m => m.tournamentName === group.value)
  return matches.filter(m => !m.tournamentName && matchDay(m) === group.value)
}

// Plain-text summary for WhatsApp / clipboard.
export function summaryShareText(title, summary) {
  const lines = [`*${title} — Summary*`, `${summary.matchCount} match${summary.matchCount !== 1 ? 'es' : ''}`, '']
  if (summary.bestBatsman) {
    const b = summary.bestBatsman.batting
    lines.push(`🏏 Best batsman: ${summary.bestBatsman.name} — ${b.runs} runs (${b.balls} balls, SR ${fmtSR(b.runs, b.balls)})`)
  }
  if (summary.bestBowler) {
    const b = summary.bestBowler.bowling
    lines.push(`🎯 Best bowler: ${summary.bestBowler.name} — ${b.wickets}/${b.runs} (${formatOvers(b.balls)} ov, econ ${fmtEcon(b.runs, b.balls)})`)
  }
  if (summary.impactPlayer) {
    lines.push(`⭐ Impact player: ${summary.impactPlayer.name} — ${summary.impactPlayer.impact.total} pts`)
  }
  lines.push('', 'Top batsmen:')
  rankBatting(summary.batting).slice(0, 5).forEach((p, i) => {
    lines.push(`${i + 1}. ${p.name} ${p.batting.runs} (${p.batting.balls}) SR ${fmtSR(p.batting.runs, p.batting.balls)}`)
  })
  lines.push('', 'Top bowlers:')
  rankBowling(summary.bowling).slice(0, 5).forEach((p, i) => {
    lines.push(`${i + 1}. ${p.name} ${p.bowling.wickets}/${p.bowling.runs} (${formatOvers(p.bowling.balls)} ov)`)
  })
  return lines.join('\n')
}

