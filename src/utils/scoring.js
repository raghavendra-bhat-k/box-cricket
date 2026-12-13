// Dismissals credited to the bowler. Run out, retired, obstructing the field and
// timed out are charged to the team only (not the bowler). A null/undefined type
// is treated as bowler-credited for backward compatibility with legacy balls.
const BOWLER_CREDITED_DISMISSALS = new Set([
  'bowled', 'caught', 'lbw', 'stumped', 'hit wicket',
])

// Deliveries a dismissal can legally happen on (Laws of Cricket). Bowled, caught and
// LBW need a fair delivery; stumped and hit wicket can also happen off a wide; a run
// out can happen off a wide or a no-ball.
export const WICKET_DELIVERIES = {
  'bowled': ['legal'],
  'caught': ['legal'],
  'lbw': ['legal'],
  'stumped': ['legal', 'wide'],
  'hit wicket': ['legal', 'wide'],
  'run out': ['legal', 'wide', 'noBall'],
}

export function wicketDeliveryOptions(dismissalType) {
  return WICKET_DELIVERIES[dismissalType] || ['legal']
}

// Builds the run/extra fields of a wicket ball for the chosen delivery, following the
// same shapes as ordinary extras so calculateScore/restoreStateFromBalls need no
// special cases:
//  - legal:  the completed runs go to the batsman (existing behavior)
//  - wide:   1 penalty + completed runs, all as wide extras (not a legal ball)
//  - noBall: 1 penalty extra + completed runs to the batsman (not a legal ball)
// An unsupported delivery for the dismissal type falls back to a legal ball.
export function buildWicketBall({ dismissalType, delivery = 'legal', runs = 0 }) {
  const d = wicketDeliveryOptions(dismissalType).includes(delivery) ? delivery : 'legal'
  if (d === 'wide') {
    return { runs: 0, isExtra: true, extraType: 'wide', extraRuns: 1 + runs }
  }
  if (d === 'noBall') {
    return { runs, swapRuns: runs, isExtra: true, extraType: 'noBall', extraRuns: 1 }
  }
  return { runs, isExtra: false, extraType: null, extraRuns: 0 }
}

export function calculateScore(balls) {
  let runs = 0;
  let wickets = 0;
  let legalBalls = 0;
  let extras = { wides: 0, noBalls: 0, byes: 0, legByes: 0 };
  const batsmen = {};
  const bowlers = {};

  for (const ball of balls) {
    const totalRuns = ball.runs + (ball.extraRuns || 0);
    runs += totalRuns;

    if (ball.isExtra) {
      if (ball.extraType === 'wide') {
        extras.wides += totalRuns;
        // wide doesn't count as legal ball
      } else if (ball.extraType === 'noBall') {
        extras.noBalls += (ball.extraRuns || 0);
        // no ball doesn't count as legal ball
      } else {
        // bye/legBye is a legal ball
        if (ball.extraType === 'bye') extras.byes += ball.runs;
        if (ball.extraType === 'legBye') extras.legByes += ball.runs;
        legalBalls++;
      }
    } else {
      legalBalls++;
    }

    if (ball.isWicket) wickets++;

    // Track batsman stats
    const batKey = ball.batsmanIndex;
    if (batKey !== undefined) {
      if (!batsmen[batKey]) {
        batsmen[batKey] = { runs: 0, balls: 0, fours: 0, sixes: 0, howOut: 'not out' };
      }
      if (!ball.isExtra || ball.extraType === 'noBall') {
        batsmen[batKey].runs += ball.runs;
      }
      // Count ball faced (not on wides)
      if (!ball.isExtra || ball.extraType !== 'wide') {
        batsmen[batKey].balls++;
      }
      if ((!ball.isExtra || ball.extraType === 'noBall') && ball.runs === 4) batsmen[batKey].fours++;
      if ((!ball.isExtra || ball.extraType === 'noBall') && ball.runs === 6) batsmen[batKey].sixes++;
    }

    // Attribute the dismissal to whoever was out — for run-outs this can be the
    // non-striker, so use outBatsmanIndex when present (falls back to the striker).
    if (ball.isWicket) {
      const outKey = ball.outBatsmanIndex ?? ball.batsmanIndex;
      if (outKey !== undefined) {
        if (!batsmen[outKey]) {
          batsmen[outKey] = { runs: 0, balls: 0, fours: 0, sixes: 0, howOut: 'not out' };
        }
        batsmen[outKey].howOut = ball.dismissalType || 'out';
      }
    }

    // Track bowler stats — key by name when available for unified multi-spell rows
    const bowlKey = ball.bowlerName !== undefined ? ball.bowlerName : ball.bowlerIndex;
    if (bowlKey !== undefined) {
      if (!bowlers[bowlKey]) {
        bowlers[bowlKey] = { balls: 0, runs: 0, wickets: 0, index: ball.bowlerIndex };
      }
      bowlers[bowlKey].runs += totalRuns;
      if (!ball.isExtra || (ball.extraType !== 'wide' && ball.extraType !== 'noBall')) {
        bowlers[bowlKey].balls++;
      }
      if (ball.isWicket && (ball.dismissalType == null || BOWLER_CREDITED_DISMISSALS.has(ball.dismissalType))) {
        bowlers[bowlKey].wickets++;
      }
    }
  }

  const overs = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;

  return { runs, wickets, legalBalls, overs, ballsInOver, extras, batsmen, bowlers };
}

