import { useEffect, useMemo, useState } from 'react'
import { getAllMatches, getBalls } from '../db'
import { formatOvers } from '../utils/scoring'
import {
  buildSummary,
  rankBatting,
  rankBowling,
  battingReason,
  bowlingReason,
  impactReason,
  strikeRate,
  economy,
  formatBattingFigure,
  formatBowlingFigure,
  IMPACT_WEIGHTS,
  matchesInGroup,
  matchDay,
  summaryShareText,
  fmtSR,
  fmtEcon,
} from '../utils/tournamentStats'
import Icon from './Icon'

function formatDay(dayKey) {
  const [y, m, d] = dayKey.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })
}

const fmtPts = n => (n > 0 ? `+${n}` : `${n}`)

// Impact items grouped into the columns of the impact table.
const CONTENDER_LIMIT = 10

const IMPACT_COLUMNS = {
  bat: ['runs', 'battingPar'],
  bowl: ['wickets', 'bowlingPar'],
  situation: ['pressure', 'keyWickets', 'finisher', 'winningRuns'],
  win: ['winBonus'],
}
const sumItems = (player, ids) => Math.round(player.impact.items.filter(i => ids.includes(i.id)).reduce((t, i) => t + i.points, 0) * 10) / 10

const BATTING_SORTS = {
  rank: list => rankBatting(list),
  runs: list => [...list].sort((a, b) => b.batting.runs - a.batting.runs),
  sr: list => [...list].sort((a, b) => strikeRate(b.batting.runs, b.batting.balls) - strikeRate(a.batting.runs, a.batting.balls)),
  sixes: list => [...list].sort((a, b) => b.batting.sixes - a.batting.sixes),
  fours: list => [...list].sort((a, b) => b.batting.fours - a.batting.fours),
}

const BOWLING_SORTS = {
  rank: list => rankBowling(list),
  wickets: list => [...list].sort((a, b) => b.bowling.wickets - a.bowling.wickets),
  econ: list => [...list].sort((a, b) => economy(a.bowling.runs, a.bowling.balls) - economy(b.bowling.runs, b.bowling.balls)),
  overs: list => [...list].sort((a, b) => b.bowling.balls - a.bowling.balls),
}

function SortHeader({ label, sortKey, current, onSort, title }) {
  const active = current === sortKey
  return (
    <th aria-sort={active ? 'descending' : 'none'}>
      <button className={`sort-btn${active ? ' active' : ''}`} onClick={() => onSort(active ? 'rank' : sortKey)} title={title}>
        {label}{active ? ' ▼' : ''}
      </button>
    </th>
  )
}