export function formatOvers(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function calculateRR(runs, legalBalls) {
  if (legalBalls === 0) return '0.00';
  const overs = legalBalls / 6;
  return (runs / overs).toFixed(2);
}

export function calculateRequiredRR(target, currentRuns, legalBalls, totalOvers) {
  const totalBalls = totalOvers * 6;
  const remainingBalls = totalBalls - legalBalls;
  if (remainingBalls <= 0) return '-';
  const remainingOvers = remainingBalls / 6;
  const runsNeeded = target - currentRuns;
  return (runsNeeded / remainingOvers).toFixed(2);
}

export function getCurrentOver(balls) {
  // Get balls in the current (last) over
  let legalCount = 0;
  const currentOverBalls = [];

  for (let i = balls.length - 1; i >= 0; i--) {
    const b = balls[i];
    if (!b.isExtra || (b.extraType !== 'wide' && b.extraType !== 'noBall')) {
      legalCount++;
    }
    // We're working backwards; once we've gone past 6 legal balls
    // from the end, the rest belongs to previous overs
    currentOverBalls.unshift(b);
    if (legalCount >= 6) break;
  }

  // Actually we need to find where the current over starts
  // Simpler: count legal balls total, find over boundary
  let totalLegal = 0;
  for (const b of balls) {
    if (!b.isExtra || (b.extraType !== 'wide' && b.extraType !== 'noBall')) {
      totalLegal++;
    }
  }
  const completedOvers = Math.floor(totalLegal / 6);
  const overStart = completedOvers * 6;

  // Walk through balls counting legal deliveries to find the start index
  let legal = 0;
  let startIdx = 0;
  for (let i = 0; i < balls.length; i++) {
    if (legal >= overStart) {
      startIdx = i;
      break;
    }
    const b = balls[i];
    if (!b.isExtra || (b.extraType !== 'wide' && b.extraType !== 'noBall')) {
      legal++;
    }
    startIdx = i + 1;
  }

  return balls.slice(startIdx);
}

export function ballDisplay(ball) {
  const prefix = ball.extraType === 'wide' ? 'Wd' :
                 ball.extraType === 'noBall' ? 'Nb' :
                 ball.extraType === 'bye' ? 'B' : 'Lb';
  if (ball.isWicket) {
    // Wicket off a wide/no-ball (stumped/run out) shows the extra too, e.g. "Wd1+W".
    if (ball.isExtra) return `${prefix}${ball.runs + (ball.extraRuns || 0)}+W`;
    return ball.runs > 0 ? `W${ball.runs}` : 'W';
  }
  if (ball.isExtra) {
    return `${prefix}${ball.runs + (ball.extraRuns || 0)}`;
  }
  if (ball.runs === 0) return '.';
  return String(ball.runs);
}

// Lowest batting index that is neither out nor currently at the crease. Used as a
// best-effort fallback for the incoming batsman only when it wasn't persisted on
// the ball (older data) — skips batsmen who are already out (unlike a naive max+1).
export function nextAvailableBatsman(s, ns, outSet) {
  let i = 0
  while (i === s || i === ns || outSet.has(i)) i++
  return i
}

// The bowling rotation for a team: its bowlingOrder (or player list) padded to the
// team size, so unnamed slots ("Bowl 4") still take their turn. Names added beyond
// the team size extend the rotation instead of being dropped.
export function bowlingRotation(team, size = 0) {
  const base = team?.bowlingOrder?.length ? team.bowlingOrder : (team?.players || [])
  const len = Math.max(size || 0, base.length)
  return Array.from({ length: len }, (_, i) => base[i] || '')
}

const normName = n => (n || '').trim().toLowerCase()

// Default bowler for the next over. Moves to the next slot in the rotation, wraps
// back to the first bowler after the last one (instead of running off the end into
// "Bowl 9"), and never suggests the bowler who just bowled the over — even if older
// data left that bowler's name in two slots. Without a rotation it keeps the legacy
// behaviour (lastIdx + 1). A one-bowler rotation can only suggest that bowler.
export function nextBowlerIndex(lastIdx, rotation, lastName) {
  const size = rotation?.length ?? 0
  if (!size) return lastIdx + 1
  const last = normName(lastName ?? rotation[lastIdx])
  for (let step = 1; step <= size; step++) {
    const i = (lastIdx + step) % size
    if (i === lastIdx) continue
    if (last && normName(rotation[i]) === last) continue
    return i
  }
  return (lastIdx + 1) % size
}

// Slot to use when the scorer picks a bowler by name. An existing name selects its
// own slot (never overwriting another bowler's slot, which used to duplicate the
// name and lose the bowler it replaced). A new name fills the current slot if it is
// unnamed, else the first unnamed slot, else is added to the end. Returns the slot
// and the rotation with the name in place.
export function bowlerSlotForName(rotation, name, currentIdx) {
  const order = [...(rotation || [])]
  const wanted = normName(name)
  const existing = order.findIndex(n => normName(n) === wanted)
  if (existing >= 0) return { index: existing, order }
  let index
  if (currentIdx != null && currentIdx >= 0 && !order[currentIdx]) index = currentIdx
  else {
    index = order.findIndex(n => !n)
    if (index < 0) index = order.length
  }
  while (order.length <= index) order.push('')
  order[index] = name.trim()
  return { index, order }
}

// Reconstruct striker, nonStriker, bowlerIdx from ball history (for resume).
// The recorded batsmanIndex on each ball is the ground truth for who was on strike,
// so we re-sync to it every ball. This keeps the reconstruction correct even when
// batsmen came in out of order via the "Who's next?" picker.
// `initial` is the innings' opening line-up ({ striker, nonStriker, bowlerIdx }); it
// defaults to batsmen 0 and 1 and bowler 0 for matches that never chose openers.
// `initial.bowlingRotation` (see bowlingRotation) makes the over-end default bowler
// wrap around and skip the bowler who just bowled; without it the default is the
// legacy next index.
export function restoreStateFromBalls(ballHistory, initial = {}) {
  let s = initial.striker ?? 0, ns = initial.nonStriker ?? 1, bowler = initial.bowlerIdx ?? 0
  let legalBalls = 0
  const outSet = new Set()

  for (const ball of ballHistory) {
    // Re-sync to ground truth when the recorded striker is a batsman we don't have
    // at the crease — this happens when someone came in out of order via the
    // "Who's next?" picker on older data that didn't persist newBatsmanIndex.
    // It also catches a manual "swap striker" between deliveries: the recorded striker
    // is the current non-striker, so the ends are swapped to match. Without this, any
    // undo/reload after a manual swap would silently put the wrong batsman on strike.
    const bi = ball.batsmanIndex
    if (bi != null && bi !== s) {
      if (bi === ns) {
        ;[s, ns] = [ns, s]
      } else {
        s = bi
      }
    }

    // The recorded bowlerIndex is the ground truth for who bowled this delivery, so
    // re-sync to it every ball — otherwise a chosen opening bowler (or a forced
    // end-of-over pick) is lost as soon as the ball log is replayed. The over-end
    // increment below then serves only as the DEFAULT next-over bowler, which the
    // next ball's own bowlerIndex overrides when it is bowled.
    if (ball.bowlerIndex != null) bowler = ball.bowlerIndex

    const isLegal = !ball.isExtra || (ball.extraType !== 'wide' && ball.extraType !== 'noBall')

    // tapRuns = physical runs before mapping (stored in ball). Fall back to ball.runs for backward compat.
    const physicalRuns = ball.tapRuns !== undefined ? ball.tapRuns : ball.runs
    // Wide: penalty extra never rotates strike — only batsman's own runs (always 0) count
    // No-ball: only batsman's physical runs count (exclude 1-run penalty)
    // Bye/LegBye/Normal: total of runs + extraRuns counts
    const runsForSwap = (ball.isExtra && ball.extraType === 'wide')
      ? ball.runs
      : (ball.isExtra && ball.extraType === 'noBall')
        ? physicalRuns
        : physicalRuns + (ball.extraRuns || 0)

    // Odd completed runs cross the batsmen — applies to run-outs too (the runs
    // taken before the run-out physically swap the ends).
    if (runsForSwap % 2 === 1) {
      ;[s, ns] = [ns, s]
    }

    // Wicket: the new batsman comes in at the end the dismissed batsman vacated.
    // For run-outs the non-striker can be out, so honour outBatsmanIndex. The
    // incoming batsman is taken from the persisted newBatsmanIndex (the scorer's
    // actual pick) and only falls back to a computed index for older data.
    if (ball.isWicket) {
      const outIdx = ball.outBatsmanIndex ?? ball.batsmanIndex
      outSet.add(outIdx)
      const next = ball.newBatsmanIndex ?? nextAvailableBatsman(s, ns, outSet)
      if (ns === outIdx) ns = next
      else s = next // striker out, or unknown out index
    }

    if (isLegal) legalBalls++

    // End of over: strike rotates regardless of a wicket falling on the last ball,
    // so the not-out batsman takes strike for the next over.
    if (legalBalls > 0 && legalBalls % 6 === 0 && isLegal) {
      ;[s, ns] = [ns, s]
      bowler = nextBowlerIndex(bowler, initial.bowlingRotation, ball.bowlerName)
    }
  }

  return { striker: s, nonStriker: ns, bowlerIdx: bowler }
}