export default function TournamentSummary({ group, onBack }) {
  const [entries, setEntries] = useState(null)
  const [day, setDay] = useState('all')
  const [tab, setTab] = useState('batting')
  const [battingSort, setBattingSort] = useState('rank')
  const [bowlingSort, setBowlingSort] = useState('rank')
  const [expanded, setExpanded] = useState(null)
  const [showFormula, setShowFormula] = useState(false)
  const [showAll, setShowAll] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load() {
      const matches = matchesInGroup(await getAllMatches(), group)
      const loaded = []
      for (const match of [...matches].reverse()) { // oldest first
        loaded.push({ match, balls: { 1: await getBalls(match.id, 1), 2: await getBalls(match.id, 2) } })
      }
      if (!cancelled) setEntries(loaded)
    }
    load()
    return () => { cancelled = true }
  }, [group])

  const days = useMemo(() => [...new Set((entries || []).map(e => matchDay(e.match)))].sort(), [entries])
  const summary = useMemo(() => {
    if (!entries) return null
    return buildSummary(day === 'all' ? entries : entries.filter(e => matchDay(e.match) === day))
  }, [entries, day])

  if (!summary) return <div className="container">Loading...</div>

  const toggle = key => setExpanded(prev => (prev === key ? null : key))
  // Each tab lists the top contenders; the rest are one tap away.
  const limit = list => (showAll ? list : list.slice(0, CONTENDER_LIMIT))
  const batting = limit(BATTING_SORTS[battingSort](summary.batting))
  const bowling = limit(BOWLING_SORTS[bowlingSort](summary.bowling))
  const impact = limit(summary.impact)
  const tabTotal = { batting: summary.batting.length, bowling: summary.bowling.length, impact: summary.impact.length }[tab]

  function contendersHeading(noun) {
    const shown = Math.min(tabTotal, showAll ? tabTotal : CONTENDER_LIMIT)
    return (
      <h3 className="contenders-heading">
        {showAll || tabTotal <= CONTENDER_LIMIT ? `All ${tabTotal} ${noun}` : `Top ${shown} contenders`}
        {tabTotal > CONTENDER_LIMIT && <small> of {tabTotal} {noun}</small>}
      </h3>
    )
  }
  const hasData = summary.batting.length > 0 || summary.bowling.length > 0

  function share() {
    const text = summaryShareText(group.title, summary)
    if (navigator.share) {
      navigator.share({ title: `${group.title} — Summary`, text }).catch(() => {})
    } else if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(text).then(() => alert('Summary copied to clipboard!'), () => {})
    }
  }

  return (
    <div className="container">
      <div className="header">
        <button className="back-btn" onClick={onBack}>&larr;</button>
        <h2>Summary</h2>
        <button className="header-home" onClick={onBack} aria-label="Home" title="Home">
          <Icon name="home" size={22} label="Home" />
        </button>
      </div>

      <div className="summary-title">
        <strong>{group.title}</strong>
        <small>
          {summary.matchCount} match{summary.matchCount !== 1 ? 'es' : ''}
          {summary.inProgress > 0 && ` · ${summary.completed} completed · ${summary.inProgress} in progress`}
        </small>
      </div>

      {days.length > 1 && (
        <div className="summary-chips" role="group" aria-label="Filter by day">
          <button className={day === 'all' ? 'selected' : ''} onClick={() => setDay('all')}>All days</button>
          {days.map(d => (
            <button key={d} className={day === d ? 'selected' : ''} onClick={() => setDay(d)}>{formatDay(d)}</button>
          ))}
        </div>
      )}

      {!hasData ? (
        <p className="summary-empty">No deliveries recorded yet.</p>
      ) : (
        <>
          <div className="summary-awards">
            {summary.bestBatsman && (
              <div className="card award-card">
                <span className="award-label">🏏 Best Batsman</span>
                <strong className="award-name">{summary.bestBatsman.name}</strong>
                <span className="award-figure">
                  {summary.bestBatsman.batting.runs} runs · {summary.bestBatsman.batting.balls} balls · SR {fmtSR(summary.bestBatsman.batting.runs, summary.bestBatsman.batting.balls)}
                </span>
                <p className="award-reason">{battingReason(rankBatting(summary.batting))}</p>
              </div>
            )}
            {summary.bestBowler && (
              <div className="card award-card">
                <span className="award-label">🎯 Best Bowler</span>
                <strong className="award-name">{summary.bestBowler.name}</strong>
                <span className="award-figure">
                  {summary.bestBowler.bowling.wickets} wkt{summary.bestBowler.bowling.wickets === 1 ? '' : 's'} · {summary.bestBowler.bowling.runs} runs · {formatOvers(summary.bestBowler.bowling.balls)} ov · Econ {fmtEcon(summary.bestBowler.bowling.runs, summary.bestBowler.bowling.balls)}
                </span>
                <p className="award-reason">{bowlingReason(rankBowling(summary.bowling))}</p>
              </div>
            )}
            {summary.impactPlayer && (
              <div className="card award-card">
                <span className="award-label">⭐ Impact Player</span>
                <strong className="award-name">{summary.impactPlayer.name}</strong>
                <span className="award-figure">{summary.impactPlayer.impact.total} impact points</span>
                <p className="award-reason">{impactReason(summary.impact)}</p>
                <ul className="breakdown-list" aria-label="Impact breakdown">
                  {summary.impactPlayer.impact.items.map(item => (
                    <li key={item.id}>
                      <span>{item.label}</span>
                      <strong className={item.points < 0 ? 'neg' : ''}>{fmtPts(item.points)}</strong>
                      {item.details.length > 0 && <small>{item.details.join(' · ')}</small>}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          <div className="summary-tabs" role="tablist">
            {[['batting', 'Batting'], ['bowling', 'Bowling'], ['impact', 'Impact']].map(([key, label]) => (
              <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'selected' : ''} onClick={() => { setTab(key); setExpanded(null); setShowAll(false) }}>
                {label}
              </button>
            ))}
          </div>

          {tab === 'batting' && (
            <div className="summary-table-wrap">
              {contendersHeading('batsmen')}
              <p className="summary-hint">Ranked by runs, then strike rate, then fewer dismissals. Tap a header to sort, tap a player for match-by-match scores.</p>
              <table className="scorecard-table summary-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <th>Inn</th>
                    <SortHeader label="R" sortKey="runs" current={battingSort} onSort={setBattingSort} title="Sort by runs" />
                    <th>B</th>
                    <SortHeader label="SR" sortKey="sr" current={battingSort} onSort={setBattingSort} title="Sort by strike rate" />
                    <SortHeader label="4s" sortKey="fours" current={battingSort} onSort={setBattingSort} title="Sort by fours" />
                    <SortHeader label="6s" sortKey="sixes" current={battingSort} onSort={setBattingSort} title="Sort by sixes" />
                    <th>HS</th>
                  </tr>
                </thead>
                <tbody>
                  {batting.map((p, i) => {
                    const key = `bat:${p.key}`
                    return [
                      <tr key={key} className="summary-row" onClick={() => toggle(key)} aria-expanded={expanded === key}>
                        <td>{i + 1}</td>
                        <td>{p.name}</td>
                        <td>{p.batting.innings}</td>
                        <td><strong>{p.batting.runs}</strong></td>
                        <td>{p.batting.balls}</td>
                        <td>{fmtSR(p.batting.runs, p.batting.balls)}</td>
                        <td>{p.batting.fours}</td>
                        <td>{p.batting.sixes}</td>
                        <td>{p.batting.best ? formatBattingFigure(p.batting.best) : '-'}</td>
                      </tr>,
                      expanded === key && (
                        <tr key={`${key}:detail`} className="summary-detail">
                          <td colSpan={9}>
                            <ul>
                              {p.batting.entries.map((e, j) => (
                                <li key={j}>{e.matchLabel}: <strong>{formatBattingFigure(e)}</strong> {e.notOut ? 'not out' : e.howOut}{e.won ? ' · won' : ''}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ),
                    ]
                  })}
                </tbody>
              </table>
              {tabTotal > CONTENDER_LIMIT && (
                <button className="btn btn-secondary summary-showall" onClick={() => { setShowAll(v => !v); setExpanded(null) }}>
                  {showAll ? `Show top ${CONTENDER_LIMIT} only` : `Show all ${tabTotal}`}
                </button>
              )}
            </div>
          )}

          {tab === 'bowling' && (
            <div className="summary-table-wrap">
              {contendersHeading('bowlers')}
              <p className="summary-hint">Ranked by wickets, then economy, then fewer runs conceded. Tap a header to sort, tap a player for match-by-match figures.</p>
              <table className="scorecard-table summary-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <SortHeader label="O" sortKey="overs" current={bowlingSort} onSort={setBowlingSort} title="Sort by overs" />
                    <th>R</th>
                    <SortHeader label="W" sortKey="wickets" current={bowlingSort} onSort={setBowlingSort} title="Sort by wickets" />
                    <SortHeader label="Econ" sortKey="econ" current={bowlingSort} onSort={setBowlingSort} title="Sort by economy" />
                    <th>Best</th>
                  </tr>
                </thead>
                <tbody>
                  {bowling.map((p, i) => {
                    const key = `bowl:${p.key}`
                    return [
                      <tr key={key} className="summary-row" onClick={() => toggle(key)} aria-expanded={expanded === key}>
                        <td>{i + 1}</td>
                        <td>{p.name}</td>
                        <td>{formatOvers(p.bowling.balls)}</td>
                        <td>{p.bowling.runs}</td>
                        <td><strong>{p.bowling.wickets}</strong></td>
                        <td>{fmtEcon(p.bowling.runs, p.bowling.balls)}</td>
                        <td>{p.bowling.best ? `${p.bowling.best.wickets}/${p.bowling.best.runs}` : '-'}</td>
                      </tr>,
                      expanded === key && (
                        <tr key={`${key}:detail`} className="summary-detail">
                          <td colSpan={7}>
                            <ul>
                              {p.bowling.entries.map((e, j) => (
                                <li key={j}>{e.matchLabel}: <strong>{formatBowlingFigure(e)}</strong>{e.won ? ' · won' : ''}</li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ),
                    ]
                  })}
                </tbody>
              </table>
              {tabTotal > CONTENDER_LIMIT && (
                <button className="btn btn-secondary summary-showall" onClick={() => { setShowAll(v => !v); setExpanded(null) }}>
                  {showAll ? `Show top ${CONTENDER_LIMIT} only` : `Show all ${tabTotal}`}
                </button>
              )}
            </div>
          )}

          {tab === 'impact' && (
            <div className="summary-table-wrap">
              {contendersHeading('players')}
              <p className="summary-hint">Batting and bowling figures alongside the points they earned. Tap a player to see where every point came from.</p>
              <table className="scorecard-table summary-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Player</th>
                    <th title="Runs (balls) and strike rate">Batting</th>
                    <th title="Wickets/runs (overs) and economy">Bowling</th>
                    <th title="Runs + scoring rate vs par">Bat</th>
                    <th title="Wickets + runs saved vs par">Bowl</th>
                    <th title="Pressure runs, key wickets, finishing">Clutch</th>
                    <th title="Bonus for contributions in wins">Win</th>
                    <th>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {impact.map((p, i) => {
                    const key = `imp:${p.key}`
                    return [
                      <tr key={key} className="summary-row" onClick={() => toggle(key)} aria-expanded={expanded === key}>
                        <td>{i + 1}</td>
                        <td>{p.name}</td>
                        <td>{p.batting.innings > 0 ? `${p.batting.runs} (${p.batting.balls}) · SR ${fmtSR(p.batting.runs, p.batting.balls)}` : '-'}</td>
                        <td>{p.bowling.balls > 0 ? `${p.bowling.wickets}/${p.bowling.runs} (${formatOvers(p.bowling.balls)}) · Econ ${fmtEcon(p.bowling.runs, p.bowling.balls)}` : '-'}</td>
                        <td>{sumItems(p, IMPACT_COLUMNS.bat)}</td>
                        <td>{sumItems(p, IMPACT_COLUMNS.bowl)}</td>
                        <td>{sumItems(p, IMPACT_COLUMNS.situation)}</td>
                        <td>{sumItems(p, IMPACT_COLUMNS.win)}</td>
                        <td><strong>{p.impact.total}</strong></td>
                      </tr>,
                      expanded === key && (
                        <tr key={`${key}:detail`} className="summary-detail">
                          <td colSpan={9}>
                            <ul className="breakdown-list">
                              {p.impact.items.map(item => (
                                <li key={item.id}>
                                  <span>{item.label}</span>
                                  <strong className={item.points < 0 ? 'neg' : ''}>{fmtPts(item.points)}</strong>
                                  {item.details.length > 0 && <small>{item.details.join(' · ')}</small>}
                                </li>
                              ))}
                            </ul>
                          </td>
                        </tr>
                      ),
                    ]
                  })}
                </tbody>
              </table>
              {tabTotal > CONTENDER_LIMIT && (
                <button className="btn btn-secondary summary-showall" onClick={() => { setShowAll(v => !v); setExpanded(null) }}>
                  {showAll ? `Show top ${CONTENDER_LIMIT} only` : `Show all ${tabTotal}`}
                </button>
              )}

              <button className="btn btn-secondary summary-formula-btn" onClick={() => setShowFormula(v => !v)} aria-expanded={showFormula}>
                {showFormula ? 'Hide' : 'How is impact calculated?'}
              </button>
              {showFormula && (
                <div className="card summary-formula">
                  <p>
                    Impact rewards changing the result, not just volume. <strong>Par</strong> is the average
                    scoring rate across these matches: <strong>{summary.par.toFixed(2)} runs per ball</strong>.
                  </p>
                  <ul>
                    <li><strong>Runs:</strong> +{IMPACT_WEIGHTS.perRun} per run.</li>
                    <li><strong>Scoring rate vs par:</strong> runs minus (balls faced × par). Fast scoring earns points, slow scoring loses them.</li>
                    <li><strong>Runs under pressure:</strong> +{IMPACT_WEIGHTS.perPressureRun} per run scored with half the side's wickets down (at least 2), or in a chase when the required rate is above {IMPACT_WEIGHTS.chasePressureFactor}× par.</li>
                    <li><strong>Wickets:</strong> +{IMPACT_WEIGHTS.perWicket} each (bowled, caught, LBW, stumped, hit wicket).</li>
                    <li><strong>Runs saved vs par:</strong> (balls bowled × par) minus runs conceded.</li>
                    <li><strong>Key wickets:</strong> +{IMPACT_WEIGHTS.perKeyWicket} for dismissing the batting side's top scorer (10+ runs).</li>
                    <li><strong>Finished the chase:</strong> +{IMPACT_WEIGHTS.chaseFinisher} for being not out when a chase is won; <strong>winning runs</strong> +{IMPACT_WEIGHTS.winningRuns}.</li>
                    <li><strong>Contribution in wins:</strong> +{Math.round(IMPACT_WEIGHTS.winBonusRate * 100)}% of the points earned in a match the player's side won.</li>
                  </ul>
                  <p className="summary-hint">
                    Players are matched across matches by name. Catches and run-outs aren't recorded per fielder, so fielding isn't counted.
                  </p>
                </div>
              )}
            </div>
          )}

          <button className="btn btn-whatsapp summary-share" onClick={share}>
            <Icon name="share" /> Share Summary
          </button>
        </>
      )}
    </div>
  )
}
